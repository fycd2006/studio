"use client";

import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Flag, MapPin } from "lucide-react";
import type { LessonPlan, RotationTableData } from "@/types/plan";
import { useAuth } from "@/lib/auth-context";
import { rotationStop, REST, teamInCell } from "@/lib/rotation-itinerary";
import { stationAssignees } from "@/lib/rotation-personnel";
import { cn, stripHtml } from "@/lib/utils";
import { Button } from "@/components/ui/button";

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
        <div role="group" aria-label="關卡篩選" className="inline-flex rounded-lg bg-stone-900/[0.05] dark:bg-white/[0.06] p-0.5">
          <button
            type="button"
            aria-pressed={!showAll}
            onClick={() => setShowAll(false)}
            className={cn(
              "h-7 rounded-md px-3 text-xs font-medium transition-all cursor-pointer",
              !showAll
                ? "bg-white dark:bg-[#1E252A] text-foreground shadow-xs"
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
              "h-7 rounded-md px-3 text-xs font-medium transition-all cursor-pointer",
              showAll
                ? "bg-white dark:bg-[#1E252A] text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            全部 ({totalStations})
          </button>
        </div>

        {maxRounds > 0 && (
          <div className="inline-flex items-center gap-1 font-mono text-xs text-muted-foreground">
            <button
              type="button"
              aria-label="上一輪"
              disabled={clampedGlobalRound <= 0}
              onClick={() => setFocusedRound(Math.max(0, clampedGlobalRound - 1))}
              className="flex size-7 items-center justify-center rounded-md bg-stone-900/[0.05] dark:bg-white/[0.06] hover:text-foreground disabled:opacity-30 transition-colors cursor-pointer"
            >
              <ChevronLeft className="size-3.5" />
            </button>
            <span className="px-1.5 tabular-nums">第 {clampedGlobalRound + 1} 輪</span>
            <button
              type="button"
              aria-label="下一輪"
              disabled={clampedGlobalRound >= maxRounds - 1}
              onClick={() => setFocusedRound(Math.min(maxRounds - 1, clampedGlobalRound + 1))}
              className="flex size-7 items-center justify-center rounded-md bg-stone-900/[0.05] dark:bg-white/[0.06] hover:text-foreground disabled:opacity-30 transition-colors cursor-pointer"
            >
              <ChevronRight className="size-3.5" />
            </button>
          </div>
        )}
      </div>

      {!schedule.length && (
        <div
          role="status"
          className="flex flex-col items-center justify-center gap-3 rounded-xl border-none bg-white dark:bg-[#14191C] shadow-sm px-6 py-12 text-center"
        >
          <div className="flex size-10 items-center justify-center rounded-md bg-[#F2EFE9] dark:bg-[#0D1214] text-muted-foreground">
            <Flag className="size-4" aria-hidden="true" />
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
            <Button type="button" variant="secondary" size="sm" onClick={() => setShowAll(true)} className="rounded-md text-xs">
              切換至全部關卡
            </Button>
          )}
        </div>
      )}

      {schedule.map(({ table, stations }) => {
        const tableRoundCount = table.rounds.length;
        const rIdx = tableRoundCount > 0 ? Math.max(0, Math.min(focusedRound, tableRoundCount - 1)) : 0;

        return (
          <div key={table.id} className="space-y-2.5">
            {schedule.length > 1 && (
              <div className="px-1 font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
                {table.title || "闖關表"}
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {stations.map(({ station, column, lead, assistant, isLead, isAssistant }) => {
                const leadNames = lead.map((entry) => (entry.uid && memberNicknames.get(entry.uid)) || entry.name).join("、");
                const assistantNames = assistant.map((entry) => (entry.uid && memberNicknames.get(entry.uid)) || entry.name).join("、");
                const roleLabel = isLead && isAssistant ? "主 / 副關主" : isLead ? "主關主" : isAssistant ? "副關主" : null;

                return (
                  <article
                    key={station.id}
                    className="rounded-xl border-none bg-white dark:bg-[#14191C] shadow-sm dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_14px_36px_rgba(0,0,0,0.45)] p-5 space-y-3"
                  >
                    <header className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="truncate text-lg font-medium tracking-tight text-foreground">
                          {station.name || "未命名關卡"}
                        </h3>
                        {roleLabel && (
                          <span className="shrink-0 rounded-sm bg-orange-500/12 dark:bg-orange-500/20 px-2 py-0.5 font-mono text-[11px] font-semibold text-orange-600 dark:text-orange-400">
                            {roleLabel}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                        <span className="inline-flex items-center gap-1 font-medium text-orange-600 dark:text-orange-400">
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
                                  "flex w-full items-center justify-between gap-2 rounded-md px-3 text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                  isNow
                                    ? "py-2.5 bg-orange-500/[0.06] dark:bg-orange-500/10"
                                    : "py-2 hover:bg-stone-500/[0.03] dark:hover:bg-white/[0.03]",
                                )}
                              >
                                <div className="flex items-center gap-2 font-mono text-xs shrink-0">
                                  {isNow && (
                                    <span className="inline-block size-1.5 rotate-45 bg-orange-500 shrink-0" aria-hidden="true" />
                                  )}
                                  <span
                                    className={cn(
                                      isNow ? "font-semibold text-orange-600 dark:text-orange-400" : "text-muted-foreground",
                                    )}
                                  >
                                    R{pad2(index + 1)}
                                  </span>
                                  {isNow ? (
                                    <span className="text-[11px] font-semibold text-orange-600 dark:text-orange-400">現在</span>
                                  ) : isNext ? (
                                    <span className="rounded-sm bg-[#F2EFE9] dark:bg-[#0D1214] px-1.5 py-0.5 font-sans text-[11px] text-muted-foreground">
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
                  </article>
                );
              })}
            </div>
          </div>
        );
      })}
    </section>
  );
}
