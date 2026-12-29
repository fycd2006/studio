"use client";

import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Editor } from "@tiptap/react";
import {
  AlertCircle,
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Bold,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  Eraser,
  IndentDecrease,
  IndentIncrease,
  Italic,
  List,
  ListOrdered,
  Minus,
  Plus,
  Quote,
  Strikethrough,
  Underline,
  X,
} from "lucide-react";
import { useVisualViewport } from "@/hooks/use-visual-viewport";
import { useOverlayScrim } from "@/lib/theme-color";
import { cn } from "@/lib/utils";
import { currentFontSize } from "../docs-behavior";
import {
  FONT_FAMILIES,
  HEADING_OPTIONS,
  HIGHLIGHT_COLORS,
  TEXT_COLORS,
  normalizeFontLabel,
} from "./mobile-editor-constants";

export type FormatSheetSubView = "main" | "style" | "font" | "textColor" | "highlightColor";

interface MobileFormatSheetProps {
  editor: Editor | null;
  open: boolean;
  initialView?: FormatSheetSubView;
  onClose: () => void;
}

const pillSurface =
  "flex h-11 items-center justify-between rounded-full border border-stone-200/80 bg-card px-4 text-sm font-medium text-foreground shadow-2xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary transition-[transform,opacity] duration-150 ease-camp-enter motion-safe:enabled:active:scale-[0.99] enabled:active:opacity-80 motion-reduce:transition-none dark:border-white/10 dark:bg-background";
const circleStepperBtn =
  "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-stone-200/80 bg-card text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary transition-[transform,opacity] duration-150 ease-camp-enter motion-safe:enabled:active:scale-[0.96] enabled:active:opacity-80 motion-reduce:transition-none disabled:opacity-35 dark:border-white/10 dark:bg-background";
const activePillFill = "bg-orange-600 text-white dark:bg-amber-400 dark:text-[#0B1012]";

export function MobileFormatSheet({
  editor,
  open,
  initialView = "main",
  onClose,
}: MobileFormatSheetProps) {
  const [view, setView] = useState<FormatSheetSubView>(initialView);
  const [, setTick] = useState(0);
  const dragStartYRef = useRef<number | null>(null);
  const { keyboardOffset, height: viewportHeight } = useVisualViewport();
  const sheetRef = useRef<HTMLElement>(null);
  useOverlayScrim(open, 0, sheetRef);

  useLayoutEffect(() => {
    if (open) setView(initialView);
  }, [open, initialView]);

  useEffect(() => {
    if (!editor || !open) return;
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
    return () => {
      editor.off("selectionUpdate", refresh);
      editor.off("transaction", onTransaction);
    };
  }, [editor, open]);

  if (!open) return null;

  const disabled = !editor || !editor.isEditable || editor.isDestroyed;
  const textStyleAttrs = (!disabled ? editor.getAttributes("textStyle") : {}) as {
    fontFamily?: string;
    color?: string;
    backgroundColor?: string;
  };
  const highlightAttrs = (!disabled ? editor.getAttributes("highlight") : {}) as {
    color?: string;
  };

  const currentHeadingLevel: 0 | 1 | 2 | 3 = !disabled
    ? editor.isActive("heading", { level: 1 })
      ? 1
      : editor.isActive("heading", { level: 2 })
        ? 2
        : editor.isActive("heading", { level: 3 })
          ? 3
          : 0
    : 0;
  const currentStyleLabel =
    HEADING_OPTIONS.find((item) => item.level === currentHeadingLevel)?.label ?? "一般文字";
  const currentFontLabel = normalizeFontLabel(textStyleAttrs.fontFamily);
  const currentSize = !disabled ? currentFontSize(editor) : 16;
  const currentTextColor = textStyleAttrs.color;
  const currentHighlight = highlightAttrs.color || textStyleAttrs.backgroundColor;

  const runCmd = (fn: () => void) => {
    if (disabled) return;
    fn();
  };

  const changeSize = (nextSize: number) => {
    if (nextSize < 8 || nextSize > 120) return;
    runCmd(() => editor?.commands.setFontSize(`${nextSize}px`));
  };

  const handleDragStart = (e: React.TouchEvent) => {
    dragStartYRef.current = e.touches[0]?.clientY ?? null;
  };

  const handleDragEnd = (e: React.TouchEvent) => {
    const startY = dragStartYRef.current;
    dragStartYRef.current = null;
    if (startY === null) return;
    const endY = e.changedTouches[0]?.clientY ?? startY;
    if (endY - startY > 56) onClose();
  };

  const sheetTitle =
    view === "style"
      ? "文字樣式"
      : view === "font"
        ? "字型"
        : view === "textColor"
          ? "文字顏色"
          : view === "highlightColor"
            ? "醒目提示"
            : "格式";

  return (
    <section
      ref={sheetRef}
      data-editor-format-control=""
      data-mobile-sheet-open="true"
      data-testid="mobile-format-sheet"
      aria-label="格式面板"
      onPointerDown={(e) => {
        if (!(e.target instanceof Element && e.target.closest("input"))) {
          e.preventDefault();
        }
      }}
      style={{
        bottom: `${keyboardOffset}px`,
        maxHeight: keyboardOffset > 10 && viewportHeight > 0 ? `${Math.round(viewportHeight * 0.68)}px` : undefined,
        paddingBottom: keyboardOffset > 10 ? "8px" : "max(1rem, env(safe-area-inset-bottom))",
      }}
      className="fixed inset-x-0 bottom-0 z-50 flex max-h-[64dvh] flex-col rounded-t-[28px] border-t border-stone-200/90 bg-surface-container text-foreground shadow-[0_-12px_40px_rgba(0,0,0,0.18)] motion-safe:animate-in motion-safe:slide-in-from-bottom motion-safe:fade-in-0 motion-safe:duration-200 motion-safe:ease-camp-enter motion-reduce:animate-none dark:border-white/15 dark:shadow-[0_-14px_44px_rgba(0,0,0,0.6)] md:hidden"
    >
      <div
        onTouchStart={handleDragStart}
        onTouchEnd={handleDragEnd}
        className="shrink-0 px-4 pb-2 pt-2.5"
      >
        <div className="mx-auto mb-2.5 h-1 w-10 rounded-full bg-stone-400/50 dark:bg-white/25" />
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            {view !== "main" && (
              <button
                type="button"
                aria-label="返回格式主頁"
                onClick={() => setView("main")}
                className="inline-flex h-11 w-11 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary active:opacity-80 text-foreground hover:bg-stone-200/70 dark:hover:bg-white/10"
              >
                <ChevronLeft className="h-5 w-5" />
              </button>
            )}
            <h2 className="pl-1 text-base font-semibold tracking-tight">{sheetTitle}</h2>
          </div>
          <button
            type="button"
            data-testid="mobile-format-sheet-close"
            aria-label="關閉格式面板"
            onClick={onClose}
            className="inline-flex h-11 w-11 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary active:opacity-80 text-muted-foreground hover:bg-stone-200/70 hover:text-foreground dark:hover:bg-white/10"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
      </div>

      <div
  key={view}
  className="min-h-0 flex-1 space-y-3.5 overflow-y-auto overscroll-contain px-4 pb-2 pt-1 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-150 motion-reduce:animate-none"
>
        {disabled && (
          <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-300">
            請先點選要編輯的文字段落，即可即時套用格式。
          </div>
        )}

        {view === "main" && (
          <>
            <button
              type="button"
              disabled={disabled}
              onClick={() => setView("style")}
              className={cn(pillSurface, "w-full disabled:opacity-45")}
            >
              <span>{currentStyleLabel}</span>
              <ChevronDown className="h-4 w-4 text-muted-foreground" />
            </button>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                disabled={disabled}
                onClick={() => setView("font")}
                className={cn(pillSurface, "min-w-0 flex-1 disabled:opacity-45")}
              >
                <span className="truncate">{currentFontLabel}</span>
                <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
              </button>

              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  disabled={disabled || currentSize <= 8}
                  aria-label="縮小字級"
                  onClick={() => changeSize(currentSize - 1)}
                  className={circleStepperBtn}
                >
                  <Minus className="h-4 w-4" />
                </button>
                <span className="min-w-8 text-center text-sm font-semibold tabular-nums">
                  {currentSize}
                </span>
                <button
                  type="button"
                  disabled={disabled || currentSize >= 120}
                  aria-label="放大字級"
                  onClick={() => changeSize(currentSize + 1)}
                  className={circleStepperBtn}
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-5 gap-1.5">
              {(
                [
                  {
                    label: "粗體",
                    icon: Bold,
                    active: !disabled && editor.isActive("bold"),
                    onClick: () => runCmd(() => editor?.commands.toggleBold()),
                  },
                  {
                    label: "斜體",
                    icon: Italic,
                    active: !disabled && editor.isActive("italic"),
                    onClick: () => runCmd(() => editor?.commands.toggleItalic()),
                  },
                  {
                    label: "底線",
                    icon: Underline,
                    active: !disabled && editor.isActive("underline"),
                    onClick: () => runCmd(() => editor?.commands.toggleUnderline()),
                  },
                  {
                    label: "刪除線",
                    icon: Strikethrough,
                    active: !disabled && editor.isActive("strike"),
                    onClick: () => runCmd(() => editor?.commands.toggleStrike()),
                  },
                  {
                    label: "清除格式",
                    icon: Eraser,
                    active: false,
                    onClick: () => runCmd(() => editor?.commands.clearFormatting()),
                  },
                ] as const
              ).map(({ label, icon: Icon, active, onClick }) => (
                <button
                  key={label}
                  type="button"
                  disabled={disabled}
                  aria-label={label}
                  aria-pressed={active}
                  onClick={onClick}
                  className={cn(
                    "inline-flex h-11 items-center justify-center rounded-xl transition-[transform,opacity] duration-150 ease-camp-enter motion-safe:active:scale-95 motion-reduce:transition-none disabled:opacity-40 dark:disabled:opacity-60",
                    active
                      ? activePillFill
                      : "text-foreground hover:bg-stone-200/70 dark:hover:bg-white/10",
                  )}
                >
                  <Icon className="h-5 w-5" />
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={disabled}
                onClick={() => setView("textColor")}
                className={cn(pillSurface, "disabled:opacity-45")}
              >
                <span>文字</span>
                <span
                  className="h-5 w-8 rounded-full border border-stone-300/80 dark:border-white/25"
                  style={{ backgroundColor: currentTextColor || "currentColor" }}
                  aria-hidden="true"
                />
              </button>
              <button
                type="button"
                disabled={disabled}
                onClick={() => setView("highlightColor")}
                className={cn(pillSurface, "disabled:opacity-45")}
              >
                <span>醒目提示</span>
                <span
                  className="relative h-5 w-8 overflow-hidden rounded-full border border-stone-300/80 dark:border-white/25"
                  style={currentHighlight ? { backgroundColor: currentHighlight } : undefined}
                  aria-hidden="true"
                >
                  {!currentHighlight && (
                    <span className="absolute left-1/2 top-1/2 h-[1.5px] w-10 -translate-x-1/2 -translate-y-1/2 -rotate-25 bg-rose-500" />
                  )}
                </span>
              </button>
            </div>

            {/* Alignment + Indentation row matching Google Docs M3 Expressive */}
            <div className="grid grid-cols-6 gap-1">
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
                    onClick={() => runCmd(() => editor?.commands.setTextAlign(align))}
                    className={cn(
                      "inline-flex h-11 items-center justify-center rounded-xl transition-[transform,opacity] duration-150 ease-camp-enter motion-safe:active:scale-95 motion-reduce:transition-none disabled:opacity-40 dark:disabled:opacity-60",
                      active
                        ? activePillFill
                        : "text-foreground hover:bg-stone-200/70 dark:hover:bg-white/10",
                    )}
                  >
                    <Icon className="h-5 w-5" />
                  </button>
                );
              })}
              <button
                type="button"
                disabled={disabled}
                aria-label="減少縮排"
                onClick={() => runCmd(() => editor?.commands.changeIndent(-1))}
                className="inline-flex h-11 items-center justify-center rounded-xl text-foreground hover:bg-stone-200/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary transition-[transform,opacity] duration-150 ease-camp-enter motion-safe:enabled:active:scale-[0.96] enabled:active:opacity-80 motion-reduce:transition-none disabled:opacity-35 dark:hover:bg-white/10"
              >
                <IndentDecrease className="h-5 w-5" />
              </button>
              <button
                type="button"
                disabled={disabled}
                aria-label="增加縮排"
                onClick={() => runCmd(() => editor?.commands.changeIndent(1))}
                className="inline-flex h-11 items-center justify-center rounded-xl text-foreground hover:bg-stone-200/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary transition-[transform,opacity] duration-150 ease-camp-enter motion-safe:enabled:active:scale-[0.96] enabled:active:opacity-80 motion-reduce:transition-none disabled:opacity-35 dark:hover:bg-white/10"
              >
                <IndentIncrease className="h-5 w-5" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  {
                    label: "核取清單",
                    icon: CheckSquare,
                    active: !disabled && editor.isActive("taskList"),
                    onClick: () => runCmd(() => editor?.commands.toggleTaskList()),
                  },
                  {
                    label: "項目符號",
                    icon: List,
                    active: !disabled && editor.isActive("bulletList"),
                    onClick: () => runCmd(() => editor?.commands.toggleBulletList()),
                  },
                  {
                    label: "編號清單",
                    icon: ListOrdered,
                    active: !disabled && editor.isActive("orderedList"),
                    onClick: () => runCmd(() => editor?.commands.toggleOrderedList()),
                  },
                ] as const
              ).map(({ label, icon: Icon, active, onClick }) => (
                <button
                  key={label}
                  type="button"
                  disabled={disabled}
                  aria-pressed={active}
                  onClick={onClick}
                  className={cn(
                    "inline-flex h-11 items-center justify-center gap-1.5 rounded-full border text-xs font-medium transition-[transform,opacity] duration-150 ease-camp-enter motion-safe:active:scale-95 motion-reduce:transition-none disabled:opacity-40 dark:disabled:opacity-60",
                    active
                      ? "border-transparent " + activePillFill
                      : "border-stone-200/80 bg-card text-foreground dark:border-white/10 dark:bg-background",
                  )}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span>{label}</span>
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={disabled}
                aria-pressed={!disabled && editor.isActive("callout")}
                onClick={() => runCmd(() => editor?.commands.toggleCallout({ tone: "tip" }))}
                className={cn(
                  "inline-flex h-11 items-center justify-center gap-2 rounded-full border text-xs font-medium transition-[transform,opacity] duration-150 ease-camp-enter motion-safe:active:scale-95 motion-reduce:transition-none disabled:opacity-40 dark:disabled:opacity-60",
                  !disabled && editor.isActive("callout")
                    ? "border-transparent " + activePillFill
                    : "border-stone-200/80 bg-card text-foreground dark:border-white/10 dark:bg-background",
                )}
              >
                <AlertCircle className="h-4 w-4" />
                <span>重點提醒框</span>
              </button>
              <button
                type="button"
                disabled={disabled}
                aria-pressed={!disabled && editor.isActive("blockquote")}
                onClick={() => runCmd(() => editor?.commands.toggleBlockquote())}
                className={cn(
                  "inline-flex h-11 items-center justify-center gap-2 rounded-full border text-xs font-medium transition-[transform,opacity] duration-150 ease-camp-enter motion-safe:active:scale-95 motion-reduce:transition-none disabled:opacity-40 dark:disabled:opacity-60",
                  !disabled && editor.isActive("blockquote")
                    ? "border-transparent " + activePillFill
                    : "border-stone-200/80 bg-card text-foreground dark:border-white/10 dark:bg-background",
                )}
              >
                <Quote className="h-4 w-4" />
                <span>引言區塊</span>
              </button>
            </div>
          </>
        )}

        {view === "style" && (
          <div className="space-y-1.5">
            {HEADING_OPTIONS.map((option) => {
              const active = currentHeadingLevel === option.level;
              return (
                <button
                  key={option.level}
                  type="button"
                  disabled={disabled}
                  onClick={() => {
                    runCmd(() => {
                      if (option.level === 0) editor?.commands.setParagraph();
                      else editor?.commands.setHeading({ level: option.level });
                    });
                    setView("main");
                  }}
                  className={cn(
                    "flex w-full items-center justify-between rounded-2xl border px-4 py-3 text-left transition-[transform,opacity] duration-150 ease-camp-enter motion-safe:active:scale-[0.99] motion-reduce:transition-none",
                    active
                      ? "border-orange-500/40 bg-orange-500/10 text-orange-700 dark:border-amber-400/40 dark:bg-amber-400/15 dark:text-amber-300"
                      : "border-stone-200/80 bg-card text-foreground dark:border-white/10 dark:bg-background",
                  )}
                >
                  <div>
                    <p
                      className={cn(
                        option.level === 1
                          ? "text-xl font-bold"
                          : option.level === 2
                            ? "text-lg font-semibold"
                            : option.level === 3
                              ? "text-base font-semibold"
                              : "text-sm font-medium",
                      )}
                    >
                      {option.label}
                    </p>
                    <p className="text-xs text-muted-foreground">{option.description}</p>
                  </div>
                  {active && <Check className="h-4 w-4 shrink-0" />}
                </button>
              );
            })}
          </div>
        )}

        {view === "font" && (
          <div className="space-y-1.5">
            <p className="px-1 text-xs text-muted-foreground">
              註：部分桌面字型在手機上以系統字體呈現，匯出 Word 時會套用指定字型。
            </p>
            {FONT_FAMILIES.map(([label, family]) => {
              const active = currentFontLabel === label;
              return (
                <button
                  key={label}
                  type="button"
                  disabled={disabled}
                  style={{ fontFamily: family || undefined }}
                  onClick={() => {
                    runCmd(() =>
                      family
                        ? editor?.commands.setFontFamily(family)
                        : editor?.commands.unsetFontFamily(),
                    );
                    setView("main");
                  }}
                  className={cn(
                    "flex h-12 w-full items-center justify-between rounded-2xl border px-4 text-sm transition-[transform,opacity] duration-150 ease-camp-enter motion-safe:active:scale-[0.99] motion-reduce:transition-none",
                    active
                      ? "border-orange-500/40 bg-orange-500/10 font-semibold text-orange-700 dark:border-amber-400/40 dark:bg-amber-400/15 dark:text-amber-300"
                      : "border-stone-200/80 bg-card text-foreground dark:border-white/10 dark:bg-background",
                  )}
                >
                  <span>{label}</span>
                  {active && <Check className="h-4 w-4 shrink-0" />}
                </button>
              );
            })}
          </div>
        )}

        {view === "textColor" && (
          <div className="space-y-4">
            <div className="grid grid-cols-4 gap-3 justify-items-center py-1">
              {TEXT_COLORS.map((color) => {
                const active = currentTextColor?.toLowerCase() === color.toLowerCase();
                return (
                  <button
                    key={color}
                    type="button"
                    disabled={disabled}
                    aria-label={`文字顏色 ${color}`}
                    onClick={() => runCmd(() => editor?.commands.setColor(color))}
                    style={{ backgroundColor: color }}
                    className={cn(
                      "flex h-11 w-11 items-center justify-center rounded-full border-2 shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background transition-[transform,opacity] duration-150 ease-camp-enter motion-safe:active:scale-[0.96] active:opacity-85 motion-reduce:transition-none",
                      active ? "border-orange-500 ring-2 ring-orange-500/35" : "border-white/80 dark:border-white/20",
                    )}
                  >
                    {active && <Check className="h-4 w-4 text-white drop-shadow" />}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              disabled={disabled}
              onClick={() => runCmd(() => editor?.commands.unsetColor())}
              className="flex h-11 w-full items-center justify-center rounded-full border border-stone-200/80 bg-card text-sm font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary transition-[transform,opacity] duration-150 ease-camp-enter motion-safe:active:scale-[0.99] active:opacity-80 motion-reduce:transition-none dark:border-white/10 dark:bg-background"
            >
              恢復預設字色
            </button>
          </div>
        )}

        {view === "highlightColor" && (
          <div className="space-y-4">
            <div className="grid grid-cols-4 gap-3 justify-items-center py-1">
              {HIGHLIGHT_COLORS.map((color) => {
                const active = currentHighlight?.toLowerCase() === color.toLowerCase();
                return (
                  <button
                    key={color}
                    type="button"
                    disabled={disabled}
                    aria-label={`醒目提示 ${color}`}
                    onClick={() =>
                      runCmd(() =>
                        editor?.chain().unsetBackgroundColor().setHighlight({ color }).run(),
                      )
                    }
                    style={{ backgroundColor: color }}
                    className={cn(
                      "flex h-11 w-11 items-center justify-center rounded-full border-2 shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background transition-[transform,opacity] duration-150 ease-camp-enter motion-safe:active:scale-[0.96] active:opacity-85 motion-reduce:transition-none",
                      active ? "border-orange-500 ring-2 ring-orange-500/35" : "border-black/10 dark:border-white/20",
                    )}
                  >
                    {active && <Check className="h-4 w-4 text-stone-900" />}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              disabled={disabled}
              onClick={() =>
                runCmd(() => editor?.chain().unsetHighlight().unsetBackgroundColor().run())
              }
              className="flex h-11 w-full items-center justify-center rounded-full border border-stone-200/80 bg-card text-sm font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary transition-[transform,opacity] duration-150 ease-camp-enter motion-safe:active:scale-[0.99] active:opacity-80 motion-reduce:transition-none dark:border-white/10 dark:bg-background"
            >
              清除醒目提示底色
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
