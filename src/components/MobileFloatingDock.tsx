"use client";

import { useEffect, useRef, useState, type ComponentType, type MouseEvent, type PointerEvent } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { AnimatePresence, m, useReducedMotion } from "framer-motion";
import { ChevronDown, ChevronUp } from "lucide-react";
import { cn } from "@/lib/utils";
import { useTimer } from "@/lib/timer-context";
import { useAuth } from "@/lib/auth-context";
import { useTranslation } from "@/lib/i18n-context";
import { useToast } from "@/hooks/use-toast";
import { getCorrectedNow } from "@/hooks/use-server-time";

export interface MobileDockNavItem {
  key: string;
  href: string;
  icon: ComponentType<{ className?: string; strokeWidth?: number }>;
  labelKey: "NAV_HOME" | "NAV_PLANS" | "NAV_TIMER" | "NAV_SCHEDULE" | "NAV_TABLES" | "NAV_PROPS";
  adminTab?: "timer" | "tables" | "props";
}

interface MobileFloatingDockProps {
  navItems: readonly MobileDockNavItem[];
  isItemActive: (item: Pick<MobileDockNavItem, "href" | "adminTab">) => boolean;
  onNavClick: (
    e: MouseEvent<HTMLAnchorElement>,
    href: string,
    targetAdminTab?: "timer" | "tables" | "props"
  ) => void;
  isPlanDetail: boolean;
  isNavbarVisible: boolean;
  audioUnlocked: boolean;
  onToggleAudio: () => void;
}

const RECENT_TIMEUP_WINDOW_MS = 30_000;
const LONG_PRESS_MS = 380;
const LONG_PRESS_MOVE_THRESHOLD_PX = 10;

function formatCountdown(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const m = String(Math.floor(s / 60)).padStart(2, "0");
  const r = String(s % 60).padStart(2, "0");
  return `${m}:${r}`;
}

export function MobileFloatingDock({
  navItems,
  isItemActive,
  onNavClick,
  isPlanDetail,
  isNavbarVisible: _isNavbarVisible,
  audioUnlocked,
  onToggleAudio,
}: MobileFloatingDockProps) {
  const timer = useTimer();
  const { role } = useAuth();
  const { t, language } = useTranslation();
  const { toast } = useToast();
  const pathname = usePathname();
  const router = useRouter();
  const prefersReducedMotion = useReducedMotion();

  const isAdmin = role === "admin";
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [nowMs, setNowMs] = useState<number>(() => getCorrectedNow());

  const dockRef = useRef<HTMLDivElement>(null);
  const longPressRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pressOriginRef = useRef<{ x: number; y: number } | null>(null);
  const suppressClickRef = useRef(false);

  // Only keep a short timeout when a round just finished so `00:00` expires cleanly after 30s.
  useEffect(() => {
    if (timer.phase !== "finished" || !timer.targetEndTime) return;
    const current = getCorrectedNow();
    setNowMs(current);
    const expiresIn = timer.targetEndTime + RECENT_TIMEUP_WINDOW_MS - current;
    if (expiresIn <= 0) return;
    const timeout = setTimeout(() => setNowMs(getCorrectedNow()), expiresIn + 50);
    return () => clearTimeout(timeout);
  }, [timer.phase, timer.targetEndTime]);

  // Close drawer on route change.
  useEffect(() => {
    setIsDrawerOpen(false);
  }, [pathname]);

  // Close drawer when tapping outside the floating dock or pressing Escape.
  useEffect(() => {
    if (!isDrawerOpen) return;
    const handleOutside = (event: globalThis.PointerEvent) => {
      if (dockRef.current && !dockRef.current.contains(event.target as Node)) {
        setIsDrawerOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsDrawerOpen(false);
      }
    };
    document.addEventListener("pointerdown", handleOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handleOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [isDrawerOpen]);

  // Clean up any pending long-press timer on unmount.
  useEffect(() => {
    return () => {
      if (longPressRef.current) clearTimeout(longPressRef.current);
    };
  }, []);

  // 計時中會多一條把手、展開後更高。把實際高度交給 CSS，浮動按鈕才不會被蓋住。
  useEffect(() => {
    const root = document.documentElement;
    if (isPlanDetail) {
      root.style.removeProperty("--mobile-dock-height");
      return;
    }
    const dock = dockRef.current;
    if (!dock) return;
    const observer = new ResizeObserver(() => {
      root.style.setProperty("--mobile-dock-height", `${dock.offsetHeight}px`);
    });
    observer.observe(dock);
    return () => {
      observer.disconnect();
      root.style.removeProperty("--mobile-dock-height");
    };
  }, [isPlanDetail]);

  const isTimerLive = timer.phase === "running" && timer.remaining > 0;
  const isRecentTimeup =
    timer.phase === "finished" &&
    typeof timer.targetEndTime === "number" &&
    nowMs >= timer.targetEndTime &&
    nowMs - timer.targetEndTime <= RECENT_TIMEUP_WINDOW_MS;
  const isTimerUrgent = isTimerLive && timer.remaining <= 30;
  const showCountdownInTab = isTimerLive || isRecentTimeup;
  const isAlertTone = isTimerUrgent || isRecentTimeup;

  const formattedRemaining = isRecentTimeup
    ? "00:00"
    : isTimerLive
      ? formatCountdown(timer.remaining)
      : formatCountdown(timer.remaining > 0 ? timer.remaining : timer.duration);

  const progressPct = isRecentTimeup
    ? 100
    : isTimerLive && timer.duration > 0
      ? Math.min(100, Math.max(0, Math.round((timer.remaining / timer.duration) * 100)))
      : 0;

  const drawerStatusLabel = isRecentTimeup
    ? language === "en"
      ? "Time is up"
      : "時間已到"
    : isTimerUrgent
      ? language === "en"
        ? "Final countdown"
        : "最後急迫倒數"
      : isTimerLive
        ? language === "en"
          ? "Countdown running"
          : "值星倒數進行中"
        : language === "en"
          ? "Timer on standby"
          : "計時器待機中";

  const timerTabLabel = isRecentTimeup
    ? language === "en"
      ? "Done"
      : "時間到"
    : isTimerUrgent
      ? language === "en"
        ? "Soon"
        : "快到了"
      : isTimerLive
        ? language === "en"
          ? "Left"
          : "剩餘"
        : t("NAV_TIMER");

  const clearLongPress = () => {
    if (longPressRef.current) {
      clearTimeout(longPressRef.current);
      longPressRef.current = null;
    }
    pressOriginRef.current = null;
  };

  const handleTimerPointerDown = (e: PointerEvent<HTMLAnchorElement>) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    suppressClickRef.current = false;
    pressOriginRef.current = { x: e.clientX, y: e.clientY };
    clearLongPress();
    longPressRef.current = setTimeout(() => {
      suppressClickRef.current = true;
      setIsDrawerOpen((prev) => !prev);
      pressOriginRef.current = null;
      longPressRef.current = null;
    }, LONG_PRESS_MS);
  };

  const handleTimerPointerMove = (e: PointerEvent<HTMLAnchorElement>) => {
    const origin = pressOriginRef.current;
    if (!origin) return;
    if (
      Math.abs(e.clientX - origin.x) > LONG_PRESS_MOVE_THRESHOLD_PX ||
      Math.abs(e.clientY - origin.y) > LONG_PRESS_MOVE_THRESHOLD_PX
    ) {
      clearLongPress();
    }
  };

  const handleTimerLinkClick = (
    e: MouseEvent<HTMLAnchorElement>,
    item: MobileDockNavItem
  ) => {
    if (suppressClickRef.current) {
      e.preventDefault();
      suppressClickRef.current = false;
      return;
    }
    setIsDrawerOpen(false);
    onNavClick(e, item.href, item.adminTab);
  };

  const handleToggleRunning = () => {
    if (!isAdmin) return;
    if (timer.isRunning) {
      timer.stop();
    } else {
      timer.start();
    }
  };

  const handleAddMinute = () => {
    if (!isAdmin) return;
    timer.addSeconds(60);
    toast({
      title: language === "en" ? "Added 1 minute" : "剩餘時間已 +1 分鐘",
    });
  };

  const handleOpenTimerPage = () => {
    setIsDrawerOpen(false);
    window.dispatchEvent(new CustomEvent("admin-tab-change", { detail: "timer" }));
    if (pathname === "/admin") {
      window.history.pushState(null, "", "/admin?tab=timer");
    } else {
      router.push("/admin?tab=timer");
    }
  };

  return (
    <AnimatePresence initial={false}>
      {!isPlanDetail && (
        <m.div
          key="mobile-dock-mist"
          aria-hidden="true"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={
            prefersReducedMotion
              ? { duration: 0 }
              : { duration: 0.18, ease: [0.22, 1, 0.36, 1] }
          }
          className="no-print edge-mist-bottom pointer-events-none fixed bottom-0 inset-x-0 z-40 h-[calc(6rem+env(safe-area-inset-bottom))] md:hidden"
        />
      )}

      {!isPlanDetail && (
        <m.div
          key="mobile-dock-island"
          ref={dockRef}
          initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 28, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 28, scale: 0.97 }}
          transition={
            prefersReducedMotion
              ? { duration: 0 }
              : { duration: 0.2, ease: [0.22, 1, 0.36, 1] }
          }
          className="fixed inset-x-4 z-50 md:hidden"
          style={{ bottom: "max(0.875rem, env(safe-area-inset-bottom))" }}
        >
        <div
          data-testid="mobile-dock"
          data-ember-perch="dock"
          className={cn(
            "rounded-[30px] overflow-hidden backdrop-blur-[28px] backdrop-saturate-[1.7] border-[0.5px]",
            "bg-[#FFFEFB]/[0.88] border-[#1F1915]/[0.08] shadow-[inset_0_1px_0_rgba(255,255,255,0.98),0_8px_24px_-8px_rgba(31,25,21,0.12)]",
            "dark:bg-[#12181C]/[0.82] dark:border-white/[0.12] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.15),0_10px_28px_-8px_rgba(0,0,0,0.48)]",
            isAlertTone && "border-red-500/35 dark:border-red-400/35"
          )}
        >
          {/* Seamless Upper Mini Timer Remote Drawer (Zero box-in-box) */}
          <AnimatePresence initial={false}>
            {isDrawerOpen && (
              <m.div
                key="mini-timer-drawer"
                data-testid="mobile-dock-drawer"
                initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 6 }}
                transition={
                  prefersReducedMotion
                    ? { duration: 0 }
                    : { duration: 0.18, ease: [0.22, 1, 0.36, 1] }
                }
                className="max-h-[calc(100dvh-7rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] overflow-y-auto overscroll-contain"
              >
                <div className="px-4 pt-2.5 pb-3.5">
                  <button
                    type="button"
                    aria-label={language === "en" ? "Collapse mini timer controls" : "收合迷你遙控"}
                    onClick={() => setIsDrawerOpen(false)}
                    className="mx-auto -mt-1 mb-1 flex min-h-11 min-w-16 cursor-pointer items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F97316]/60"
                  >
                    <span
                      aria-hidden="true"
                      className="block h-1 w-10 rounded-full bg-[#1F1915]/[0.20] dark:bg-white/25"
                    />
                  </button>

                  <div className="mb-2.5 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={cn(
                          "h-[7px] w-[7px] shrink-0 rounded-full",
                          isAlertTone
                            ? "bg-red-500 shadow-[0_0_0_3px_rgba(239,68,68,0.18)]"
                            : isTimerLive
                              ? "bg-[#F97316] shadow-[0_0_0_3px_rgba(249,115,22,0.16)]"
                              : "bg-[#574D45]/40 dark:bg-white/35"
                        )}
                      />
                      <span className="truncate text-[12.5px] font-semibold text-[#1F1915] dark:text-[#F4F6F8]">
                        {drawerStatusLabel}
                      </span>
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0">
                      <span
                        className={cn(
                          "text-[17px] font-bold tracking-[-0.02em] tabular-nums leading-none",
                          isAlertTone
                            ? "text-red-700 dark:text-red-300"
                            : "text-[#C2410C] dark:text-[#FB923C]"
                        )}
                      >
                        {formattedRemaining}
                      </span>
                      <button
                        type="button"
                        aria-label={language === "en" ? "Collapse mini timer controls" : "收合迷你遙控"}
                        onClick={() => setIsDrawerOpen(false)}
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#1F1915]/[0.045] text-[#574D45] transition-transform duration-150 motion-safe:active:scale-95 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F97316]/60 dark:bg-white/[0.08] dark:text-[#A3AEB5]"
                      >
                        <ChevronDown className="h-[18px] w-[18px]" strokeWidth={2} aria-hidden="true" />
                      </button>
                    </div>
                  </div>

                  {/* Thin Progress Track */}
                  <div className="mb-3 h-[3px] w-full overflow-hidden rounded-full bg-[#1F1915]/[0.06] dark:bg-white/[0.08]">
                    <div
                      className={cn(
                        "h-full w-full origin-left rounded-full transition-transform duration-300 ease-linear motion-reduce:transition-none",
                        isAlertTone
                          ? "bg-gradient-to-r from-red-500 to-red-600"
                          : "bg-gradient-to-r from-[#F97316] to-[#EA580C]"
                      )}
                      style={{ transform: `scaleX(${progressPct / 100})` }}
                    />
                  </div>

                  {/* Ergonomic 44px Touch Targets */}
                  {isAdmin ? (
                    <div className="grid grid-cols-4 gap-2">
                      <button
                        type="button"
                        data-testid="mobile-dock-drawer-toggle"
                        onClick={handleToggleRunning}
                        className={cn(
                          "flex h-11 items-center justify-center rounded-full text-[12.5px] font-semibold transition-transform duration-150 ease-camp-enter motion-safe:active:scale-[0.96] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary focus-visible:ring-offset-2",
                          isAlertTone
                            ? "bg-tonal-alert text-white dark:text-background"
                            : "bg-tonal-primary text-tonal-on-primary"
                        )}
                      >
                        {timer.isRunning
                          ? language === "en"
                            ? "Pause"
                            : "暫停"
                          : language === "en"
                            ? "Start"
                            : "開始"}
                      </button>
                      <button
                        type="button"
                        data-testid="mobile-dock-drawer-add-min"
                        onClick={handleAddMinute}
                        className="flex h-11 items-center justify-center rounded-full bg-surface-container-high text-[12.5px] font-semibold text-foreground transition-transform duration-150 ease-camp-enter motion-safe:active:scale-[0.96] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary focus-visible:ring-offset-2"
                      >
                        {language === "en" ? "+1 min" : "+1 分"}
                      </button>
                      <button
                        type="button"
                        data-testid="mobile-dock-drawer-audio"
                        onClick={onToggleAudio}
                        className="flex h-11 items-center justify-center gap-[5px] rounded-full bg-surface-container-high text-[12.5px] font-semibold text-foreground transition-transform duration-150 ease-camp-enter motion-safe:active:scale-[0.96] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary focus-visible:ring-offset-2"
                      >
                        {audioUnlocked && (
                          <span className="h-[5px] w-[5px] shrink-0 rounded-full bg-[#059669]" />
                        )}
                        <span>
                          {audioUnlocked
                            ? language === "en"
                              ? "Sound"
                              : "音效開"
                            : language === "en"
                              ? "Muted"
                              : "已靜音"}
                        </span>
                      </button>
                      <button
                        type="button"
                        data-testid="mobile-dock-drawer-detail"
                        onClick={handleOpenTimerPage}
                        className="flex h-11 items-center justify-center rounded-full bg-surface-container-high text-[12.5px] font-semibold text-foreground transition-transform duration-150 ease-camp-enter motion-safe:active:scale-[0.96] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary focus-visible:ring-offset-2"
                      >
                        {language === "en" ? "Details" : "詳情"}
                      </button>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        data-testid="mobile-dock-drawer-audio"
                        onClick={onToggleAudio}
                        className="flex h-11 items-center justify-center gap-1.5 rounded-full bg-surface-container-high text-[12.5px] font-semibold text-foreground transition-transform duration-150 ease-camp-enter motion-safe:active:scale-[0.96] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary focus-visible:ring-offset-2"
                      >
                        {audioUnlocked && (
                          <span className="h-[5px] w-[5px] shrink-0 rounded-full bg-[#059669]" />
                        )}
                        <span>
                          {audioUnlocked
                            ? language === "en"
                              ? "Sound On"
                              : "音效開"
                            : language === "en"
                              ? "Muted"
                              : "已靜音"}
                        </span>
                      </button>
                      <button
                        type="button"
                        data-testid="mobile-dock-drawer-detail"
                        onClick={handleOpenTimerPage}
                        className="flex h-11 items-center justify-center rounded-full bg-tonal-primary text-[12.5px] font-semibold text-tonal-on-primary transition-transform duration-150 ease-camp-enter motion-safe:active:scale-[0.96] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary focus-visible:ring-offset-2"
                      >
                        {language === "en" ? "Open Timer" : "前往計時"}
                      </button>
                    </div>
                  )}
                </div>

                {/* Hairline Gradient Separator */}
                <div className="mx-[18px] h-[0.5px] bg-gradient-to-r from-transparent via-[#1F1915]/[0.08] to-transparent dark:via-white/[0.12]" />
              </m.div>
            )}
          </AnimatePresence>

          {/* Dedicated Discoverable Pull Handle Strip (zero collision with Timer tab link) */}
          {showCountdownInTab && !isDrawerOpen && (
            <button
              type="button"
              data-testid="mobile-dock-timer-pull"
              aria-label={language === "en" ? "Expand mini timer controls" : "展開迷你計時遙控"}
              aria-expanded={false}
              onClick={() => setIsDrawerOpen(true)}
              className={cn(
                "flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 border-b border-[#1F1915]/[0.06] px-4 text-xs font-semibold active:bg-[#1F1915]/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#F97316]/60 dark:border-white/[0.08] dark:active:bg-white/[0.06]",
                isAlertTone
                  ? "text-red-700 dark:text-red-300"
                  : "text-[#C2410C] dark:text-[#FB923C]"
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "h-[3px] w-7 rounded-full opacity-60",
                  isAlertTone ? "bg-red-600 dark:bg-red-400" : "bg-[#C2410C] dark:bg-[#FB923C]"
                )}
              />
              <span className="tabular-nums">
                {language === "en" ? `Timer controls · ${formattedRemaining}` : `計時遙控 · ${formattedRemaining}`}
              </span>
              <ChevronUp className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            </button>
          )}

          {/* Lower 5-Tab Navigation Row */}
          <nav
            aria-label="Mobile Navigation"
            className="grid grid-cols-5 items-stretch gap-0.5 px-1.5 py-[5px]"
          >
            {navItems.map((item) => {
              const active = isItemActive(item);
              const Icon = item.icon;
              const isTimerTab = item.key === "timer";
              const timerLiveVisual = isTimerTab && showCountdownInTab;

              return (
                <div key={item.key} className="relative flex min-w-0">
                  <Link
                    href={item.href}
                    prefetch={true}
                    data-testid={`mobile-dock-tab-${item.key}`}
                    data-feedback-action={`nav-${item.key}`}
                    aria-label={t(item.labelKey)}
                    aria-current={active ? "page" : undefined}
                    onClick={(e) => {
                      if (isTimerTab) {
                        handleTimerLinkClick(e, item);
                      } else {
                        setIsDrawerOpen(false);
                        onNavClick(e, item.href, item.adminTab);
                      }
                    }}
                    onContextMenu={isTimerTab ? (e) => e.preventDefault() : undefined}
                    style={isTimerTab ? { WebkitTouchCallout: "none" } : undefined}
                    onPointerDown={isTimerTab ? handleTimerPointerDown : undefined}
                    onPointerMove={isTimerTab ? handleTimerPointerMove : undefined}
                    onPointerUp={isTimerTab ? clearLongPress : undefined}
                    onPointerCancel={isTimerTab ? clearLongPress : undefined}
                    onPointerLeave={isTimerTab ? clearLongPress : undefined}
                    className={cn(
                      "relative flex h-[54px] w-full flex-col items-center justify-center gap-1 overflow-hidden rounded-[24px] pb-[3px] select-none transition-transform duration-150 ease-camp-enter motion-safe:active:scale-[0.96] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#F97316]/60",
                      timerLiveVisual
                        ? isAlertTone
                          ? "text-red-700 dark:text-red-300"
                          : "text-[#C2410C] dark:text-[#FB923C]"
                        : active
                          ? "text-[#C2410C] dark:text-[#FB923C]"
                          : "text-[#574D45] dark:text-[#9AA5AD]"
                    )}
                  >
                    {/* Radial Ambient Aura behind live countdown (no boxy border) */}
                    {timerLiveVisual && (
                      <span
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-[2px_4px]"
                        style={{
                          background: isAlertTone
                            ? "radial-gradient(circle at 50% 45%, rgba(239, 68, 68, 0.22), transparent 70%)"
                            : "radial-gradient(circle at 50% 45%, rgba(249, 115, 22, 0.16), transparent 70%)",
                        }}
                      />
                    )}

                    {/* Slot: Clock Icon <-> Live Countdown Morph */}
                    {isTimerTab ? (
                      <span className="relative z-10 flex h-5 w-full items-center justify-center">
                        <span
                          className={cn(
                            "absolute inset-0 flex items-center justify-center transition-[transform,opacity] duration-200 ease-camp-enter motion-reduce:transition-none",
                            timerLiveVisual
                              ? "scale-50 -rotate-45 opacity-0 pointer-events-none"
                              : "scale-100 rotate-0 opacity-100"
                          )}
                        >
                          <Icon
                            className="h-[19px] w-[19px]"
                            strokeWidth={active ? 2 : 1.75}
                          />
                        </span>
                        <span
                          data-testid="mobile-dock-timer-digits"
                          className={cn(
                            "absolute inset-0 flex items-center justify-center text-[14.5px] font-bold leading-5 tracking-[-0.02em] tabular-nums transition-[transform,opacity] duration-200 ease-camp-enter motion-reduce:transition-none",
                            timerLiveVisual
                              ? "translate-y-0 scale-100 opacity-100"
                              : "translate-y-1 scale-75 opacity-0 pointer-events-none"
                          )}
                        >
                          {formattedRemaining}
                        </span>
                      </span>
                    ) : (
                      <span className="relative z-10 flex items-center justify-center">
                        <Icon
                          className="h-[19px] w-[19px]"
                          strokeWidth={active ? 2 : 1.75}
                        />
                      </span>
                    )}

                    {/* Label */}
                    <span
                      className={cn(
                        "relative z-10 max-w-full truncate px-0.5 text-xs leading-none",
                        active || timerLiveVisual ? "font-semibold" : "font-medium"
                      )}
                    >
                      {isTimerTab ? timerTabLabel : t(item.labelKey)}
                    </span>

                    {/* Progress Filament when timer is live */}
                    {timerLiveVisual && (
                      <span
                        aria-hidden="true"
                        className="absolute bottom-1 left-4 right-4 z-10 h-[1.5px] overflow-hidden rounded-full bg-[#1F1915]/10 dark:bg-white/[0.12]"
                      >
                        <span
                          className={cn(
                            "block h-full w-full origin-left rounded-full transition-transform duration-300 ease-linear motion-reduce:transition-none",
                            isAlertTone
                              ? "bg-red-600 dark:bg-red-400 dark:shadow-[0_0_8px_rgba(248,113,113,0.75)]"
                              : "bg-[#EA580C] dark:bg-[#F97316] dark:shadow-[0_0_8px_rgba(249,115,22,0.7)]"
                          )}
                          style={{ transform: `scaleX(${progressPct / 100})` }}
                        />
                      </span>
                    )}

                    {/* Minimal Active Ember Bar */}
                    {active && !timerLiveVisual && (
                      <m.span
                        layoutId="mobile-dock-active-bar"
                        className="absolute inset-x-0 bottom-1 z-10 mx-auto h-[2px] w-3.5 rounded-full bg-[#EA580C] dark:bg-[#F97316] dark:shadow-[0_0_8px_rgba(249,115,22,0.65)]"
                        transition={prefersReducedMotion ? { duration: 0 } : { type: "spring", stiffness: 500, damping: 36 }}
                      />
                    )}
                  </Link>
                </div>
              );
            })}
          </nav>
        </div>
        </m.div>
      )}
    </AnimatePresence>
  );
}
