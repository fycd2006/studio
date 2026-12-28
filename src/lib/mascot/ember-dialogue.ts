import type { Camp } from "@/types/plan";

export type EmberExpression =
  | "normal"
  | "happy"
  | "squint"
  | "panic"
  | "curious"
  | "sleepy";

export interface EmberReaction {
  text: string;
  expression: EmberExpression;
  durationMs?: number;
}

export type EmberInteractionKind =
  | "poke"
  | "pokePanic"
  | "lift"
  | "land"
  | "stroke"
  | "wake"
  | "lateNight"
  | "saveVersion"
  | "exportDone"
  | "drawSettled";

interface ReactionPool {
  lines: readonly string[];
  expression: EmberExpression;
  durationMs: number;
}

const REACTION_POOLS: Record<EmberInteractionKind, ReactionPool> = {
  poke: {
    lines: ["欸", "別戳", "會凹下去"],
    expression: "squint",
    durationMs: 2200,
  },
  pokePanic: {
    lines: ["好啦投降", "要熄火了", "頭好暈"],
    expression: "panic",
    durationMs: 2600,
  },
  lift: {
    lines: ["太高了", "放我下來"],
    expression: "panic",
    durationMs: 2000,
  },
  land: {
    lines: ["站穩了"],
    expression: "normal",
    durationMs: 1500,
  },
  stroke: {
    lines: ["暖暖的", "火旺了"],
    expression: "happy",
    durationMs: 2000,
  },
  wake: {
    lines: ["嗯？要開會了？", "剛睡著欸"],
    expression: "sleepy",
    durationMs: 2200,
  },
  lateNight: {
    lines: ["還沒睡？", "明天沒早八嗎"],
    expression: "sleepy",
    durationMs: 2600,
  },
  saveVersion: {
    lines: ["這版留好了"],
    expression: "happy",
    durationMs: 2400,
  },
  exportDone: {
    lines: ["檔案好了"],
    expression: "happy",
    durationMs: 2400,
  },
  drawSettled: {
    lines: ["就這組", "輪到你們了"],
    expression: "happy",
    durationMs: 2400,
  },
};

export function isDeepNightHour(hour: number): boolean {
  const h = ((hour % 24) + 24) % 24;
  return h >= 0 && h < 5;
}

export function pickEmberReaction(
  kind: EmberInteractionKind,
  rng: () => number = Math.random,
): EmberReaction {
  const pool = REACTION_POOLS[kind];
  const raw = Math.max(0, Math.min(0.999999, rng()));
  const index = Math.floor(raw * pool.lines.length);
  return {
    text: pool.lines[index],
    expression: pool.expression,
    durationMs: pool.durationMs,
  };
}

type CountdownCampFields = Pick<
  Camp,
  | "meeting1StartDate"
  | "meeting1EndDate"
  | "meeting2StartDate"
  | "meeting2EndDate"
  | "meeting3StartDate"
  | "meeting3EndDate"
  | "trainingStartDate"
  | "trainingEndDate"
  | "siteStartDate"
  | "siteEndDate"
  | "campStartDate"
  | "campEndDate"
>;

function parseLocalDateOnly(dateStr?: string): Date | null {
  if (!dateStr) return null;
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    const date = new Date(Number(y), Number(m) - 1, Number(d));
    return Number.isNaN(date.getTime()) ? null : date;
  }
  const fallback = new Date(dateStr);
  if (Number.isNaN(fallback.getTime())) return null;
  return new Date(fallback.getFullYear(), fallback.getMonth(), fallback.getDate());
}

const MS_PER_DAY = 1000 * 60 * 60 * 24;

export function buildCampCountdownReaction(
  camp: CountdownCampFields | null | undefined,
  nowMs: number = Date.now(),
): EmberReaction | null {
  if (!camp) return null;
  const now = new Date(nowMs);
  const todayStart = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
  ).getTime();

  const milestones: Array<{ label: string; start?: string; end?: string }> = [
    { label: "一籌", start: camp.meeting1StartDate, end: camp.meeting1EndDate },
    { label: "二籌", start: camp.meeting2StartDate, end: camp.meeting2EndDate },
    { label: "三籌", start: camp.meeting3StartDate, end: camp.meeting3EndDate },
    { label: "集訓", start: camp.trainingStartDate, end: camp.trainingEndDate },
    { label: "駐站", start: camp.siteStartDate, end: camp.siteEndDate },
    { label: "營期", start: camp.campStartDate, end: camp.campEndDate },
  ];

  for (const milestone of milestones) {
    const startDate = parseLocalDateOnly(milestone.start);
    const endDate = parseLocalDateOnly(milestone.end || milestone.start);
    if (!endDate) continue;
    if (endDate.getTime() < todayStart) continue;

    const refStart = startDate ?? endDate;
    const daysToStart = Math.round((refStart.getTime() - todayStart) / MS_PER_DAY);

    if (milestone.label === "營期" && daysToStart <= 0) {
      return {
        text: daysToStart === 0 ? "今天出隊" : `營期第 ${Math.abs(daysToStart) + 1} 天`,
        expression: "happy",
        durationMs: 2600,
      };
    }

    if (daysToStart <= 0) {
      return {
        text: `今天${milestone.label}`,
        expression: "happy",
        durationMs: 2400,
      };
    }

    if (daysToStart <= 3) {
      return {
        text: `剩 ${daysToStart} 天${milestone.label === "營期" ? "出隊" : milestone.label}`,
        expression: "panic",
        durationMs: 2600,
      };
    }

    return {
      text: `離${milestone.label}剩 ${daysToStart} 天`,
      expression: "curious",
      durationMs: 2600,
    };
  }

  return null;
}
