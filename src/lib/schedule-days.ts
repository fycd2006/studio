import type { Camp } from "@/types/plan";
import type { ScheduleDay, SchedulePhase } from "@/types/schedule";
import { CAMP_DAYS } from "@/lib/camp-day";

const MS_PER_DAY = 86_400_000;
const MAX_DATE_CHOICES = 21;

const ZH_WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"] as const;
const EN_WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;

export type CampDateRanges = Pick<
  Camp,
  | "trainingStartDate"
  | "trainingEndDate"
  | "siteStartDate"
  | "siteEndDate"
  | "campStartDate"
  | "campEndDate"
>;

export interface InferredDayMeta {
  phase: SchedulePhase;
  campDayKey?: string;
}

export interface SuggestedDay {
  phase: SchedulePhase;
  label: string;
  date?: string;
  campDayKey?: string;
}

export interface DateChoice {
  date: string;
  phase: SchedulePhase;
  usedByLabel?: string;
}

interface ParsedIsoDate {
  year: number;
  month: number;
  day: number;
  dayNum: number;
  weekday: number;
}

function parseIsoDate(value?: string | null): ParsedIsoDate | null {
  if (!value || typeof value !== "string") return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utc = Date.UTC(year, month - 1, day);
  const check = new Date(utc);
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return {
    year,
    month,
    day,
    dayNum: Math.floor(utc / MS_PER_DAY),
    weekday: check.getUTCDay(),
  };
}

function dayNumToIso(dayNum: number): string {
  const d = new Date(dayNum * MS_PER_DAY);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

function phaseRangeBounds(
  camp: CampDateRanges | null | undefined,
  phase: "training" | "stationing" | "camp",
): { start: number; end: number } | null {
  if (!camp) return null;
  const startRaw =
    phase === "training"
      ? camp.trainingStartDate
      : phase === "stationing"
        ? camp.siteStartDate
        : camp.campStartDate;
  const endRaw =
    phase === "training"
      ? camp.trainingEndDate
      : phase === "stationing"
        ? camp.siteEndDate
        : camp.campEndDate;

  const start = parseIsoDate(startRaw);
  if (!start) return null;
  const end = parseIsoDate(endRaw);
  const endNum = end && end.dayNum >= start.dayNum ? end.dayNum : start.dayNum;
  return { start: start.dayNum, end: endNum };
}

function defaultLabelFor(phase: SchedulePhase, index: number): string {
  if (phase === "training") return `集訓 D${index}`;
  if (phase === "stationing") return `駐站 D${index}`;
  if (phase === "camp") return `Day ${index}`;
  return `流程 ${index}`;
}

function isDefaultLabel(day: Pick<ScheduleDay, "phase" | "label" | "campDayKey">, oldInferred: InferredDayMeta | null): boolean {
  const trimmed = day.label.trim();
  if (!trimmed) return true;
  if (day.campDayKey && trimmed === day.campDayKey) return true;
  if (oldInferred?.campDayKey && trimmed === oldInferred.campDayKey) return true;
  if (day.phase === "training" && /^集訓\s*D\d+$/.test(trimmed)) return true;
  if (day.phase === "stationing" && /^駐站\s*D\d+$/.test(trimmed)) return true;
  if (day.phase === "camp" && /^Day\s*\d+$/i.test(trimmed)) return true;
  if (day.phase === "other" && /^流程\s*\d+$/.test(trimmed)) return true;
  return false;
}

/** 格式化 YYYY-MM-DD 為 "7/1 三" / "Wed 7/1"；缺漏或不合法時回傳空字串。 */
export function formatDayDate(date: string | null | undefined, isEn: boolean): string {
  const parsed = parseIsoDate(date);
  if (!parsed) return "";
  const md = `${parsed.month}/${parsed.day}`;
  return isEn
    ? `${EN_WEEKDAYS[parsed.weekday]} ${md}`
    : `${md} ${ZH_WEEKDAYS[parsed.weekday]}`;
}

/** 兩行日期膠囊第一行用的「星期 + M/D」（如 "三 7/1" / "Wed 7/1"）。 */
export function formatDayChipDate(date: string | null | undefined, isEn: boolean): string {
  const parsed = parseIsoDate(date);
  if (!parsed) return "";
  const md = `${parsed.month}/${parsed.day}`;
  return isEn
    ? `${EN_WEEKDAYS[parsed.weekday]} ${md}`
    : `${ZH_WEEKDAYS[parsed.weekday]} ${md}`;
}

/** 依營隊設定的集訓／駐站／營期區間推算日期對應的 phase 與 campDayKey（重疊時營期優先）。 */
export function inferDayFromDate(
  camp: CampDateRanges | null | undefined,
  date: string | null | undefined,
): InferredDayMeta | null {
  const parsed = parseIsoDate(date);
  if (!parsed || !camp) return null;

  const campRange = phaseRangeBounds(camp, "camp");
  if (campRange && parsed.dayNum >= campRange.start && parsed.dayNum <= campRange.end) {
    const offset = parsed.dayNum - campRange.start;
    const campDayKey = CAMP_DAYS[offset];
    return campDayKey ? { phase: "camp", campDayKey } : { phase: "camp" };
  }

  const siteRange = phaseRangeBounds(camp, "stationing");
  if (siteRange && parsed.dayNum >= siteRange.start && parsed.dayNum <= siteRange.end) {
    return { phase: "stationing" };
  }

  const trainingRange = phaseRangeBounds(camp, "training");
  if (trainingRange && parsed.dayNum >= trainingRange.start && parsed.dayNum <= trainingRange.end) {
    return { phase: "training" };
  }

  return null;
}

/** 列出營隊設定的所有日期（依階段分組、不重複、最多 21 筆）並標記已被哪一天使用。 */
export function dateChoices(
  camp: CampDateRanges | null | undefined,
  days: ScheduleDay[],
  current?: Pick<ScheduleDay, "id"> | null,
): DateChoice[] {
  if (!camp) return [];

  const usedByDate = new Map<string, string>();
  for (const d of days) {
    if (!d.date || d.id === current?.id) continue;
    if (!usedByDate.has(d.date)) {
      usedByDate.set(d.date, d.label);
    }
  }

  // 先對所有區間日期計算正式階段（處理重疊區間），再依 training -> stationing -> camp 分組輸出
  const byPhase: Record<"training" | "stationing" | "camp", number[]> = {
    training: [],
    stationing: [],
    camp: [],
  };
  const seen = new Set<number>();

  for (const phase of ["training", "stationing", "camp"] as const) {
    const bounds = phaseRangeBounds(camp, phase);
    if (!bounds) continue;
    const cappedEnd = Math.min(bounds.end, bounds.start + MAX_DATE_CHOICES * 2);
    for (let num = bounds.start; num <= cappedEnd; num++) {
      if (seen.has(num)) continue;
      const iso = dayNumToIso(num);
      const canonical = inferDayFromDate(camp, iso);
      if (!canonical || canonical.phase === "other") continue;
      seen.add(num);
      byPhase[canonical.phase].push(num);
    }
  }

  const choices: DateChoice[] = [];
  for (const phase of ["training", "stationing", "camp"] as const) {
    byPhase[phase].sort((a, b) => a - b);
    for (const num of byPhase[phase]) {
      if (choices.length >= MAX_DATE_CHOICES) return choices;
      const iso = dayNumToIso(num);
      const usedByLabel = usedByDate.get(iso);
      choices.push(
        usedByLabel !== undefined
          ? { date: iso, phase, usedByLabel }
          : { date: iso, phase },
      );
    }
  }

  return choices;
}

/** 推測按下「新增一天」時新日期、階段、對應營期天與預設標籤；絕不回傳已用過的日期。 */
export function suggestNextDay(
  days: ScheduleDay[],
  camp: CampDateRanges | null | undefined,
): SuggestedDay {
  const usedDates = new Set<string>();
  let maxDayNum: number | null = null;

  for (const d of days) {
    const parsed = parseIsoDate(d.date);
    if (!parsed) continue;
    usedDates.add(dayNumToIso(parsed.dayNum));
    if (maxDayNum === null || parsed.dayNum > maxDayNum) {
      maxDayNum = parsed.dayNum;
    }
  }

  let candidateDate: string | undefined;
  if (maxDayNum !== null) {
    let nextNum = maxDayNum + 1;
    while (usedDates.has(dayNumToIso(nextNum))) {
      nextNum += 1;
    }
    candidateDate = dayNumToIso(nextNum);
  } else {
    const configured = dateChoices(camp, days);
    const firstUnused = configured.find((c) => !usedDates.has(c.date));
    if (firstUnused) {
      candidateDate = firstUnused.date;
    }
  }

  if (!candidateDate) {
    const campCount = days.filter((d) => d.phase === "camp").length;
    const nextIndex = campCount + 1;
    const campDayKey = CAMP_DAYS[nextIndex - 1];
    return {
      phase: "camp",
      label: defaultLabelFor("camp", nextIndex),
      ...(campDayKey ? { campDayKey } : {}),
    };
  }

  const inferred = inferDayFromDate(camp, candidateDate);
  const phase: SchedulePhase = inferred?.phase ?? "camp";
  const samePhaseCount = days.filter((d) => d.phase === phase).length;
  const nextIndex = samePhaseCount + 1;

  let campDayKey: string | undefined;
  if (inferred) {
    campDayKey = inferred.campDayKey;
  } else if (phase === "camp") {
    campDayKey = CAMP_DAYS[nextIndex - 1];
  }

  const label = campDayKey ?? defaultLabelFor(phase, nextIndex);
  return {
    phase,
    label,
    date: candidateDate,
    ...(campDayKey ? { campDayKey } : {}),
  };
}

/** 依目前是否全部已有遞增日期決定按日期插入或接在最後。 */
export function insertDayInOrder(days: ScheduleDay[], newDay: ScheduleDay): ScheduleDay[] {
  const newParsed = parseIsoDate(newDay.date);
  if (!newParsed || days.length === 0) {
    return [...days, newDay];
  }

  let prevNum = -Infinity;
  const nums: number[] = [];
  for (const d of days) {
    const p = parseIsoDate(d.date);
    if (!p || p.dayNum < prevNum) {
      return [...days, newDay];
    }
    prevNum = p.dayNum;
    nums.push(p.dayNum);
  }

  const insertAt = nums.findIndex((num) => num > newParsed.dayNum);
  if (insertAt < 0) return [...days, newDay];
  return [...days.slice(0, insertAt), newDay, ...days.slice(insertAt)];
}

/**
 * 套用新日期：只有 phase／campDayKey 為空或仍符合舊日期推算結果時才跟著切換，
 * 標籤也只在仍為預設標籤時才更新；清空日期時只清 date。
 */
export function applyDayDate(
  day: ScheduleDay,
  date: string | null | undefined,
  camp: CampDateRanges | null | undefined,
): ScheduleDay {
  const parsed = parseIsoDate(date);
  if (!parsed) {
    return { ...day, date: undefined };
  }

  const iso = dayNumToIso(parsed.dayNum);
  const oldInferred = day.date ? inferDayFromDate(camp, day.date) : null;
  const newInferred = inferDayFromDate(camp, iso);

  const phaseFollows =
    !day.phase ||
    (!day.date && day.phase === "camp") ||
    (oldInferred !== null && day.phase === oldInferred.phase);

  const keyFollows =
    !day.campDayKey ||
    (oldInferred !== null && day.campDayKey === oldInferred.campDayKey);

  const nextPhase: SchedulePhase =
    newInferred && phaseFollows ? newInferred.phase : day.phase;

  let nextCampDayKey = day.campDayKey;
  if (newInferred && keyFollows) {
    nextCampDayKey = nextPhase === "camp" ? newInferred.campDayKey : undefined;
  } else if (nextPhase !== "camp" && phaseFollows && keyFollows) {
    nextCampDayKey = undefined;
  }

  let nextLabel = day.label;
  if (newInferred && isDefaultLabel(day, oldInferred)) {
    if (nextCampDayKey) {
      nextLabel = nextCampDayKey;
    } else if (nextPhase !== "other") {
      const bounds = phaseRangeBounds(camp, nextPhase);
      const offset = bounds ? parsed.dayNum - bounds.start + 1 : 1;
      nextLabel = defaultLabelFor(nextPhase, Math.max(1, offset));
    }
  }

  return {
    ...day,
    date: iso,
    phase: nextPhase,
    campDayKey: nextCampDayKey,
    label: nextLabel,
  };
}

/** 手機日期格線欄數（最多 10 天一或兩排平衡排列）。 */
export function dayGridColumns(count: number): number {
  if (count <= 1) return 1;
  if (count <= 5) return count;
  if (count === 6) return 3;
  if (count <= 8) return 4;
  return 5;
}

/**
 * 抽出日期標題裡真正有意義的補充說明（去除日期、星期、第N天、Day NN、階段詞與殘留空括號），
 * 不吃掉像「一日營運」「天文課」「3/4 拍」這類正常文字。
 */
export function dayDescription(day: Pick<ScheduleDay, "label" | "date">): string {
  let text = (day.label ?? "").trim();
  if (!text) return "";

  // 1. 移除完整的 YYYY/MM/DD 或 YYYY-MM-DD 日期
  text = text.replace(/\b\d{4}[/-]\d{1,2}[/-]\d{1,2}\b/g, " ");

  // 2. 移除與 day.date 相符的 M/D（避免誤傷內文中的「3/4 拍」）
  const parsedDate = parseIsoDate(day.date);
  if (parsedDate) {
    const mdPattern = new RegExp(
      `(?<!\\d)0?${parsedDate.month}[/-]0?${parsedDate.day}(?!\\d|\\s*拍)`,
      "g",
    );
    text = text.replace(mdPattern, " ");
  }

  // 3. 移除開頭的 M/D 日期（允許前面有階段詞），保留如「3/4 拍」
  text = text.replace(
    /^\s*(?:(?:行前集訓|行前訓|集訓|駐站|營期)\s*)?(?:0?[1-9]|1[0-2])[/-](?:0?[1-9]|[12]\d|3[01])(?!\d|\s*拍)(?=\s|$|[（(【[第Dd])/,
    " ",
  );

  // 4. 移除星期標記（單一中文數字僅限括號內，不傷「一日營運」）
  text = text.replace(/[（(【[]\s*(?:星期|週|周)?[日一二三四五六]\s*[）)】\]]/g, " ");
  text = text.replace(/(?:星期|週|周)[日一二三四五六]/g, " ");
  text = text.replace(
    /[（(]\s*(?:Sun|Mon|Tue|Wed|Thu|Fri|Sat)(?:day|nesday|sday|rsday)?\s*[）)]/gi,
    " ",
  );
  text = text.replace(
    /\b(?:Sun|Mon|Tue|Wed|Thu|Fri|Sat)(?:day|nesday|sday|rsday)?\b/gi,
    " ",
  );

  // 5. 移除「第N天」、Day NN、D\d+
  text = text.replace(/第\s*(?:\d+|[一二三四五六七八九十零〇]+)\s*天/g, " ");
  text = text.replace(/\b(?:day\s*\d+|d\d+)\b/gi, " ");

  // 6. 移除階段關鍵字（長詞優先）
  text = text.replace(/行前集訓|行前訓|集訓|駐站|營期/g, " ");

  // 7. 反覆移除殘留的空括號與前後標點
  let prev = "";
  while (prev !== text) {
    prev = text;
    text = text.replace(/[（(【[]\s*[·・,，、\-–—:：]*\s*[）)】\]]/g, " ");
  }
  text = text
    .replace(/\s+/g, " ")
    .replace(/^[\s·・,，、\-–—:：/／]+|[\s·・,，、\-–—:：/／]+$/g, "")
    .trim();

  return text;
}

const ZH_DIGITS: Record<string, number> = {
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
};

function parseZhDayNumber(raw: string): number | null {
  if (raw === "十") return 10;
  if (raw.length === 1 && ZH_DIGITS[raw]) return ZH_DIGITS[raw];
  const tenIdx = raw.indexOf("十");
  if (tenIdx >= 0) {
    const tensPart = raw.slice(0, tenIdx);
    const onesPart = raw.slice(tenIdx + 1);
    const tens = tensPart ? ZH_DIGITS[tensPart] : 1;
    const ones = onesPart ? ZH_DIGITS[onesPart] : 0;
    if (tens !== undefined && ones !== undefined) {
      return tens * 10 + ones;
    }
  }
  return null;
}

function extractCampDayNumber(label: string): number | null {
  const arabic = /(?:\bday\s*|第\s*)0*(\d+)/i.exec(label);
  if (arabic) {
    const n = Number(arabic[1]);
    if (Number.isFinite(n) && n > 0) return n;
  }
  const zh = /第\s*([一二三四五六七八九十]+)\s*天/.exec(label);
  if (zh) {
    return parseZhDayNumber(zh[1]);
  }
  return null;
}

function baseShortName(
  day: ScheduleDay,
  index: number,
  days: ScheduleDay[],
  isEn: boolean,
): string {
  const key = day.campDayKey?.trim();
  if (key) return key;

  if (day.phase === "training" || day.phase === "stationing") {
    const peers = days.filter(
      (d) => d.phase === day.phase && !d.campDayKey?.trim(),
    );
    const word =
      day.phase === "training"
        ? isEn
          ? "Training"
          : "集訓"
        : isEn
          ? "Stationing"
          : "駐站";
    if (peers.length > 1) {
      const peerPos = peers.findIndex((d) => d.id === day.id) + 1;
      return isEn ? `${word} ${peerPos}` : `${word}${peerPos}`;
    }
    return word;
  }

  // 營期不論中英文一律統一為 Day N（優先取標題天數，否則取在營期天中的序位）
  if (day.phase === "camp") {
    const fromLabel = extractCampDayNumber(day.label);
    if (fromLabel !== null) return `Day ${fromLabel}`;
    const campPeers = days.filter((d) => d.phase === "camp");
    const campPos = campPeers.findIndex((d) => d.id === day.id);
    return `Day ${campPos >= 0 ? campPos + 1 : index + 1}`;
  }

  const cleaned = dayDescription(day);
  if (cleaned) return cleaned;
  return isEn ? `Day ${index + 1}` : `第 ${index + 1} 天`;
}

/**
 * 日期膠囊顯示用的精簡短名（永遠不直接放 80 字匯入原始標題）。
 * 若同列出現重複短名且沒有不同日期可區分，則補上序號確保唯一。
 */
export function dayShortName(
  day: ScheduleDay,
  days: ScheduleDay[],
  isEn: boolean,
): string {
  const index = days.findIndex((d) => d.id === day.id);
  const safeIndex = index >= 0 ? index : 0;
  const base = baseShortName(day, safeIndex, days, isEn);
  const myDateKey = formatDayDate(day.date, isEn);

  const hasAmbiguousDuplicate = days.some((other, otherIdx) => {
    if (other.id === day.id) return false;
    const otherBase = baseShortName(other, otherIdx, days, isEn);
    if (otherBase !== base) return false;
    const otherDateKey = formatDayDate(other.date, isEn);
    // 若兩者皆無日期或日期相同，則無法靠日期列區分
    return !myDateKey || !otherDateKey || myDateKey === otherDateKey;
  });

  if (hasAmbiguousDuplicate) {
    return `${base} (${safeIndex + 1})`;
  }
  return base;
}

/** 下拉選單用的單行日期文字（短名 · 日期，若有說明附在後方）。 */
export function formatDayOptionLabel(
  day: ScheduleDay,
  days: ScheduleDay[],
  isEn: boolean,
): string {
  const short = dayShortName(day, days, isEn);
  const dateText = formatDayDate(day.date, isEn);
  const desc = dayDescription(day);
  const head = dateText ? `${short} · ${dateText}` : short;
  if (desc && desc !== short) {
    return `${head} — ${desc}`;
  }
  return head;
}
