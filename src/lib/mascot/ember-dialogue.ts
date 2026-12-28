import type { Camp } from "@/types/plan";
import zh from "@/locales/zh";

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
  | "drawSettled";

interface ReactionPool {
  lines: readonly string[];
  expression: EmberExpression;
  durationMs: number;
}

const REACTION_POOLS: Record<EmberInteractionKind, ReactionPool> = {
  poke: {
    lines: ["欸", "別戳", "會凹下去", "癢欸", "幹嘛戳我", "我不是麻糬", "彈回去了", "再戳要生氣囉"],
    expression: "squint",
    durationMs: 2200,
  },
  pokePanic: {
    lines: ["好啦投降", "要熄火了", "頭好暈", "不要再戳了", "火苗要歪了", "暈到看不清教案"],
    expression: "panic",
    durationMs: 2600,
  },
  lift: {
    lines: ["太高了", "放我下來", "腳搆不到地", "圍巾要飛走了", "輕點抓啦"],
    expression: "panic",
    durationMs: 2000,
  },
  land: {
    lines: ["站穩了", "安全降落", "嚇我一跳", "還好火沒滅", "呼，著陸"],
    expression: "normal",
    durationMs: 1500,
  },
  stroke: {
    lines: ["暖暖的", "火旺了", "舒服", "燙燙的喔", "火變亮了"],
    expression: "happy",
    durationMs: 2000,
  },
  wake: {
    lines: ["嗯？要開會了？", "剛睡著欸", "換我報告了嗎？", "再五分鐘…", "還沒到我吧？"],
    expression: "sleepy",
    durationMs: 2200,
  },
  lateNight: {
    lines: ["還沒睡？", "明天沒早八嗎", "凌晨還在拼喔", "這頁寫完就睡", "咖啡喝幾杯了"],
    expression: "sleepy",
    durationMs: 2600,
  },
  drawSettled: {
    lines: ["就這組", "輪到你們了", "中籤！", "請上台", "手氣不錯"],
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
  exclude?: string,
): EmberReaction {
  const pool = REACTION_POOLS[kind];
  const candidates =
    exclude && pool.lines.length > 1
      ? pool.lines.filter((line) => line !== exclude)
      : pool.lines;
  const list = candidates.length > 0 ? candidates : pool.lines;
  const raw = Math.max(0, Math.min(0.999999, rng()));
  const index = Math.floor(raw * list.length);
  return {
    text: list[index],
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
    { label: zh.MEETING_1, start: camp.meeting1StartDate, end: camp.meeting1EndDate },
    { label: zh.MEETING_2, start: camp.meeting2StartDate, end: camp.meeting2EndDate },
    { label: zh.MEETING_3, start: camp.meeting3StartDate, end: camp.meeting3EndDate },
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
        text: `營期第 ${Math.abs(daysToStart) + 1} 天`,
        expression: "happy",
        durationMs: 2600,
      };
    }

    if (milestone.label === "集訓" && daysToStart < 0) {
      return {
        text: `集訓第 ${Math.abs(daysToStart) + 1} 天`,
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
        text: `剩 ${daysToStart} 天${milestone.label}`,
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
