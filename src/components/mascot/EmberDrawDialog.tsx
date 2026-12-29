"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { AnimatePresence, m, useReducedMotion } from "framer-motion";
import {
  ArrowUpRight,
  Dices,
  Gauge,
  History,
  RotateCcw,
  Undo2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { TonalPillButton } from "@/components/ui/studio-primitives";
import { M3_SPRING_DEFAULT_SPATIAL } from "@/lib/m3-motion";
import { usePlans } from "@/hooks/use-plans";
import { useMascotStore } from "@/store/mascot-store";
import {
  buildPlanDrawItems,
  parseCustomDrawItems,
  pickNextDrawItem,
  type DrawItem,
} from "@/lib/mascot/draw-logic";
import { pickMascotReaction } from "@/lib/mascot/ember-dialogue";
import { cn, getUnifiedGroupBadgeParams } from "@/lib/utils";
import {
  EmberSlotCanvas,
  type EmberSlotCanvasHandle,
} from "@/components/mascot/EmberSlotCanvas";
import { OtterCylinderCanvas } from "@/components/mascot/OtterCylinderCanvas";
import { ShimaChimeCanvas } from "@/components/mascot/ShimaChimeCanvas";

const CUSTOM_ITEMS_STORAGE_KEY = "camp:ember-custom-items";
const DEFAULT_CUSTOM_TEXT = "小隊一\n小隊二\n小隊三\n小隊四";

type DrawMode = "plans" | "custom";

export interface EmberDrawDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function EmberDrawDialog({ open, onOpenChange }: EmberDrawDialogProps) {
  const router = useRouter();
  const { resolvedTheme } = useTheme();
  const prefersReducedMotion = Boolean(useReducedMotion());
  const { plans, groups } = usePlans();
  const initialGroup = useMascotStore((s) => s.drawInitialGroup);
  const drawOrigin = useMascotStore((s) => s.drawOrigin);
  const selectedMascotId = useMascotStore((s) => s.selectedMascotId);
  const isOtter = selectedMascotId === "otter";
  const isShima = selectedMascotId === "shima-enaga";
  const accentHex = useMascotStore((s) => s.accentHex);
  const triggerCelebrate = useMascotStore((s) => s.triggerCelebrate);

  const slotRef = useRef<EmberSlotCanvasHandle>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const openingPathRef = useRef("");
  const navigatingRef = useRef(false);

  const defaultPhaseLabel = isOtter
    ? "按住籤筒搖晃，或點一下抽一組"
    : isShima
      ? "輕甩風鈴，或點一下吹風抽籤"
      : "拉下拉桿試試看";
  const [mounted, setMounted] = useState(false);
  const [mode, setMode] = useState<DrawMode>("plans");
  const [groupFilter, setGroupFilter] = useState<string>(initialGroup || "all");
  const [customText, setCustomText] = useState<string>(DEFAULT_CUSTOM_TEXT);
  const [drawnIds, setDrawnIds] = useState<string[]>([]);
  const [history, setHistory] = useState<DrawItem[]>([]);
  const [winner, setWinner] = useState<DrawItem | null>(null);
  const [phaseLabel, setPhaseLabel] = useState(defaultPhaseLabel);
  const [isBusy, setIsBusy] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [slowMo, setSlowMo] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [drawSpeech, setDrawSpeech] = useState<string | null>(null);
  const drawSpeechTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastDrawSpeechRef = useRef<string | undefined>(undefined);

  const clearDrawSpeech = () => {
    if (drawSpeechTimerRef.current) {
      clearTimeout(drawSpeechTimerRef.current);
      drawSpeechTimerRef.current = null;
    }
    setDrawSpeech(null);
  };

  useEffect(() => {
    return () => {
      if (drawSpeechTimerRef.current) clearTimeout(drawSpeechTimerRef.current);
    };
  }, []);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!open) {
      clearDrawSpeech();
      return;
    }
    setGroupFilter(initialGroup || "all");
    setShowHistory(false);
    setPhaseLabel(defaultPhaseLabel);
    clearDrawSpeech();
    try {
      const saved = window.localStorage.getItem(CUSTOM_ITEMS_STORAGE_KEY);
      if (saved && saved.trim()) setCustomText(saved);
    } catch {
      // Ignore storage access errors.
    }
  }, [open, initialGroup, defaultPhaseLabel]);

  const handleOpenAutoFocus = (event: Event) => {
    event.preventDefault();
    const active = document.activeElement;
    openerRef.current =
      active instanceof HTMLElement && active !== document.body
        ? active
        : null;
    openingPathRef.current = window.location.pathname;
    navigatingRef.current = false;
    closeButtonRef.current?.focus({ preventScroll: true });
  };

  const handleCloseAutoFocus = (event: Event) => {
    event.preventDefault();
    const opener = openerRef.current;
    const openingPath = openingPathRef.current;
    const navigating = navigatingRef.current;
    openerRef.current = null;

    if (navigating) return;

    requestAnimationFrame(() => {
      if (window.location.pathname !== openingPath) return;
      if (document.activeElement !== document.body) return;

      const available = (node: HTMLElement | null) =>
        Boolean(
          node?.isConnected &&
          !node.matches(":disabled") &&
          !node.closest('[inert], [aria-hidden="true"]') &&
          node.getClientRects().length,
        );

      if (available(opener)) {
        opener?.focus({ preventScroll: true });
        return;
      }

      if (opener === null) {
        const companion = document.querySelector<HTMLElement>("[data-ember-hitbox]");
        if (available(companion)) {
          companion?.focus({ preventScroll: true });
        }
      }
    });
  };

  const handleCustomTextChange = (value: string) => {
    setCustomText(value);
    try {
      window.localStorage.setItem(CUSTOM_ITEMS_STORAGE_KEY, value);
    } catch {
      // Ignore storage access errors.
    }
  };

  const pool = useMemo(() => {
    if (mode === "plans") return buildPlanDrawItems(plans, groups, groupFilter);
    return parseCustomDrawItems(customText);
  }, [mode, plans, groups, groupFilter, customText]);

  const remainingItems = useMemo(() => {
    const drawn = new Set(drawnIds);
    return pool.filter((item) => !drawn.has(item.id));
  }, [pool, drawnIds]);

  const handleRequestWinner = (): DrawItem | null => {
    const picked = pickNextDrawItem(pool, drawnIds);
    return picked ? picked.winner : null;
  };

  const handleDrawClick = () => {
    if (isBusy) return;
    const next = handleRequestWinner();
    if (!next) return;
    setWinner(null);
    clearDrawSpeech();
    slotRef.current?.triggerDraw(next);
  };

  const handleDrawSettled = (item: DrawItem) => {
    setWinner(item);
    setDrawnIds((prev) => (prev.includes(item.id) ? prev : [...prev, item.id]));
    setHistory((prev) => (prev.some((h) => h.id === item.id) ? prev : [...prev, item]));
    triggerCelebrate();
    const reaction = pickMascotReaction(
      selectedMascotId,
      "drawSettled",
      Math.random,
      lastDrawSpeechRef.current,
    );
    lastDrawSpeechRef.current = reaction.text;
    setDrawSpeech(reaction.text);
    if (drawSpeechTimerRef.current) clearTimeout(drawSpeechTimerRef.current);
    drawSpeechTimerRef.current = setTimeout(() => {
      setDrawSpeech(null);
    }, reaction.durationMs ?? 2400);
  };

  const handleUndo = () => {
    if (isBusy || history.length === 0) return;
    clearDrawSpeech();
    const nextHistory = history.slice(0, -1);
    setHistory(nextHistory);
    setDrawnIds(nextHistory.map((item) => item.id));
    setWinner(nextHistory.at(-1) ?? null);
    slotRef.current?.reset();
  };

  const handleResetRound = () => {
    if (isBusy) return;
    clearDrawSpeech();
    setDrawnIds([]);
    setHistory([]);
    setWinner(null);
    slotRef.current?.reset();
  };

  const handleSwitchMode = (nextMode: DrawMode) => {
    if (isBusy || nextMode === mode) return;
    clearDrawSpeech();
    setMode(nextMode);
    setDrawnIds([]);
    setHistory([]);
    setWinner(null);
    slotRef.current?.reset();
  };

  const handleSwitchGroup = (slug: string) => {
    if (isBusy || slug === groupFilter) return;
    clearDrawSpeech();
    setGroupFilter(slug);
    setDrawnIds([]);
    setHistory([]);
    setWinner(null);
    slotRef.current?.reset();
  };

  const handleOpenPlan = (planId: string) => {
    navigatingRef.current = true;
    onOpenChange(false);
    router.push(`/plans/${encodeURIComponent(planId)}`);
  };

  const flyOffset = useMemo(() => {
    if (typeof window === "undefined" || !drawOrigin) return { dx: 0, dy: 160 };
    return {
      dx: drawOrigin.x - window.innerWidth / 2,
      dy: drawOrigin.y - window.innerHeight / 2,
    };
  }, [drawOrigin]);

  const themeMode: "light" | "dark" = resolvedTheme === "dark" ? "dark" : "light";

  if (!mounted) return null;

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange} modal>
      <AnimatePresence>
        {open && (
          <DialogPrimitive.Portal forceMount>
            <DialogPrimitive.Overlay forceMount asChild>
              <m.div
                aria-hidden="true"
                initial={prefersReducedMotion ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: prefersReducedMotion ? 0 : 0.2 }}
                className="fixed inset-0 z-[75] bg-black/25 backdrop-blur-[6px] data-[state=closed]:!pointer-events-none dark:bg-black/[0.48]"
              />
            </DialogPrimitive.Overlay>

            <DialogPrimitive.Content
              forceMount
              aria-modal="true"
              aria-describedby={undefined}
              data-testid="ember-draw-dialog"
              onOpenAutoFocus={handleOpenAutoFocus}
              onCloseAutoFocus={handleCloseAutoFocus}
              onEscapeKeyDown={(event) => {
                if (event.isComposing || event.keyCode === 229) {
                  event.preventDefault();
                }
              }}
              className="no-print fixed inset-0 z-[76] flex flex-col items-center overflow-y-auto overscroll-contain px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-[calc(0.75rem+env(safe-area-inset-top))] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary data-[state=closed]:!pointer-events-none [&_*]:data-[state=closed]:!pointer-events-none sm:px-6"
            >
              <DialogPrimitive.Title className="sr-only">
                {isOtter
                  ? "海獺抱籤筒抽籤"
                  : isShima
                    ? "小雪球風鈴籤牌抽籤"
                    : "小炭火懸空拉霸抽籤"}
              </DialogPrimitive.Title>

              {/* Empty area click closes modal */}
              <div
                aria-hidden="true"
                onClick={() => onOpenChange(false)}
                className="fixed inset-0 cursor-default"
              />

              {/* Borderless floating stage springing out from Ember's position */}
              <m.div
                initial={
                  prefersReducedMotion
                    ? false
                    : { opacity: 0, x: flyOffset.dx, y: flyOffset.dy, scale: 0.16 }
                }
                animate={{ opacity: 1, x: 0, y: 0, scale: 1 }}
                exit={
                  prefersReducedMotion
                    ? { opacity: 0 }
                    : { opacity: 0, x: flyOffset.dx, y: flyOffset.dy, scale: 0.16 }
                }
                transition={prefersReducedMotion ? { duration: 0 } : M3_SPRING_DEFAULT_SPATIAL}
                className="pointer-events-none relative z-10 my-auto flex w-full max-w-[740px] shrink-0 flex-col items-center gap-2.5 sm:gap-3"
              >
            {/* Top floating status / winner pill */}
            <div className="pointer-events-auto flex max-w-full items-center justify-center">
              {winner ? (
                <div
                  role="status"
                  aria-live="polite"
                  className="flex max-w-[min(92vw,520px)] items-center gap-3 rounded-full bg-[#FFFEFB]/[0.97] py-2 pl-4 pr-2.5 shadow-xl ring-1 ring-tonal-primary/30 backdrop-blur-xl dark:bg-[#161C20]/[0.96]"
                >
                  <span
                    className="h-2.5 w-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: winner.colorHex }}
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <span className="block truncate text-xs text-muted-foreground">
                      {winner.groupLabel || "抽中項目"}
                    </span>
                    <span className="block truncate text-sm font-bold text-foreground sm:text-base">
                      {winner.label}
                    </span>
                  </div>
                  {winner.planId && (
                    <TonalPillButton
                      type="button"
                      variant="primary"
                      size="sm"
                      onClick={() => handleOpenPlan(winner.planId!)}
                      className="shrink-0 gap-1"
                    >
                      <span>開啟教案</span>
                      <ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    </TonalPillButton>
                  )}
                </div>
              ) : (
                <div className="inline-flex items-center gap-2 rounded-full bg-[#FFFEFB]/[0.97] px-3.5 py-1.5 text-xs font-medium text-foreground shadow-md ring-1 ring-foreground/[0.08] backdrop-blur-xl dark:bg-[#161C20]/[0.96] dark:ring-white/[0.12]">
                  <span>{phaseLabel}</span>
                  <span className="text-muted-foreground">·</span>
                  <span className="tabular-nums text-muted-foreground">
                    可抽 {remainingItems.length} / {pool.length}
                  </span>
                </div>
              )}
            </div>

            {/* Borderless transparent-canvas floating slot machine + Ember */}
            <div className="pointer-events-auto relative w-full max-w-[640px] shrink-0">
              <AnimatePresence>
                {drawSpeech && (
                  <m.div
                    role="status"
                    aria-live="polite"
                    data-testid="ember-draw-speech"
                    initial={prefersReducedMotion ? false : { opacity: 0, y: 6, scale: 0.92 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -4, scale: 0.94 }}
                    transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.18 }}
                    className="pointer-events-none absolute right-[8%] top-[17%] z-10 whitespace-nowrap rounded-2xl bg-[#FFFEFB]/[0.96] px-3 py-1.5 text-xs font-semibold text-foreground shadow-lg ring-1 ring-foreground/[0.09] backdrop-blur-md dark:bg-[#161C20]/[0.95] dark:ring-white/[0.14]"
                  >
                    {drawSpeech}
                  </m.div>
                )}
              </AnimatePresence>
              {isShima ? (
                <ShimaChimeCanvas
                  ref={slotRef}
                  transparent
                  items={pool}
                  winner={winner}
                  theme={themeMode}
                  accentHex={accentHex}
                  soundEnabled={soundEnabled}
                  slowMo={slowMo}
                  disabled={remainingItems.length === 0}
                  onRequestWinner={handleRequestWinner}
                  onDrawStart={() => {
                    setWinner(null);
                    clearDrawSpeech();
                  }}
                  onDrawSettled={handleDrawSettled}
                  onPhaseChange={(label, busy) => {
                    setPhaseLabel(label);
                    setIsBusy(busy);
                  }}
                />
              ) : isOtter ? (
                <OtterCylinderCanvas
                  ref={slotRef}
                  transparent
                  items={pool}
                  winner={winner}
                  theme={themeMode}
                  accentHex={accentHex}
                  soundEnabled={soundEnabled}
                  slowMo={slowMo}
                  disabled={remainingItems.length === 0}
                  onRequestWinner={handleRequestWinner}
                  onDrawStart={() => {
                    setWinner(null);
                    clearDrawSpeech();
                  }}
                  onDrawSettled={handleDrawSettled}
                  onPhaseChange={(label, busy) => {
                    setPhaseLabel(label);
                    setIsBusy(busy);
                  }}
                />
              ) : (
                <EmberSlotCanvas
                  ref={slotRef}
                  transparent
                  items={pool}
                  winner={winner}
                  theme={themeMode}
                  accentHex={accentHex}
                  soundEnabled={soundEnabled}
                  slowMo={slowMo}
                  disabled={remainingItems.length === 0}
                  onRequestWinner={handleRequestWinner}
                  onDrawStart={() => {
                    setWinner(null);
                    clearDrawSpeech();
                  }}
                  onDrawSettled={handleDrawSettled}
                  onPhaseChange={(label, busy) => {
                    setPhaseLabel(label);
                    setIsBusy(busy);
                  }}
                />
              )}
            </div>

            {/* Expandable floating history popover */}
            <AnimatePresence>
              {showHistory && (
                <m.div
                  id="ember-draw-history"
                  role="region"
                  aria-label="本輪已抽出"
                  initial={prefersReducedMotion ? false : { opacity: 0, y: 8, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.96 }}
                  transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.16 }}
                  className="pointer-events-auto max-h-40 w-full max-w-md overflow-y-auto overscroll-contain rounded-[24px] bg-[#FFFEFB]/[0.97] p-3 shadow-xl ring-1 ring-foreground/[0.08] backdrop-blur-xl dark:bg-[#161C20]/[0.96] dark:ring-white/[0.12]"
                >
                  <div className="mb-1.5 flex items-center justify-between px-1 text-xs font-medium text-muted-foreground">
                    <span>本輪已抽出</span>
                    <span className="tabular-nums">
                      {history.length} / {pool.length}
                    </span>
                  </div>
                  {history.length === 0 ? (
                    <p className="py-2 text-center text-xs text-muted-foreground">
                      {isOtter
                        ? "按住籤筒搖晃或點「抽一組」開始。"
                        : isShima
                          ? "輕甩風鈴或點「抽一組」開始。"
                          : "拉下拉桿或點「抽一組」開始。"}
                    </p>
                  ) : (
                    <ul className="space-y-1">
                      {[...history].reverse().map((item, idx) => (
                        <li key={item.id}>
                          {item.planId ? (
                            <button
                              type="button"
                              onClick={() => handleOpenPlan(item.planId!)}
                              className="flex min-h-11 md:min-h-9 w-full cursor-pointer items-center gap-2 rounded-xl px-2 py-1 text-left text-xs transition-opacity duration-150 active:opacity-80 motion-reduce:transition-none hover:bg-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
                            >
                              <span className="w-5 shrink-0 font-medium tabular-nums text-muted-foreground">
                                {String(history.length - idx).padStart(2, "0")}
                              </span>
                              <span
                                className="h-2 w-2 shrink-0 rounded-full"
                                style={{ backgroundColor: item.colorHex }}
                                aria-hidden="true"
                              />
                              <span className="min-w-0 flex-1 truncate font-medium text-foreground">
                                {item.label}
                              </span>
                              <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                            </button>
                          ) : (
                            <div className="flex min-h-8 items-center gap-2 rounded-xl px-2 py-1 text-xs">
                              <span className="w-5 shrink-0 font-medium tabular-nums text-muted-foreground">
                                {String(history.length - idx).padStart(2, "0")}
                              </span>
                              <span
                                className="h-2 w-2 shrink-0 rounded-full"
                                style={{ backgroundColor: item.colorHex }}
                                aria-hidden="true"
                              />
                              <span className="min-w-0 flex-1 truncate font-medium text-foreground">
                                {item.label}
                              </span>
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </m.div>
              )}
            </AnimatePresence>

            {/* Bottom floating glass control dock */}
            <div className="pointer-events-auto w-full max-w-[620px] space-y-2 rounded-[28px] bg-[#FFFEFB]/[0.97] px-3 py-2.5 shadow-2xl ring-1 ring-foreground/[0.08] backdrop-blur-xl dark:bg-[#141A1E]/[0.96] dark:ring-white/[0.12]">
              {/* Row 1: Mode + Draw CTA + Utility icons */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div
                  role="group"
                  aria-label="抽籤資料來源"
                  className="inline-flex rounded-full bg-surface-container-high p-0.5"
                >
                  <button
                    type="button"
                    disabled={isBusy}
                    aria-pressed={mode === "plans"}
                    onClick={() => handleSwitchMode("plans")}
                    className={cn(
                      "min-h-11 cursor-pointer whitespace-nowrap rounded-full px-3 text-xs font-medium transition-transform duration-150 ease-camp-enter motion-safe:enabled:active:scale-[0.97] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary disabled:opacity-50 md:min-h-8",
                      mode === "plans"
                        ? "bg-white font-semibold text-foreground shadow-sm dark:bg-surface-container"
                        : "text-fg-secondary hover:text-foreground",
                    )}
                  >
                    教案
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    aria-pressed={mode === "custom"}
                    onClick={() => handleSwitchMode("custom")}
                    className={cn(
                      "min-h-11 cursor-pointer whitespace-nowrap rounded-full px-3 text-xs font-medium transition-transform duration-150 ease-camp-enter motion-safe:enabled:active:scale-[0.97] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary disabled:opacity-50 md:min-h-8",
                      mode === "custom"
                        ? "bg-white font-semibold text-foreground shadow-sm dark:bg-surface-container"
                        : "text-fg-secondary hover:text-foreground",
                    )}
                  >
                    自訂
                  </button>
                </div>

                <TonalPillButton
                  type="button"
                  data-testid="ember-draw-submit"
                  variant="primary"
                  size="md"
                  disabled={isBusy || remainingItems.length === 0}
                  onClick={handleDrawClick}
                  className="min-w-[116px] flex-1 justify-center sm:flex-none"
                >
                  <Dices className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    {isBusy
                      ? "抽籤中…"
                      : remainingItems.length === 0
                        ? pool.length === 0
                          ? "無項目"
                          : "已抽完"
                        : "抽一組"}
                  </span>
                </TonalPillButton>

                <div
                  role="group"
                  aria-label="抽籤操作"
                  className="flex max-w-full flex-wrap items-center gap-2 md:gap-1"
                >
                  <TonalPillButton
                    type="button"
                    variant="tonal"
                    size="icon"
                    aria-label="復原上一抽"
                    title="復原上一抽"
                    disabled={isBusy || history.length === 0}
                    onClick={handleUndo}
                  >
                    <Undo2 className="h-4 w-4" aria-hidden="true" />
                  </TonalPillButton>
                  <TonalPillButton
                    type="button"
                    variant="tonal"
                    size="icon"
                    aria-label="新一輪重抽"
                    title="新一輪重抽"
                    disabled={isBusy || history.length === 0}
                    onClick={handleResetRound}
                  >
                    <RotateCcw className="h-4 w-4" aria-hidden="true" />
                  </TonalPillButton>
                  <TonalPillButton
                    type="button"
                    variant={showHistory ? "soft" : "tonal"}
                    size="sm"
                    aria-expanded={showHistory}
                    aria-controls={showHistory ? "ember-draw-history" : undefined}
                    aria-label="檢視已抽出紀錄"
                    onClick={() => setShowHistory((prev) => !prev)}
                    className="gap-1 px-2.5 tabular-nums"
                  >
                    <History className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{history.length}</span>
                  </TonalPillButton>
                  <TonalPillButton
                    type="button"
                    variant={slowMo ? "soft" : "tonal"}
                    size="icon"
                    aria-pressed={slowMo}
                    aria-label={slowMo ? "切換正常速度" : "切換 0.25x 慢動作"}
                    title={slowMo ? "0.25x 慢動作" : "1x 速度"}
                    onClick={() => setSlowMo((prev) => !prev)}
                  >
                    <Gauge className="h-4 w-4" aria-hidden="true" />
                  </TonalPillButton>
                  <TonalPillButton
                    type="button"
                    variant={soundEnabled ? "soft" : "tonal"}
                    size="icon"
                    aria-pressed={soundEnabled}
                    aria-label={soundEnabled ? "關閉音效" : "開啟音效"}
                    title={soundEnabled ? "音效開啟" : "音效關閉"}
                    onClick={() => setSoundEnabled((prev) => !prev)}
                  >
                    {soundEnabled ? (
                      <Volume2 className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <VolumeX className="h-4 w-4" aria-hidden="true" />
                    )}
                  </TonalPillButton>
                  <TonalPillButton
                    ref={closeButtonRef}
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={isOtter ? "收回抱籤筒" : isShima ? "收回風鈴籤牌" : "收回拉霸機"}
                    title={isOtter ? "收回抱籤筒" : isShima ? "收回風鈴籤牌" : "收回拉霸機"}
                    onClick={() => onOpenChange(false)}
                  >
                    <X className="h-4 w-4" aria-hidden="true" />
                  </TonalPillButton>
                </div>
              </div>

              {/* Row 2: Group filter pills OR custom textarea */}
              {mode === "plans" ? (
                <div
                  className="no-scrollbar flex items-center gap-1.5 overflow-x-auto overscroll-x-contain scroll-px-1 p-1"
                  role="group"
                  aria-label="篩選組別"
                >
                  <button
                    type="button"
                    disabled={isBusy}
                    aria-pressed={groupFilter === "all"}
                    onClick={() => handleSwitchGroup("all")}
                    className={cn(
                      "inline-flex min-h-11 md:min-h-9 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-xs font-medium transition-transform duration-150 ease-camp-enter motion-safe:enabled:active:scale-[0.97] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary disabled:opacity-50",
                      groupFilter === "all"
                        ? "bg-tonal-primary-soft font-semibold text-tonal-on-primary-soft"
                        : "bg-surface-container-high text-fg-secondary hover:bg-surface-container-hover",
                    )}
                  >
                    全部
                  </button>
                  {groups.map((g) => {
                    const badge = getUnifiedGroupBadgeParams(g.slug, g.nameZh);
                    const selected = groupFilter === g.slug.toLowerCase();
                    return (
                      <button
                        key={g.id}
                        type="button"
                        disabled={isBusy}
                        aria-pressed={selected}
                        onClick={() => handleSwitchGroup(g.slug.toLowerCase())}
                        className={cn(
                          "inline-flex min-h-11 md:min-h-9 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-xs font-medium transition-transform duration-150 ease-camp-enter motion-safe:enabled:active:scale-[0.97] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary disabled:opacity-50",
                          selected
                            ? "bg-tonal-primary-soft font-semibold text-tonal-on-primary-soft"
                            : "bg-surface-container-high text-fg-secondary hover:bg-surface-container-hover",
                        )}
                      >
                        <span
                          className="h-2 w-2 shrink-0 rounded-full"
                          style={{ backgroundColor: badge.uiBg }}
                          aria-hidden="true"
                        />
                        <span>{g.nameZh}</span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <textarea
                  aria-label="自訂抽籤清單，每行輸入一個項目"
                  rows={4}
                  disabled={isBusy}
                  value={customText}
                  onChange={(e) => handleCustomTextChange(e.target.value)}
                  placeholder={"每行輸入一個項目或姓名\n例如：\n破冰遊戲\n科學闖關\n營火晚會"}
                  className="w-full resize-none rounded-2xl bg-surface-container-high px-3.5 py-2 text-base leading-relaxed text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary disabled:opacity-60 md:text-sm"
                />
              )}
            </div>
              </m.div>
            </DialogPrimitive.Content>
          </DialogPrimitive.Portal>
        )}
      </AnimatePresence>
    </DialogPrimitive.Root>
  );
}
