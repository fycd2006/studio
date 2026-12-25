"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { Lock, Unlock } from "lucide-react";
import { M3_SPRING_FAST_SPATIAL, triggerHaptic } from "@/lib/m3-motion";
import { cn } from "@/lib/utils";

/* ── 1. PageHeader — 全站統一單行頁首（無 eyebrow、無 //、無外框） ── */

export interface PageHeaderProps {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  extra?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
  "data-testid"?: string;
}

export function PageHeader({
  title,
  subtitle,
  extra,
  actions,
  className,
  "data-testid": testId,
}: PageHeaderProps) {
  return (
    <div
      data-testid={testId}
      className={cn(
        "flex w-full items-center justify-between gap-2 sm:gap-3 min-h-[3.25rem]",
        className,
      )}
    >
      <div className="flex items-center gap-2.5 min-w-0">
        <h2 className="font-headline text-[20px] sm:text-[26px] font-bold tracking-[-0.025em] text-foreground whitespace-nowrap">
          {title}
        </h2>
        {subtitle && (
          <span className="hidden sm:inline text-[13px] text-muted-foreground tabular-nums truncate">
            {subtitle}
          </span>
        )}
        {extra}
      </div>
      {actions && (
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {actions}
        </div>
      )}
    </div>
  );
}

/* ── 2. TonalCard — 全站統一無外框無陰影純色容器 ── */

export interface TonalCardProps extends React.HTMLAttributes<HTMLElement> {
  tone?: "default" | "alert";
  as?: "section" | "div" | "article";
}

export function TonalCard({
  tone = "default",
  as = "section",
  className,
  children,
  ...props
}: TonalCardProps) {
  const Component = as;
  return (
    <Component
      className={cn(
        "rounded-[28px] transition-[background-color,box-shadow,transform] duration-200 motion-reduce:transition-none",
        tone === "alert"
          ? "bg-tonal-alert-soft text-tonal-on-alert-soft shadow-[inset_0_1px_0_rgba(255,255,255,0.55)] dark:shadow-[inset_0_1px_0_rgba(255,180,171,0.18)]"
          : "bg-white text-foreground ring-1 ring-foreground/[0.05] shadow-[0_1px_2px_rgba(37,30,25,0.05),0_10px_28px_-18px_rgba(37,30,25,0.14)] dark:bg-surface-container dark:ring-0 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_18px_40px_-24px_rgba(0,0,0,0.78)]",
        className,
      )}
      {...props}
    >
      {children}
    </Component>
  );
}

/* ── 3. TonalPillButton — 全站統一全圓角 tonal 膠囊按鈕 ── */

export interface TonalPillButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "tonal" | "soft" | "ok" | "ghost";
  size?: "sm" | "md" | "lg" | "icon";
}

const PILL_VARIANT_CLASS: Record<NonNullable<TonalPillButtonProps["variant"]>, string> = {
  primary: "bg-tonal-primary text-tonal-on-primary hover:opacity-90",
  tonal: "bg-surface-container-high text-foreground hover:bg-surface-container-hover",
  soft: "bg-tonal-primary-soft text-tonal-on-primary-soft hover:opacity-90",
  ok: "bg-tonal-ok-soft text-tonal-on-ok-soft hover:opacity-90",
  ghost: "bg-transparent text-muted-foreground hover:bg-surface-container-high hover:text-foreground",
};

const PILL_SIZE_CLASS: Record<NonNullable<TonalPillButtonProps["size"]>, string> = {
  sm: "h-9 px-3 text-xs rounded-full active:rounded-[11px]",
  md: "h-10 px-4 text-sm rounded-full active:rounded-[13px]",
  lg: "h-[54px] px-6 text-[15px] rounded-full active:rounded-[18px]",
  icon: "h-9 w-9 p-0 rounded-full active:rounded-[11px]",
};

export const TonalPillButton = React.forwardRef<HTMLButtonElement, TonalPillButtonProps>(
  (
    {
      variant = "tonal",
      size = "md",
      type = "button",
      className,
      children,
      ...props
    },
    ref,
  ) => {
    return (
      <button
        ref={ref}
        type={type}
        className={cn(
          "inline-flex items-center justify-center gap-1.5 font-medium whitespace-nowrap cursor-pointer select-none",
          "transition-[background-color,color,opacity,transform,border-radius,box-shadow] duration-200 ease-[cubic-bezier(0.34,1.56,0.64,1)]",
          "active:scale-[0.95] motion-reduce:transition-none motion-reduce:active:scale-100 motion-reduce:active:rounded-full",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background",
          "disabled:opacity-40 disabled:cursor-not-allowed disabled:active:scale-100 disabled:active:rounded-full",
          PILL_VARIANT_CLASS[variant],
          PILL_SIZE_CLASS[size],
          className,
        )}
        {...props}
      >
        {children}
      </button>
    );
  },
);
TonalPillButton.displayName = "TonalPillButton";

/* ── 4. LockTogglePill — 全站統一鎖定／解鎖膠囊（無閃爍圓點） ── */

export interface LockTogglePillProps {
  isLocked: boolean;
  onToggle: () => void;
  testId?: string;
  className?: string;
}

export function LockTogglePill({
  isLocked,
  onToggle,
  testId = "admin-lock-toggle",
  className,
}: LockTogglePillProps) {
  return (
    <TonalPillButton
      data-testid={testId}
      variant={isLocked ? "tonal" : "soft"}
      size="sm"
      onClick={() => {
        triggerHaptic(10);
        onToggle();
      }}
      aria-label={isLocked ? "點擊解鎖編輯" : "點擊鎖定編輯"}
      title={isLocked ? "點擊解鎖編輯" : "點擊鎖定編輯"}
      className={cn(
        isLocked ? "rounded-full" : "rounded-[12px]",
        className,
      )}
    >
      <motion.span
        key={isLocked ? "locked" : "unlocked"}
        initial={{ scale: 0.65, rotate: isLocked ? 16 : -16, opacity: 0 }}
        animate={{ scale: 1, rotate: 0, opacity: 1 }}
        transition={M3_SPRING_FAST_SPATIAL}
        className="inline-flex shrink-0"
      >
        {isLocked ? (
          <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        ) : (
          <Unlock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        )}
      </motion.span>
      <span>{isLocked ? "已鎖定" : "已解鎖"}</span>
    </TonalPillButton>
  );
}

/* ── 5. BottomSheet — 全站統一手機下滑收合抽屜（支援拖曳跟隨與平滑動畫） ── */

export interface BottomSheetProps {
  open: boolean;
  onClose: () => void;
  ariaLabel: string;
  children: React.ReactNode;
  className?: string;
}

const DRAG_CLOSE_DISTANCE_PX = 72;
const DRAG_CLOSE_VELOCITY = 0.45;
const TAP_THRESHOLD_PX = 6;

export function BottomSheet({
  open,
  onClose,
  ariaLabel,
  children,
  className,
}: BottomSheetProps) {
  const [mounted, setMounted] = React.useState(false);
  const [isDragging, setIsDragging] = React.useState(false);
  const sheetRef = React.useRef<HTMLDivElement>(null);
  const scrimRef = React.useRef<HTMLDivElement>(null);
  const dragRef = React.useRef<{
    pointerId: number;
    startY: number;
    startTime: number;
    dy: number;
  } | null>(null);

  React.useEffect(() => {
    setMounted(true);
  }, []);

  React.useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, onClose]);

  React.useEffect(() => {
    if (sheetRef.current) sheetRef.current.style.transform = "";
    if (scrimRef.current) scrimRef.current.style.opacity = "";
    setIsDragging(false);
    dragRef.current = null;
  }, [open]);

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!open) return;
    dragRef.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startTime: performance.now(),
      dy: 0,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
    setIsDragging(true);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || event.pointerId !== drag.pointerId) return;
    const dy = Math.max(0, event.clientY - drag.startY);
    drag.dy = dy;
    if (sheetRef.current) {
      sheetRef.current.style.transform = `translateY(${dy}px)`;
    }
    if (scrimRef.current) {
      const ratio = Math.max(0, 1 - dy / 360);
      scrimRef.current.style.opacity = String(ratio);
    }
  };

  const finishDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || event.pointerId !== drag.pointerId) return;
    const dy = drag.dy;
    const dt = Math.max(1, performance.now() - drag.startTime);
    const velocity = dy / dt;
    dragRef.current = null;
    setIsDragging(false);

    if (sheetRef.current) sheetRef.current.style.transform = "";
    if (scrimRef.current) scrimRef.current.style.opacity = "";

    if (dy < TAP_THRESHOLD_PX || dy > DRAG_CLOSE_DISTANCE_PX || velocity > DRAG_CLOSE_VELOCITY) {
      onClose();
    }
  };

  if (!mounted) return null;

  return createPortal(
    <div className="md:hidden" aria-hidden={!open}>
      <div
        ref={scrimRef}
        onClick={onClose}
        className={cn(
          "fixed inset-0 z-[75] bg-black/45 backdrop-blur-[2px]",
          !isDragging && "transition-opacity duration-200 ease-out motion-reduce:transition-none",
          open ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none",
        )}
      />

      <div
        ref={sheetRef}
        role="dialog"
        aria-modal={open ? true : undefined}
        aria-label={ariaLabel}
        style={{ paddingBottom: "max(1.25rem, env(safe-area-inset-bottom))" }}
        className={cn(
          "fixed inset-x-0 bottom-0 z-[80] max-h-[92dvh] rounded-t-[30px] bg-white text-foreground ring-1 ring-foreground/[0.06] shadow-[0_-14px_38px_rgba(37,30,25,0.14)] dark:bg-surface-container dark:ring-0 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.11),0_-18px_44px_rgba(0,0,0,0.65)] flex flex-col overflow-hidden will-change-transform",
          !isDragging && "transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
          open ? "translate-y-0 pointer-events-auto" : "translate-y-full pointer-events-none",
          className,
        )}
      >
        <div
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishDrag}
          onPointerCancel={finishDrag}
          title="往下滑收合"
          className="pt-3 pb-2 px-5 shrink-0 flex flex-col items-center touch-none cursor-grab active:cursor-grabbing select-none"
        >
          <span className="h-1 w-10 rounded-full bg-foreground/25" />
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-5 pb-2">
          {children}
        </div>
      </div>
    </div>,
    document.body,
  );
}
