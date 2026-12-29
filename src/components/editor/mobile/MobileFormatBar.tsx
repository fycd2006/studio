"use client";

import React, { useEffect, useState } from "react";
import type { Editor } from "@tiptap/react";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  CheckSquare,
  ChevronDown,
  Eraser,
  Highlighter,
  IndentDecrease,
  IndentIncrease,
  Italic,
  List,
  ListOrdered,
  Strikethrough,
  Table2,
  Underline,
  X,
} from "lucide-react";
import { useVisualViewport } from "@/hooks/use-visual-viewport";
import { cn } from "@/lib/utils";
import type { FormatSheetSubView } from "./MobileFormatSheet";

interface MobileFormatBarProps {
  editor: Editor | null;
  visible: boolean;
  isFormatOpen: boolean;
  onOpenFormat: (initialView?: FormatSheetSubView) => void;
  onOpenTable: () => void;
}

function FormatAIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M4 18 8.5 6h1L14 18" />
      <path d="M6 14h6" />
      <path d="M16 7h5" />
      <path d="M16 12h5" />
      <path d="M16 17h5" />
    </svg>
  );
}

const btnBase =
  "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-stone-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary transition-[transform,opacity] duration-150 ease-camp-enter motion-safe:enabled:active:scale-[0.96] enabled:active:opacity-80 motion-reduce:transition-none disabled:opacity-35 dark:text-stone-200";
const btnActive = "bg-orange-500/15 text-orange-700 dark:bg-amber-400/20 dark:text-amber-300";

export function MobileFormatBar({
  editor,
  visible,
  isFormatOpen,
  onOpenFormat,
  onOpenTable,
}: MobileFormatBarProps) {
  const { keyboardOffset } = useVisualViewport();
  const [, setTick] = useState(0);
  const [showAlignPicker, setShowAlignPicker] = useState(false);

  useEffect(() => {
    if (!visible) setShowAlignPicker(false);
  }, [visible]);

  useEffect(() => {
    if (!editor) return;
    const refresh = () => setTick((t) => (t + 1) % 10_000);
    const onTransaction = ({
      transaction,
    }: {
      transaction: { docChanged: boolean; selectionSet: boolean; storedMarksSet: boolean };
    }) => {
      if (transaction.docChanged || transaction.selectionSet || transaction.storedMarksSet) {
        refresh();
      }
    };
    editor.on("selectionUpdate", refresh);
    editor.on("transaction", onTransaction);
    editor.on("focus", refresh);
    return () => {
      editor.off("selectionUpdate", refresh);
      editor.off("transaction", onTransaction);
      editor.off("focus", refresh);
    };
  }, [editor]);

  const disabled = !editor || !editor.isEditable || editor.isDestroyed;
  const textStyleAttrs = (!disabled ? editor.getAttributes("textStyle") : {}) as {
    color?: string;
    backgroundColor?: string;
  };
  const highlightAttrs = (!disabled ? editor.getAttributes("highlight") : {}) as {
    color?: string;
  };
  const highlightColor = highlightAttrs.color || textStyleAttrs.backgroundColor;
  const isInTable = !disabled && editor.isActive("table");

  const currentAlign = !disabled
    ? editor.isActive({ textAlign: "center" })
      ? "center"
      : editor.isActive({ textAlign: "right" })
        ? "right"
        : editor.isActive({ textAlign: "justify" })
          ? "justify"
          : "left"
    : "left";

  const CurrentAlignIcon =
    currentAlign === "center"
      ? AlignCenter
      : currentAlign === "right"
        ? AlignRight
        : currentAlign === "justify"
          ? AlignJustify
          : AlignLeft;

  const preventFocusLoss = (event: React.PointerEvent) => {
    if (event.target instanceof Element && event.target.closest("[data-opens-sheet]")) return;
    event.preventDefault();
  };

  const runCmd = (fn: () => void) => {
    if (disabled) return;
    fn();
  };

  return (
    <div
      data-editor-format-control=""
      data-testid="mobile-format-bar"
      inert={!visible || undefined}
      aria-hidden={!visible || undefined}
      onPointerDown={preventFocusLoss}
      style={{
        bottom: `${keyboardOffset}px`,
        paddingBottom: keyboardOffset > 10 ? "4px" : "max(0.35rem, env(safe-area-inset-bottom))",
      }}
      className={cn(
        "fixed inset-x-0 z-40 w-full select-none border-t border-stone-200/80 bg-[#FAF8F5] pt-1 shadow-[0_-4px_20px_rgba(0,0,0,0.08)] transition-[transform,opacity] duration-200 ease-camp-enter motion-reduce:transition-none dark:border-white/10 dark:bg-[#0B1012] dark:shadow-[0_-6px_24px_rgba(0,0,0,0.45)] md:hidden",
        visible ? "translate-y-0 opacity-100 pointer-events-auto" : "translate-y-full opacity-0 pointer-events-none",
      )}
    >
      {disabled && (
        <p
          role="status"
          data-testid="mobile-format-bar-hint"
          className="px-3 pb-0.5 text-center text-xs text-amber-700 dark:text-amber-300"
        >
          先點選文字欄位即可套用格式
        </p>
      )}
      <div className="flex min-h-[48px] w-full items-center pl-1.5 pr-2">
        <div className="relative min-w-0 flex-1">
          {showAlignPicker ? (
            <div
  key="alignment"
  className="flex items-center gap-1 overflow-x-auto overscroll-x-contain no-scrollbar pr-2 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-150 motion-reduce:animate-none"
>
              <button
                type="button"
                disabled={disabled}
                aria-label="關閉對齊選項"
                onClick={() => setShowAlignPicker(false)}
                className={btnBase}
              >
                <X className="h-4 w-4 text-muted-foreground" />
              </button>
              <span className="h-5 w-px shrink-0 bg-stone-200 dark:bg-white/10" aria-hidden="true" />
              {(
                [
                  ["left", "靠左對齊", AlignLeft],
                  ["center", "置中對齊", AlignCenter],
                  ["right", "靠右對齊", AlignRight],
                  ["justify", "左右對齊", AlignJustify],
                ] as const
              ).map(([align, label, Icon]) => {
                const active = !disabled && editor.isActive({ textAlign: align });
                return (
                  <button
                    key={align}
                    type="button"
                    disabled={disabled}
                    aria-label={label}
                    aria-pressed={active}
                    onClick={() => {
                      runCmd(() => editor?.chain().setTextAlign(align).run());
                      setShowAlignPicker(false);
                    }}
                    className={cn(btnBase, active && btnActive)}
                  >
                    <Icon className="h-[19px] w-[19px]" />
                  </button>
                );
              })}
            </div>
          ) : (
            <div
  key="format"
  className="flex items-center gap-0.5 overflow-x-auto overscroll-x-contain no-scrollbar pr-4 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-150 motion-reduce:animate-none"
>
              {isInTable && (
                <>
                  <button
                    type="button"
                    data-testid="mobile-table-trigger"
                    data-opens-sheet="true"
                    onClick={onOpenTable}
                    aria-label="表格操作"
                    className="mr-1 inline-flex h-11 shrink-0 items-center gap-1 rounded-full bg-orange-500/15 px-3 text-xs font-semibold text-orange-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary transition-[transform,opacity] duration-150 ease-camp-enter motion-safe:active:scale-[0.96] active:opacity-80 motion-reduce:transition-none dark:bg-amber-400/20 dark:text-amber-300"
                  >
                    <Table2 className="h-3.5 w-3.5" />
                    <span>表格</span>
                    <ChevronDown className="h-3 w-3 opacity-80" />
                  </button>
                  <span className="mx-0.5 h-5 w-px shrink-0 bg-stone-200 dark:bg-white/10" aria-hidden="true" />
                </>
              )}

              <button
                type="button"
                disabled={disabled}
                aria-label="粗體"
                aria-pressed={!disabled && editor.isActive("bold")}
                onClick={() => runCmd(() => editor?.chain().toggleBold().run())}
                className={cn(btnBase, !disabled && editor.isActive("bold") && btnActive)}
              >
                <Bold className="h-[19px] w-[19px]" strokeWidth={2.4} />
              </button>
              <button
                type="button"
                disabled={disabled}
                aria-label="斜體"
                aria-pressed={!disabled && editor.isActive("italic")}
                onClick={() => runCmd(() => editor?.chain().toggleItalic().run())}
                className={cn(btnBase, !disabled && editor.isActive("italic") && btnActive)}
              >
                <Italic className="h-[19px] w-[19px]" />
              </button>
              <button
                type="button"
                disabled={disabled}
                aria-label="底線"
                aria-pressed={!disabled && editor.isActive("underline")}
                onClick={() => runCmd(() => editor?.chain().toggleUnderline().run())}
                className={cn(btnBase, !disabled && editor.isActive("underline") && btnActive)}
              >
                <Underline className="h-[19px] w-[19px]" />
              </button>

              <button
                type="button"
                disabled={disabled}
                data-opens-sheet="true"
                aria-label="文字顏色"
                onClick={() => onOpenFormat("textColor")}
                className={cn(btnBase, "flex-col gap-0.5")}
              >
                <span className="text-[16px] font-semibold leading-none">A</span>
                <span
                  className="h-[3px] w-4 rounded-full"
                  style={{ backgroundColor: textStyleAttrs.color || "currentColor" }}
                />
              </button>
              <button
                type="button"
                disabled={disabled}
                data-opens-sheet="true"
                aria-label="醒目提示顏色"
                onClick={() => onOpenFormat("highlightColor")}
                className={cn(btnBase, "flex-col gap-0.5")}
              >
                <Highlighter className="h-[17px] w-[17px]" />
                <span
                  className={cn("h-[3px] w-4 rounded-full", !highlightColor && "bg-stone-300 dark:bg-stone-600")}
                  style={highlightColor ? { backgroundColor: highlightColor } : undefined}
                />
              </button>

              <span className="mx-1 h-5 w-px shrink-0 bg-stone-200 dark:bg-white/10" aria-hidden="true" />

              <button
                type="button"
                disabled={disabled}
                aria-label="對齊方式"
                onClick={() => setShowAlignPicker(true)}
                className={cn(btnBase, "w-auto gap-0.5 px-2")}
              >
                <CurrentAlignIcon className="h-[19px] w-[19px]" />
                <ChevronDown className="h-3 w-3 opacity-70" />
              </button>
              <button
                type="button"
                disabled={disabled}
                aria-label="項目符號清單"
                aria-pressed={!disabled && editor.isActive("bulletList")}
                onClick={() => runCmd(() => editor?.chain().toggleBulletList().run())}
                className={cn(btnBase, !disabled && editor.isActive("bulletList") && btnActive)}
              >
                <List className="h-[19px] w-[19px]" />
              </button>

              <button
                type="button"
                disabled={disabled}
                aria-label="編號清單"
                aria-pressed={!disabled && editor.isActive("orderedList")}
                onClick={() => runCmd(() => editor?.chain().toggleOrderedList().run())}
                className={cn(btnBase, !disabled && editor.isActive("orderedList") && btnActive)}
              >
                <ListOrdered className="h-[19px] w-[19px]" />
              </button>
              <button
                type="button"
                disabled={disabled}
                aria-label="核取清單"
                aria-pressed={!disabled && editor.isActive("taskList")}
                onClick={() => runCmd(() => editor?.chain().toggleTaskList().run())}
                className={cn(btnBase, !disabled && editor.isActive("taskList") && btnActive)}
              >
                <CheckSquare className="h-[19px] w-[19px]" />
              </button>
              <button
                type="button"
                disabled={disabled}
                aria-label="減少縮排"
                onClick={() => runCmd(() => editor?.chain().changeIndent(-1).run())}
                className={btnBase}
              >
                <IndentDecrease className="h-[18px] w-[18px]" />
              </button>
              <button
                type="button"
                disabled={disabled}
                aria-label="增加縮排"
                onClick={() => runCmd(() => editor?.chain().changeIndent(1).run())}
                className={btnBase}
              >
                <IndentIncrease className="h-[18px] w-[18px]" />
              </button>
              <button
                type="button"
                disabled={disabled}
                aria-label="刪除線"
                aria-pressed={!disabled && editor.isActive("strike")}
                onClick={() => runCmd(() => editor?.chain().toggleStrike().run())}
                className={cn(btnBase, !disabled && editor.isActive("strike") && btnActive)}
              >
                <Strikethrough className="h-[18px] w-[18px]" />
              </button>
              <button
                type="button"
                disabled={disabled}
                aria-label="清除格式"
                onClick={() => runCmd(() => editor?.chain().clearFormatting().run())}
                className={btnBase}
              >
                <Eraser className="h-[18px] w-[18px]" />
              </button>
            </div>
          )}

          {!showAlignPicker && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 right-0 w-5 bg-gradient-to-l from-[#FAF8F5] to-transparent dark:from-[#0B1012]"
            />
          )}
        </div>

        {/* Pinned/Frozen A≡ Format Button at far right */}
        <div className="ml-0.5 flex shrink-0 items-center border-l border-stone-200/80 bg-[#FAF8F5] pl-1.5 dark:border-white/10 dark:bg-[#0B1012]">
          <button
            type="button"
            data-testid="mobile-format-trigger"
            data-opens-sheet="true"
            onClick={() => onOpenFormat("main")}
            aria-label="開啟格式面板"
            aria-pressed={isFormatOpen}
            className={cn(
              "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary transition-[transform,opacity] duration-150 ease-camp-enter motion-safe:active:scale-[0.96] active:opacity-85 motion-reduce:transition-none",
              isFormatOpen
                ? "bg-orange-600 text-white shadow-sm dark:bg-amber-400 dark:text-[#0B1012]"
                : "text-stone-800 hover:bg-stone-200/70 dark:text-stone-100 dark:hover:bg-white/10",
            )}
          >
            <FormatAIcon className="h-[22px] w-[22px]" />
          </button>
        </div>
      </div>
    </div>
  );
}
