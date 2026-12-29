"use client";

import React, { useEffect, useRef, useState } from "react";
import type { Editor } from "@tiptap/react";
import { closeHistory } from "@tiptap/pm/history";
import {
  ArrowDownToLine,
  ArrowLeftToLine,
  ArrowRightToLine,
  ArrowUpToLine,
  Merge,
  PanelTop,
  Split,
  Trash2,
  X,
} from "lucide-react";
import { mergeCellRight } from "../extensions";
import { useVisualViewport } from "@/hooks/use-visual-viewport";
import { useOverlayScrim } from "@/lib/theme-color";
import { cn } from "@/lib/utils";

interface MobileTableSheetProps {
  editor: Editor | null;
  open: boolean;
  onClose: () => void;
}

const tileBtn =
  "flex min-h-[46px] items-center justify-center gap-1.5 rounded-2xl border border-stone-200/80 bg-card px-3 text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary transition-[transform,opacity] duration-150 ease-camp-enter motion-safe:enabled:active:scale-[0.97] enabled:active:opacity-80 motion-reduce:transition-none disabled:opacity-35 dark:border-white/10 dark:bg-background";

export function MobileTableSheet({ editor, open, onClose }: MobileTableSheetProps) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { keyboardOffset, height: viewportHeight } = useVisualViewport();
  const sheetRef = useRef<HTMLElement>(null);
  useOverlayScrim(open, 0, sheetRef);

  useEffect(() => {
    if (!open) setConfirmDelete(false);
  }, [open]);

  if (!open) return null;

  const disabled = !editor || editor.isDestroyed || !editor.isEditable || !editor.isActive("table");

  const ownStep = () =>
    editor!.chain().command(({ tr }) => {
      closeHistory(tr);
      return true;
    });

  const runCmd = (fn: () => void, shouldClose = false) => {
    if (disabled) return;
    fn();
    setConfirmDelete(false);
    if (shouldClose) onClose();
  };

  return (
    <section
      ref={sheetRef}
      data-editor-format-control=""
      data-mobile-sheet-open="true"
      data-testid="mobile-table-sheet"
      aria-label="表格操作面板"
      onPointerDown={(e) => e.preventDefault()}
      style={{
        bottom: `${keyboardOffset}px`,
        maxHeight: keyboardOffset > 10 && viewportHeight > 0 ? `${Math.round(viewportHeight * 0.68)}px` : undefined,
        paddingBottom: keyboardOffset > 10 ? "8px" : "max(1rem, env(safe-area-inset-bottom))",
      }}
      className="fixed inset-x-0 bottom-0 z-50 flex max-h-[62dvh] flex-col rounded-t-[28px] border-t border-stone-200/90 bg-surface-container text-foreground shadow-[0_-12px_40px_rgba(0,0,0,0.18)] motion-safe:animate-in motion-safe:slide-in-from-bottom motion-safe:fade-in-0 motion-safe:duration-200 motion-safe:ease-camp-enter motion-reduce:animate-none dark:border-white/15 dark:shadow-[0_-14px_44px_rgba(0,0,0,0.6)] md:hidden"
    >
      <div className="shrink-0 px-4 pb-2 pt-2.5">
        <div className="mx-auto mb-2.5 h-1 w-10 rounded-full bg-stone-400/50 dark:bg-white/25" />
        <div className="flex items-center justify-between">
          <h2 className="pl-1 text-base font-semibold tracking-tight">表格操作</h2>
          <button
            type="button"
            aria-label="關閉表格操作"
            onClick={onClose}
            className="inline-flex h-11 w-11 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary active:opacity-80 text-muted-foreground hover:bg-stone-200/70 hover:text-foreground dark:hover:bg-white/10"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 pb-2 pt-1">
        <div className="space-y-1.5">
          <p className="px-1 text-xs font-medium text-muted-foreground">列操作</p>
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              disabled={disabled}
              onClick={() => runCmd(() => ownStep().addRowBefore().run())}
              className={tileBtn}
            >
              <ArrowUpToLine className="h-3.5 w-3.5 text-orange-500" />
              <span>上方插列</span>
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => runCmd(() => ownStep().addRowAfter().run())}
              className={tileBtn}
            >
              <ArrowDownToLine className="h-3.5 w-3.5 text-orange-500" />
              <span>下方插列</span>
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => runCmd(() => ownStep().deleteRow().run())}
              className={cn(tileBtn, "text-rose-600 dark:text-rose-400")}
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>刪除本列</span>
            </button>
          </div>
        </div>

        <div className="space-y-1.5">
          <p className="px-1 text-xs font-medium text-muted-foreground">欄操作</p>
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              disabled={disabled}
              onClick={() => runCmd(() => ownStep().addColumnBefore().run())}
              className={tileBtn}
            >
              <ArrowLeftToLine className="h-3.5 w-3.5 text-orange-500" />
              <span>左方插欄</span>
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => runCmd(() => ownStep().addColumnAfter().run())}
              className={tileBtn}
            >
              <ArrowRightToLine className="h-3.5 w-3.5 text-orange-500" />
              <span>右方插欄</span>
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => runCmd(() => ownStep().deleteColumn().run())}
              className={cn(tileBtn, "text-rose-600 dark:text-rose-400")}
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>刪除本欄</span>
            </button>
          </div>
        </div>

        <div className="space-y-1.5">
          <p className="px-1 text-xs font-medium text-muted-foreground">儲存格與標題列</p>
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              disabled={disabled}
              onClick={() => runCmd(() => { if (editor) mergeCellRight(editor); })}
              className={tileBtn}
            >
              <Merge className="h-3.5 w-3.5 text-orange-500" />
              <span>向右合併</span>
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => runCmd(() => ownStep().splitCell().run())}
              className={tileBtn}
            >
              <Split className="h-3.5 w-3.5 text-orange-500" />
              <span>分割</span>
            </button>
            <button
              type="button"
              disabled={disabled}
              onClick={() => runCmd(() => ownStep().toggleHeaderRow().run())}
              className={tileBtn}
            >
              <PanelTop className="h-3.5 w-3.5 text-orange-500" />
              <span>標題列</span>
            </button>
          </div>
        </div>

        <div className="pt-1">
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              if (!confirmDelete) {
                setConfirmDelete(true);
                return;
              }
              runCmd(() => ownStep().deleteTable().run(), true);
            }}
            className={cn(
              "flex h-11 w-full items-center justify-center gap-2 rounded-full border text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary transition-[transform,opacity] duration-150 ease-camp-enter motion-safe:enabled:active:scale-[0.99] enabled:active:opacity-80 motion-reduce:transition-none disabled:opacity-35",
              confirmDelete
                ? "border-rose-600 bg-rose-600 text-white"
                : "border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300",
            )}
          >
            <Trash2 className="h-4 w-4" />
            <span>{confirmDelete ? "再次點擊確認刪除表格" : "刪除整個表格"}</span>
          </button>
        </div>
      </div>
    </section>
  );
}
