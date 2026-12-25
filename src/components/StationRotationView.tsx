"use client";

import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Flag, MapPin } from "lucide-react";
import type { LessonPlan, RotationTableData } from "@/types/plan";
import { useAuth } from "@/lib/auth-context";
import { rotationStop, REST, teamInCell } from "@/lib/rotation-itinerary";
import { stationAssignees } from "@/lib/rotation-personnel";
import { cn, stripHtml } from "@/lib/utils";
import { TonalCard, TonalPillButton } from "@/components/ui/studio-primitives";

function pad2(n: number) {
  return String(n).padStart(2, "0");
}

function shortTeamLabel(name: string) {
  const matched = name.normalize("NFKC").match(/\d+/);
  return matched ? `${matched[0]}隊` : name;
}

export function StationRotationView({
  tables,
  plans,
  initialRoundIndex = 0,
}: {
  tables: RotationTableData[];
  plans: LessonPlan[];
  initialRoundIndex?: number;
}) {
  const { member, memberNicknames, nicknameIndex, memberDirectoryReady } = useAuth();
  const [showAll, setShowAll] = useState(false);
  const [focusedRound, setFocusedRound] = useState(Math.max(0, initialRoundIndex));

  useEffect(() => {
    setFocusedRound(Math.max(0, initialRoundIndex));
  }, [initialRoundIndex]);

  const plansById = new Map(plans.map((plan) => [plan.id, plan]));
  const totalStations = tables.reduce((sum, table) => sum + table.stations.length, 0);
  const myStationCount = tables.reduce((sum, table) => {
    return (
      sum +
      table.stations.filter((station) => {
        const linkedPlan = plansById.get(station.id);
        const lead = stationAssignees(station, "lead", linkedPlan, memberNicknames, nicknameIndex);
        const assistant = stationAssignees(station, "assistant", linkedPlan, memberNicknames, nicknameIndex);
        return (
          lead.some((entry) => entry.uid === member?.uid) ||
          assistant.some((entry) => entry.uid === member?.uid)
        );
      }).length
    );
  }, 0);

  const schedule = tables.flatMap((table) => {
    const stations = table.stations.flatMap((station, column) => {
      const linkedPlan = plansById.get(station.id);
      const lead = stationAssignees(station, "lead", linkedPlan, memberNicknames, nicknameIndex);
      const assistant = stationAssignees(station, "assistant", linkedPlan, memberNicknames, nicknameIndex);
      const isLead = lead.some((entry) => entry.uid === member?.uid);
      const isAssistant = assistant.some((entry) => entry.uid === member?.uid);
      return showAll || isLead || isAssistant
        ? [{ station, column, lead, assistant, isLead, isAssistant }]
        : [];
    });
    return stations.length ? [{ table, stations }] : [];
  });

  const maxRounds = tables.reduce((max, table) => Math.max(max, table.rounds.length), 0);
  const clampedGlobalRound = maxRounds > 0 ? Math.max(0, Math.min(focusedRound, maxRounds - 1)) : 0;

  return (
    <section aria-labelledby="station-itinerary-title" className="mx-auto w-full max-w-[920px] space-y-3.5">
      <h2 id="station-itinerary-title" className="sr-only">關卡行程</h2>

      {/* Slim single-row control bar */}
      <div className="flex items-center justify-between gap-2 px-0.5">
        <div role="group" aria-label="關卡篩選" className="inline-flex rounded-full bg-surface-container p-1 gap-0.5">
          <button
            type="button"
            aria-pressed={!showAll}
            onClick={() => setShowAll(false)}
            className={cn(
              "h-8 rounded-full px-3.5 text-xs font-medium transition-colors cursor-pointer tabular-nums",
              !showAll
                ? "bg-tonal-primary-soft text-tonal-on-primary-soft font-semibold"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            我的關卡 ({myStationCount})
          </button>
          <button
            type="button"
            aria-pressed={showAll}
            onClick={() => setShowAll(true)}
            className={cn(
              "h-8 rounded-full px-3.5 text-xs font-medium transition-colors cursor-pointer tabular-nums",
              showAll
                ? "bg-tonal-primary-soft text-tonal-on-primary-soft font-semibold"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            全部 ({totalStations})
          </button>
        </div>

        {maxRounds > 0 && (
          <div className="inline-flex items-center gap-1 text-xs text-muted-foreground">
            <button
              type="button"
              aria-label="上一輪"
              disabled={clampedGlobalRound <= 0}
              onClick={() => setFocusedRound(Math.max(0, clampedGlobalRound - 1))}
              className="flex size-8 items-center justify-center rounded-full bg-surface-container hover:bg-surface-container-high hover:text-foreground disabled:opacity-30 transition-colors cursor-pointer"
            >
              <ChevronLeft className="size-4" aria-hidden="true" />
            </button>
            <span className="px-1.5 tabular-nums">第 {clampedGlobalRound + 1} 輪</span>
            <button
              type="button"
              aria-label="下一輪"
              disabled={clampedGlobalRound >= maxRounds - 1}
              onClick={() => setFocusedRound(Math.min(maxRounds - 1, clampedGlobalRound + 1))}
              className="flex size-8 items-center justify-center rounded-full bg-surface-container hover:bg-surface-container-high hover:text-foreground disabled:opacity-30 transition-colors cursor-pointer"
            >
              <ChevronRight className="size-4" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      {!schedule.length && (
        <TonalCard
          role="status"
          className="flex flex-col items-center justify-center gap-3 px-6 py-12 text-center"
        >
          <div className="flex size-12 items-center justify-center rounded-2xl bg-surface-container-high text-muted-foreground">
            <Flag className="size-5" aria-hidden="true" />
          </div>
          <p className="text-sm text-muted-foreground">
            {!tables.length
              ? "當天尚無闖關表。"
              : showAll
                ? "當天尚未安排關卡。"
                : memberDirectoryReady
                  ? "當天沒有配對到你的關卡。"
                  : "正在載入關主資料…"}
          </p>
          {tables.length > 0 && !showAll && memberDirectoryReady && (
            <TonalPillButton variant="tonal" size="sm" onClick={() => setShowAll(true)}>
              切換至全部關卡
            </TonalPillButton>
          )}
        </TonalCard>
      )}

      {schedule.map(({ table, stations }) => {
        const tableRoundCount = table.rounds.length;
        const rIdx = tableRoundCount > 0 ? Math.max(0, Math.min(focusedRound, tableRoundCount - 1)) : 0;

        return (
          <div key={table.id} className="space-y-2.5">
            {schedule.length > 1 && (
              <div className="px-1 text-xs font-medium text-muted-foreground">
                {table.title || "闖關表"}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {stations.map(({ station, column, lead, assistant, isLead, isAssistant }) => {
                const leadNames = lead.map((entry) => (entry.uid && memberNicknames.get(entry.uid)) || entry.name).join("、");
                const assistantNames = assistant.map((entry) => (entry.uid && memberNicknames.get(entry.uid)) || entry.name).join("、");
                const roleLabel = isLead && isAssistant ? "主 / 副關主" : isLead ? "主關主" : isAssistant ? "副關主" : null;

                return (
                  <TonalCard
                    key={station.id}
                    as="article"
                    className="p-5 sm:p-6 space-y-3"
                  >
                    <header className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="truncate text-lg font-medium tracking-tight text-foreground">
                          {station.name || "未命名關卡"}
                        </h3>
                        {roleLabel && (
                          <span className="shrink-0 rounded-full bg-tonal-primary-soft px-2.5 py-0.5 text-xs font-semibold text-tonal-on-primary-soft">
                            {roleLabel}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                        <span className="inline-flex items-center gap-1 font-medium text-tonal-primary">
                          <MapPin className="size-3.5 shrink-0" aria-hidden="true" />
                          <span>{stripHtml(station.location) || "未填寫"}</span>
                        </span>
                        <span className="text-muted-foreground/50" aria-hidden="true">·</span>
                        <span className="truncate">
                          主 {leadNames || "—"} / 副 {assistantNames || "—"}
                        </span>
                      </div>
                    </header>

                    {!tableRoundCount ? (
                      <p className="py-2 text-xs text-muted-foreground">尚未安排輪次。</p>
                    ) : (
                      <ol className="space-y-0.5">
                        {table.rounds.map((round, index) => {
                          const teams = table.teamOrders.filter(
                            (team) => rotationStop(table, team, index).station?.id === station.id,
                          );
                          const cell = round.cells[column]?.trim() || "";
                          const isRest = [REST, "休息", "輪空"].includes(cell);
                          const knownTeamInCell = !!cell && table.teamOrders.some((team) => teamInCell(cell, team));
                          const isNow = index === rIdx;
                          const isNext = index === rIdx + 1;
                          const fallbackText = isRest ? "休息" : knownTeamInCell ? "待確認" : cell || "待安排";

                          return (
                            <li key={index}>
                              <button
                                type="button"
                                aria-pressed={isNow}
                                onClick={() => setFocusedRound(index)}
                                className={cn(
                                  "flex w-full items-center justify-between gap-2 rounded-2xl px-3.5 text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary",
                                  isNow
                                    ? "py-2.5 bg-tonal-primary-soft/65"
                                    : "py-2 hover:bg-surface-container-high/60",
                                )}
                              >
                                <div className="flex items-center gap-2 text-xs tabular-nums shrink-0">
                                  <span
                                    className={cn(
                                      isNow ? "font-semibold text-tonal-primary" : "text-muted-foreground",
                                    )}
                                  >
                                    R{pad2(index + 1)}
                                  </span>
                                  {isNow ? (
                                    <span className="text-xs font-semibold text-tonal-primary">現在</span>
                                  ) : isNext ? (
                                    <span className="rounded-full bg-surface-container-high px-2 py-0.5 text-xs text-muted-foreground">
                                      下一輪
                                    </span>
                                  ) : null}
                                </div>

                                <span
                                  className={cn(
                                    "truncate text-sm",
                                    teams.length
                                      ? isNow
                                        ? "font-semibold text-foreground"
                                        : "font-medium text-foreground"
                                      : "text-muted-foreground font-normal",
                                  )}
                                >
                                  {teams.length
                                    ? teams.map((team) => shortTeamLabel(team.name)).join(" vs ")
                                    : fallbackText}
                                </span>
                              </button>
                            </li>
                          );
                        })}
                      </ol>
                    )}
                  </TonalCard>
                );
              })}
            </div>
          </div>
        );
      })}
    </section>
  );
}
