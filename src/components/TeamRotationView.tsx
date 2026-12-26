"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, ChevronLeft, ChevronRight, Coffee, MapPin, RotateCcw } from "lucide-react";
import type { RotationTableData } from "@/types/plan";
import { cn, stripHtml } from "@/lib/utils";
import { rotationStop, shortTeamLabel, teamKey } from "@/lib/rotation-itinerary";
import { ResponsiveSheetDialog, TonalCard } from "@/components/ui/studio-primitives";
import { triggerHaptic } from "@/lib/m3-motion";
import { useTranslation } from "@/lib/i18n-context";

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

function TeamHeroCarousel({
  table,
  team,
  rIdx,
  liveRoundIdx,
  onSelectRound,
  onOpenPicker,
  selectedLabel,
}: {
  table: RotationTableData;
  team: RotationTableData["teamOrders"][number];
  rIdx: number;
  liveRoundIdx: number;
  onSelectRound: (idx: number) => void;
  onOpenPicker: () => void;
  selectedLabel: string;
}) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const { language } = useTranslation();
  const isEn = language === "en";
  const scrollTimerRef = useRef<number | null>(null);
  const programmaticTimerRef = useRef<number | null>(null);
  const isProgrammaticRef = useRef(false);
  const roundCount = table.rounds.length;

  useEffect(() => {
    const el = scrollerRef.current;
    if (!el || roundCount <= 1) return;
    const slide = el.children[rIdx] as HTMLElement | undefined;
    if (!slide) return;
    const targetLeft = Math.max(0, slide.offsetLeft - el.offsetLeft);
    if (Math.abs(el.scrollLeft - targetLeft) > 8) {
      if (scrollTimerRef.current !== null) {
        window.clearTimeout(scrollTimerRef.current);
        scrollTimerRef.current = null;
      }
      if (programmaticTimerRef.current !== null) {
        window.clearTimeout(programmaticTimerRef.current);
      }
      isProgrammaticRef.current = true;
      el.scrollTo({ left: targetLeft, behavior: "smooth" });
      programmaticTimerRef.current = window.setTimeout(() => {
        isProgrammaticRef.current = false;
        programmaticTimerRef.current = null;
      }, 650);
    }
  }, [rIdx, roundCount]);

  useEffect(() => {
    return () => {
      if (scrollTimerRef.current !== null) window.clearTimeout(scrollTimerRef.current);
      if (programmaticTimerRef.current !== null) window.clearTimeout(programmaticTimerRef.current);
    };
  }, []);

  const handleScroll = () => {
    if (isProgrammaticRef.current) return;
    if (scrollTimerRef.current !== null) window.clearTimeout(scrollTimerRef.current);
    scrollTimerRef.current = window.setTimeout(() => {
      const el = scrollerRef.current;
      if (!el || el.children.length === 0) return;
      let nextIdx = 0;
      let bestDist = Infinity;
      for (let i = 0; i < Math.min(roundCount, el.children.length); i++) {
        const child = el.children[i] as HTMLElement;
        const dist = Math.abs(child.offsetLeft - el.offsetLeft - el.scrollLeft);
        if (dist < bestDist) {
          bestDist = dist;
          nextIdx = i;
        }
      }
      if (nextIdx !== rIdx) {
        onSelectRound(nextIdx);
        triggerHaptic(6);
      }
    }, 90);
  };

  return (
    <div className="space-y-2.5">
      {/* Compact Header Strip (Reserved min-h prevents vertical shift on preview toggle) */}
      <div className="flex min-h-10 md:min-h-8 items-center justify-between gap-2 px-0.5">
        <div className="flex items-center gap-1.5 min-w-0">
          {roundCount === 0 && (
            <span className="text-xs font-semibold text-muted-foreground">{isEn ? "Standby" : "待機中"}</span>
          )}
          {roundCount > 0 && rIdx !== liveRoundIdx && (
            <>
              <span className="inline-flex h-6 shrink-0 items-center rounded-full bg-amber-500/15 px-2 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                {isEn ? "Preview" : "預覽中"}
              </span>
              <button
                type="button"
                onClick={() => { onSelectRound(liveRoundIdx); triggerHaptic(6); }}
                className="no-print inline-flex h-9 md:h-8 shrink-0 items-center gap-1 rounded-full bg-tonal-primary-soft px-3 text-xs font-semibold text-tonal-on-primary-soft select-none cursor-pointer transition-[transform,filter] duration-150 ease-out active:scale-[0.97] active:brightness-95 dark:active:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary motion-reduce:transition-none"
              >
                <RotateCcw className="size-3 shrink-0" aria-hidden="true" />
                <span className="tabular-nums whitespace-nowrap">{isEn ? `Back to R${liveRoundIdx + 1}` : `回到第 ${liveRoundIdx + 1} 輪`}</span>
              </button>
            </>
          )}
        </div>

        <button
          type="button"
          aria-haspopup="dialog"
          onClick={onOpenPicker}
          className="inline-flex h-10 md:h-8 shrink-0 items-center gap-1.5 rounded-full bg-tonal-primary px-3.5 text-xs font-semibold text-tonal-on-primary hover:opacity-90 select-none cursor-pointer transition-[transform,opacity,filter] duration-150 ease-out active:scale-[0.97] active:brightness-95 dark:active:brightness-110 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
        >
          <span className="max-w-[120px] truncate">{selectedLabel}</span>
          <ChevronDown className="size-3.5 shrink-0 opacity-80" aria-hidden="true" />
        </button>
      </div>

      {/* Swipeable Scroll-Snap Focus Cards (buffered padding preserves card ring/shadow) */}
      {roundCount === 0 ? (
        <TonalCard as="article" className="p-5 sm:px-7 sm:py-6">
          <p className="py-2 text-sm text-muted-foreground">
            {isEn ? "No rounds scheduled yet. Please wait for the activity team." : "此闖關表尚未安排任何輪次，請等待活動組完成排程。"}
          </p>
        </TonalCard>
      ) : (
        <div
          ref={scrollerRef}
          onScroll={handleScroll}
          className="relative flex overflow-x-auto no-scrollbar overscroll-x-contain snap-x snap-mandatory gap-3 -mx-1 px-1 py-1"
        >
          {table.rounds.map((_, idx) => {
            const curStop = rotationStop(table, team, idx);
            const isRest = !curStop.station && curStop.label === "休息";
            const opponentText = curStop.detail ? curStop.detail.replace(/^vs\.?\s*/i, "") : "";
            const leadText = curStop.station ? stripHtml(curStop.station.lead) : "";
            const assistantText = curStop.station ? stripHtml(curStop.station.assistant) : "";
            const locationText = curStop.station ? stripHtml(curStop.station.location) : "";

            return (
              <TonalCard
                key={idx}
                as="article"
                className="w-full shrink-0 snap-center p-5 sm:px-7 sm:py-6 space-y-2.5"
              >
                <div className="flex items-center justify-between text-xs tabular-nums">
                  <span className="font-semibold text-tonal-primary">
                    {isEn
                      ? `Round ${idx + 1}${idx === liveRoundIdx ? " · Now" : " · Preview"}`
                      : `第 ${idx + 1} 輪${idx === liveRoundIdx ? " · 現在" : " · 預覽"}`}
                  </span>
                  <span className="text-fg-secondary">
                    {idx + 1} / {roundCount}
                  </span>
                </div>

                {curStop.station ? (
                  <div className="space-y-1.5">
                    <h3 className="text-[26px] sm:text-[34px] font-medium tracking-[-0.025em] leading-[1.12] text-foreground break-words">
                      {curStop.label}
                    </h3>
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs sm:text-sm">
                      <span className="inline-flex items-center gap-1 font-medium text-tonal-primary">
                        <MapPin className="size-3.5 shrink-0" aria-hidden="true" />
                        <span>{locationText || (isEn ? "Location TBD" : "地點待填")}</span>
                      </span>
                      {opponentText && (
                        <>
                          <span className="text-muted-foreground" aria-hidden="true">·</span>
                          <span className="font-semibold text-foreground">{isEn ? `vs ${opponentText}` : `對手 ${opponentText}`}</span>
                        </>
                      )}
                      <span className="hidden sm:inline text-muted-foreground" aria-hidden="true">·</span>
                      <span className="w-full sm:w-auto text-xs sm:text-sm text-muted-foreground">
                        {isEn ? `Lead ${leadText || "—"} / Asst ${assistantText || "—"}` : `主 ${leadText || "—"} / 副 ${assistantText || "—"}`}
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
                        {isRest ? (isEn ? "Rest" : curStop.label) : curStop.label || (isEn ? "TBD" : "待安排")}
                      </h3>
                      <p className="text-xs text-muted-foreground">
                        {isRest
                          ? (isEn ? "Hydrate & regroup" : "補水整隊")
                          : curStop.detail || (isEn ? "Not assigned yet" : "尚未指派")}
                      </p>
                    </div>
                  </div>
                )}
              </TonalCard>
            );
          })}
        </div>
      )}

      {/* 44px Mobile Prev/Next + Progress Segments */}
      {roundCount > 1 && (
        <div className="no-print flex items-center gap-3 px-0.5">
          <button
            type="button"
            aria-label="上一輪"
            disabled={rIdx <= 0}
            onClick={() => { onSelectRound(Math.max(0, rIdx - 1)); triggerHaptic(6); }}
            className="flex size-11 md:size-9 shrink-0 items-center justify-center rounded-full bg-surface-container text-foreground hover:bg-surface-container-high disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:bg-surface-container disabled:active:scale-100 disabled:active:brightness-100 select-none cursor-pointer transition-[transform,background-color,filter] duration-150 ease-out active:scale-[0.94] active:brightness-95 dark:active:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary motion-reduce:transition-none"
          >
            <ChevronLeft className="size-4" aria-hidden="true" />
          </button>

          <div
            className="flex flex-1 items-center justify-center gap-0.5 overflow-x-auto no-scrollbar overscroll-x-contain"
            role="group"
            aria-label="切換輪次"
          >
            {table.rounds.map((_, i) => (
              <button
                key={i}
                type="button"
                aria-label={`跳至第 ${i + 1} 輪`}
                aria-pressed={i === rIdx}
                aria-current={i === rIdx ? "step" : undefined}
                onClick={() => { onSelectRound(i); triggerHaptic(6); }}
                className="group flex min-h-[44px] md:min-h-[36px] items-center justify-center px-1.5 rounded-full cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "h-1.5 rounded-full transition-[width,background-color] duration-200 motion-reduce:transition-none",
                    i === rIdx
                      ? "w-5 bg-tonal-primary"
                      : "w-1.5 bg-foreground/20 group-hover:bg-foreground/35",
                  )}
                />
              </button>
            ))}
          </div>

          <button
            type="button"
            aria-label="下一輪"
            disabled={rIdx >= roundCount - 1}
            onClick={() => { onSelectRound(Math.min(roundCount - 1, rIdx + 1)); triggerHaptic(6); }}
            className="flex size-11 md:size-9 shrink-0 items-center justify-center rounded-full bg-surface-container text-foreground hover:bg-surface-container-high disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:bg-surface-container disabled:active:scale-100 disabled:active:brightness-100 select-none cursor-pointer transition-[transform,background-color,filter] duration-150 ease-out active:scale-[0.94] active:brightness-95 dark:active:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary motion-reduce:transition-none"
          >
            <ChevronRight className="size-4" aria-hidden="true" />
          </button>
        </div>
      )}
      {roundCount > 1 && (
        <p className="no-print sm:hidden text-center text-[11px] text-muted-foreground">
          {isEn ? "Swipe cards or tap dots to switch rounds" : "左右滑動卡片或點進度條可切換輪次"}
        </p>
      )}
    </div>
  );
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
  const { language } = useTranslation();
  const isEn = language === "en";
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
    triggerHaptic(8);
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
            {!tables.length
              ? (isEn ? "No published rotation tables for this day" : "此日期尚無已發布的闖關表")
              : (isEn ? "No teams added yet" : "此闖關表尚未新增小隊")}
          </h2>
          <p className="text-xs text-muted-foreground">
            {!tables.length
              ? (isEn ? "Check the selected day above or wait for the schedule." : "請確認上方日期是否選對，或等待活動組發布排程。")
              : (isEn ? "Ask an admin to add teams in Full Matrix view." : "請管理員切換至「完整總表」新增小隊後再檢視。")}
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
              {isEn ? "Choose Your Team" : "選擇你的小隊"}
            </h2>
            <p className="text-xs text-muted-foreground">
              {isEn ? "Saved on this device so your itinerary opens right away." : "選擇後將在這台裝置記住，下次打開直接顯示行程。"}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            {options.map((option, idx) => (
              <button
                key={option.id}
                type="button"
                onClick={() => selectTeam(option)}
                className="group flex min-h-[56px] items-center justify-between gap-2 rounded-2xl bg-surface-container/75 px-4 py-3 text-left select-none transition-[background-color,color,transform,box-shadow,filter] duration-150 ease-out hover:bg-tonal-primary-soft active:scale-[0.98] active:brightness-95 dark:active:brightness-110 motion-reduce:transition-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary dark:bg-surface-container-high dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.10)] dark:hover:bg-tonal-primary-soft"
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
        const liveRoundIdx = roundCount > 0 ? Math.max(0, Math.min(initialRoundIndex, roundCount - 1)) : 0;

        return (
          <div key={table.id} className="space-y-3">
            {tables.length > 1 && (
              <div className="px-1 text-xs font-medium text-muted-foreground">
                {table.title || "闖關表"}
              </div>
            )}

            <TeamHeroCarousel
              table={table}
              team={team}
              rIdx={rIdx}
              liveRoundIdx={liveRoundIdx}
              onSelectRound={setFocusedRound}
              onOpenPicker={() => setTeamDialogOpen(true)}
              selectedLabel={selected.label}
            />

            {/* Unified Journey List */}
            {roundCount > 0 && (
              <TonalCard as="div" className="overflow-hidden py-1">
                <ol>
                  {table.rounds.map((_, i) => {
                    const stop = rotationStop(table, team, i);
                    const isLive = i === liveRoundIdx;
                    const isNext = i === liveRoundIdx + 1;
                    const isDone = i < liveRoundIdx;
                    const isFocused = i === rIdx;
                    const isLast = i === roundCount - 1;
                    const stopLocation = stop.station ? stripHtml(stop.station.location) : "";
                    const oppShort = stop.detail ? stop.detail.replace(/^vs\.?\s*/i, "") : "";

                    return (
                      <li key={i} className="relative">
                        <button
                          type="button"
                          aria-pressed={isFocused}
                          onClick={() => { setFocusedRound(i); triggerHaptic(6); }}
                          className={cn(
                            "flex min-h-[48px] w-full items-center gap-3.5 px-4 sm:px-6 py-2.5 text-left transition-[background-color,transform] duration-150 active:scale-[0.99] motion-reduce:transition-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary",
                            isLive
                              ? "bg-tonal-primary-soft/60"
                              : isFocused
                                ? "bg-surface-container-high/80 ring-1 ring-inset ring-tonal-primary/35"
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
                                isLive
                                  ? "bg-tonal-primary text-tonal-on-primary"
                                  : isDone
                                    ? "bg-tonal-primary-soft text-tonal-on-primary-soft"
                                    : isFocused
                                      ? "bg-tonal-primary-soft text-tonal-on-primary-soft ring-1 ring-tonal-primary/40"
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
                            {isLive ? (
                              <span className="font-semibold text-tonal-primary">{isEn ? "Now" : "現在"}</span>
                            ) : isNext ? (
                              <span className="rounded-full bg-surface-container-high px-2.5 py-0.5 font-medium text-foreground">
                                {isEn ? "Next" : "下一輪"}
                              </span>
                            ) : oppShort ? (
                              <span className="tabular-nums text-muted-foreground">vs {shortTeamLabel(oppShort)}</span>
                            ) : (
                              <span className="text-muted-foreground">—</span>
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

      {/* Responsive Team Picker Sheet / Dialog */}
      <ResponsiveSheetDialog
        open={teamDialogOpen}
        onOpenChange={setTeamDialogOpen}
        title={isEn ? "Select Team" : "選擇小隊"}
        description={isEn ? "Choose which team's itinerary to view" : "選擇要檢視行程的小隊"}
      >
        <div className="grid grid-cols-2 gap-2 pt-1">
          {options.map((option, idx) => {
            const active = selected.id === option.id;
            return (
              <button
                key={option.id}
                type="button"
                aria-pressed={active}
                onClick={() => selectTeam(option)}
                className={cn(
                  "flex min-h-[52px] items-center justify-between gap-2 rounded-2xl px-4 text-sm font-semibold select-none cursor-pointer transition-[transform,background-color,color,filter] duration-150 ease-out active:scale-[0.98] active:brightness-95 dark:active:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary motion-reduce:transition-none",
                  active
                    ? "bg-tonal-primary text-tonal-on-primary"
                    : "bg-surface-container-high text-foreground hover:bg-surface-container-hover",
                )}
              >
                <span className="inline-flex min-w-0 items-center gap-2">
                  <span className={cn("text-xs tabular-nums", active ? "opacity-80" : "text-tonal-primary")}>
                    {pad2(idx + 1)}
                  </span>
                  <span className="truncate">{option.label}</span>
                </span>
                {active && <Check className="size-3.5 shrink-0" strokeWidth={2.4} aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      </ResponsiveSheetDialog>
    </section>
  );
}
