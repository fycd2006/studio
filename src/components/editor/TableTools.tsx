"use client";

import React, { useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Editor } from "@tiptap/react";
import { closeHistory } from "@tiptap/pm/history";
import { NodeSelection, TextSelection } from "@tiptap/pm/state";
import { CellSelection, isInTable, selectedRect, TableMap } from "@tiptap/pm/tables";
import {
  BetweenHorizontalEnd, BetweenHorizontalStart, BetweenVerticalEnd, BetweenVerticalStart,
  Ellipsis, PanelTop, Plus, TableCellsMerge, TableCellsSplit, Trash2,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { mergeCellRight } from "./extensions";
import { ContextBar, type BarItem } from "./ContextBar";
import { Floating } from "./Floating";
import { DeleteColumnIcon, DeleteRowIcon } from "./icons";

interface MenuItem { label: string; run: () => unknown; disabled?: boolean; danger?: boolean }

/** 表格的動作自己算一步，不和剛剛打的字併在一起復原。 */
const ownStep = (editor: Editor, focus = true) =>
  (focus ? editor.chain().focus() : editor.chain()).command(({ tr }) => {
    closeHistory(tr);
    return true;
  });

function tableActions(editor: Editor): MenuItem[][] {
  const chain = () => ownStep(editor);
  const can = editor.can();
  const several = editor.state.selection instanceof CellSelection && can.mergeCells();
  return [
    [
      { label: "上方插入列", run: () => chain().addRowBefore().run() },
      { label: "下方插入列", run: () => chain().addRowAfter().run() },
      { label: "左方插入欄", run: () => chain().addColumnBefore().run() },
      { label: "右方插入欄", run: () => chain().addColumnAfter().run() },
    ],
    [
      several
        ? { label: "合併儲存格", run: () => chain().mergeCells().run() }
        : { label: "合併右側儲存格", run: () => mergeCellRight(editor) },
      { label: "分割儲存格", run: () => chain().splitCell().run(), disabled: !can.splitCell() },
      { label: "切換標題列", run: () => chain().toggleHeaderRow().run() },
    ],
    [
      { label: "刪除目前列", run: () => chain().deleteRow().run(), danger: true },
      { label: "刪除目前欄", run: () => chain().deleteColumn().run(), danger: true },
      // 「刪除表格」只放在表格上方的工具列：右鍵選單打開時工具列也在，兩邊都放會同時出現兩個
    ],
  ];
}

function MenuGroups({ groups, onDone, className }: { groups: MenuItem[][]; onDone: () => void; className?: string }) {
  return groups.map((items, index) => (
    <div key={index} className={cn(index > 0 && "mt-1 border-t border-stone-200/80 pt-1 dark:border-white/10", className)}>
      {items.map(({ label, run, disabled, danger }) => (
        <button
          key={label}
          type="button"
          disabled={disabled}
          onClick={() => { run(); onDone(); }}
          className={cn(
            "flex min-h-9 w-full items-center rounded-lg px-3 text-left text-sm hover:bg-stone-100 focus-visible:bg-stone-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary enabled:active:opacity-80 disabled:opacity-40 dark:hover:bg-white/10 dark:focus-visible:bg-white/10 max-md:min-h-11",
            danger && "text-rose-700 dark:text-rose-400",
          )}
        >
          {label}
        </button>
      ))}
    </div>
  ));
}

/** 游標所在的表格。選到表格裡的圖片時不算，那時該出現的是圖片工具。 */
function activeTable(editor: Editor) {
  const { selection } = editor.state;
  if (!editor.isEditable || !editor.isFocused || selection instanceof NodeSelection || !isInTable(editor.state)) return null;
  const rect = selectedRect(editor.state);
  const dom = editor.view.nodeDOM(rect.tableStart - 1);
  return dom instanceof HTMLElement ? { rect, dom } : null;
}

function activeCell(editor: Editor) {
  const { node } = editor.view.domAtPos(editor.state.selection.anchor);
  return (node instanceof Element ? node : node.parentElement)?.closest("td, th") ?? null;
}

/** 新增列或欄，並把游標放進新的那一格，可以直接打字。 */
function insertLine(editor: Editor, kind: "row" | "column", side: "before" | "after" | "end") {
  const { map, tableStart, ...rect } = selectedRect(editor.state);
  const row = kind === "row" ? (side === "end" ? map.height : side === "after" ? rect.bottom : rect.top) : rect.top;
  const column = kind === "row" ? 0 : side === "end" ? map.width : side === "after" ? rect.right : rect.left;
  const chain = ownStep(editor);
  if (side === "end") chain.setCellSelection({ anchorCell: tableStart + map.map[map.map.length - 1] });
  const add = side === "before" ? "Before" : "After";
  chain[kind === "row" ? `addRow${add}` as const : `addColumn${add}` as const]();
  chain.command(({ tr }) => {
    const table = tr.doc.nodeAt(tableStart - 1);
    if (!table) return false;
    const next = TableMap.get(table);
    const cell = next.map[row * next.width + column];
    if (cell === undefined) return true;
    tr.setSelection(TextSelection.near(tr.doc.resolve(tableStart + cell + 1))).scrollIntoView();
    return true;
  }).run();
}

/** 游標在表格裡時，表格上方的工具列；電腦另外在右邊和下面有「＋」。 */
export function TableToolbar({ editor }: { editor: Editor }) {
  const [, refresh] = useReducer((count: number) => count + 1, 0);
  useEffect(() => {
    editor.on("transaction", refresh);
    editor.on("focus", refresh);
    editor.on("blur", refresh);
    return () => {
      editor.off("transaction", refresh);
      editor.off("focus", refresh);
      editor.off("blur", refresh);
    };
  }, [editor]);

  // 手機的工具列固定在底部，正在打字的那格被擋住時往上捲一點
  const caret = editor.state.selection.anchor;
  useEffect(() => {
    if (window.innerWidth >= 768 || !activeTable(editor)) return;
    const frame = requestAnimationFrame(() => {
      const bar = document.querySelector('[role="toolbar"][aria-label="表格工具"]')?.getBoundingClientRect();
      const cell = activeCell(editor)?.getBoundingClientRect();
      if (bar && cell && cell.bottom > bar.top - 12 && cell.top > 120) {
        window.scrollBy({ top: Math.min(cell.bottom - bar.top + 12, cell.top - 120) });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [editor, caret]);

  const active = activeTable(editor);
  if (!active || (typeof window !== "undefined" && window.innerWidth < 768)) return null;
  const { rect: { map }, dom } = active;
  const chain = () => ownStep(editor);
  const can = editor.can();
  const several = editor.state.selection instanceof CellSelection && can.mergeCells();
  const items: BarItem[] = [
    { label: "下方插入列", icon: BetweenHorizontalEnd, run: () => insertLine(editor, "row", "after") },
    { label: "右方插入欄", icon: BetweenVerticalEnd, run: () => insertLine(editor, "column", "after") },
    { label: "刪除目前列", icon: DeleteRowIcon, gap: true, disabled: map.height < 2, run: () => chain().deleteRow().run() },
    { label: "刪除目前欄", icon: DeleteColumnIcon, disabled: map.width < 2, run: () => chain().deleteColumn().run() },
    {
      label: "更多表格功能", icon: Ellipsis, gap: true, menu: [
        { label: "上方插入列", icon: BetweenHorizontalStart, run: () => insertLine(editor, "row", "before") },
        { label: "左方插入欄", icon: BetweenVerticalStart, run: () => insertLine(editor, "column", "before") },
        several
          ? { label: "合併儲存格", icon: TableCellsMerge, gap: true, run: () => chain().mergeCells().run() }
          : { label: "合併右側儲存格", icon: TableCellsMerge, gap: true, run: () => mergeCellRight(editor) },
        { label: "分割儲存格", icon: TableCellsSplit, disabled: !can.splitCell(), run: () => chain().splitCell().run() },
        { label: "切換標題列", icon: PanelTop, run: () => chain().toggleHeaderRow().run() },
      ],
    },
    { label: "刪除表格", icon: Trash2, danger: true, run: () => chain().deleteTable().run() },
  ];
  const cellRect = () => activeCell(editor)?.getBoundingClientRect() ?? null;
  // 表格比外框窄時，「＋」要貼著表格，不是貼著外框
  const tableRect = () => {
    const outer = dom.getBoundingClientRect();
    const inner = dom.querySelector("table")?.getBoundingClientRect() ?? outer;
    const right = Math.min(outer.right, inner.right);
    return new DOMRect(outer.left, inner.top, right - outer.left, inner.height);
  };
  return (
    <>
      <Floating toolbar="start" getRect={() => dom.getBoundingClientRect()} avoid={cellRect} className="p-1">
        <ContextBar label="表格工具" items={items} />
      </Floating>
      <AddStrip label="在最右邊加一欄" side="right" getRect={tableRect} onAdd={() => insertLine(editor, "column", "end")} />
      <AddStrip label="在最下面加一列" side="bottom" getRect={tableRect} onAdd={() => insertLine(editor, "row", "end")} />
    </>
  );
}

function AddStrip({ label, side, getRect, onAdd }: { label: string; side: "right" | "bottom"; getRect: () => DOMRect; onAdd: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const place = () => {
      const button = ref.current;
      if (!button) return;
      const { left, top, right, bottom } = getRect();
      const from = Math.max(top, 100);
      const to = Math.min(bottom, window.innerHeight - 72);
      const visible = side === "right" ? to - from > 24 : bottom > 100 && bottom < window.innerHeight - 90;
      Object.assign(button.style, side === "right"
        ? { left: `${right + 4}px`, top: `${from}px`, width: "18px", height: `${to - from}px` }
        : { left: `${left}px`, top: `${bottom + 4}px`, width: `${right - left}px`, height: "18px" },
      { visibility: visible ? "visible" : "hidden" });
    };
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  });
  return createPortal(
    <button
      ref={ref}
      type="button"
      data-editor-floating=""
      aria-label={label}
      title={label}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onAdd}
      className="fixed z-30 hidden items-center justify-center rounded-md border border-dashed border-stone-300 text-stone-500 hover:border-orange-500 hover:bg-orange-500/10 hover:text-orange-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 active:opacity-80 md:flex dark:border-white/20 dark:text-stone-400 dark:hover:text-orange-300"
    >
      <Plus className="size-3.5" aria-hidden="true" />
    </button>,
    document.body,
  );
}

const TEMPLATES = {
  flow: ["時間", "內容", "帶領人", "備註"],
  job: ["工作", "負責人", "需要道具", "完成"],
};

/** 插入寫好標題的表格，游標停在標題下面第一格。整個動作只算一步復原。 */
export function insertTableTemplate(
  editor: Editor,
  name: keyof typeof TEMPLATES,
  options?: { focus?: boolean },
) {
  const headers = TEMPLATES[name];
  const chain = ownStep(editor, options?.focus ?? true).insertTable({ rows: 4, cols: headers.length, withHeaderRow: true });
  for (const header of headers) chain.insertContent(header).goToNextCell();
  return chain.run();
}

/** 表格裡按右鍵的選單。Shift + 右鍵仍是瀏覽器原本的選單。 */
export function TableContextMenu({ editor }: { editor: Editor }) {
  const { toast } = useToast();
  const [point, setPoint] = useState<{ x: number; y: number } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const dom = editor.view.dom;
    const open = (event: MouseEvent) => {
      const cell = event.target instanceof Element ? event.target.closest("td, th") : null;
      // 觸控長按要留給系統的選字選單
      if (!cell || !editor.isEditable || event.shiftKey || (event as PointerEvent).pointerType === "touch") return;
      event.preventDefault();
      const { selection } = editor.state;
      const at = editor.view.posAtCoords({ left: event.clientX, top: event.clientY });
      const inside = selection instanceof CellSelection
        ? cell.classList.contains("selectedCell")
        : at && !selection.empty && at.pos >= selection.from && at.pos <= selection.to;
      if (at && !inside) editor.chain().focus().setTextSelection(at.pos).run();
      setPoint({ x: event.clientX, y: event.clientY });
    };
    dom.addEventListener("contextmenu", open);
    return () => dom.removeEventListener("contextmenu", open);
  }, [editor]);

  useEffect(() => {
    if (!point) return;
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent && event.key !== "Escape") return;
      if (event.target instanceof Node && menuRef.current?.contains(event.target)) return;
      if (event instanceof KeyboardEvent) event.stopPropagation();
      setPoint(null);
    };
    document.addEventListener("pointerdown", close, true);
    document.addEventListener("keydown", close, true);
    window.addEventListener("scroll", close, true);
    return () => {
      document.removeEventListener("pointerdown", close, true);
      document.removeEventListener("keydown", close, true);
      window.removeEventListener("scroll", close, true);
    };
  }, [point]);

  if (!point) return null;
  const paste = async () => {
    try {
      const [item] = await navigator.clipboard.read();
      const read = async (type: string) => (item.types.includes(type) ? (await item.getType(type)).text() : "");
      const html = await read("text/html");
      editor.commands.focus();
      if (html) editor.view.pasteHTML(html);
      else editor.view.pasteText(await read("text/plain"));
    } catch {
      toast({ title: "瀏覽器不允許從選單貼上", description: "請改用 Ctrl+V。" });
    }
  };
  const clipboard: MenuItem[] = [
    { label: "剪下", run: () => document.execCommand("cut") },
    { label: "複製", run: () => document.execCommand("copy") },
    { label: "貼上", run: () => void paste() },
  ];
  return (
    <Floating getRect={() => new DOMRect(point.x, point.y - 8, 0, 8)} onMouseDown={(event) => event.preventDefault()}>
      <div ref={menuRef} className="max-h-[70vh] w-48 overflow-y-auto p-1">
        <MenuGroups groups={[clipboard, ...tableActions(editor)]} onDone={() => setPoint(null)} />
      </div>
    </Floating>
  );
}
