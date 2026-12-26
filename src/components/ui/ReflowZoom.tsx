"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Minus, Plus, RotateCcw } from "lucide-react";

const MIN = 0.6;
const MAX = 1.8;
const STEP = 0.1;
/** 放大後內容至少要剩這麼寬（px），再窄名稱欄一行就放不到 5 個字。 */
const MIN_WIDTH = { mobile: 285, desktop: 700 };

const BUTTON =
  "inline-flex h-11 min-w-11 items-center justify-center rounded-full text-foreground transition-[background-color,opacity] duration-150 hover:bg-surface-container-high disabled:opacity-35 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary motion-reduce:transition-none";

const pair = ([a, b]: TouchList) => ({
  distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1,
  x: (a.clientX + b.clientX) / 2,
  y: (a.clientY + b.clientY) / 2,
});

/**
 * 兩指縮放、但內容會重新排版的容器：縮小看得到更多列，放大字變大而且不用左右滑。
 *
 * 給跟著整頁捲動、裡面有 sticky 列的清單用；PinchZoomContainer 自己會捲動，
 * 包起來 sticky 就失效了。裡面的 sticky `top` 要除以 `var(--reflow-zoom)`。
 */
export function ReflowZoom({ children, className, isEn = false }: { children: ReactNode; className?: string; isEn?: boolean }) {
  const outerRef = useRef<HTMLDivElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const scaleRef = useRef(1);
  const [scale, setScale] = useState(1);
  const [max, setMax] = useState(MAX);

  const maxScale = useCallback(() => {
    const width = outerRef.current?.clientWidth ?? 0;
    if (!width) return MAX;
    const min = window.innerWidth < 768 ? MIN_WIDTH.mobile : MIN_WIDTH.desktop;
    return Math.max(1, Math.min(MAX, Math.floor((width / min) * 100) / 100));
  }, []);

  /** 直接改樣式，手指移動時不用每一格都重畫整份清單。 */
  const apply = useCallback((next: number) => {
    const clamped = Math.max(MIN, Math.min(maxScale(), Math.round(next * 100) / 100));
    scaleRef.current = Math.abs(clamped - 1) < 0.03 ? 1 : clamped;
    const style = innerRef.current?.style;
    style?.setProperty("zoom", String(scaleRef.current));
    style?.setProperty("--reflow-zoom", String(scaleRef.current));
  }, [maxScale]);

  const commit = useCallback(() => {
    setScale(scaleRef.current);
    setMax(maxScale());
  }, [maxScale]);

  useEffect(() => {
    const outer = outerRef.current;
    if (!outer) return;
    let pinch: { distance: number; scale: number; anchor: Element | null; ratio: number } | null = null;
    let frame = 0;

    const onStart = (event: TouchEvent) => {
      if (event.touches.length !== 2) return;
      event.preventDefault();
      const { distance, x, y } = pair(event.touches);
      // 記住兩指中間那一列，縮放後把它留在手指下面
      const hit = document.elementFromPoint(x, y);
      const anchor = hit && innerRef.current?.contains(hit) ? hit : null;
      const rect = anchor?.getBoundingClientRect();
      pinch = { distance, scale: scaleRef.current, anchor, ratio: rect?.height ? (y - rect.top) / rect.height : 0 };
    };
    const onMove = (event: TouchEvent) => {
      if (!pinch || event.touches.length !== 2) return;
      event.preventDefault();
      const { distance, y } = pair(event.touches);
      const { anchor, ratio, scale: from, distance: start } = pinch;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        apply(from * (distance / start));
        const rect = anchor?.getBoundingClientRect();
        if (rect) window.scrollBy(0, rect.top + rect.height * ratio - y);
        setScale(scaleRef.current);
      });
    };
    const onEnd = (event: TouchEvent) => {
      if (!pinch || event.touches.length >= 2) return;
      pinch = null;
      commit();
    };
    // 轉向後可放大的上限會變
    const observer = new ResizeObserver(() => {
      if (scaleRef.current > maxScale()) apply(scaleRef.current);
      commit();
    });

    observer.observe(outer);
    outer.addEventListener("touchstart", onStart, { passive: false });
    outer.addEventListener("touchmove", onMove, { passive: false });
    outer.addEventListener("touchend", onEnd);
    outer.addEventListener("touchcancel", onEnd);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      outer.removeEventListener("touchstart", onStart);
      outer.removeEventListener("touchmove", onMove);
      outer.removeEventListener("touchend", onEnd);
      outer.removeEventListener("touchcancel", onEnd);
    };
  }, [apply, commit, maxScale]);

  const set = (next: number) => {
    apply(next);
    commit();
  };

  return (
    <div ref={outerRef} data-zoomable-container="true" className={className}>
      <div ref={innerRef} data-reflow-zoom="">{children}</div>
      {scale !== 1 && createPortal(
        <div
          role="group"
          data-testid="reflow-zoom-controls"
          aria-label={isEn ? "Zoom controls" : "縮放控制"}
          className="no-print fixed bottom-[max(5.5rem,calc(var(--mobile-dock-height,4rem)+max(0.875rem,env(safe-area-inset-bottom))+0.75rem))] right-4 z-40 flex items-center rounded-full bg-surface-container p-0.5 shadow-lg ring-1 ring-foreground/10"
        >
          <button type="button" className={BUTTON} disabled={scale <= MIN} onClick={() => set(scale - STEP)} aria-label={isEn ? "Zoom out" : "縮小"}>
            <Minus className="size-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            className={`${BUTTON} gap-1 px-2 text-xs font-semibold tabular-nums`}
            onClick={() => set(1)}
            aria-label={isEn ? "Reset zoom to 100%" : "還原為 100%"}
          >
            {Math.round(scale * 100)}%
            <RotateCcw className="size-3" aria-hidden="true" />
          </button>
          <button type="button" className={BUTTON} disabled={scale >= max} onClick={() => set(scale + STEP)} aria-label={isEn ? "Zoom in" : "放大"}>
            <Plus className="size-4" aria-hidden="true" />
          </button>
        </div>,
        document.body,
      )}
    </div>
  );
}
