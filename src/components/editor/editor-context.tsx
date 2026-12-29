"use client";

import React, { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import type { Editor } from "@tiptap/react";
import type { Transaction } from "@tiptap/pm/state";
import { isHistoryTransaction, redoDepth, undoDepth } from "@tiptap/pm/history";
import type { LessonPlan } from "@/types/plan";

type PlanPatch = Partial<LessonPlan>;

/** 整份教案共用的復原順序：內文交給各欄位的編輯器，其他欄位記前後的值。 */
type HistoryEntry =
  | { kind: "editor"; editor: Editor }
  | { kind: "plan"; before: PlanPatch; after: PlanPatch; at: number };

const HISTORY_LIMIT = 500;
/** 同一個欄位在這段時間內的連續修改算同一步。 */
const PLAN_GROUP_MS = 1000;
/** 藍圖每一步都帶著整張圖，留太多會吃掉記憶體。 */
const DRAWING_LIMIT = 50;

const isDrawing = (entry?: HistoryEntry) => entry?.kind === "plan" && "canvasData" in entry.after;

interface ActiveEditorContextValue {
  activeEditor: Editor | null;
  setActiveEditor: (editor: Editor | null) => void;
  registerEditor: (editor: Editor, field?: string) => () => void;
  getEditorByField: (field: string) => Editor | null;
  canUndo: boolean;
  canRedo: boolean;
  /** 下一個要復原（重做）的是不是手繪藍圖 */
  canUndoDrawing: boolean;
  canRedoDrawing: boolean;
  recordPlanChange: (before: PlanPatch, after: PlanPatch) => void;
  undo: () => void;
  redo: () => void;
  clearHistory: () => void;
  /** 由教案頁面提供：復原「非內文欄位」時怎麼寫回去。 */
  setPatchHandler: (
    handler: (patch: PlanPatch, from: PlanPatch) => void,
  ) => void;
}

const ActiveEditorContext = createContext<ActiveEditorContextValue>({
  activeEditor: null,
  setActiveEditor: () => {},
  registerEditor: () => () => {},
  getEditorByField: () => null,
  canUndo: false,
  canRedo: false,
  canUndoDrawing: false,
  canRedoDrawing: false,
  recordPlanChange: () => {},
  undo: () => {},
  redo: () => {},
  clearHistory: () => {},
  setPatchHandler: () => {},
});

export function ActiveEditorProvider({ children }: { children: React.ReactNode }) {
  const [activeEditor, setActiveEditor] = useState<Editor | null>(null);
  const [available, setAvailable] = useState({
    canUndo: false, canRedo: false, canUndoDrawing: false, canRedoDrawing: false,
  });
  const past = useRef<HistoryEntry[]>([]);
  const future = useRef<HistoryEntry[]>([]);
  const editorsByField = useRef<Map<string, Editor>>(new Map());
  const patchHandler = useRef<(
    patch: PlanPatch,
    from: PlanPatch,
  ) => void>(() => {});

  const refresh = useCallback(() => {
    const next = {
      canUndo: past.current.length > 0, canRedo: future.current.length > 0,
      canUndoDrawing: isDrawing(past.current.at(-1)), canRedoDrawing: isDrawing(future.current.at(-1)),
    };
    setAvailable((prev) => (Object.entries(next).every(([key, value]) => prev[key as keyof typeof next] === value) ? prev : next));
  }, []);

  const push = useCallback((entry: HistoryEntry) => {
    past.current = [...past.current.slice(1 - HISTORY_LIMIT), entry];
    future.current = [];
    refresh();
  }, [refresh]);

  const registerEditor = useCallback((editor: Editor, field?: string) => {
    if (field) editorsByField.current.set(field, editor);
    let depth = undoDepth(editor.state);
    const moveLast = (from: React.RefObject<HistoryEntry[]>, to: React.RefObject<HistoryEntry[]>) => {
      const index = from.current.findLastIndex((entry) => entry.kind === "editor" && entry.editor === editor);
      if (index < 0) return;
      to.current = [...to.current, from.current[index]];
      from.current = from.current.filter((_, position) => position !== index);
      refresh();
    };
    const onTransaction = ({ transaction }: { transaction: Transaction }) => {
      const next = undoDepth(editor.state);
      if (isHistoryTransaction(transaction)) {
        // 不管是工具列、快捷鍵或瀏覽器選單觸發的，順序都跟著走
        if (next < depth) moveLast(past, future);
        else if (next > depth) moveLast(future, past);
      } else if (next > depth && transaction.docChanged) {
        push({ kind: "editor", editor });
      } else if (transaction.docChanged && transaction.getMeta("addToHistory") !== false && future.current.length) {
        future.current = [];
        refresh();
      }
      depth = next;
    };
    editor.on("transaction", onTransaction);
    return () => {
      editor.off("transaction", onTransaction);
      if (field && editorsByField.current.get(field) === editor) {
        editorsByField.current.delete(field);
      }
      const others = (entry: HistoryEntry) => entry.kind !== "editor" || entry.editor !== editor;
      past.current = past.current.filter(others);
      future.current = future.current.filter(others);
      refresh();
      setActiveEditor((prev) => (prev === editor ? null : prev));
    };
  }, [push, refresh]);

  const recordPlanChange = useCallback((before: PlanPatch, after: PlanPatch) => {
    const last = past.current.at(-1);
    const now = Date.now();
    if (last?.kind === "plan" && !isDrawing(last) && !("props" in after) &&
      now - last.at < PLAN_GROUP_MS &&
      Object.keys(last.after).join() === Object.keys(after).join()) {
      last.after = after;
      last.at = now;
      future.current = [];
      refresh();
      return;
    }
    push({ kind: "plan", before, after, at: now });
    if ("canvasData" in after && past.current.filter(isDrawing).length > DRAWING_LIMIT) {
      const oldest = past.current.findIndex(isDrawing);
      past.current = past.current.filter((_, index) => index !== oldest);
    }
  }, [push, refresh]);

  const step = useCallback((direction: "undo" | "redo") => {
    const [from, to] = direction === "undo" ? [past, future] : [future, past];
    for (let entry = from.current.at(-1); entry; entry = from.current.at(-1)) {
      if (entry.kind === "plan") {
        from.current = from.current.slice(0, -1);
        // at 歸零：復原之後再改同一欄，要算新的一步
        to.current = [...to.current, { ...entry, at: 0 }];
        patchHandler.current(
          direction === "undo" ? entry.before : entry.after,
          direction === "undo" ? entry.after : entry.before,
        );
        break;
      }
      const { editor } = entry;
      const size = from.current.length;
      const available = !editor.isDestroyed && editor.isEditable &&
        (direction === "undo" ? undoDepth(editor.state) : redoDepth(editor.state)) > 0;
      if (available) {
        const shouldFocus =
          editor.isFocused || (typeof window !== "undefined" && window.innerWidth >= 768);
        if (shouldFocus) {
          editor.commands.focus(undefined, { scrollIntoView: false });
        }
        editor.commands[direction]();
        if (from.current.length < size) break;
      }
      // 這一步的內容已經被別人改掉，沒有東西可以退，換下一步
      from.current = from.current.slice(0, -1);
    }
    refresh();
  }, [refresh]);

  const undo = useCallback(() => step("undo"), [step]);
  const redo = useCallback(() => step("redo"), [step]);
  const clearHistory = useCallback(() => {
    past.current = [];
    future.current = [];
    refresh();
  }, [refresh]);
  const setPatchHandler = useCallback((handler: (
    patch: PlanPatch,
    from: PlanPatch,
  ) => void) => {
    patchHandler.current = handler;
  }, []);

  const getEditorByField = useCallback((field: string) => {
    const editor = editorsByField.current.get(field);
    return editor && !editor.isDestroyed ? editor : null;
  }, []);

  const value = useMemo(
    () => ({
      activeEditor, setActiveEditor, registerEditor, getEditorByField, ...available,
      recordPlanChange, undo, redo, clearHistory, setPatchHandler,
    }),
    [activeEditor, registerEditor, getEditorByField, available, recordPlanChange, undo, redo, clearHistory, setPatchHandler],
  );

  return <ActiveEditorContext.Provider value={value}>{children}</ActiveEditorContext.Provider>;
}

export function useActiveEditor() {
  return useContext(ActiveEditorContext);
}
