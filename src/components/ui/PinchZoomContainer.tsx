"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Minus, Plus, RotateCcw } from "lucide-react";
import { cn } from "@/lib/utils";

export interface PinchZoomContainerProps {
  children: React.ReactNode;
  scrollRef?: React.RefObject<HTMLDivElement | null>;
  onScroll?: () => void;
  onScaleChange?: (scale: number) => void;
  minScale?: number;
  maxScale?: number;
  className?: string;
  headerLeft?: React.ReactNode;
  /** 縮放按鈕那一列的樣式，例如電腦版放得下整張表時不用顯示 */
  controlsClassName?: string;
  isEn?: boolean;
}

const STEP = 0.15;

function clampScale(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(value * 100) / 100));
}

function touchPair(touches: TouchList) {
  const a = touches[0];
  const b = touches[1];
  return {
    distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) || 1,
    cx: (a.clientX + b.clientX) / 2,
    cy: (a.clientY + b.clientY) / 2,
  };
}

/**
 * Inner zoomable viewport (tables, matrices, dense boards) while the outer page
 * shell stays fixed. Supports 2-finger pinch-zoom + compact 1-handed zoom controls.
 */
export function PinchZoomContainer({
  children,
  scrollRef: externalScrollRef,
  onScroll,
  onScaleChange,
  minScale = 0.55,
  maxScale = 1.8,
  className,
  headerLeft,
  controlsClassName,
  isEn = false,
}: PinchZoomContainerProps) {
  const internalScrollRef = useRef<HTMLDivElement>(null);
  const scrollElRef = externalScrollRef ?? internalScrollRef;
  const contentRef = useRef<HTMLDivElement>(null);

  const [scale, setScale] = useState(1);
  const scaleRef = useRef(1);
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });

  const updateScale = useCallback(
    (next: number) => {
      const clamped = clampScale(next, minScale, maxScale);
      const snapped = Math.abs(clamped - 1) < 0.03 ? 1 : clamped;
      scaleRef.current = snapped;
      setScale(snapped);
      onScaleChange?.(snapped);
    },
    [minScale, maxScale, onScaleChange],
  );

  useEffect(() => {
    const el = contentRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const w = el.scrollWidth;
      const h = el.scrollHeight;
      if (w > 0 && h > 0) {
        setNaturalSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Re-notify parent scroll cue after scale changes
  useEffect(() => {
    if (!onScroll) return;
    const raf = window.requestAnimationFrame(() => onScroll());
    return () => window.cancelAnimationFrame(raf);
  }, [scale, naturalSize, onScroll]);

  useEffect(() => {
    const scroller = scrollElRef.current;
    if (!scroller) return;

    let pinch: {
      distance: number;
      startScale: number;
      contentX: number;
      contentY: number;
    } | null = null;

    const handleTouchStart = (event: TouchEvent) => {
      if (event.touches.length !== 2) {
        pinch = null;
        return;
      }
      event.preventDefault();
      const rect = scroller.getBoundingClientRect();
      const pair = touchPair(event.touches);
      const curScale = scaleRef.current;
      pinch = {
        distance: pair.distance,
        startScale: curScale,
        contentX: (scroller.scrollLeft + (pair.cx - rect.left)) / curScale,
        contentY: (scroller.scrollTop + (pair.cy - rect.top)) / curScale,
      };
    };

    const handleTouchMove = (event: TouchEvent) => {
      if (!pinch || event.touches.length !== 2) return;
      event.preventDefault();
      const rect = scroller.getBoundingClientRect();
      const pair = touchPair(event.touches);
      const ratio = pair.distance / pinch.distance;
      const nextScale = clampScale(pinch.startScale * ratio, minScale, maxScale);
      const snapped = Math.abs(nextScale - 1) < 0.025 ? 1 : nextScale;

      scaleRef.current = snapped;
      setScale(snapped);
      onScaleChange?.(snapped);

      // Anchor zoom around the midpoint between the two fingers
      const targetLeft = Math.max(0, pinch.contentX * snapped - (pair.cx - rect.left));
      const targetTop = Math.max(0, pinch.contentY * snapped - (pair.cy - rect.top));
      scroller.scrollLeft = targetLeft;
      scroller.scrollTop = targetTop;
    };

    const handleTouchEnd = (event: TouchEvent) => {
      if (event.touches.length < 2) {
        pinch = null;
      }
    };

    scroller.addEventListener("touchstart", handleTouchStart, { passive: false });
    scroller.addEventListener("touchmove", handleTouchMove, { passive: false });
    scroller.addEventListener("touchend", handleTouchEnd, { passive: true });
    scroller.addEventListener("touchcancel", handleTouchEnd, { passive: true });

    return () => {
      scroller.removeEventListener("touchstart", handleTouchStart);
      scroller.removeEventListener("touchmove", handleTouchMove);
      scroller.removeEventListener("touchend", handleTouchEnd);
      scroller.removeEventListener("touchcancel", handleTouchEnd);
    };
  }, [scrollElRef, minScale, maxScale, onScaleChange]);

  const isScaled = scale !== 1;
  const pct = Math.round(scale * 100);

  return (
    <div data-zoomable-container="true" className="relative">
      {/* Compact zoom bar + optional swipe cue */}
      <div className={cn("no-print print:hidden flex items-center justify-between gap-2 px-1 pb-1.5", controlsClassName)}>
        <div className="min-w-0 flex-1">{headerLeft}</div>
        <div
          className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-surface-container/90 p-0.5 ring-1 ring-foreground/[0.06] dark:bg-surface-container-high/90 dark:ring-white/[0.08]"
          aria-label={isEn ? "Table zoom controls" : "表格縮放控制"}
        >
          <button
            type="button"
            disabled={scale <= minScale}
            onClick={() => updateScale(scale - STEP)}
            aria-label={isEn ? "Zoom out table" : "縮小表格"}
            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-fg-secondary transition-transform duration-150 ease-camp-enter motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary hover:bg-surface-container-hover hover:text-foreground motion-safe:active:scale-95 disabled:opacity-35 disabled:cursor-not-allowed disabled:active:scale-100"
          >
            <Minus className="size-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={!isScaled}
            onClick={() => updateScale(1)}
            aria-label={isEn ? "Reset table zoom to 100%" : "重設表格縮放為 100%"}
            title={isEn ? "Reset zoom" : "點擊還原 100%"}
            className={cn(
              "inline-flex h-7 min-w-[3.25rem] items-center justify-center gap-1 rounded-full px-1.5 text-xs font-semibold tabular-nums transition-opacity duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary",
              isScaled
                ? "cursor-pointer bg-tonal-primary-soft text-tonal-on-primary-soft hover:opacity-90"
                : "cursor-default text-muted-foreground",
            )}
          >
            <span>{pct}%</span>
            {isScaled && <RotateCcw className="size-2.5" aria-hidden="true" />}
          </button>
          <button
            type="button"
            disabled={scale >= maxScale}
            onClick={() => updateScale(scale + STEP)}
            aria-label={isEn ? "Zoom in table" : "放大表格"}
            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-fg-secondary transition-transform duration-150 ease-camp-enter motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary hover:bg-surface-container-hover hover:text-foreground motion-safe:active:scale-95 disabled:opacity-35 disabled:cursor-not-allowed disabled:active:scale-100"
          >
            <Plus className="size-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Scrollable zoom viewport */}
      <div
        ref={scrollElRef}
        onScroll={onScroll}
        className={cn(
          "overflow-x-auto no-scrollbar overscroll-x-contain print:overflow-visible",
          scale > 1 && "overflow-y-auto max-h-[70dvh]",
          className,
        )}
      >
        <div
          data-pinch-zoom-sizer=""
          style={
            isScaled && naturalSize.w > 0 && naturalSize.h > 0
              ? {
                  width: `${Math.ceil(naturalSize.w * scale)}px`,
                  height: `${Math.ceil(naturalSize.h * scale)}px`,
                }
              : undefined
          }
        >
          <div
            ref={contentRef}
            data-pinch-zoom-content=""
            style={
              isScaled
                ? {
                    transform: `scale(${scale})`,
                    transformOrigin: "0 0",
                    width: naturalSize.w > 0 ? `${naturalSize.w}px` : undefined,
                  }
                : undefined
            }
          >
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}
