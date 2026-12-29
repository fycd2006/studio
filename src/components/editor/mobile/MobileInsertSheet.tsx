"use client";

import React, { useLayoutEffect, useRef, useState } from "react";
import type { Editor } from "@tiptap/react";
import {
  AlertCircle,
  CheckSquare,
  ChevronLeft,
  Image as ImageIcon,
  Link as LinkIcon,
  Minus,
  Quote,
  Table2,
  X,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useVisualViewport } from "@/hooks/use-visual-viewport";
import { useOverlayScrim } from "@/lib/theme-color";
import { openEditorDialog, OPEN_IMAGE, OPEN_LINK } from "../docs-behavior";
import { insertTableTemplate } from "../TableTools";
import { TABLE_PRESETS } from "./mobile-editor-constants";

type InsertView = "main" | "table";

interface MobileInsertSheetProps {
  editor: Editor | null;
  open: boolean;
  onClose: () => void;
}

export function MobileInsertSheet({ editor, open, onClose }: MobileInsertSheetProps) {
  const { toast } = useToast();
  const [view, setView] = useState<InsertView>("main");
  const { keyboardOffset, height: viewportHeight } = useVisualViewport();
  const sheetRef = useRef<HTMLElement>(null);
  useOverlayScrim(open, 0.25, sheetRef);

  useLayoutEffect(() => {
    if (open) setView("main");
  }, [open]);

  if (!open) return null;

  const requireEditor = (): Editor | null => {
    if (!editor || editor.isDestroyed || !editor.isEditable) {
      toast({
        title: "請先點選要插入的段落",
        description: "點擊欲編輯的文字欄位後，再使用插入功能。",
      });
      onClose();
      return null;
    }
    return editor;
  };

  const runAndClose = (fn: (target: Editor) => void) => {
    const target = requireEditor();
    if (!target) return;
    fn(target);
    onClose();
  };

  return (
    <>
      <button
        type="button"
        aria-label="關閉插入選單"
        onClick={onClose}
        className="fixed inset-0 z-40 bg-black/25 md:hidden"
      />
      <section
        ref={sheetRef}
        data-editor-format-control=""
        data-mobile-sheet-open="true"
        data-testid="mobile-insert-sheet"
        aria-label="插入面板"
        style={{
          bottom: `${keyboardOffset}px`,
          maxHeight: keyboardOffset > 10 && viewportHeight > 0 ? `${Math.round(viewportHeight * 0.68)}px` : undefined,
          paddingBottom: keyboardOffset > 10 ? "8px" : "max(1rem, env(safe-area-inset-bottom))",
        }}
        className="fixed inset-x-0 bottom-0 z-50 flex max-h-[68dvh] flex-col rounded-t-[28px] border-t border-stone-200/90 bg-surface-container text-foreground shadow-[0_-12px_40px_rgba(0,0,0,0.2)] motion-safe:animate-in motion-safe:slide-in-from-bottom motion-safe:fade-in-0 motion-safe:duration-200 motion-safe:ease-camp-enter motion-reduce:animate-none dark:border-white/15 dark:shadow-[0_-14px_44px_rgba(0,0,0,0.6)] md:hidden"
      >
        <div className="shrink-0 px-4 pb-2 pt-2.5">
          <div className="mx-auto mb-2.5 h-1 w-10 rounded-full bg-stone-400/50 dark:bg-white/25" />
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              {view !== "main" && (
                <button
                  type="button"
                  aria-label="返回插入選單"
                  onClick={() => setView("main")}
                  className="inline-flex h-11 w-11 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary active:opacity-80 text-foreground hover:bg-stone-200/70 dark:hover:bg-white/10"
                >
                  <ChevronLeft className="h-5 w-5" />
                </button>
              )}
              <h2 className="pl-1 text-base font-semibold tracking-tight">
                {view === "table" ? "插入表格" : "插入"}
              </h2>
            </div>
            <button
              type="button"
              aria-label="關閉插入面板"
              onClick={onClose}
              className="inline-flex h-11 w-11 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary active:opacity-80 text-muted-foreground hover:bg-stone-200/70 hover:text-foreground dark:hover:bg-white/10"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div
  key={view}
  className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-2 pt-1 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-150 motion-reduce:animate-none"
>
          {view === "main" && (
            <div className="space-y-1.5">
              {(
                [
                  {
                    label: "圖片",
                    desc: "從相簿上傳或貼上圖片網址",
                    icon: ImageIcon,
                    onClick: () => runAndClose((t) => openEditorDialog(t, OPEN_IMAGE)),
                  },
                  {
                    label: "連結",
                    desc: "加入網頁或郵件超連結",
                    icon: LinkIcon,
                    onClick: () => runAndClose((t) => openEditorDialog(t, OPEN_LINK)),
                  },
                  {
                    label: "表格",
                    desc: "流程表、分工表或自訂格數",
                    icon: Table2,
                    onClick: () => {
                      if (!requireEditor()) return;
                      setView("table");
                    },
                  },
                  {
                    label: "核取清單",
                    desc: "可勾選的待辦與檢核項目",
                    icon: CheckSquare,
                    onClick: () => runAndClose((t) => t.commands.toggleTaskList()),
                  },
                  {
                    label: "重點提醒框",
                    desc: "突顯關主提示或安全須知",
                    icon: AlertCircle,
                    onClick: () => runAndClose((t) => t.commands.toggleCallout({ tone: "tip" })),
                  },
                  {
                    label: "引言區塊",
                    desc: "標示台詞、規則或引用文字",
                    icon: Quote,
                    onClick: () => runAndClose((t) => t.commands.toggleBlockquote()),
                  },
                  {
                    label: "分隔線",
                    desc: "區隔不同活動段落",
                    icon: Minus,
                    onClick: () => runAndClose((t) => t.commands.setHorizontalRule()),
                  },
                ] as const
              ).map(({ label, desc, icon: Icon, onClick }) => (
                <button
                  key={label}
                  type="button"
                  onClick={onClick}
                  className="flex min-h-[52px] w-full items-center gap-3.5 rounded-2xl border border-stone-200/80 bg-card px-3.5 py-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary transition-[transform,opacity] duration-150 ease-camp-enter motion-safe:active:scale-[0.99] active:opacity-80 motion-reduce:transition-none dark:border-white/10 dark:bg-background"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-orange-500/10 text-orange-600 dark:bg-amber-400/15 dark:text-amber-300">
                    <Icon className="h-[18px] w-[18px]" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-foreground">{label}</p>
                    <p className="truncate text-xs text-muted-foreground">{desc}</p>
                  </div>
                </button>
              ))}
            </div>
          )}

          {view === "table" && (
            <div className="space-y-3 py-1">
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => runAndClose((t) => insertTableTemplate(t, "flow", { focus: false }))}
                  className="flex flex-col items-start rounded-2xl border border-orange-500/35 bg-orange-500/10 px-4 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary transition-[transform,opacity] duration-150 ease-camp-enter motion-safe:active:scale-[0.98] active:opacity-80 motion-reduce:transition-none dark:border-amber-400/35 dark:bg-amber-400/15"
                >
                  <span className="text-sm font-semibold text-orange-700 dark:text-amber-300">流程表</span>
                  <span className="text-xs text-muted-foreground">時間、內容、帶領人、備註</span>
                </button>
                <button
                  type="button"
                  onClick={() => runAndClose((t) => insertTableTemplate(t, "job", { focus: false }))}
                  className="flex flex-col items-start rounded-2xl border border-orange-500/35 bg-orange-500/10 px-4 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary transition-[transform,opacity] duration-150 ease-camp-enter motion-safe:active:scale-[0.98] active:opacity-80 motion-reduce:transition-none dark:border-amber-400/35 dark:bg-amber-400/15"
                >
                  <span className="text-sm font-semibold text-orange-700 dark:text-amber-300">分工表</span>
                  <span className="text-xs text-muted-foreground">工作、負責人、道具、完成</span>
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                {TABLE_PRESETS.map(([rows, cols]) => (
                  <button
                    key={`${rows}x${cols}`}
                    type="button"
                    onClick={() =>
                      runAndClose((t) =>
                        t.commands.insertTable({ rows, cols, withHeaderRow: false }),
                      )
                    }
                    className="flex h-12 items-center justify-center gap-2 rounded-2xl border border-stone-200/80 bg-card text-sm font-semibold text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary transition-[transform,opacity] duration-150 ease-camp-enter motion-safe:active:scale-[0.98] active:opacity-80 motion-reduce:transition-none dark:border-white/10 dark:bg-background"
                  >
                    <Table2 className="h-4 w-4 text-orange-500" />
                    <span>
                      {rows} × {cols}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>
    </>
  );
}
