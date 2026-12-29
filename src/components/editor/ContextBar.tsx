"use client";

import React, { useEffect, useRef, useState } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { panelClass } from "./Floating";

export interface BarItem {
  label: string;
  icon?: LucideIcon;
  /** 沒有圖示時顯示的內容，例如「50%」或色塊 */
  content?: React.ReactNode;
  run?: () => unknown;
  menu?: BarItem[];
  panel?: (close: () => void) => React.ReactNode;
  active?: boolean;
  disabled?: boolean;
  danger?: boolean;
  /** 前面加一條分隔線 */
  gap?: boolean;
}

const buttonClass =
  "flex h-9 min-w-9 shrink-0 items-center justify-center rounded-lg px-2 text-sm tabular-nums hover:bg-stone-200/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-orange-500 transition-[transform,opacity] duration-150 ease-camp-enter motion-safe:enabled:active:scale-[0.96] enabled:active:opacity-80 motion-reduce:transition-none disabled:opacity-35 dark:hover:bg-white/10 max-md:h-11 max-md:min-w-11";
const activeClass = "bg-orange-500/15 text-orange-700 dark:text-orange-300";
const dangerClass = "text-rose-700 dark:text-rose-400";

/** 靠近螢幕右邊的選單往左移，不要超出畫面。 */
function keepOnScreen(panel: HTMLDivElement | null) {
  if (!panel) return;
  const over = panel.getBoundingClientRect().right - (document.documentElement.clientWidth - 8);
  if (over > 0) panel.style.left = `${-over}px`;
}

/** 表格、圖片、手繪藍圖共用的圖示工具列。刪除一律放最後一個。 */
export function ContextBar({ label, items, className }: { label: string; items: BarItem[]; className?: string }) {
  const [open, setOpen] = useState<{ label: string; up: boolean } | null>(null);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (event: Event) => {
      if (event instanceof KeyboardEvent) {
        if (event.key !== "Escape" || event.isComposing || event.keyCode === 229) return;
        event.stopPropagation();
      } else if (event.target instanceof Node && root.current?.contains(event.target)) return;
      setOpen(null);
    };
    document.addEventListener("pointerdown", close, true);
    document.addEventListener("keydown", close, true);
    return () => {
      document.removeEventListener("pointerdown", close, true);
      document.removeEventListener("keydown", close, true);
    };
  }, [open]);

  const toggle = (item: BarItem, button: HTMLElement) => {
    if (open?.label === item.label) return setOpen(null);
    setOpen({ label: item.label, up: button.getBoundingClientRect().top > window.innerHeight * 0.6 });
  };

  return (
    <div
      ref={root}
      role="toolbar"
      aria-label={label}
      // 點工具列不搶走內文的焦點，選取範圍和手機鍵盤才會留著
      onMouseDown={(event) => event.preventDefault()}
      className={cn("flex items-center gap-0.5 whitespace-nowrap text-stone-700 dark:text-stone-200", className)}
    >
      {items.map((item) => {
        const { label: name, icon: Icon, content, run, menu, panel, active, disabled, danger, gap } = item;
        const expanded = open?.label === name;
        return (
          <React.Fragment key={name}>
            {gap && <span className="mx-0.5 h-5 w-px shrink-0 bg-stone-300/80 dark:bg-white/15" aria-hidden="true" />}
            <div className="relative flex">
              <button
                type="button"
                aria-label={name}
                title={name}
                disabled={disabled}
                aria-pressed={active}
                aria-expanded={menu || panel ? expanded : undefined}
                onClick={(event) => {
                  if (menu || panel) return toggle(item, event.currentTarget);
                  setOpen(null);
                  run?.();
                }}
                className={cn(buttonClass, (active || expanded) && activeClass, danger && dangerClass)}
              >
                {Icon ? <Icon className="size-[18px]" aria-hidden="true" /> : content}
              </button>
              {expanded && (
                <div
  ref={keepOnScreen}
  className={cn(
    "absolute left-0 z-10 min-w-36 p-1 motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-150 motion-safe:ease-camp-enter motion-reduce:animate-none",
    panelClass,
    open.up ? "bottom-full mb-2" : "top-full mt-2",
  )}
>
                  {panel?.(() => setOpen(null))}
                  {menu?.map((entry) => (
                    <button
                      key={entry.label}
                      type="button"
                      aria-label={entry.label}
                      aria-pressed={entry.active}
                      disabled={entry.disabled}
                      onClick={() => { setOpen(null); entry.run?.(); }}
                      className={cn(
                        "flex min-h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-sm hover:bg-stone-100 focus-visible:bg-stone-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary enabled:active:opacity-80 disabled:opacity-40 dark:hover:bg-white/10 dark:focus-visible:bg-white/10 max-md:min-h-11",
                        entry.gap && "mt-1 border-t border-stone-200/80 dark:border-white/10",
                        entry.active && activeClass, entry.danger && dangerClass,
                      )}
                    >
                      {entry.icon && <entry.icon className="size-4 shrink-0" aria-hidden="true" />}
                      {entry.content ?? entry.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </React.Fragment>
        );
      })}
    </div>
  );
}
