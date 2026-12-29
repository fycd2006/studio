import type { Camp } from "@/types/plan";
import type { MascotId } from "@/lib/mascot/mascot-registry";
import zh from "@/locales/zh";

export type EmberExpression =
  | "normal"
  | "happy"
  | "cozy"
  | "tickle"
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

export type OtterInteractionKind = EmberInteractionKind | "headPoke";

interface ReactionPool {
  lines: readonly string[];
  expression: EmberExpression;
  durationMs: number;
}

const REACTION_POOLS: Record<EmberInteractionKind, ReactionPool> = {
  poke: {
    lines: ["欸", "別戳", "會凹下去", "癢欸", "幹嘛戳我", "我不是麻糬", "彈回去了", "再戳要生氣囉"],
    expression: "tickle",
    durationMs: 1600,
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
    expression: "cozy",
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

const OTTER_REACTION_POOLS: Record<OtterInteractionKind, ReactionPool> = {
  poke: {
    lines: ["肚肚很軟喔", "欸別戳", "癢癢的", "我不是抱枕", "會笑場啦"],
    expression: "tickle",
    durationMs: 1600,
  },
  headPoke: {
    lines: ["嗯？找我嗎？", "頭毛亂掉了啦", "怎麼了？", "要抽籤嗎？"],
    expression: "curious",
    durationMs: 1600,
  },
  pokePanic: {
    lines: ["好啦投降", "我要掉回水裡了", "頭好暈", "貝殼要甩飛了"],
    expression: "panic",
    durationMs: 2200,
  },
  lift: {
    lines: ["我要掉回水裡了", "放我下來啦", "貝殼會歪掉", "輕點抱喔"],
    expression: "panic",
    durationMs: 2000,
  },
  land: {
    lines: ["漂穩了", "安全著陸", "呼，差點滾走", "站好囉"],
    expression: "normal",
    durationMs: 1500,
  },
  stroke: {
    lines: ["暖暖的", "再摸一下", "舒服", "呼嚕呼嚕"],
    expression: "cozy",
    durationMs: 2000,
  },
  wake: {
    lines: ["剛浮好欸…", "嗯？找我嗎？", "差點睡著", "杯子還在嗎？"],
    expression: "sleepy",
    durationMs: 2200,
  },
  lateNight: {
    lines: ["還沒睡？", "水溫都涼了", "凌晨還在看教案喔", "這段寫完就休息", "要喝口溫水嗎"],
    expression: "sleepy",
    durationMs: 2600,
  },
  drawSettled: {
    lines: ["掉出來了！", "就是這支", "好籤！", "給你們啦", "換這組囉"],
    expression: "happy",
    durationMs: 2400,
  },
};

export function isDeepNightHour(hour: number): boolean {
  const h = ((hour % 24) + 24) % 24;
  return h >= 0 && h < 5;
}

function pickFromPool(
  pool: ReactionPool,
  rng: () => number = Math.random,
  exclude?: string,
): EmberReaction {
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

export function pickEmberReaction(
  kind: EmberInteractionKind,
  rng: () => number = Math.random,
  exclude?: string,
): EmberReaction {
  return pickFromPool(REACTION_POOLS[kind], rng, exclude);
}

export function pickOtterReaction(
  kind: OtterInteractionKind,
  rng: () => number = Math.random,
  exclude?: string,
): EmberReaction {
  return pickFromPool(OTTER_REACTION_POOLS[kind], rng, exclude);
}

const EMBER_HEAD_POKE_POOL: ReactionPool = {
  lines: ["嗯？", "火苗歪掉了", "找我嗎？", "要抽籤嗎？"],
  expression: "curious",
  durationMs: 1600,
};

const SHIMA_REACTION_POOLS: Record<OtterInteractionKind, ReactionPool> = {
  poke: {
    lines: ["嘿嘿好癢～", "蓬蓬毛被戳凹了", "啾，別戳肚子", "會滾成雪球啦", "再戳就要飛走囉"],
    expression: "tickle",
    durationMs: 1700,
  },
  headPoke: {
    lines: ["啾？怎麼啦～", "貝雷帽歪掉了嗎", "歪頭看你喔", "要吹風抽籤嗎？"],
    expression: "curious",
    durationMs: 1800,
  },
  pokePanic: {
    lines: ["呀！毛炸成一顆雪球了！", "頭好暈～", "停下來啦啾", "要飄到樹枝上了"],
    expression: "panic",
    durationMs: 2400,
  },
  lift: {
    lines: ["呀～離地飛起來了！", "呼呼，輕輕拎我", "翅膀在拍啦", "帶我去吹風嗎？"],
    expression: "curious",
    durationMs: 2000,
  },
  land: {
    lines: ["安全著陸～", "輕飄飄停好了", "呼，踩穩囉", "抖抖羽毛"],
    expression: "normal",
    durationMs: 1500,
  },
  stroke: {
    lines: ["呼嚕嚕～軟綿綿的", "暖呼呼的好舒服", "再摸摸頭", "像雲一樣鬆"],
    expression: "cozy",
    durationMs: 2100,
  },
  wake: {
    lines: ["啾…剛睡著欸", "嗯？要開會了嗎", "窩還暖暖的…", "再瞇一下下"],
    expression: "sleepy",
    durationMs: 2200,
  },
  lateNight: {
    lines: ["還沒睡嗎啾", "夜深了喔", "這頁看完就窩進小巢吧", "眼睛要休息囉"],
    expression: "sleepy",
    durationMs: 2600,
  },
  drawSettled: {
    lines: ["是這張～好耶！", "飄出來囉！", "風鈴選中這組", "給你們這張～", "叮鈴～中籤"],
    expression: "happy",
    durationMs: 2400,
  },
};

export function pickShimaReaction(
  kind: OtterInteractionKind,
  rng: () => number = Math.random,
  exclude?: string,
): EmberReaction {
  return pickFromPool(SHIMA_REACTION_POOLS[kind], rng, exclude);
}

export function pickMascotReaction(
  mascotId: MascotId,
  kind: OtterInteractionKind,
  rng: () => number = Math.random,
  exclude?: string,
): EmberReaction {
  if (mascotId === "otter") {
    return pickOtterReaction(kind, rng, exclude);
  }
  if (mascotId === "shima-enaga") {
    return pickShimaReaction(kind, rng, exclude);
  }
  if (kind === "headPoke") {
    return pickFromPool(EMBER_HEAD_POKE_POOL, rng, exclude);
  }
  return pickEmberReaction(kind, rng, exclude);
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
