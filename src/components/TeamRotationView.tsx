"use client";

import { useEffect, useState } from "react";
import { Check, ChevronDown, ChevronLeft, ChevronRight, Coffee, MapPin } from "lucide-react";
import type { RotationTableData } from "@/types/plan";
import { cn, stripHtml } from "@/lib/utils";
import { rotationStop, teamKey } from "@/lib/rotation-itinerary";
import { TonalCard } from "@/components/ui/studio-primitives";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface Choice {
  id: string;
  name: string;
  matchByName?: boolean;
}

function readChoice(key: string): Choice | null {
  try {
    const value = JSON.parse(localStorage.getItem(key) || "null");
    return typeof value?.id === "string" && typeof value.name === "string" ? value : null;
  } catch {
    return null;
  }
}

function findTeam<T extends Choice>(teams: T[], choice: Choice) {
  const sameId = teams.find((team) => team.id === choice.id);
  if (sameId) return sameId;
  if (choice.matchByName === false) return undefined;
  const matches = teams.filter((team) => team.matchByName !== false && teamKey(team.name) === teamKey(choice.name));
  return matches.length === 1 ? matches[0] : undefined;
}

function pad2(n: number) {
  return String(n).padStart(2, "0");
}

function shortTeamLabel(name: string) {
  const matched = name.normalize("NFKC").match(/\d+/);
  return matched ? `${matched[0]}隊` : name;
}

export function TeamRotationView({
  tables,
  storageKey,
  initialRoundIndex = 0,
}: {
  tables: RotationTableData[];
  storageKey: string;
  initialRoundIndex?: number;
}) {
  const [choice, setChoice] = useState<Choice | null>(null);
  const [focusedRound, setFocusedRound] = useState(Math.max(0, initialRoundIndex));
  const [teamDialogOpen, setTeamDialogOpen] = useState(false);

  useEffect(() => setChoice(readChoice(storageKey)), [storageKey]);
  useEffect(() => {
    setFocusedRound(Math.max(0, initialRoundIndex));
  }, [initialRoundIndex]);

  const ambiguousNames = new Set<string>();
  for (const table of tables) {
    const seen = new Set<string>();
    for (const team of table.teamOrders) {
      const key = teamKey(team.name);
      if (seen.has(key)) ambiguousNames.add(key);
      seen.add(key);
    }
  }

  const options: (Choice & { label: string })[] = [];
  for (const table of tables) {
    table.teamOrders.forEach((team, index) => {
      const matchByName = !ambiguousNames.has(teamKey(team.name));
      const candidate = { id: team.id, name: team.name, matchByName };
      if (findTeam(options, candidate)) return;
      const label = matchByName ? team.name : `${team.name}（${table.title} · 第 ${index + 1} 列）`;
      options.push({ ...candidate, label });
    });
  }
  const selected = choice && findTeam(options, choice);

  const selectTeam = (next: Choice) => {
    setChoice(next);
    setTeamDialogOpen(false);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      /* Keep the selection for this visit. */
    }
  };

  if (!tables.length || !options.length) {
    return (
      <section aria-labelledby="team-itinerary-title" className="mx-auto w-full max-w-[680px]">
        <TonalCard className="px-6 py-14 text-center space-y-2.5">
          <h2 id="team-itinerary-title" className="text-lg font-medium tracking-tight text-foreground">
            {!tables.length ? "當天尚無闖關表" : "當天尚未安排小隊"}
          </h2>
          <p className="text-xs text-muted-foreground">
            {!tables.length ? "活動組發布排程後，這裡將自動顯示各小隊行程。" : "請管理員於完整總表新增小隊。"}
          </p>
        </TonalCard>
      </section>
    );
  }

  if (!selected) {
    return (
      <section aria-labelledby="team-itinerary-title" className="mx-auto w-full max-w-[520px]">
        <TonalCard className="p-6 space-y-4">
          <div className="space-y-1">
            <h2 id="team-itinerary-title" className="font-headline text-xl font-bold tracking-[-0.02em] text-foreground">
              選擇你的小隊
            </h2>
            <p className="text-xs text-muted-foreground">
              選擇後將在這台裝置記住，下次打開直接顯示行程。
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            {options.map((option, idx) => (
              <button
                key={option.id}
                type="button"
                onClick={() => selectTeam(option)}
                className="group flex min-h-[56px] items-center justify-between gap-2 rounded-2xl bg-surface-container/75 px-4 py-3 text-left transition-[background-color,color,transform,box-shadow] duration-150 hover:bg-tonal-primary-soft active:scale-[0.98] motion-reduce:transition-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary dark:bg-surface-container-high dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.10)] dark:hover:bg-tonal-primary-soft"
              >
                <span className="inline-flex min-w-0 items-center gap-3">
                  <span className="font-headline text-sm font-semibold tabular-nums text-tonal-primary">
                    {pad2(idx + 1)}
                  </span>
                  <span className="truncate text-sm font-semibold text-foreground">
                    {option.label}
                  </span>
                </span>
                <ChevronRight
                  className="h-4 w-4 shrink-0 text-fg-secondary opacity-75 transition-[opacity,transform] duration-150 group-hover:translate-x-0.5 group-hover:opacity-100 motion-reduce:transition-none"
                  aria-hidden="true"
                />
              </button>
            ))}
          </div>
        </TonalCard>
      </section>
    );
  }

  return (
    <section aria-labelledby="team-itinerary-title" className="mx-auto w-full max-w-[680px] space-y-4">
      <h2 id="team-itinerary-title" className="sr-only">小隊行程</h2>

      {tables.map((table) => {
        const team = findTeam(table.teamOrders, selected);
        if (!team) return null;

        const roundCount = table.rounds.length;
        const rIdx = roundCount > 0 ? Math.max(0, Math.min(focusedRound, roundCount - 1)) : 0;
        const curStop = roundCount > 0 ? rotationStop(table, team, rIdx) : null;
        const isRest = curStop ? !curStop.station && curStop.label === "休息" : false;
        const opponentText = curStop?.detail ? curStop.detail.replace(/^vs\.?\s*/i, "") : "";
        const leadText = curStop?.station ? stripHtml(curStop.station.lead) : "";
        const assistantText = curStop?.station ? stripHtml(curStop.station.assistant) : "";
        const locationText = curStop?.station ? stripHtml(curStop.station.location) : "";

        return (
          <div key={table.id} className="space-y-3">
            {tables.length > 1 && (
              <div className="px-1 text-xs font-medium text-muted-foreground">
                {table.title || "闖關表"}
              </div>
            )}

            {/* Compact Hero Focus Card */}
            <TonalCard as="article" className="p-5 sm:px-7 sm:py-6 space-y-3.5">
              {/* Header + Progress Track */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-xs font-semibold tabular-nums text-tonal-primary truncate">
                      {roundCount > 0 ? `第 ${rIdx + 1} 輪` : "待機中"}
                    </span>
                    {roundCount > 1 && (
                      <div className="inline-flex items-center gap-1 ml-0.5 shrink-0">
                        <button
                          type="button"
                          aria-label="上一輪"
                          disabled={rIdx <= 0}
                          onClick={() => setFocusedRound(Math.max(0, rIdx - 1))}
                          className="flex size-7 items-center justify-center rounded-full bg-surface-container-high text-muted-foreground hover:text-foreground disabled:opacity-30 transition-colors cursor-pointer"
                        >
                          <ChevronLeft className="size-3.5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          aria-label="下一輪"
                          disabled={rIdx >= roundCount - 1}
                          onClick={() => setFocusedRound(Math.min(roundCount - 1, rIdx + 1))}
                          className="flex size-7 items-center justify-center rounded-full bg-surface-container-high text-muted-foreground hover:text-foreground disabled:opacity-30 transition-colors cursor-pointer"
                        >
                          <ChevronRight className="size-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    aria-haspopup="dialog"
                    onClick={() => setTeamDialogOpen(true)}
                    className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-tonal-primary px-3.5 text-xs font-semibold text-tonal-on-primary hover:opacity-90 transition-opacity cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
                  >
                    <span className="max-w-[120px] truncate">{selected.label}</span>
                    <ChevronDown className="size-3.5 shrink-0 opacity-80" aria-hidden="true" />
                  </button>
                </div>

                {roundCount > 0 && (
                  <div className="flex items-center gap-1.5" aria-hidden="true">
                    {table.rounds.map((_, i) => (
                      <div
                        key={i}
                        className={cn(
                          "h-[3px] flex-1 rounded-full transition-colors duration-200 motion-reduce:transition-none",
                          i === rIdx
                            ? "bg-tonal-primary"
                            : i < rIdx
                              ? "bg-tonal-primary/35"
                              : "bg-foreground/10",
                        )}
                      />
                    ))}
                  </div>
                )}
              </div>

              {/* Hero Content */}
              <div className="pt-0.5">
                {!roundCount ? (
                  <p className="py-2 text-sm text-muted-foreground">尚未安排輪次。</p>
                ) : curStop?.station ? (
                  <div className="space-y-1.5">
                    <h3 className="text-[28px] sm:text-[34px] font-medium tracking-[-0.025em] leading-[1.12] text-foreground break-words">
                      {curStop.label}
                    </h3>
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs sm:text-sm">
                      <span className="inline-flex items-center gap-1 font-medium text-tonal-primary">
                        <MapPin className="size-3.5 shrink-0" aria-hidden="true" />
                        <span>{locationText || "地點待填"}</span>
                      </span>
                      {opponentText && (
                        <>
                          <span className="text-muted-foreground/60" aria-hidden="true">·</span>
                          <span className="font-semibold text-foreground">對手 {opponentText}</span>
                        </>
                      )}
                      <span className="hidden sm:inline text-muted-foreground/60" aria-hidden="true">·</span>
                      <span className="w-full sm:w-auto text-xs sm:text-sm text-muted-foreground">
                        主 {leadText || "—"} / 副 {assistantText || "—"}
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-3 py-1">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-surface-container-high text-muted-foreground">
                      <Coffee className="size-4" aria-hidden="true" />
                    </span>
                    <div>
                      <h3 className="text-[24px] sm:text-[28px] font-medium tracking-tight text-foreground">
                        {curStop?.label || "待安排"}
                      </h3>
                      <p className="text-xs text-muted-foreground">
                        {isRest ? "補水整隊，準備下一輪" : curStop?.detail || "尚未指派關卡"}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </TonalCard>

            {/* Unified Journey List */}
            {roundCount > 0 && (
              <TonalCard as="div" className="overflow-hidden py-1">
                <ol>
                  {table.rounds.map((_, i) => {
                    const stop = rotationStop(table, team, i);
                    const isNow = i === rIdx;
                    const isNext = i === rIdx + 1;
                    const isDone = i < rIdx;
                    const isLast = i === roundCount - 1;
                    const stopLocation = stop.station ? stripHtml(stop.station.location) : "";
                    const oppShort = stop.detail ? stop.detail.replace(/^vs\.?\s*/i, "") : "";

                    return (
                      <li key={i} className="relative">
                        <button
                          type="button"
                          aria-pressed={isNow}
                          onClick={() => setFocusedRound(i)}
                          className={cn(
                            "flex w-full items-center gap-3.5 px-4 sm:px-6 py-2.5 text-left transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary",
                            isNow
                              ? "bg-tonal-primary-soft/60"
                              : "hover:bg-surface-container-high/60",
                          )}
                        >
                          <div className="relative flex w-6 shrink-0 items-center justify-center self-stretch">
                            {!isLast && (
                              <span
                                aria-hidden="true"
                                className={cn(
                                  "absolute top-1/2 -bottom-3 w-px",
                                  isDone ? "bg-tonal-primary/35" : "bg-foreground/10",
                                )}
                              />
                            )}
                            <span
                              className={cn(
                                "relative z-10 flex size-6 items-center justify-center rounded-full text-xs font-semibold tabular-nums",
                                isNow
                                  ? "bg-tonal-primary text-tonal-on-primary"
                                  : isDone
                                    ? "bg-tonal-primary-soft text-tonal-on-primary-soft"
                                    : "bg-surface-container-high text-muted-foreground",
                              )}
                            >
                              {isDone ? <Check className="size-3" strokeWidth={2.4} aria-hidden="true" /> : pad2(i + 1)}
                            </span>
                          </div>

                          <div className={cn("flex min-w-0 flex-1 items-baseline gap-2", isDone && "opacity-55")}>
                            <span className="truncate text-sm font-medium text-foreground">{stop.label}</span>
                            {stopLocation && (
                              <span className="truncate text-xs text-muted-foreground">{stopLocation}</span>
                            )}
                          </div>

                          <div className="shrink-0 text-xs">
                            {isNow ? (
                              <span className="font-semibold text-tonal-primary">現在</span>
                            ) : isNext ? (
                              <span className="rounded-full bg-surface-container-high px-2.5 py-0.5 font-medium text-foreground">
                                下一輪
                              </span>
                            ) : oppShort ? (
                              <span className="tabular-nums text-muted-foreground">vs {shortTeamLabel(oppShort)}</span>
                            ) : (
                              <span className="text-muted-foreground/60">—</span>
                            )}
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ol>
              </TonalCard>
            )}
          </div>
        );
      })}

      {/* Warm Tonal Team Picker Dialog */}
      <Dialog open={teamDialogOpen} onOpenChange={setTeamDialogOpen}>
        <DialogContent className="max-w-sm rounded-[28px] border-none bg-surface-container shadow-2xl p-6">
          <DialogHeader className="text-left space-y-1">
            <DialogTitle className="text-base font-semibold">選擇小隊</DialogTitle>
            <DialogDescription className="sr-only">選擇要檢視行程的小隊</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-2 pt-1">
            {options.map((option) => {
              const active = selected.id === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => selectTeam(option)}
                  className={cn(
                    "flex h-10 items-center justify-between gap-2 rounded-full px-4 text-sm font-medium transition-colors cursor-pointer",
                    active
                      ? "bg-tonal-primary text-tonal-on-primary"
                      : "bg-surface-container-high text-foreground hover:bg-surface-container-hover",
                  )}
                >
                  <span className="truncate">{option.label}</span>
                  {active && <Check className="size-3.5 shrink-0" strokeWidth={2.4} aria-hidden="true" />}
                </button>
              );
            })}
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}
