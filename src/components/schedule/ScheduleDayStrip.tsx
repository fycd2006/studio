"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
} from "react";
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import type { ScheduleDay, SchedulePhase } from "@/types/schedule";
import {
  dayDescription,
  dayGridColumns,
  dayShortName,
  formatDayChipDate,
  formatDayDate,
} from "@/lib/schedule-days";
import { formatPhaseLabel } from "./schedule-ui-helpers";
import { ResponsiveSheetDialog, TonalPillButton } from "@/components/ui/studio-primitives";
import { cn } from "@/lib/utils";

interface ScheduleDayStripProps {
  days: ScheduleDay[];
  activeDayId: string | null;
  todayDayId: string | null;
  canAddDay: boolean;
  compact?: boolean;
  isEn: boolean;
  onSelectDay: (dayId: string) => void;
  onAddDay: () => void;
}

export function ScheduleDayStrip({
  days,
  activeDayId,
  todayDayId,
  canAddDay,
  compact = false,
  isEn,
  onSelectDay,
  onAddDay,
}: ScheduleDayStripProps) {
  const [allDaysOpen, setAllDaysOpen] = useState(false);
  const tablistRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const [scrollEdges, setScrollEdges] = useState({
    left: false,
    right: false,
  });

  const useCompactBar = Boolean(compact && days.length > 5);
  const isManyDays = days.length > 10;
  const showMobileScroller = isManyDays && !useCompactBar;
  const showAllDaysSheet = useCompactBar || isManyDays;

  const hasMultiplePhases = useMemo(() => {
    const phases = new Set(days.map((d) => d.phase));
    return phases.size > 1;
  }, [days]);

  const activeIndex = useMemo(() => {
    const idx = days.findIndex((d) => d.id === activeDayId);
    return idx >= 0 ? idx : 0;
  }, [days, activeDayId]);

  const activeDay = days[activeIndex] ?? null;

  const activeDescription = useMemo(
    () => (activeDay ? dayDescription(activeDay) : ""),
    [activeDay],
  );

  // 超過 10 天切換為手機水平捲動列時，自動將選中的日期捲到可視範圍內（只捲水平，不動頁面垂直位置）
  useEffect(() => {
    if (!showMobileScroller || !activeDay) return;
    const container = tablistRef.current;
    const tab = tabRefs.current.get(activeDay.id);
    if (!container || !tab) return;
    if (container.scrollWidth <= container.clientWidth) return;

    const targetLeft =
      tab.offsetLeft - Math.max(0, (container.clientWidth - tab.offsetWidth) / 2);
    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    container.scrollTo({
      left: Math.max(0, targetLeft),
      behavior: reducedMotion ? "auto" : "smooth",
    });
  }, [showMobileScroller, activeDay, days.length]);

  useEffect(() => {
    const container = tablistRef.current;
    if (!showMobileScroller || !container) return;

    const updateEdges = () => {
      const maxScroll = Math.max(
        0,
        container.scrollWidth - container.clientWidth,
      );
      const left = container.scrollLeft > 1;
      const right = maxScroll - container.scrollLeft > 1;

      setScrollEdges((prev) =>
        prev.left === left && prev.right === right
          ? prev
          : { left, right },
      );
    };

    updateEdges();

    const observer = new ResizeObserver(updateEdges);
    observer.observe(container);
    for (const tab of tabRefs.current.values()) {
      observer.observe(tab);
    }

    container.addEventListener("scroll", updateEdges, { passive: true });

    return () => {
      observer.disconnect();
      container.removeEventListener("scroll", updateEdges);
    };
  }, [showMobileScroller, days, isEn]);

  // 「全部日期」抽屜依階段連續區段分組（組員精簡列或超過 10 天時使用）
  const phaseGroups = useMemo(() => {
    if (!showAllDaysSheet) return [];
    const groups: { phase: SchedulePhase; items: ScheduleDay[] }[] = [];
    for (const day of days) {
      const last = groups[groups.length - 1];
      if (last && last.phase === day.phase) {
        last.items.push(day);
      } else {
        groups.push({ phase: day.phase, items: [day] });
      }
    }
    return groups;
  }, [days, showAllDaysSheet]);

  if (days.length === 0 || !activeDay) return null;

  const cols = dayGridColumns(days.length);
  const gapRem = (cols - 1) * 0.25;
  // 英文集訓／駐站字元較寬，放大最小欄寬讓格線自動降欄而不截斷
  const needsWiderMinCol =
    isEn &&
    days.some(
      (d) =>
        !d.campDayKey?.trim() &&
        (d.phase === "training" || d.phase === "stationing"),
    );
  const minColRem = needsWiderMinCol ? 5.5 : 3.25;

  const mdGapRem = (days.length - 1) * 0.25;
  const smGridCols = `repeat(auto-fit, minmax(max(${minColRem}rem, calc((100% - ${gapRem}rem) / ${cols})), 1fr))`;
  // md 以上單排最多容納全部天數（每欄至少 3.75rem），不夠寬自動換行；欄寬上限約 7rem 且靠左對齊
  const mdGridCols = `repeat(auto-fill, minmax(min(6.75rem, max(3.75rem, calc((100% - ${mdGapRem}rem) / ${days.length} - 0.02rem))), 1fr))`;

  const gridStyle = {
    "--day-cols-sm": smGridCols,
    "--day-cols-md": mdGridCols,
  } as CSSProperties;

  const handleTabKeyDown = (e: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex: number | null = null;
    if (e.key === "ArrowRight") {
      nextIndex = (index + 1) % days.length;
    } else if (e.key === "ArrowLeft") {
      nextIndex = (index - 1 + days.length) % days.length;
    } else if (e.key === "Home") {
      nextIndex = 0;
    } else if (e.key === "End") {
      nextIndex = days.length - 1;
    }
    if (nextIndex === null) return;
    e.preventDefault();
    const target = days[nextIndex];
    if (!target) return;
    onSelectDay(target.id);
    tabRefs.current.get(target.id)?.focus({
      preventScroll: showMobileScroller,
    });
  };

  const activeShortName = dayShortName(activeDay, days, isEn);
  const activeChipDate = formatDayChipDate(activeDay.date, isEn);
  const activeFullDate = formatDayDate(activeDay.date, isEn);
  const activeFullLabel = activeFullDate
    ? `${activeFullDate} ${activeDay.label}`
    : activeDay.label;
  const activeIsToday = activeDay.id === todayDayId;
  const hasPrev = activeIndex > 0;
  const hasNext = activeIndex < days.length - 1;

  const tablistNode = (
    <div
      ref={tablistRef}
      role="tablist"
      aria-label={isEn ? "Schedule days" : "選擇流程日期"}
      style={gridStyle}
      className={cn(
        showMobileScroller
          ? "no-scrollbar relative flex min-w-0 items-center gap-1.5 overflow-x-auto overscroll-x-contain px-1 py-1 md:flex md:flex-wrap md:gap-1 md:overflow-visible md:p-0"
          : useCompactBar
            ? "hidden min-w-0 flex-1 gap-1 md:flex md:flex-wrap md:items-center"
            : "grid min-w-0 flex-1 grid-cols-[var(--day-cols-sm)] gap-1 md:flex md:flex-wrap md:items-center",
      )}
    >
      {days.map((day, index) => {
        const selected = activeDay.id === day.id;
        const isTodayPill = day.id === todayDayId;
        const shortName = dayShortName(day, days, isEn);
        const chipDate = formatDayChipDate(day.date, isEn);
        const fullDateText = formatDayDate(day.date, isEn);
        const fullLabel = fullDateText ? `${fullDateText} ${day.label}` : day.label;

        return (
          <button
            key={day.id}
            ref={(el) => {
              if (el) tabRefs.current.set(day.id, el);
              else tabRefs.current.delete(day.id);
            }}
            type="button"
            role="tab"
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            data-testid={`schedule-day-pill-${day.id}`}
            aria-label={fullLabel}
            title={fullLabel}
            onClick={() => onSelectDay(day.id)}
            onKeyDown={(e) => handleTabKeyDown(e, index)}
            className={cn(
              "relative inline-flex h-12 min-w-0 cursor-pointer flex-col items-center justify-center rounded-2xl px-1 text-center transition-[background-color,color,opacity,transform] duration-150 ease-camp-enter active:opacity-85 motion-safe:active:scale-[0.97] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background sm:px-1.5",
              "md:h-10 md:flex-row md:gap-1.5 md:rounded-none md:rounded-t-lg md:bg-transparent md:px-2.5 md:shadow-none md:hover:bg-surface-container/60",
              showMobileScroller && "min-w-[4.25rem] shrink-0 md:min-w-0",
              selected
                ? "bg-tonal-primary text-tonal-on-primary shadow-sm motion-safe:animate-[camp-fade-in_160ms_ease-out] motion-reduce:animate-none md:bg-transparent md:text-foreground md:after:absolute md:after:inset-x-1 md:after:bottom-0 md:after:h-[2px] md:after:rounded-full md:after:bg-tonal-primary md:after:content-['']"
                : "bg-surface-container text-foreground hover:bg-surface-container-high md:text-muted-foreground md:hover:text-foreground",
            )}
          >
            {chipDate && (
              <span
                className={cn(
                  "whitespace-nowrap text-xs leading-tight tabular-nums",
                  selected
                    ? "text-tonal-on-primary/80 md:text-muted-foreground"
                    : "text-muted-foreground",
                )}
              >
                {chipDate}
              </span>
            )}
            <span className="inline-flex max-w-full items-center justify-center gap-1">
              {isTodayPill && (
                <span
                  data-testid="schedule-today-badge"
                  className={cn(
                    "h-1.5 w-1.5 shrink-0 rounded-full",
                    selected ? "bg-tonal-on-primary md:bg-tonal-primary" : "bg-tonal-primary",
                  )}
                >
                  <span className="sr-only">
                    {isEn ? "Today" : "今天"}
                  </span>
                </span>
              )}
              <span
                className={cn(
                  "text-sm leading-tight",
                  selected ? "font-semibold" : "font-semibold md:font-medium",
                  day.phase === "other"
                    ? "min-w-0 truncate"
                    : "whitespace-nowrap",
                )}
              >
                {shortName}
              </span>
            </span>
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="mt-4">
      {useCompactBar && (
        <div className="flex items-center gap-1.5 md:hidden">
          <button
            type="button"
            data-testid="schedule-day-prev"
            disabled={!hasPrev}
            onClick={() => {
              if (hasPrev) onSelectDay(days[activeIndex - 1].id);
            }}
            aria-label={isEn ? "Previous day" : "前一天"}
            title={isEn ? "Previous day" : "前一天"}
            className="flex h-12 w-11 shrink-0 cursor-pointer items-center justify-center rounded-2xl bg-surface-container text-foreground transition-colors duration-150 enabled:hover:bg-surface-container-high disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
          >
            <ChevronLeft className="h-4 w-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            data-testid="schedule-day-current"
            aria-haspopup="dialog"
            aria-expanded={allDaysOpen}
            aria-label={
              isEn
                ? `${activeFullLabel}, All days`
                : `${activeFullLabel}，全部日期`
            }
            title={activeFullLabel}
            onClick={() => setAllDaysOpen(true)}
            className="inline-flex h-12 min-w-0 flex-1 cursor-pointer items-center justify-center gap-1 rounded-2xl bg-tonal-primary px-2 text-tonal-on-primary shadow-sm transition-colors duration-150 hover:opacity-90 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary sm:px-3"
          >
            {activeIsToday && (
              <span
                data-testid="schedule-today-badge"
                className="h-1.5 w-1.5 shrink-0 rounded-full bg-tonal-on-primary"
              >
                <span className="sr-only">{isEn ? "Today" : "今天"}</span>
              </span>
            )}
            {activeChipDate && (
              <>
                <span className="shrink-0 whitespace-nowrap text-xs tabular-nums text-tonal-on-primary/80">
                  {activeChipDate}
                </span>
                <span
                  aria-hidden="true"
                  className="shrink-0 text-xs text-tonal-on-primary/80"
                >
                  ·
                </span>
              </>
            )}
            <span
              key={activeDay.id}
              className={cn(
                "text-sm font-semibold leading-tight motion-safe:animate-[camp-fade-in_160ms_ease-out] motion-reduce:animate-none",
                activeDay.phase === "other"
                  ? "min-w-0 truncate"
                  : "shrink-0 whitespace-nowrap",
              )}
            >
              {activeShortName}
            </span>
            <ChevronDown
              className="h-3.5 w-3.5 shrink-0 text-tonal-on-primary/80"
              aria-hidden="true"
            />
          </button>

          <button
            type="button"
            data-testid="schedule-day-next"
            disabled={!hasNext}
            onClick={() => {
              if (hasNext) onSelectDay(days[activeIndex + 1].id);
            }}
            aria-label={isEn ? "Next day" : "後一天"}
            title={isEn ? "Next day" : "後一天"}
            className="flex h-12 w-11 shrink-0 cursor-pointer items-center justify-center rounded-2xl bg-surface-container text-foreground transition-colors duration-150 enabled:hover:bg-surface-container-high disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
          >
            <ChevronRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}

      <div
        className={cn(
          "items-start gap-1.5 md:items-center md:border-b md:border-foreground/[0.09]",
          useCompactBar ? "hidden md:flex" : "flex",
        )}
      >
        {showMobileScroller ? (
          <div className="relative min-w-0 flex-1">
            {tablistNode}
            <div
              aria-hidden="true"
              className={cn(
                "pointer-events-none absolute inset-y-0 left-0 z-10 w-5 bg-gradient-to-r from-background to-transparent transition-opacity duration-150 motion-reduce:transition-none md:hidden",
                scrollEdges.left ? "opacity-100" : "opacity-0",
              )}
            />
            <div
              aria-hidden="true"
              className={cn(
                "pointer-events-none absolute inset-y-0 right-0 z-10 w-5 bg-gradient-to-l from-background to-transparent transition-opacity duration-150 motion-reduce:transition-none md:hidden",
                scrollEdges.right ? "opacity-100" : "opacity-0",
              )}
            />
          </div>
        ) : (
          tablistNode
        )}

        {showMobileScroller && (
          <button
            type="button"
            data-testid="schedule-all-days"
            onClick={() => setAllDaysOpen(true)}
            aria-haspopup="dialog"
            aria-expanded={allDaysOpen}
            aria-label={isEn ? "All days" : "全部日期"}
            title={isEn ? "All days" : "全部日期"}
            className="flex h-12 w-11 shrink-0 cursor-pointer items-center justify-center rounded-2xl bg-surface-container text-foreground transition-colors duration-150 hover:bg-surface-container-high motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary md:hidden"
          >
            <CalendarDays className="h-4 w-4" aria-hidden="true" />
          </button>
        )}

        {canAddDay && (
          <button
            type="button"
            data-testid="schedule-add-day-btn"
            onClick={onAddDay}
            aria-label={isEn ? "Add Day" : "新增一天"}
            title={isEn ? "Add Day" : "新增一天"}
            className="inline-flex h-12 w-11 shrink-0 cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-2xl bg-surface-container-high text-xs font-semibold text-foreground transition-colors duration-150 hover:bg-surface-container-hover motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary md:h-8 md:w-auto md:rounded-lg md:bg-transparent md:px-2.5 md:font-medium md:text-muted-foreground md:hover:bg-surface-container md:hover:text-foreground"
          >
            <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span className="hidden lg:inline">{isEn ? "Add Day" : "新增一天"}</span>
          </button>
        )}
      </div>

      {activeDescription && (
        <p
          data-testid="schedule-day-description"
          className="mt-2 line-clamp-2 text-sm text-muted-foreground"
        >
          {activeDescription}
        </p>
      )}

      {showAllDaysSheet && (
        <ResponsiveSheetDialog
          open={allDaysOpen}
          onOpenChange={setAllDaysOpen}
          title={isEn ? "All days" : "全部日期"}
          maxWidthClass="max-w-md"
        >
          <div className="space-y-4 pb-2">
            {phaseGroups.map((group, groupIdx) => (
              <div key={`${group.phase}-${groupIdx}`} className="space-y-2">
                {hasMultiplePhases && (
                  <p className="text-xs font-semibold text-muted-foreground">
                    {formatPhaseLabel(group.phase, isEn)}
                  </p>
                )}
                <div className="grid grid-cols-3 gap-2">
                  {group.items.map((day) => {
                    const selected = activeDay.id === day.id;
                    const isTodayCard = day.id === todayDayId;
                    const chipDate = formatDayChipDate(day.date, isEn);
                    const shortName = dayShortName(day, days, isEn);
                    const desc = dayDescription(day);
                    return (
                      <button
                        key={day.id}
                        type="button"
                        aria-pressed={selected}
                        data-testid={`schedule-all-day-${day.id}`}
                        onClick={() => {
                          onSelectDay(day.id);
                          setAllDaysOpen(false);
                        }}
                        className={cn(
                          "flex min-h-14 cursor-pointer flex-col items-start justify-center rounded-2xl px-2.5 py-2 text-left transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary",
                          selected
                            ? "bg-tonal-primary text-tonal-on-primary"
                            : "bg-surface-container text-foreground hover:bg-surface-container-high",
                        )}
                      >
                        {chipDate && (
                          <span
                            className={cn(
                              "text-xs tabular-nums",
                              selected
                                ? "text-tonal-on-primary/80"
                                : "text-muted-foreground",
                            )}
                          >
                            {chipDate}
                          </span>
                        )}
                        <span className="inline-flex max-w-full items-center gap-1">
                          {isTodayCard && (
                            <span
                              className={cn(
                                "h-1.5 w-1.5 shrink-0 rounded-full",
                                selected ? "bg-tonal-on-primary" : "bg-tonal-primary",
                              )}
                            >
                              <span className="sr-only">
                                {isEn ? "Today" : "今天"}
                              </span>
                            </span>
                          )}
                          <span className="min-w-0 truncate text-sm font-semibold">
                            {shortName}
                          </span>
                        </span>
                        <span
                          className={cn(
                            "max-w-full truncate text-xs tabular-nums",
                            selected
                              ? "text-tonal-on-primary/80"
                              : "text-muted-foreground",
                          )}
                        >
                          {desc ||
                            (isEn
                              ? `${day.slots.length} slots`
                              : `${day.slots.length} 段`)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}

            {canAddDay && (
              <TonalPillButton
                variant="tonal"
                size="md"
                onClick={() => {
                  setAllDaysOpen(false);
                  onAddDay();
                }}
                className="min-h-11 w-full"
              >
                <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{isEn ? "Add Day" : "新增一天"}</span>
              </TonalPillButton>
            )}
          </div>
        </ResponsiveSheetDialog>
      )}
    </div>
  );
}
