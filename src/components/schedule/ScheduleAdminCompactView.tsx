"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { m, useReducedMotion } from "framer-motion";
import {
  AlertTriangle,
  Anchor,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Clock,
  Flag,
  MapPin,
  StickyNote,
  User,
  Waves,
} from "lucide-react";
import type { RotationTableData } from "@/types/plan";
import type { ScheduleDay, ScheduleSlot } from "@/types/schedule";
import {
  detectDayConflicts,
  formatMinutesUntil,
  formatSlotTimeRange,
  getLiveSlotStatus,
  type ScheduleConflict,
} from "@/lib/schedule-time";
import { findDoubleBooked, type DoubleBookedConflict } from "@/lib/schedule-day-check";
import { detectRotationSlot, matchRotationTable } from "@/lib/schedule-rotation-bridge";
import { computePeekPlacement, slotHasExtraDetails } from "@/lib/schedule-view-mode";
import { M3_SPRING_FAST_SPATIAL, triggerHaptic } from "@/lib/m3-motion";
import {
  countDoubleBookedPairs,
  describeConflict,
  groupConflictsBySlot,
  SCHEDULE_COLOR_MAP,
} from "./schedule-ui-helpers";
import { TonalCard } from "@/components/ui/studio-primitives";
import { cn } from "@/lib/utils";

const PEEK_DELAY_MS = 320;
const MOVE_CANCEL_PX = 10;
const SUPPRESS_CLICK_MS = 180;

interface ScheduleAdminCompactViewProps {
  day: ScheduleDay;
  campNotes: string;
  tables: RotationTableData[];
  isToday: boolean;
  nowMinutes: number;
  isEn: boolean;
}

interface SlotDetailContentProps {
  slot: ScheduleSlot;
  dayId: string;
  isRotation: boolean;
  matchedTable: RotationTableData | null;
  slotConflicts: readonly ScheduleConflict[];
  slotDoubleBooked: readonly DoubleBookedConflict[];
  hasDetails: boolean;
  interactive: boolean;
  isEn: boolean;
}

function SlotDetailContent({
  slot,
  dayId,
  isRotation,
  matchedTable,
  slotConflicts,
  slotDoubleBooked,
  hasDetails,
  interactive,
  isEn,
}: SlotDetailContentProps) {
  const colorMeta = SCHEDULE_COLOR_MAP.get(slot.color) ?? SCHEDULE_COLOR_MAP.get("none")!;
  const durationLabel =
    slot.durationMinutes !== null
      ? isEn
        ? `${slot.durationMinutes} min`
        : `${slot.durationMinutes} 分`
      : isEn
        ? "Open"
        : "不限";

  if (!hasDetails) {
    return (
      <p className="text-xs text-muted-foreground">
        {isEn ? "No location, assignee, or remarks" : "尚無地點、負責人或備註"}
      </p>
    );
  }

  return (
    <div className="space-y-2.5 text-sm">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="inline-flex items-center rounded-full bg-surface-container-high px-2.5 py-0.5 text-xs font-medium tabular-nums text-fg-secondary">
          {durationLabel}
        </span>
        {slot.color !== "none" && (
          <span
            className={cn(
              "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium",
              colorMeta.pillClass,
            )}
          >
            {isEn ? colorMeta.labelEn : colorMeta.labelZh}
          </span>
        )}
        {slot.isPinned && (
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-xs font-medium text-amber-800 dark:text-amber-200">
            <Anchor className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span>{isEn ? "Pinned" : "固定時間"}</span>
          </span>
        )}
        {slot.isFlexible && (
          <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/15 px-2.5 py-0.5 text-xs font-medium text-sky-800 dark:text-sky-200">
            <Waves className="h-3 w-3 shrink-0" aria-hidden="true" />
            <span>{isEn ? "Flexible" : "彈性緩衝"}</span>
          </span>
        )}
      </div>

      {(slot.location.trim() || slot.assignee.trim()) && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-fg-secondary">
          {slot.location.trim() && (
            <span className="inline-flex min-w-0 items-center gap-1.5">
              <MapPin className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="break-words">{slot.location}</span>
            </span>
          )}
          {slot.assignee.trim() && (
            <span className="inline-flex min-w-0 items-center gap-1.5">
              <User className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="break-words">{slot.assignee}</span>
            </span>
          )}
        </div>
      )}

      {slot.remarks.trim() && (
        <p className="whitespace-pre-line break-words text-sm leading-relaxed text-fg-secondary">
          {slot.remarks}
        </p>
      )}

      {(slot.subItems?.length ?? 0) > 0 && (
        <ul className="space-y-1.5 rounded-xl bg-surface-container/65 px-3 py-2 text-xs leading-5 dark:bg-surface-container-high/60">
          {slot.subItems!.map((sub) => (
            <li key={sub.id} className="flex items-start gap-2">
              <span
                className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-tonal-primary"
                aria-hidden="true"
              />
              <div className="min-w-0 flex-1 break-words">
                <span className="font-semibold text-foreground">{sub.title}</span>
                {(sub.location || sub.assignee) && (
                  <span className="ml-1.5 text-muted-foreground">
                    {[sub.location, sub.assignee].filter(Boolean).join(" · ")}
                  </span>
                )}
                {sub.remarks && (
                  <span className="ml-1.5 text-fg-secondary">{sub.remarks}</span>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}

      {isRotation && (
        <div className="flex flex-wrap items-center gap-2">
          {matchedTable ? (
            interactive ? (
              <Link
                href="/admin?tab=tables"
                className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-tonal-ok-soft px-3 text-xs font-semibold text-tonal-on-ok-soft transition-opacity duration-150 hover:opacity-90 active:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary motion-reduce:transition-none md:min-h-8"
              >
                <Flag className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{isEn ? `Linked: ${matchedTable.title}` : `已連結：${matchedTable.title}`}</span>
                <ArrowRight className="h-3 w-3 shrink-0" aria-hidden="true" />
              </Link>
            ) : (
              <span className="inline-flex min-h-7 items-center gap-1.5 rounded-full bg-tonal-ok-soft px-2.5 text-xs font-semibold text-tonal-on-ok-soft">
                <Flag className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span>{isEn ? `Linked: ${matchedTable.title}` : `已連結：${matchedTable.title}`}</span>
              </span>
            )
          ) : interactive ? (
            <Link
              href={`/admin?tab=tables&openWizard=1&slotId=${encodeURIComponent(slot.id)}&dayId=${encodeURIComponent(dayId)}`}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-tonal-primary-soft px-3 text-xs font-semibold text-tonal-on-primary-soft transition-opacity duration-150 hover:opacity-90 active:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary motion-reduce:transition-none md:min-h-8"
            >
              <span>{isEn ? "Create Rotation Table" : "尚未排關 → 一鍵排關"}</span>
              <ArrowRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            </Link>
          ) : (
            <span className="inline-flex min-h-7 items-center gap-1.5 rounded-full bg-tonal-primary-soft px-2.5 text-xs font-semibold text-tonal-on-primary-soft">
              <span>{isEn ? "Not scheduled yet" : "尚未排關"}</span>
            </span>
          )}
        </div>
      )}

      {(slotConflicts.length > 0 || slotDoubleBooked.length > 0) && (
        <div className="space-y-1">
          {slotConflicts.map((conflict) => (
            <div
              key={`${conflict.kind}:${conflict.minutes}`}
              className="flex items-start gap-1.5 text-xs leading-5 text-tonal-on-alert-soft dark:text-rose-300"
            >
              <AlertTriangle className="mt-1 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{describeConflict(conflict, isEn)}</span>
            </div>
          ))}
          {slotDoubleBooked.map((item) => {
            const otherTitle = item.otherTitle.trim() || (isEn ? "Untitled" : "未命名時段");
            return (
              <div
                key={`${item.otherSlotId}:${item.assignee}`}
                className="flex items-start gap-1.5 text-xs leading-5 text-tonal-on-alert-soft dark:text-rose-300"
              >
                <AlertTriangle className="mt-1 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  {isEn
                    ? `${item.assignee} is also in "${otherTitle}"`
                    : `${item.assignee}同時排在「${otherTitle}」`}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function ScheduleAdminCompactView({
  day,
  campNotes,
  tables,
  isToday,
  nowMinutes,
  isEn,
}: ScheduleAdminCompactViewProps) {
  const prefersReducedMotion = useReducedMotion();
  const [mounted, setMounted] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [expandedSlotIds, setExpandedSlotIds] = useState<Set<string>>(() => new Set());
  const [peeking, setPeeking] = useState<{
    slot: ScheduleSlot;
    anchor: { top: number; bottom: number; left: number; width: number };
  } | null>(null);

  const pressRef = useRef<{
    pointerId: number;
    slotId: string;
    startX: number;
    startY: number;
    timer: number | null;
    peekTriggered: boolean;
  } | null>(null);
  const suppressClickSlotIdRef = useRef<string | null>(null);
  const suppressClickTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  const clearPressTimer = useCallback(() => {
    if (pressRef.current?.timer !== null && pressRef.current?.timer !== undefined) {
      window.clearTimeout(pressRef.current.timer);
      pressRef.current.timer = null;
    }
  }, []);

  const clearSuppressTimer = useCallback(() => {
    if (suppressClickTimerRef.current !== null) {
      window.clearTimeout(suppressClickTimerRef.current);
      suppressClickTimerRef.current = null;
    }
  }, []);

  const finishPress = useCallback(
    (pointerId?: number) => {
      const current = pressRef.current;
      if (!current) {
        if (pointerId === undefined) setPeeking(null);
        return;
      }
      if (pointerId !== undefined && current.pointerId !== pointerId) return;
      clearPressTimer();
      if (current.peekTriggered) {
        suppressClickSlotIdRef.current = current.slotId;
        clearSuppressTimer();
        suppressClickTimerRef.current = window.setTimeout(() => {
          suppressClickSlotIdRef.current = null;
          suppressClickTimerRef.current = null;
        }, SUPPRESS_CLICK_MS);
        setPeeking(null);
      }
      pressRef.current = null;
    },
    [clearPressTimer, clearSuppressTimer],
  );

  // Reset transient expansion/peek state when switching days
  useEffect(() => {
    clearPressTimer();
    clearSuppressTimer();
    pressRef.current = null;
    suppressClickSlotIdRef.current = null;
    setExpandedSlotIds(new Set());
    setPeeking(null);
  }, [day.id, clearPressTimer, clearSuppressTimer]);

  // Global release/cancel listeners while Peek is active so pointer release outside the row closes it
  useEffect(() => {
    if (!peeking) return;
    const onPointerUp = (e: PointerEvent) => finishPress(e.pointerId);
    const onPointerCancel = (e: PointerEvent) => finishPress(e.pointerId);
    const onWindowBlur = () => finishPress();
    const onVisibilityChange = () => {
      if (document.visibilityState !== "visible") finishPress();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") finishPress();
    };

    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerCancel);
    window.addEventListener("blur", onWindowBlur);
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("keydown", onKeyDown);

    return () => {
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerCancel);
      window.removeEventListener("blur", onWindowBlur);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [peeking, finishPress]);

  // Cleanup timers on unmount
  useEffect(() => {
    return () => {
      clearPressTimer();
      clearSuppressTimer();
    };
  }, [clearPressTimer, clearSuppressTimer]);

  const sortedSlots = useMemo(
    () => [...day.slots].sort((a, b) => a.startMinutes - b.startMinutes),
    [day.slots],
  );
  const live = isToday ? getLiveSlotStatus(day, nowMinutes) : null;
  const conflicts = useMemo(() => detectDayConflicts(day.slots), [day.slots]);
  const nonGapConflicts = useMemo(
    () => conflicts.filter((c) => c.kind !== "gap"),
    [conflicts],
  );
  const conflictsBySlot = useMemo(
    () => groupConflictsBySlot(nonGapConflicts),
    [nonGapConflicts],
  );
  const doubleBooked = useMemo(() => findDoubleBooked(day.slots), [day.slots]);
  const doubleBookedPairCount = useMemo(
    () => countDoubleBookedPairs(doubleBooked),
    [doubleBooked],
  );
  const doubleBookedBySlot = useMemo(
    () => groupConflictsBySlot(doubleBooked),
    [doubleBooked],
  );

  const slotMetaMap = useMemo(() => {
    const map = new Map<
      string,
      {
        isRotation: boolean;
        matchedTable: RotationTableData | null;
        slotConflicts: ScheduleConflict[];
        slotDoubleBooked: DoubleBookedConflict[];
        hasDetails: boolean;
      }
    >();
    for (const slot of sortedSlots) {
      const matchedTable = matchRotationTable(slot, day, tables);
      const isRotation = detectRotationSlot(slot) || Boolean(matchedTable);
      const slotConflicts = conflictsBySlot.get(slot.id) ?? [];
      const slotDoubleBooked = doubleBookedBySlot.get(slot.id) ?? [];
      const hasDetails = slotHasExtraDetails(slot, {
        isRotation,
        hasConflict: slotConflicts.length > 0,
        hasDoubleBooked: slotDoubleBooked.length > 0,
      });
      map.set(slot.id, {
        isRotation,
        matchedTable,
        slotConflicts,
        slotDoubleBooked,
        hasDetails,
      });
    }
    return map;
  }, [sortedSlots, day, tables, conflictsBySlot, doubleBookedBySlot]);

  const toggleExpand = (slotId: string) => {
    setExpandedSlotIds((prev) => {
      const next = new Set(prev);
      if (next.has(slotId)) next.delete(slotId);
      else next.add(slotId);
      return next;
    });
  };

  const hasNotes = Boolean(campNotes.trim());
  const hasConflictSummary = nonGapConflicts.length > 0 || doubleBookedPairCount > 0;
  const peekingMeta = peeking ? slotMetaMap.get(peeking.slot.id) : null;
  const peekPlacement = peeking
    ? computePeekPlacement(
        peeking.anchor,
        typeof window === "undefined" ? 844 : window.innerHeight,
        320,
      )
    : null;
  const peekStyle =
    peeking && peekPlacement
      ? peekPlacement.side === "above"
        ? {
            bottom: `${Math.max(12, (typeof window === "undefined" ? 844 : window.innerHeight) - peeking.anchor.top + 10)}px`,
            maxHeight: `min(70dvh, ${Math.max(160, peeking.anchor.top - 22)}px)`,
          }
        : {
            top: `${Math.max(12, peeking.anchor.bottom + 10)}px`,
            maxHeight: `min(70dvh, ${Math.max(160, (typeof window === "undefined" ? 844 : window.innerHeight) - peeking.anchor.bottom - 22)}px)`,
          }
      : undefined;

  return (
    <div
      className="camp-tab-panel space-y-3 motion-reduce:animate-none"
      data-state="active"
      data-testid="schedule-admin-compact-view"
    >
      {hasNotes && (
        <TonalCard className="overflow-hidden">
          <button
            type="button"
            onClick={() => setNotesOpen((open) => !open)}
            aria-expanded={notesOpen}
            data-testid="schedule-camp-notes-toggle"
            className="flex min-h-12 w-full cursor-pointer items-center gap-2 rounded-[28px] px-4 py-2.5 text-left transition-colors hover:bg-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary"
          >
            <StickyNote className="h-4 w-4 shrink-0 text-tonal-primary" aria-hidden="true" />
            <span className="shrink-0 text-sm font-semibold text-foreground">
              {isEn ? "Notes" : "共通備忘"}
            </span>
            <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
              {!notesOpen && campNotes.trim()}
            </span>
            {notesOpen ? (
              <ChevronUp className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            )}
          </button>
          {notesOpen && (
            <div className="px-4 pb-4 pt-1">
              <div className="whitespace-pre-wrap text-sm leading-relaxed text-fg-secondary">
                {campNotes.trim()}
              </div>
            </div>
          )}
        </TonalCard>
      )}

      {hasConflictSummary && (
        <div
          data-testid="schedule-conflict-summary"
          className="flex flex-wrap items-center gap-2 rounded-2xl bg-tonal-alert-soft px-4 py-2.5 text-xs font-medium text-tonal-on-alert-soft"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            {!isEn && "這一天有 "}
            {[
              nonGapConflicts.length > 0
                ? isEn
                  ? `${nonGapConflicts.length} time conflict(s)`
                  : `${nonGapConflicts.length} 筆時間衝突`
                : null,
              doubleBookedPairCount > 0
                ? isEn
                  ? `${doubleBookedPairCount} double-booked assignee(s)`
                  : `${doubleBookedPairCount} 筆人員重複排班`
                : null,
            ]
              .filter(Boolean)
              .join(isEn ? " · " : "、")}
            {isEn ? " on this day." : "。"}
          </span>
        </div>
      )}

      {isToday && (live?.activeSlot || live?.nextSlot) && (
        <div
          data-testid="schedule-live-banner"
          className="flex flex-wrap items-center gap-2 rounded-2xl bg-tonal-primary-soft px-4 py-3 text-sm text-tonal-on-primary-soft"
        >
          <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
          {live.activeSlot ? (
            <span className="font-semibold">
              {isEn ? "Now:" : "進行中："} {live.activeSlot.title || (isEn ? "Untitled" : "未命名時段")}
            </span>
          ) : null}
          {live.nextSlot && typeof live.minutesToNext === "number" ? (
            <span className={cn("tabular-nums", live.activeSlot && "text-xs opacity-85")}>
              {isEn
                ? `Next ${formatMinutesUntil(live.minutesToNext, true)}: ${live.nextSlot.title || "Untitled"}`
                : `接下來（${formatMinutesUntil(live.minutesToNext, false)}）：${live.nextSlot.title || "未命名時段"}`}
            </span>
          ) : null}
        </div>
      )}

      {sortedSlots.length === 0 ? (
        <TonalCard className="px-6 py-12 text-center">
          <p className="text-sm text-muted-foreground">
            {isEn ? "No schedule items for this day yet." : "這一天目前還沒有流程項目。"}
          </p>
        </TonalCard>
      ) : (
        <>
          <TonalCard className="overflow-hidden p-2 sm:p-3">
            <ol className="divide-y divide-foreground/[0.06]">
              {sortedSlots.map((slot) => {
                const isActive = isToday && live?.activeSlot?.id === slot.id;
                const isNext = isToday && !isActive && live?.nextSlot?.id === slot.id;
                const meta = slotMetaMap.get(slot.id)!;
                const showRotationJump = Boolean(
                  meta.matchedTable || slot.rotation?.linkedTableId,
                );
                const colorMeta =
                  SCHEDULE_COLOR_MAP.get(slot.color) ?? SCHEDULE_COLOR_MAP.get("none")!;
                const hasAccent = slot.color !== "none" && !isActive;
                const isExpanded = expandedSlotIds.has(slot.id);
                const hasWarning =
                  meta.slotConflicts.length > 0 || meta.slotDoubleBooked.length > 0;

                return (
                  <li
                    key={slot.id}
                    data-testid={`schedule-compact-slot-${slot.id}`}
                    data-live-state={isActive ? "active" : isNext ? "next" : "idle"}
                    data-expanded={isExpanded ? "true" : "false"}
                    className={cn(
                      "rounded-2xl",
                      hasAccent ? "pl-3 sm:pl-4" : "pl-[15px] sm:pl-[19px]",
                      isActive
                        ? "bg-tonal-primary-soft/80 text-tonal-on-primary-soft"
                        : "hover:bg-surface-container/60",
                      hasAccent && colorMeta.rowAccentClass,
                    )}
                  >
                    <div className="flex items-center gap-2 pr-2 sm:pr-3">
                      <button
                        type="button"
                        data-testid={`schedule-compact-trigger-${slot.id}`}
                        aria-expanded={isExpanded}
                        aria-controls={`schedule-compact-detail-${slot.id}`}
                        onPointerDown={(e) => {
                          if (e.pointerType === "mouse" && e.button !== 0) return;
                          clearPressTimer();
                          const rect = e.currentTarget.getBoundingClientRect();
                          const pointerId = e.pointerId;
                          const timer = window.setTimeout(() => {
                            if (
                              pressRef.current &&
                              pressRef.current.pointerId === pointerId &&
                              pressRef.current.slotId === slot.id
                            ) {
                              pressRef.current.peekTriggered = true;
                              pressRef.current.timer = null;
                              triggerHaptic(10);
                              setPeeking({
                                slot,
                                anchor: {
                                  top: rect.top,
                                  bottom: rect.bottom,
                                  left: rect.left,
                                  width: rect.width,
                                },
                              });
                            }
                          }, PEEK_DELAY_MS);
                          pressRef.current = {
                            pointerId,
                            slotId: slot.id,
                            startX: e.clientX,
                            startY: e.clientY,
                            timer,
                            peekTriggered: false,
                          };
                        }}
                        onPointerMove={(e) => {
                          const current = pressRef.current;
                          if (
                            !current ||
                            current.pointerId !== e.pointerId ||
                            current.peekTriggered
                          ) {
                            return;
                          }
                          if (
                            Math.hypot(e.clientX - current.startX, e.clientY - current.startY) >
                            MOVE_CANCEL_PX
                          ) {
                            clearPressTimer();
                            pressRef.current = null;
                          }
                        }}
                        onPointerUp={(e) => finishPress(e.pointerId)}
                        onPointerCancel={(e) => finishPress(e.pointerId)}
                        onContextMenu={(e) => {
                          if (pressRef.current || peeking) e.preventDefault();
                        }}
                        onClick={() => {
                          if (suppressClickSlotIdRef.current === slot.id) {
                            suppressClickSlotIdRef.current = null;
                            clearSuppressTimer();
                            return;
                          }
                          toggleExpand(slot.id);
                        }}
                        className={cn(
                          "flex min-h-14 min-w-0 flex-1 cursor-pointer select-none items-center gap-3 rounded-2xl py-3 pr-2 text-left [-webkit-touch-callout:none] sm:gap-5",
                          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary",
                        )}
                      >
                        <div className="w-[104px] shrink-0 sm:w-[120px]">
                          <span
                            className={cn(
                              "block text-sm font-semibold tabular-nums leading-snug",
                              isActive ? "text-tonal-on-primary-soft" : "text-foreground",
                            )}
                          >
                            {formatSlotTimeRange(slot)}
                          </span>
                          {slot.durationMinutes !== null && (
                            <span
                              className={cn(
                                "block text-xs tabular-nums leading-4",
                                isActive
                                  ? "text-tonal-on-primary-soft/80"
                                  : "text-muted-foreground",
                              )}
                            >
                              {isEn
                                ? `${slot.durationMinutes} min`
                                : `${slot.durationMinutes} 分`}
                            </span>
                          )}
                          {isActive && (
                            <span className="mt-0.5 inline-flex items-center rounded-full bg-tonal-primary px-2 py-0.5 text-xs font-semibold text-tonal-on-primary">
                              {isEn ? "Now" : "進行中"}
                            </span>
                          )}
                          {isNext && typeof live?.minutesToNext === "number" && (
                            <span className="mt-0.5 inline-flex items-center rounded-full bg-surface-container-high px-2 py-0.5 text-xs font-medium tabular-nums text-fg-secondary">
                              {formatMinutesUntil(live.minutesToNext, isEn)}
                            </span>
                          )}
                        </div>

                        <div className="flex min-w-0 flex-1 items-center justify-between gap-2">
                          <span
                            className={cn(
                              "min-w-0 break-words text-[15px] leading-snug sm:text-base",
                              isActive
                                ? "font-bold text-tonal-on-primary-soft"
                                : "font-medium text-foreground",
                            )}
                          >
                            {slot.title || (isEn ? "Untitled" : "未命名時段")}
                          </span>
                          <span className="flex shrink-0 items-center gap-1.5">
                            {hasWarning && (
                              <AlertTriangle
                                role="img"
                                className="h-3.5 w-3.5 shrink-0 text-tonal-on-alert-soft dark:text-rose-300"
                                aria-label={isEn ? "Conflict" : "衝突提醒"}
                              />
                            )}
                            {meta.hasDetails && (
                              <ChevronDown
                                className={cn(
                                  "h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-150 motion-reduce:transition-none",
                                  isExpanded && "rotate-180",
                                )}
                                aria-hidden="true"
                              />
                            )}
                          </span>
                        </div>
                      </button>

                      {showRotationJump && (
                        <Link
                          href="/admin?tab=tables"
                          data-testid={`schedule-compact-rotation-link-${slot.id}`}
                          className={cn(
                            "inline-flex min-h-11 shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-3 text-xs font-semibold transition-[opacity,transform] duration-150 hover:opacity-90 active:opacity-80 motion-safe:active:scale-[0.97] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary md:min-h-9",
                            isActive
                              ? "bg-tonal-primary text-tonal-on-primary"
                              : "bg-tonal-primary-soft text-tonal-on-primary-soft",
                          )}
                        >
                          <Flag className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>{isEn ? "Stations" : "前往闖關"}</span>
                          <ArrowRight className="h-3 w-3 shrink-0" aria-hidden="true" />
                        </Link>
                      )}
                    </div>

                    {isExpanded && (
                      <div
                        id={`schedule-compact-detail-${slot.id}`}
                        data-testid={`schedule-compact-detail-${slot.id}`}
                        className="select-text pb-3.5 pr-4 pt-1 sm:pl-[140px]"
                      >
                        <SlotDetailContent
                          slot={slot}
                          dayId={day.id}
                          isRotation={meta.isRotation}
                          matchedTable={meta.matchedTable}
                          slotConflicts={meta.slotConflicts}
                          slotDoubleBooked={meta.slotDoubleBooked}
                          hasDetails={meta.hasDetails}
                          interactive
                          isEn={isEn}
                        />
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
          </TonalCard>

          <p className="px-2 text-center text-xs text-muted-foreground">
            {isEn
              ? "Tap to expand details · Hold to peek, release to close"
              : "點一下展開細節 · 長按快覽、放開收回"}
          </p>
        </>
      )}

      {mounted &&
        peeking &&
        peekingMeta &&
        peekPlacement &&
        createPortal(
          <div className="pointer-events-none fixed inset-0 z-[85]">
            <div className="absolute inset-0 bg-black/20 backdrop-blur-[2px] dark:bg-black/45" />
            <m.div
              role="tooltip"
              data-testid="schedule-peek-popover"
              initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.96, y: peekPlacement.side === "above" ? 6 : -6 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              transition={prefersReducedMotion ? { duration: 0 } : M3_SPRING_FAST_SPATIAL}
              style={peekStyle}
              className="pointer-events-auto fixed inset-x-4 mx-auto max-w-md overflow-y-auto rounded-[24px] bg-white/[0.98] p-4 text-foreground shadow-2xl ring-1 ring-foreground/[0.08] dark:bg-popover/[0.98] dark:ring-white/[0.10]"
            >
              <div className="mb-2.5 space-y-0.5 border-b border-foreground/[0.08] pb-2">
                <div className="text-xs font-semibold tabular-nums text-muted-foreground">
                  {formatSlotTimeRange(peeking.slot)}
                </div>
                <div className="break-words text-base font-bold leading-snug text-foreground">
                  {peeking.slot.title || (isEn ? "Untitled" : "未命名時段")}
                </div>
              </div>
              <SlotDetailContent
                slot={peeking.slot}
                dayId={day.id}
                isRotation={peekingMeta.isRotation}
                matchedTable={peekingMeta.matchedTable}
                slotConflicts={peekingMeta.slotConflicts}
                slotDoubleBooked={peekingMeta.slotDoubleBooked}
                hasDetails={peekingMeta.hasDetails}
                interactive={false}
                isEn={isEn}
              />
              <p className="mt-3 border-t border-foreground/[0.06] pt-2 text-center text-xs text-muted-foreground">
                {isEn ? "Release to close" : "放開即可收回"}
              </p>
            </m.div>
          </div>,
          document.body,
        )}
    </div>
  );
}
