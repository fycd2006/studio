"use client";

import Link from "next/link";
import { ArrowRight, Clock, Flag } from "lucide-react";
import type { RotationTableData } from "@/types/plan";
import type { ScheduleDay } from "@/types/schedule";
import { formatMinutesUntil, formatSlotTimeRange, getLiveSlotStatus } from "@/lib/schedule-time";
import { matchRotationTable } from "@/lib/schedule-rotation-bridge";
import { SCHEDULE_COLOR_MAP } from "./schedule-ui-helpers";
import { TonalCard } from "@/components/ui/studio-primitives";
import { cn } from "@/lib/utils";

interface ScheduleCrewViewProps {
  day: ScheduleDay;
  tables: RotationTableData[];
  isToday: boolean;
  nowMinutes: number;
  isEn: boolean;
}

/**
 * Crew-facing ultra-clean timeline.
 * Intentionally renders ONLY Time + Title (plus a direct jump link for linked rotation slots).
 * No location, no assignee, no remarks, no sub-item details.
 */
export function ScheduleCrewView({
  day,
  tables,
  isToday,
  nowMinutes,
  isEn,
}: ScheduleCrewViewProps) {
  const sortedSlots = [...day.slots].sort((a, b) => a.startMinutes - b.startMinutes);
  const live = isToday ? getLiveSlotStatus(day, nowMinutes) : null;

  if (sortedSlots.length === 0) {
    return (
      <TonalCard
        className="camp-tab-panel px-6 py-12 text-center motion-reduce:animate-none"
        data-state="active"
      >
        <p className="text-sm text-muted-foreground">
          {isEn ? "No schedule items for this day yet." : "這一天目前還沒有流程項目。"}
        </p>
      </TonalCard>
    );
  }

  return (
    <div
      className="camp-tab-panel space-y-3 motion-reduce:animate-none"
      data-state="active"
      data-testid="schedule-crew-view"
    >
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

      <TonalCard className="overflow-hidden p-2 sm:p-3">
        <ol className="divide-y divide-foreground/[0.06]">
          {sortedSlots.map((slot) => {
            const isActive = isToday && live?.activeSlot?.id === slot.id;
            const isNext = isToday && !isActive && live?.nextSlot?.id === slot.id;
            const matchedTable = matchRotationTable(slot, day, tables);
            const showRotationJump = Boolean(matchedTable || slot.rotation?.linkedTableId);
            const colorMeta = SCHEDULE_COLOR_MAP.get(slot.color) ?? SCHEDULE_COLOR_MAP.get("none")!;
            const hasAccent = slot.color !== "none" && !isActive;

            return (
              <li
                key={slot.id}
                data-testid={`schedule-crew-slot-${slot.id}`}
                data-live-state={isActive ? "active" : isNext ? "next" : "idle"}
                className={cn(
                  "flex min-h-14 items-center gap-3 rounded-2xl py-3 pr-3 sm:gap-5 sm:pr-4",
                  // 無色標列補上與 3px 左色條等寬的左內距，讓每列時間與文字垂直對齊
                  hasAccent ? "pl-3 sm:pl-4" : "pl-[15px] sm:pl-[19px]",
                  isActive
                    ? "bg-tonal-primary-soft/80 text-tonal-on-primary-soft"
                    : "hover:bg-surface-container/60",
                  hasAccent && colorMeta.rowAccentClass,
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

                <div className="flex min-w-0 flex-1 items-center justify-between gap-2.5">
                  <span
                    className={cn(
                      "min-w-0 break-words text-[15px] leading-snug sm:text-base",
                      isActive ? "font-bold text-tonal-on-primary-soft" : "font-medium text-foreground",
                    )}
                  >
                    {slot.title || (isEn ? "Untitled" : "未命名時段")}
                  </span>

                  {showRotationJump && (
                    <Link
                      href="/admin?tab=tables"
                      data-testid={`schedule-crew-rotation-link-${slot.id}`}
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
              </li>
            );
          })}
        </ol>
      </TonalCard>
    </div>
  );
}
