"use client";

import React, { useRef } from "react";
import { X } from "lucide-react";
import { useVisualViewport } from "@/hooks/use-visual-viewport";
import { useOverlayScrim } from "@/lib/theme-color";
import { cn } from "@/lib/utils";

export interface OutlineItem {
  id: string;
  label: string;
  done: boolean;
}

interface MobileOutlineSheetProps {
  open: boolean;
  items: OutlineItem[];
  activeSectionId: string;
  totalCharCount: number;
  propsCount: number;
  onSelectSection: (sectionId: string) => void;
  onClose: () => void;
}

export function MobileOutlineSheet({
  open,
  items,
  activeSectionId,
  totalCharCount,
  propsCount,
  onSelectSection,
  onClose,
}: MobileOutlineSheetProps) {
  const { keyboardOffset, height: viewportHeight } = useVisualViewport();
  const sheetRef = useRef<HTMLElement>(null);
  useOverlayScrim(open, 0.25, sheetRef);
  if (!open) return null;

  const doneCount = items.filter((item) => item.done).length;

  return (
    <>
      <button
        type="button"
        aria-label="關閉章節大綱"
        onClick={onClose}
        className="fixed inset-0 z-40 bg-black/25 md:hidden"
      />
      <section
        ref={sheetRef}
        data-mobile-sheet-open="true"
        data-testid="mobile-outline-sheet"
        aria-label="章節大綱"
        style={{
          bottom: `${keyboardOffset}px`,
          maxHeight: keyboardOffset > 10 && viewportHeight > 0 ? `${Math.round(viewportHeight * 0.68)}px` : undefined,
          paddingBottom: keyboardOffset > 10 ? "8px" : "max(1rem, env(safe-area-inset-bottom))",
        }}
        className="fixed inset-x-0 bottom-0 z-50 flex max-h-[65dvh] flex-col rounded-t-[28px] border-t border-stone-200/90 bg-surface-container text-foreground shadow-[0_-12px_40px_rgba(0,0,0,0.2)] motion-safe:animate-in motion-safe:slide-in-from-bottom motion-safe:fade-in-0 motion-safe:duration-200 motion-safe:ease-camp-enter motion-reduce:animate-none dark:border-white/15 dark:shadow-[0_-14px_44px_rgba(0,0,0,0.6)] md:hidden"
      >
        <div className="shrink-0 px-4 pb-2 pt-2.5">
          <div className="mx-auto mb-2.5 h-1 w-10 rounded-full bg-stone-400/50 dark:bg-white/25" />
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 pl-1">
              <h2 className="text-base font-semibold tracking-tight">章節大綱</h2>
              <span className="rounded-full bg-stone-200/80 px-2 py-0.5 text-xs font-medium tabular-nums text-muted-foreground dark:bg-white/10">
                {doneCount}/{items.length}
              </span>
            </div>
            <button
              type="button"
              aria-label="關閉章節大綱"
              onClick={onClose}
              className="inline-flex h-11 w-11 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary active:opacity-80 text-muted-foreground hover:bg-stone-200/70 hover:text-foreground dark:hover:bg-white/10"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 space-y-1.5 overflow-y-auto overscroll-contain px-4 pb-2 pt-1">
          {items.map((item) => {
            const active = activeSectionId === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectSection(item.id);
                  onClose();
                }}
                className={cn(
                  "flex min-h-[46px] w-full items-center gap-3 rounded-2xl border px-4 py-2 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary transition-[transform,opacity] duration-150 ease-camp-enter motion-safe:active:scale-[0.99] active:opacity-80 motion-reduce:transition-none",
                  active
                    ? "border-orange-500/40 bg-orange-500/10 font-semibold text-orange-700 dark:border-amber-400/40 dark:bg-amber-400/15 dark:text-amber-300"
                    : "border-stone-200/80 bg-card text-foreground dark:border-white/10 dark:bg-background",
                )}
              >
                <span
                  className={cn(
                    "h-2 w-2 shrink-0 rounded-full",
                    item.done ? "bg-orange-500" : "bg-stone-300 dark:bg-stone-600",
                  )}
                />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}

          <div className="mt-3 grid grid-cols-2 gap-2 pt-2">
            <div className="rounded-2xl border border-stone-200/70 bg-white/70 px-3.5 py-2.5 dark:border-white/10 dark:bg-white/[0.03]">
              <p className="text-xs text-muted-foreground">內文字數</p>
              <p className="text-base font-semibold text-foreground tabular-nums">
                {totalCharCount}
              </p>
            </div>
            <div className="rounded-2xl border border-stone-200/70 bg-white/70 px-3.5 py-2.5 dark:border-white/10 dark:bg-white/[0.03]">
              <p className="text-xs text-muted-foreground">道具項目</p>
              <p className="text-base font-semibold text-foreground tabular-nums">
                {propsCount}
              </p>
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
