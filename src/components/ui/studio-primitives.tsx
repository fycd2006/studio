"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { m, useReducedMotion } from "framer-motion";
import { Lock, Unlock, X } from "lucide-react";
import { M3_SPRING_FAST_SPATIAL, triggerHaptic } from "@/lib/m3-motion";
import { useIsMobile } from "@/hooks/use-mobile";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { useTranslation } from "@/lib/i18n-context";
import { useOverlayScrim } from "@/lib/theme-color";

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
        "rounded-[28px] transition-transform duration-200 ease-camp-enter motion-reduce:transition-none",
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
  primary: "bg-tonal-primary text-tonal-on-primary enabled:hover:opacity-90",
  tonal: "bg-surface-container-high text-foreground enabled:hover:bg-surface-container-hover",
  soft: "bg-tonal-primary-soft text-tonal-on-primary-soft enabled:hover:opacity-90",
  ok: "bg-tonal-ok-soft text-tonal-on-ok-soft enabled:hover:opacity-90",
  ghost: "bg-transparent text-muted-foreground enabled:hover:bg-surface-container-high enabled:hover:text-foreground",
};

const PILL_SIZE_CLASS: Record<NonNullable<TonalPillButtonProps["size"]>, string> = {
  sm: "relative h-9 px-3 text-xs rounded-full after:absolute after:-inset-y-1 after:inset-x-0 after:content-[''] md:after:hidden",
  md: "relative h-10 px-4 text-sm rounded-full after:absolute after:-inset-y-0.5 after:inset-x-0 after:content-[''] md:after:hidden",
  lg: "h-[54px] px-6 text-[15px] rounded-full",
  icon: "relative h-9 w-9 p-0 rounded-full after:absolute after:-inset-1 after:content-[''] md:after:hidden",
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
          "transition-[transform,opacity] duration-150 ease-camp-enter motion-reduce:transition-none",
          "motion-safe:enabled:active:scale-[0.97] enabled:active:opacity-85",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background",
          "disabled:opacity-40 dark:disabled:opacity-60 disabled:cursor-not-allowed",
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

/* ── 4. LockTogglePill — 全站統一雙態安全鎖膠囊（已鎖定＝冷靜石底 / 已解鎖＝品牌營火橘） ── */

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
  const prefersReducedMotion = useReducedMotion();
  const { language } = useTranslation();
  const isEn = language === "en";
  const label = isLocked ? (isEn ? "Locked" : "已鎖定") : (isEn ? "Unlocked" : "已解鎖");
  const ariaTitle = isLocked
    ? (isEn ? "Tap to unlock editing" : "點擊解鎖編輯")
    : (isEn ? "Tap to lock editing" : "點擊鎖定編輯");

  return (
    <TonalPillButton
      data-testid={testId}
      variant={isLocked ? "tonal" : "primary"}
      size="sm"
      onClick={() => {
        triggerHaptic(10);
        onToggle();
      }}
      aria-pressed={!isLocked}
      aria-label={ariaTitle}
      title={ariaTitle}
      className={cn(
        "h-9 px-3 md:px-3.5 text-xs font-semibold gap-1.5",
        isLocked
          ? "rounded-full bg-white/90 text-foreground ring-1 ring-foreground/[0.08] shadow-[0_2px_8px_-2px_rgba(37,30,25,0.10)] backdrop-blur-md hover:bg-white dark:bg-surface-container/90 dark:ring-white/[0.08] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_4px_12px_-4px_rgba(0,0,0,0.45)] dark:hover:bg-surface-container-high"
          : "rounded-full bg-tonal-primary text-tonal-on-primary shadow-[0_6px_18px_-5px_hsl(var(--tonal-primary)/0.55)] ring-1 ring-tonal-primary/30 hover:opacity-95",
        className,
      )}
    >
      <m.span
        key={isLocked ? "locked" : "unlocked"}
        initial={
          prefersReducedMotion
            ? false
            : { scale: 0.6, rotate: isLocked ? 22 : -22, opacity: 0 }
        }
        animate={{ scale: 1, rotate: 0, opacity: 1 }}
        transition={prefersReducedMotion ? { duration: 0 } : M3_SPRING_FAST_SPATIAL}
        className="inline-flex shrink-0"
      >
        {isLocked ? (
          <Lock className="h-3.5 w-3.5 shrink-0" strokeWidth={2.1} aria-hidden="true" />
        ) : (
          <Unlock className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} aria-hidden="true" />
        )}
      </m.span>
      <span>{label}</span>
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
  /** 僅在需要於螢幕鍵盤上方維持輸入框與底部操作列可見時開啟 */
  avoidKeyboard?: boolean;
}

const DRAG_CLOSE_DISTANCE_PX = 72;
const DRAG_CLOSE_VELOCITY = 0.45;
const TAP_THRESHOLD_PX = 6;
const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function BottomSheet({
  open,
  onClose,
  ariaLabel,
  children,
  className,
  avoidKeyboard = false,
}: BottomSheetProps) {
  const isMobile = useIsMobile();
  const [mounted, setMounted] = React.useState(false);
  const [isDragging, setIsDragging] = React.useState(false);
  const [keyboardLayout, setKeyboardLayout] = React.useState<{
    bottom: number;
    maxHeight: number;
  } | null>(null);

  const sheetRef = React.useRef<HTMLDivElement>(null);
  // 抽屜開啟瞬間先記下觸發按鈕，避免子元件在 useLayoutEffect 搶先聚焦後蓋掉原本的 opener
  const isOpenRef = React.useRef(false);
  const openerRef = React.useRef<HTMLElement | null>(null);
  if (open && !isOpenRef.current) {
    openerRef.current =
      typeof document !== "undefined" && document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
  }
  isOpenRef.current = open;
  // 抽屜要等 mounted 才在畫面上，早一步讀不到它的底色
  useOverlayScrim(open && isMobile && mounted, 0.45, sheetRef);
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
    if (!open || !mounted || !isMobile) return;

    const sheet = sheetRef.current;
    if (!sheet || sheet.getClientRects().length === 0) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.key !== "Escape" ||
        event.defaultPrevented ||
        event.isComposing
      ) return;

      const active = document.activeElement;
      const layer = active?.closest(
        '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]',
      );

      if (layer && layer !== sheet) return;
      if (active && active !== document.body && !sheet.contains(active)) return;

      event.preventDefault();
      onClose();
    };

    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, mounted, isMobile, onClose]);

  // 開著時焦點留在抽屜裡，關掉後還給原本的按鈕。電腦版的抽屜是藏起來的
  // （外層 md:hidden，但 open 可能仍是 true），那時不能搶焦點。
  React.useEffect(() => {
    const sheet = sheetRef.current;
    if (!open || !mounted || !isMobile || !sheet || sheet.getClientRects().length === 0) return;
    const activeAtOpen = document.activeElement;
    const previous =
      openerRef.current && !sheet.contains(openerRef.current)
        ? openerRef.current
        : activeAtOpen instanceof HTMLElement && !sheet.contains(activeAtOpen)
          ? activeAtOpen
          : null;
    // 聚焦在抽屜本身而不是第一顆按鈕：按 Enter 才不會誤觸；若子元件已主動聚焦則保留
    if (!sheet.contains(activeAtOpen)) sheet.focus({ preventScroll: true });

    const handleTab = (event: KeyboardEvent) => {
      if (event.key !== "Tab" || event.defaultPrevented || sheet.getClientRects().length === 0) return;
      const active = document.activeElement;
      // 從抽屜裡再開的選單、對話框有自己的焦點管理
      if (
        active &&
        active !== document.body &&
        !sheet.contains(active) &&
        active.closest('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]')
      ) return;

      const items = Array.from(sheet.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR))
        .filter((element) =>
          element.tabIndex >= 0 &&
          !element.matches(":disabled") &&
          !element.closest('[inert], [hidden], [aria-hidden="true"]') &&
          element.getClientRects().length > 0 &&
          window.getComputedStyle(element).visibility !== "hidden",
        );
      const first = items[0];
      const last = items[items.length - 1];
      if (!first || !last) {
        event.preventDefault();
        sheet.focus({ preventScroll: true });
      } else if (!sheet.contains(active)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      } else if (event.shiftKey && (active === first || active === sheet)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && active === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", handleTab);
    return () => {
      document.removeEventListener("keydown", handleTab);
      if (isOpenRef.current && sheet.isConnected) return;
      const active = document.activeElement;
      const focusMoved = active && active !== document.body && !sheet.contains(active);
      openerRef.current = null;
      if (!focusMoved && previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, [open, mounted, isMobile]);

  React.useEffect(() => {
    if (sheetRef.current) sheetRef.current.style.transform = "";
    if (scrimRef.current) scrimRef.current.style.opacity = "";
    setIsDragging(false);
    dragRef.current = null;
  }, [open]);

  React.useEffect(() => {
    if (!open || !isMobile || !avoidKeyboard) {
      setKeyboardLayout(null);
      return;
    }
    const vv = window.visualViewport;
    if (!vv) return;

    const update = () => {
      if (dragRef.current) return;
      const bottom = Math.max(0, Math.round(window.innerHeight - (vv.height + vv.offsetTop)));
      const maxHeight = Math.max(200, Math.round(vv.height * 0.92));
      setKeyboardLayout((prev) =>
        prev && prev.bottom === bottom && prev.maxHeight === maxHeight
          ? prev
          : { bottom, maxHeight },
      );
    };

    update();
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    return () => {
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
    };
  }, [open, isMobile, avoidKeyboard]);

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (
      !open ||
      !event.isPrimary ||
      event.button !== 0 ||
      dragRef.current
    ) return;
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

  const cancelDrag = (event: React.PointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId !== event.pointerId) return;

    dragRef.current = null;
    setIsDragging(false);

    if (sheetRef.current) sheetRef.current.style.transform = "";
    if (scrimRef.current) scrimRef.current.style.opacity = "";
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
    <div className="no-print md:hidden" aria-hidden={!open} inert={!open}>
      <div
        ref={scrimRef}
        onClick={onClose}
        className={cn(
          "fixed inset-0 z-[75] bg-black/45 backdrop-blur-[2px]",
          !isDragging && "transition-opacity duration-200 ease-camp-enter motion-reduce:transition-none",
          open ? "opacity-100 pointer-events-auto" : "opacity-0 pointer-events-none",
        )}
      />

      <div
        ref={sheetRef}
        role={open ? "dialog" : undefined}
        aria-modal={open ? true : undefined}
        aria-label={ariaLabel}
        tabIndex={-1}
        style={{
          paddingBottom:
            keyboardLayout && keyboardLayout.bottom > 0
              ? "0.75rem"
              : "max(1.25rem, env(safe-area-inset-bottom))",
          ...(keyboardLayout
            ? {
                bottom: `${keyboardLayout.bottom}px`,
                maxHeight: `${keyboardLayout.maxHeight}px`,
              }
            : {}),
        }}
        className={cn(
          "fixed inset-x-0 bottom-0 z-[80] max-h-[92dvh] rounded-t-[30px] bg-white text-foreground ring-1 ring-foreground/[0.06] dark:bg-surface-container dark:ring-0 flex flex-col overflow-hidden focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary",
          !isDragging &&
            "transition-[transform,opacity] duration-200 ease-camp-enter motion-reduce:transition-none",
          open
            ? "translate-y-0 opacity-100 visible pointer-events-auto shadow-[0_-14px_38px_rgba(37,30,25,0.14)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.11),0_-18px_44px_rgba(0,0,0,0.65)]"
            : "translate-y-full opacity-0 pointer-events-none shadow-none",
          className,
        )}
      >
        <div
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishDrag}
          onPointerCancel={cancelDrag}
          onLostPointerCapture={cancelDrag}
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

/* ── 6. ResponsiveSheetDialog — 手機用 BottomSheet、桌機用置中 Dialog ── */

export interface ResponsiveSheetDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: React.ReactNode;
  description?: string;
  maxWidthClass?: string;
  className?: string;
  avoidKeyboard?: boolean;
  onOpenAutoFocus?: (event: Event) => void;
  children: React.ReactNode;
}

export function ResponsiveSheetDialog({
  open,
  onOpenChange,
  title,
  description = "",
  maxWidthClass = "max-w-sm",
  className,
  avoidKeyboard = false,
  onOpenAutoFocus,
  children,
}: ResponsiveSheetDialogProps) {
  const isMobile = useIsMobile();

  if (isMobile) {
    return (
      <BottomSheet
        open={open}
        onClose={() => onOpenChange(false)}
        ariaLabel={typeof title === "string" ? title : "操作面板"}
        className={className}
        avoidKeyboard={avoidKeyboard}
      >
        <div className="space-y-3.5 pb-2">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-base font-semibold tracking-tight text-foreground tabular-nums truncate">
              {title}
            </h2>
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              aria-label="關閉"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-surface-container-high text-fg-secondary hover:text-foreground transition-[transform,opacity] duration-150 ease-camp-enter motion-safe:active:scale-[0.96] active:opacity-80 motion-reduce:transition-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
          {children}
        </div>
      </BottomSheet>
    );
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        onOpenAutoFocus={onOpenAutoFocus}
        className={cn(
          maxWidthClass,
          "rounded-[28px] border-none bg-white dark:bg-surface-container ring-1 ring-foreground/[0.06] dark:ring-0 shadow-2xl dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.10),0_24px_60px_rgba(0,0,0,0.65)] p-6",
          className,
        )}
      >
        <DialogHeader className="text-left space-y-1">
          <DialogTitle className="text-base font-semibold tabular-nums">
            {title}
          </DialogTitle>
          <DialogDescription className="sr-only">
            {description || (typeof title === "string" ? title : "操作視窗")}
          </DialogDescription>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}
