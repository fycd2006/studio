"use client";

import { useEffect, useState } from "react";
import { m, useReducedMotion } from "framer-motion";
import { ArrowRight, Bell, Check, ChevronDown, ChevronRight, MapPin } from "lucide-react";
import type { RotationTableData } from "@/types/plan";
import { cn, stripHtml } from "@/lib/utils";
import { rotationStop, shortTeamLabel, teamKey } from "@/lib/rotation-itinerary";
import { ResponsiveSheetDialog, TonalCard } from "@/components/ui/studio-primitives";
import { M3_SPRING_DEFAULT_SPATIAL, triggerHaptic } from "@/lib/m3-motion";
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

/** 隊輔第一眼要看的是地點；地點沒填才退回關卡名，休息與待安排直接寫狀態。 */
function describeStop(table: RotationTableData, team: RotationTableData["teamOrders"][number], round: number, isEn: boolean) {
  const stop = rotationStop(table, team, round);
  if (!stop.station) {
    const isRest = stop.label === "休息";
    return {
      isPlace: false,
      headline: isRest ? (isEn ? "Rest" : "休息") : isEn ? "TBD" : stop.label,
      station: stop.detail,
      missingLocation: false,
      opponent: "",
      hosts: "",
    };
  }
  const location = stripHtml(stop.station.location).trim();
  const lead = stripHtml(stop.station.lead).trim() || "—";
  const assistant = stripHtml(stop.station.assistant).trim() || "—";
  return {
    isPlace: true,
    headline: location || stop.label,
    station: location ? stop.label : "",
    missingLocation: !location,
    opponent: stop.detail
      .replace(/^vs\.?\s*/i, "")
      .split("、")
      .filter(Boolean)
      .map(shortTeamLabel)
      .join("、"),
    hosts: isEn ? `Lead ${lead} / Asst ${assistant}` : `主關主 ${lead} / 副關主 ${assistant}`,
  };
}

type Stop = ReturnType<typeof describeStop>;

function StopMeta({ stop, isEn, className }: { stop: Stop; isEn: boolean; className?: string }) {
  const parts = [
    stop.missingLocation && (isEn ? "Location TBD" : "地點待填"),
    stop.station,
    stop.opponent && (isEn ? `vs ${stop.opponent}` : `對手 ${stop.opponent}`),
  ].filter(Boolean);
  return parts.length ? <span className={cn("block break-words", className)}>{parts.join(" · ")}</span> : null;
}

/** 還沒到或已走過的一輪；按一下看關主。 */
function StopRow({ stop, round, isNext, isDone, isEn }: {
  stop: Stop;
  round: number;
  isNext?: boolean;
  isDone?: boolean;
  isEn: boolean;
}) {
  const [open, setOpen] = useState(false);
  const canOpen = Boolean(stop.hosts);

  return (
    <li>
      <button
        type="button"
        data-testid={`team-stop-${round}`}
        disabled={!canOpen}
        aria-expanded={canOpen ? open : undefined}
        onClick={() => { setOpen((value) => !value); triggerHaptic(6); }}
        className="flex min-h-[60px] w-full items-start gap-3 px-5 py-3 text-left transition-colors duration-150 enabled:cursor-pointer enabled:hover:bg-surface-container-high/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary motion-reduce:transition-none sm:px-7"
      >
        <span className="w-14 shrink-0 pt-1 text-xs font-medium tabular-nums text-muted-foreground">
          {isNext ? (
            <span className="font-semibold text-tonal-primary">{isEn ? "Next" : "下一輪"}</span>
          ) : isEn ? `R${round + 1}` : `第 ${round + 1} 輪`}
        </span>
        <span className="min-w-0 flex-1 space-y-0.5">
          <span
            className={cn(
              "block break-words font-semibold leading-snug",
              isNext ? "text-xl" : "text-base",
              isDone || !stop.isPlace ? "text-muted-foreground" : "text-foreground",
            )}
          >
            {stop.headline}
          </span>
          <StopMeta stop={stop} isEn={isEn} className="text-[13px] text-muted-foreground" />
          {open && <span className="block pt-0.5 text-[13px] text-fg-secondary">{stop.hosts}</span>}
        </span>
        {canOpen && (
          <ChevronDown
            className={cn(
              "mt-1.5 size-4 shrink-0 text-muted-foreground transition-transform duration-150 motion-reduce:transition-none",
              open && "rotate-180",
            )}
            aria-hidden="true"
          />
        )}
      </button>
    </li>
  );
}

/**
 * 一份行程，不另外放摘要卡：現在這一輪在最前面、地點最大，接著是還沒走的，
 * 走過的收在最下面。
 */
function TeamItinerary({ table, team, liveRoundIdx, isEn }: {
  table: RotationTableData;
  team: RotationTableData["teamOrders"][number];
  liveRoundIdx: number;
  isEn: boolean;
}) {
  const prefersReducedMotion = useReducedMotion();
  const [showDone, setShowDone] = useState(false);
  const stops = table.rounds.map((_, i) => describeStop(table, team, i, isEn));

  if (!stops.length) {
    return (
      <TonalCard className="px-6 py-10 text-center text-sm text-muted-foreground">
        {isEn ? "No rounds scheduled yet. Please wait for the activity team." : "此闖關表尚未安排任何輪次，請等待活動組完成排程。"}
      </TonalCard>
    );
  }

  const now = stops[liveRoundIdx];

  return (
    <TonalCard as="div" className="overflow-hidden">
      <div data-testid="team-now" aria-live="polite" className="bg-tonal-primary-soft px-5 pb-6 pt-5 sm:px-7 sm:pb-7 sm:pt-6">
        <m.div
          key={liveRoundIdx}
          initial={prefersReducedMotion ? false : { opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={prefersReducedMotion ? { duration: 0 } : M3_SPRING_DEFAULT_SPATIAL}
        >
          <p className="flex items-center gap-1.5 text-sm font-semibold tabular-nums text-tonal-on-primary-soft">
            {now.isPlace && !now.missingLocation && <MapPin className="size-4 shrink-0" aria-hidden="true" />}
            {isEn ? `Now · Round ${liveRoundIdx + 1} of ${stops.length}` : `現在 · 第 ${liveRoundIdx + 1} 輪，共 ${stops.length} 輪`}
          </p>
          <p
            data-testid="team-now-headline"
            className={cn(
              "mt-2 text-balance break-words font-bold tracking-[-0.02em] text-foreground",
              now.headline.length > 12
                ? "text-[30px]/[1.15] sm:text-[40px]/[1.15]"
                : "text-[44px]/[1.15] sm:text-[56px]/[1.15]",
            )}
          >
            {now.headline}
          </p>
          <StopMeta stop={now} isEn={isEn} className="mt-2.5 text-base font-medium text-foreground" />
          {now.hosts && <p className="mt-1 text-[13px] text-fg-secondary">{now.hosts}</p>}
        </m.div>
      </div>

      {liveRoundIdx < stops.length - 1 && (
        <ol className="divide-y divide-foreground/[0.07]">
          {stops.slice(liveRoundIdx + 1).map((stop, offset) => {
            const round = liveRoundIdx + 1 + offset;
            return <StopRow key={round} stop={stop} round={round} isNext={offset === 0} isEn={isEn} />;
          })}
        </ol>
      )}

      {liveRoundIdx > 0 && (
        <div className="border-t border-foreground/[0.07]">
          <button
            type="button"
            data-testid="team-done-toggle"
            aria-expanded={showDone}
            onClick={() => { setShowDone((value) => !value); triggerHaptic(6); }}
            className="flex min-h-12 w-full cursor-pointer items-center gap-2 px-5 text-left text-[13px] font-medium text-muted-foreground transition-colors duration-150 hover:bg-surface-container-high/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary motion-reduce:transition-none sm:px-7"
          >
            <Check className="size-4 shrink-0" aria-hidden="true" />
            <span className="flex-1">{isEn ? `${liveRoundIdx} done` : `已走過 ${liveRoundIdx} 輪`}</span>
            <ChevronDown
              className={cn("size-4 transition-transform duration-150 motion-reduce:transition-none", showDone && "rotate-180")}
              aria-hidden="true"
            />
          </button>
          {showDone && (
            <ol className="divide-y divide-foreground/[0.07] border-t border-foreground/[0.07]">
              {stops.slice(0, liveRoundIdx).map((stop, round) => (
                <StopRow key={round} stop={stop} round={round} isDone isEn={isEn} />
              ))}
            </ol>
          )}
        </div>
      )}
    </TonalCard>
  );
}

export function TeamRotationView({
  tables,
  storageKey,
  initialRoundIndex = 0,
  whistleRule,
  transitionCue,
}: {
  tables: RotationTableData[];
  storageKey: string;
  initialRoundIndex?: number;
  whistleRule?: string | null;
  transitionCue?: string | null;
}) {
  const [choice, setChoice] = useState<Choice | null>(null);
  const { language } = useTranslation();
  const isEn = language === "en";
  const [teamDialogOpen, setTeamDialogOpen] = useState(false);
  const cleanWhistle = whistleRule?.trim() || "";
  const cleanTransition = transitionCue?.trim() || "";
  const hasCallout = Boolean(cleanWhistle || cleanTransition);

  useEffect(() => setChoice(readChoice(storageKey)), [storageKey]);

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
      <div className="flex items-center justify-between gap-3">
        <h2 id="team-itinerary-title" className="truncate px-1 text-lg font-semibold text-foreground">
          {selected.label}
        </h2>
        <button
          type="button"
          data-testid="team-picker-open"
          aria-haspopup="dialog"
          onClick={() => setTeamDialogOpen(true)}
          className="no-print inline-flex h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-full bg-surface-container px-4 text-[13px] font-medium text-foreground transition-colors duration-150 hover:bg-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary motion-reduce:transition-none"
        >
          {isEn ? "Change team" : "換小隊"}
          <ChevronDown className="size-4" aria-hidden="true" />
        </button>
      </div>

      {hasCallout && (
        <div
          data-testid="rotation-callout-bar"
          className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-2xl bg-surface-container px-4 py-2.5 text-xs text-fg-secondary tabular-nums"
        >
          {cleanWhistle && (
            <span className="inline-flex items-center gap-1.5 min-w-0">
              <Bell className="size-3.5 shrink-0 text-tonal-primary" aria-hidden="true" />
              <span className="font-medium text-foreground shrink-0">{isEn ? "Whistle" : "哨音提醒"}</span>
              <span className="break-words">{cleanWhistle}</span>
            </span>
          )}
          {cleanTransition && (
            <span className="inline-flex items-center gap-1.5 min-w-0">
              <ArrowRight className="size-3.5 shrink-0 text-tonal-primary" aria-hidden="true" />
              <span className="font-medium text-foreground shrink-0">{isEn ? "Next" : "結束後轉場"}</span>
              <span className="break-words">{cleanTransition}</span>
            </span>
          )}
        </div>
      )}

      {tables.map((table) => {
        const team = findTeam(table.teamOrders, selected);
        if (!team) return null;

        const liveRoundIdx = Math.max(0, Math.min(initialRoundIndex, table.rounds.length - 1));

        return (
          <div key={table.id} className="space-y-3">
            {tables.length > 1 && (
              <div className="px-1 text-xs font-medium text-muted-foreground">
                {table.title || "闖關表"}
              </div>
            )}
            <TeamItinerary key={team.id} table={table} team={team} liveRoundIdx={liveRoundIdx} isEn={isEn} />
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
