import type {
  ScheduleDay,
  ScheduleHighlightColor,
  ScheduleSlot,
} from "@/types/schedule";
import { applySlotEdit, insertNewSlot, parseTimeInput } from "@/lib/schedule-edit";
import { mergeSlotEdit } from "@/lib/schedule-merge";

export interface TitleSuggestion {
  title: string;
  durationMinutes: number | null;
  location: string;
  assignee: string;
  color: ScheduleHighlightColor;
}

export interface SuggestTitlesOptions {
  query: string;
  day: ScheduleDay;
  slot: Pick<ScheduleSlot, "id" | "startMinutes">;
  limit?: number;
}

export interface SuggestValuesOptions {
  query: string;
  title?: string;
  dayId?: string;
  slotId?: string;
  limit?: number;
}

export interface QuickEntryResult {
  title: string;
  startMinutes?: number;
  durationMinutes?: number;
}

export interface SlotImpact {
  count: number;
  minutes: number;
}

export interface ParsedSlotLine {
  title: string;
  startMinutes?: number;
  durationMinutes?: number;
  location?: string;
  assignee?: string;
}

export interface BuildSlotsResult {
  slots: ScheduleSlot[];
  added: ScheduleSlot[];
}

const MINUTES_PER_DAY = 1440;
const DEFAULT_QUICK_DURATION = 30;
const DEFAULT_QUICK_START = 9 * 60;

const ROUTINE_WINDOW_MINUTES = 45;

const COLOR_KEYWORD_RULES: Array<[RegExp, ScheduleHighlightColor]> = [
  [/報到|始業|結業|開幕|閉幕|典禮|頒獎/, "ceremony"],
  [/闖關|破冰|遊戲|活動|晚會|營火|大地/, "activity"],
  [/課程|講座|工作坊/, "course"],
  [/教學|實驗|科學/, "teaching"],
];

interface FlatSlotEntry {
  pos: number;
  dayId: string;
  slot: ScheduleSlot;
}

function flattenSlots(days: ScheduleDay[]): FlatSlotEntry[] {
  const out: FlatSlotEntry[] = [];
  let pos = 0;
  for (const d of days) {
    for (const s of d.slots) {
      out.push({ pos, dayId: d.id, slot: s });
      pos += 1;
    }
  }
  return out;
}

function findTargetPosition(
  flat: FlatSlotEntry[],
  dayId: string,
  slotId: string,
): number {
  const existing = flat.find((e) => e.slot.id === slotId);
  if (existing) return existing.pos;

  // 新時段尚未寫入 days，視為落在目前這一天的尾端之後
  let lastInDay = -1;
  for (const e of flat) {
    if (e.dayId === dayId) lastInDay = e.pos;
  }
  return lastInDay >= 0 ? lastInDay + 1 : flat.length;
}

function pickFromClosestEarlier(
  occurrences: FlatSlotEntry[],
  targetPos: number,
): TitleSuggestion {
  const earlier = occurrences
    .filter((e) => e.pos < targetPos)
    .sort((a, b) => b.pos - a.pos);
  const later = occurrences
    .filter((e) => e.pos >= targetPos)
    .sort((a, b) => a.pos - b.pos);
  const ordered = [...earlier, ...later];

  let durationMinutes: number | null = null;
  let location = "";
  let assignee = "";
  let color: ScheduleHighlightColor = "none";

  for (const { slot } of ordered) {
    if (durationMinutes === null && typeof slot.durationMinutes === "number") {
      durationMinutes = slot.durationMinutes;
    }
    if (!location && slot.location.trim()) {
      location = slot.location.trim();
    }
    if (!assignee && slot.assignee.trim()) {
      assignee = slot.assignee.trim();
    }
    if (color === "none" && slot.color !== "none") {
      color = slot.color;
    }
    if (durationMinutes !== null && location && assignee && color !== "none") {
      break;
    }
  }

  return {
    title: ordered[0].slot.title.trim(),
    durationMinutes,
    location,
    assignee,
    color,
  };
}

/**
 * 依營隊既有流程建議時段標題。
 * 有輸入時做不分大小寫包含比對（前綴優先、次數次之，不含完全相同）；
 * 空白時只建議「其他天在 45 分鐘內開始且今天尚未出現」的常態項目。
 */
export function suggestTitles(
  days: ScheduleDay[],
  { query, day, slot, limit = 4 }: SuggestTitlesOptions,
): TitleSuggestion[] {
  if (limit <= 0) return [];
  const flat = flattenSlots(days);
  const targetPos = findTargetPosition(flat, day.id, slot.id);

  const groups = new Map<string, FlatSlotEntry[]>();
  for (const entry of flat) {
    if (entry.slot.id === slot.id) continue;
    const trimmed = entry.slot.title.trim();
    if (!trimmed) continue;
    const list = groups.get(trimmed);
    if (list) list.push(entry);
    else groups.set(trimmed, [entry]);
  }

  const trimmedQuery = query.trim();
  const qLower = trimmedQuery.toLowerCase();

  if (qLower) {
    const candidates: Array<{
      title: string;
      isPrefix: boolean;
      count: number;
      distance: number;
      occurrences: FlatSlotEntry[];
    }> = [];

    for (const [title, occurrences] of groups) {
      const lower = title.toLowerCase();
      if (lower === qLower) continue;
      if (!lower.includes(qLower)) continue;
      const closestDistance = Math.min(
        ...occurrences.map((e) => Math.abs(targetPos - e.pos)),
      );
      candidates.push({
        title,
        isPrefix: lower.startsWith(qLower),
        count: occurrences.length,
        distance: closestDistance,
        occurrences,
      });
    }

    candidates.sort((a, b) => {
      if (a.isPrefix !== b.isPrefix) return a.isPrefix ? -1 : 1;
      if (a.count !== b.count) return b.count - a.count;
      if (a.distance !== b.distance) return a.distance - b.distance;
      return a.title.localeCompare(b.title);
    });

    return candidates
      .slice(0, limit)
      .map((c) => pickFromClosestEarlier(c.occurrences, targetPos));
  }

  // 空白輸入：只挑其他天在 ±45 分鐘內開始、且今天還沒出現的常態項目
  const titlesOnThisDay = new Set(
    day.slots
      .filter((s) => s.id !== slot.id)
      .map((s) => s.title.trim())
      .filter(Boolean),
  );

  const routines: Array<{
    title: string;
    count: number;
    minTimeDiff: number;
    occurrences: FlatSlotEntry[];
  }> = [];

  for (const [title, occurrences] of groups) {
    if (titlesOnThisDay.has(title)) continue;
    let minTimeDiff = Infinity;
    for (const occ of occurrences) {
      if (occ.dayId === day.id) continue;
      const diff = Math.abs(occ.slot.startMinutes - slot.startMinutes);
      if (diff <= ROUTINE_WINDOW_MINUTES && diff < minTimeDiff) {
        minTimeDiff = diff;
      }
    }
    if (!Number.isFinite(minTimeDiff)) continue;
    routines.push({
      title,
      count: occurrences.length,
      minTimeDiff,
      occurrences,
    });
  }

  routines.sort((a, b) => {
    if (a.count !== b.count) return b.count - a.count;
    if (a.minTimeDiff !== b.minTimeDiff) return a.minTimeDiff - b.minTimeDiff;
    return a.title.localeCompare(b.title);
  });

  return routines
    .slice(0, limit)
    .map((r) => pickFromClosestEarlier(r.occurrences, targetPos));
}

/**
 * 套用標題建議：填標題，空白時補地點與負責人，未動過時補時長與分類色。
 * 絕不覆寫 remarks、rotation 或 subItems。
 */
export function applyTitleSuggestion(
  slot: ScheduleSlot,
  suggestion: TitleSuggestion,
  touched: ReadonlySet<string> = new Set(),
): ScheduleSlot {
  const next: ScheduleSlot = {
    ...slot,
    title: suggestion.title,
  };

  if (!slot.location.trim() && suggestion.location) {
    next.location = suggestion.location;
  }
  if (!slot.assignee.trim() && suggestion.assignee) {
    next.assignee = suggestion.assignee;
  }
  if (!touched.has("durationMinutes") && suggestion.durationMinutes !== null) {
    next.durationMinutes = suggestion.durationMinutes;
  }
  if (
    !touched.has("color") &&
    slot.color === "none" &&
    suggestion.color !== "none"
  ) {
    next.color = suggestion.color;
  }

  return next;
}

/**
 * 建議本營隊用過的地點或負責人（包含細項），依同標題 > 同一天 > 使用次數排序。
 */
export function suggestValues(
  days: ScheduleDay[],
  field: "location" | "assignee",
  { query, title = "", dayId, slotId, limit = 4 }: SuggestValuesOptions,
): string[] {
  if (limit <= 0) return [];
  const titleLower = title.trim().toLowerCase();
  const qLower = query.trim().toLowerCase();

  const stats = new Map<
    string,
    { value: string; sameTitle: number; sameDay: number; total: number }
  >();

  const record = (raw: string, isSameTitle: boolean, isSameDay: boolean) => {
    const val = raw.trim();
    if (!val) return;
    const entry = stats.get(val) ?? {
      value: val,
      sameTitle: 0,
      sameDay: 0,
      total: 0,
    };
    entry.total += 1;
    if (isSameTitle) entry.sameTitle += 1;
    if (isSameDay) entry.sameDay += 1;
    stats.set(val, entry);
  };

  for (const d of days) {
    const isSameDay = Boolean(dayId && d.id === dayId);
    for (const s of d.slots) {
      const slotSameTitle = Boolean(
        titleLower && s.title.trim().toLowerCase() === titleLower,
      );
      if (s.id !== slotId) {
        record(s[field], slotSameTitle, isSameDay);
      }
      for (const sub of s.subItems ?? []) {
        const subSameTitle = Boolean(
          titleLower &&
            (sub.title.trim().toLowerCase() === titleLower || slotSameTitle),
        );
        record(sub[field], subSameTitle, isSameDay);
      }
    }
  }

  const candidates = [...stats.values()].filter((entry) => {
    const lower = entry.value.toLowerCase();
    if (qLower && lower === qLower) return false;
    if (qLower && !lower.includes(qLower)) return false;
    return true;
  });

  candidates.sort((a, b) => {
    const aSameTitle = a.sameTitle > 0 ? 1 : 0;
    const bSameTitle = b.sameTitle > 0 ? 1 : 0;
    if (aSameTitle !== bSameTitle) return bSameTitle - aSameTitle;
    if (a.sameTitle !== b.sameTitle) return b.sameTitle - a.sameTitle;

    const aSameDay = a.sameDay > 0 ? 1 : 0;
    const bSameDay = b.sameDay > 0 ? 1 : 0;
    if (aSameDay !== bSameDay) return bSameDay - aSameDay;
    if (a.sameDay !== b.sameDay) return b.sameDay - a.sameDay;

    if (a.total !== b.total) return b.total - a.total;
    if (qLower) {
      const aPrefix = a.value.toLowerCase().startsWith(qLower) ? 1 : 0;
      const bPrefix = b.value.toLowerCase().startsWith(qLower) ? 1 : 0;
      if (aPrefix !== bPrefix) return bPrefix - aPrefix;
    }
    return a.value.localeCompare(b.value);
  });

  return candidates.slice(0, limit).map((c) => c.value);
}

/** 依同標題最後用過的分類色猜色；若無紀錄再依關鍵字判斷。 */
export function guessColor(
  title: string,
  days: ScheduleDay[],
): ScheduleHighlightColor {
  const trimmed = title.trim();
  if (!trimmed) return "none";
  const lower = trimmed.toLowerCase();

  for (let i = days.length - 1; i >= 0; i--) {
    const slots = days[i].slots;
    for (let j = slots.length - 1; j >= 0; j--) {
      const s = slots[j];
      if (s.title.trim().toLowerCase() === lower && s.color !== "none") {
        return s.color;
      }
    }
  }

  for (const [pattern, color] of COLOR_KEYWORD_RULES) {
    if (pattern.test(trimmed)) return color;
  }

  return "none";
}

function toHalfWidthDigits(raw: string): string {
  return raw.replace(/[０-９]/g, (c) =>
    String.fromCharCode(c.charCodeAt(0) - 0xfee0),
  );
}

function parseLeadingTimeToken(
  token: string,
): { startMinutes: number; durationMinutes: number | null } | null {
  const half = toHalfWidthDigits(token.trim()).replace(
    /(\d{1,2})點半/g,
    "$1:30",
  );
  // 排除純 1-2 位數字（如「3 隊集合」），僅接受含分隔符號、範圍或 3-4 位時間（如 930、1030）
  const hasClockPunct = /[:：.．點\-~–—－～〜]/.test(half);
  const isCompactClock = /^\d{3,4}$/.test(half);
  if (!hasClockPunct && !isCompactClock) return null;
  // 單純 3 位數字如 100 易與人數混淆，只接受 06:00 起的 3 位簡寫（600–959）或 4 位數
  if (/^\d{3}$/.test(half) && Number(half[0]) < 6) return null;

  const parsed = parseTimeInput(half);
  if (!parsed) return null;
  return {
    startMinutes: parsed.startMinutes,
    durationMinutes: parsed.durationMinutes,
  };
}

/**
 * 解析標題開頭的時間（須以空白分隔）與／或結尾的時長（如「 60分」、「 60min」）。
 * 若沒有合法時間／時長或拆完後沒有標題文字則回傳 null。
 */
export function parseQuickEntry(text: string): QuickEntryResult | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  let rest = trimmed;
  let startMinutes: number | undefined;
  let durationMinutes: number | undefined;

  // 1. 開頭時間（必須後面緊跟空白）
  const leadingMatch = /^(\S+)\s+([\s\S]+)$/.exec(rest);
  if (leadingMatch) {
    const parsed = parseLeadingTimeToken(leadingMatch[1]);
    if (parsed) {
      startMinutes = parsed.startMinutes;
      if (parsed.durationMinutes !== null) {
        durationMinutes = parsed.durationMinutes;
      }
      rest = leadingMatch[2].trim();
    }
  }

  // 2. 結尾時長（必須前面有空白）
  const trailingMatch = /^([\s\S]+?)\s+([0-9０-９]{1,3})\s*(?:分鐘|分|mins?)$/i.exec(
    rest,
  );
  if (trailingMatch) {
    const mins = Number(toHalfWidthDigits(trailingMatch[2]));
    if (Number.isFinite(mins) && mins > 0) {
      durationMinutes = mins;
      rest = trailingMatch[1].trim();
    }
  }

  if (startMinutes === undefined && durationMinutes === undefined) return null;
  if (!rest) return null;

  const result: QuickEntryResult = { title: rest };
  if (startMinutes !== undefined) result.startMinutes = startMinutes;
  if (durationMinutes !== undefined) result.durationMinutes = durationMinutes;
  return result;
}

/**
 * 計算套用本次編輯後，同一天會有幾段「其他時段」移動與最大移動分鐘數（正為順延、負為提前）。
 */
export function describeSlotImpact(
  daySlots: ScheduleSlot[],
  opened: ScheduleSlot | null,
  draft: ScheduleSlot,
  isNew: boolean,
): SlotImpact | null {
  let nextSlots: ScheduleSlot[];
  if (isNew) {
    nextSlots = insertNewSlot(daySlots, draft);
  } else {
    const current = daySlots.find((s) => s.id === draft.id);
    if (!current) return null;
    const merged = opened ? mergeSlotEdit(opened, draft, current) : draft;
    nextSlots = applySlotEdit(daySlots, merged);
  }

  const beforeStartById = new Map<string, number>();
  for (const s of daySlots) {
    beforeStartById.set(s.id, s.startMinutes);
  }

  let count = 0;
  let largestDelta = 0;
  for (const s of nextSlots) {
    if (s.id === draft.id) continue;
    const prevStart = beforeStartById.get(s.id);
    if (prevStart === undefined) continue;
    const delta = s.startMinutes - prevStart;
    if (delta !== 0) {
      count += 1;
      if (Math.abs(delta) > Math.abs(largestDelta)) {
        largestDelta = delta;
      }
    }
  }

  return count > 0 ? { count, minutes: largestDelta } : null;
}

const LINE_DURATION_TOKEN = /^([0-9０-９]{1,3})(?:分鐘|分|mins?)$/i;
const LINE_LOCATION_TOKEN = /^[@＠](.+)$/;
const LINE_ASSIGNEE_TOKEN = /^[#＃](.+)$/;

/**
 * 解析單行快打文字：可選開頭時間／範圍，以及空白分隔的 60分、@地點、#負責人 標記，其餘皆為標題。
 * 拆完若沒有標題文字則回傳 null。
 */
export function parseSlotLine(text: string): ParsedSlotLine | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  let rest = trimmed;
  let hasLeadingTime = false;
  let startMinutes: number | undefined;
  let durationMinutes: number | undefined;

  const leadingMatch = /^(\S+)\s+([\s\S]+)$/.exec(rest);
  if (leadingMatch) {
    const parsed = parseLeadingTimeToken(leadingMatch[1]);
    if (parsed) {
      hasLeadingTime = true;
      startMinutes = parsed.startMinutes;
      if (parsed.durationMinutes !== null) {
        durationMinutes = parsed.durationMinutes;
      }
      rest = leadingMatch[2].trim();
    }
  }

  let location: string | undefined;
  let assignee: string | undefined;
  const titleParts: string[] = [];
  const tokens = rest.split(/\s+/);

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    const precededBySpace = i > 0 || hasLeadingTime;

    const locMatch = LINE_LOCATION_TOKEN.exec(token);
    if (locMatch) {
      const val = locMatch[1].trim();
      if (val) {
        location = val;
        continue;
      }
    }

    const assigneeMatch = LINE_ASSIGNEE_TOKEN.exec(token);
    if (assigneeMatch) {
      const val = assigneeMatch[1].trim();
      if (val) {
        assignee = val;
        continue;
      }
    }

    if (precededBySpace) {
      const durMatch = LINE_DURATION_TOKEN.exec(token);
      if (durMatch) {
        const mins = Number(toHalfWidthDigits(durMatch[1]));
        if (Number.isFinite(mins) && mins > 0) {
          durationMinutes = mins;
          continue;
        }
      }
    }

    titleParts.push(token);
  }

  const title = titleParts.join(" ").trim();
  if (!title) return null;

  const result: ParsedSlotLine = { title };
  if (startMinutes !== undefined) result.startMinutes = startMinutes;
  if (durationMinutes !== undefined) result.durationMinutes = durationMinutes;
  if (location !== undefined) result.location = location;
  if (assignee !== undefined) result.assignee = assignee;
  return result;
}

function findExactTitleDefaults(
  title: string,
  days: ScheduleDay[],
  extraSlots: ScheduleSlot[],
): Omit<TitleSuggestion, "title"> | null {
  const lower = title.trim().toLowerCase();
  if (!lower) return null;

  const all: ScheduleSlot[] = [];
  for (const d of days) {
    for (const s of d.slots) {
      if (s.title.trim().toLowerCase() === lower) all.push(s);
    }
  }
  for (const s of extraSlots) {
    if (s.title.trim().toLowerCase() === lower) all.push(s);
  }
  if (all.length === 0) return null;

  let durationMinutes: number | null = null;
  let location = "";
  let assignee = "";
  let color: ScheduleHighlightColor = "none";

  // 從最晚出現的同標題往回找每個有填的欄位
  for (let i = all.length - 1; i >= 0; i--) {
    const s = all[i];
    if (durationMinutes === null && typeof s.durationMinutes === "number") {
      durationMinutes = s.durationMinutes;
    }
    if (!location && s.location.trim()) location = s.location.trim();
    if (!assignee && s.assignee.trim()) assignee = s.assignee.trim();
    if (color === "none" && s.color !== "none") color = s.color;
    if (durationMinutes !== null && location && assignee && color !== "none") break;
  }

  return { durationMinutes, location, assignee, color };
}

/**
 * 將一或多行快打文字轉成新時段並依 insertNewSlot 規則插入該天流程（忽略空白行）。
 * 未寫時間者接在前一段之後；跨午夜自動延續至 1440+；未填欄位依同標題紀錄與 guessColor 補齊。
 */
export function buildSlotsFromLines(
  lines: string[],
  daySlots: ScheduleSlot[],
  days: ScheduleDay[],
  createSlotId?: (index: number) => string,
): BuildSlotsResult {
  let currentSlots = [...daySlots];
  const added: ScheduleSlot[] = [];
  let prevAdded: ScheduleSlot | null = null;

  for (const rawLine of lines) {
    const parsed = parseSlotLine(rawLine);
    if (!parsed) continue;

    const anchor = prevAdded ?? currentSlots[currentSlots.length - 1] ?? null;
    const anchorEnd = anchor
      ? anchor.durationMinutes !== null
        ? anchor.startMinutes + anchor.durationMinutes
        : anchor.startMinutes + DEFAULT_QUICK_DURATION
      : DEFAULT_QUICK_START;

    let startMinutes: number;
    if (parsed.startMinutes !== undefined) {
      const acrossMidnight =
        anchor !== null &&
        (anchorEnd >= MINUTES_PER_DAY ||
          anchor.startMinutes >= MINUTES_PER_DAY ||
          (anchor.startMinutes >= 22 * 60 && parsed.startMinutes < 6 * 60));
      startMinutes =
        acrossMidnight && parsed.startMinutes < MINUTES_PER_DAY / 2
          ? parsed.startMinutes + MINUTES_PER_DAY
          : parsed.startMinutes;
    } else {
      startMinutes = anchor ? anchorEnd : DEFAULT_QUICK_START;
    }

    const matched = findExactTitleDefaults(parsed.title, days, added);
    const durationMinutes =
      parsed.durationMinutes ?? matched?.durationMinutes ?? DEFAULT_QUICK_DURATION;
    const location = parsed.location ?? matched?.location ?? "";
    const assignee = parsed.assignee ?? matched?.assignee ?? "";
    const color =
      matched && matched.color !== "none"
        ? matched.color
        : guessColor(parsed.title, days);

    const newSlot: ScheduleSlot = {
      id: createSlotId ? createSlotId(added.length) : `quick-${added.length + 1}`,
      startMinutes,
      durationMinutes,
      isPinned: false,
      isFlexible: false,
      title: parsed.title,
      assignee,
      location,
      remarks: "",
      color,
      subItems: [],
    };

    currentSlots = insertNewSlot(currentSlots, newSlot);
    added.push(newSlot);
    prevAdded = currentSlots.find((s) => s.id === newSlot.id) ?? newSlot;
  }

  return { slots: currentSlots, added };
}
