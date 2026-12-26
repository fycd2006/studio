/**
 * 流程表的編輯規則（純函式）。
 *
 * 原則：使用者沒動到的時間不會自己變。需要順延時，後面整段平移，原本的空檔（例如午休）照留；
 * 碰到固定時段或沒有結束時間的時段就停下來。
 */
import type { ScheduleSlot } from "@/types/schedule";
import { parseTimeRange } from "@/lib/schedule-time";

const MINUTES_PER_DAY = 1440;
const DEFAULT_DURATION = 30;

function endOf(slot: ScheduleSlot): number | null {
  return slot.durationMinutes === null ? null : slot.startMinutes + slot.durationMinutes;
}

/** 找出與 slots[index] 連續且同起點的平行群組範圍。 */
function parallelGroupBounds(slots: ScheduleSlot[], index: number): { start: number; end: number } {
  const startMinutes = slots[index].startMinutes;
  let start = index;
  while (start > 0 && slots[start - 1].startMinutes === startMinutes) {
    start--;
  }
  let end = index;
  while (end + 1 < slots.length && slots[end + 1].startMinutes === startMinutes) {
    end++;
  }
  return { start, end };
}

/** 平行群組最晚的結束時間；任一成員無結束時間則視為未知（null）。 */
function parallelGroupEnd(slots: ScheduleSlot[], start: number, end: number): number | null {
  let latest: number | null = null;
  for (let i = start; i <= end; i++) {
    const slotEnd = endOf(slots[i]);
    if (slotEnd === null) return null;
    latest = latest === null ? slotEnd : Math.max(latest, slotEnd);
  }
  return latest;
}

function sortByStartMinutes(slots: ScheduleSlot[]): ScheduleSlot[] {
  return [...slots].sort((a, b) => a.startMinutes - b.startMinutes);
}

/** 從 fromIndex 起整段平移；遇到固定時段停下，沒有結束時間的時段之後也不再推。 */
function shiftFrom(slots: ScheduleSlot[], fromIndex: number, delta: number): ScheduleSlot[] {
  if (delta === 0) return slots;
  const next = [...slots];
  for (let i = fromIndex; i < next.length; i++) {
    if (next[i].isPinned) break;
    next[i] = { ...next[i], startMinutes: Math.max(0, next[i].startMinutes + delta) };
    if (next[i].durationMinutes === null) break;
  }
  return next;
}

/** 更新一個時段；所屬平行群組的最晚結束時間有變時，後面跟著平移同樣的分鐘數。 */
export function applySlotEdit(slots: ScheduleSlot[], updated: ScheduleSlot): ScheduleSlot[] {
  const index = slots.findIndex((slot) => slot.id === updated.id);
  if (index < 0) return slots;
  const next = slots.map((slot, i) => (i === index ? updated : slot));
  const { start, end } = parallelGroupBounds(slots, index);
  const groupOldEnd = parallelGroupEnd(slots, start, end);
  const groupNewEnd = parallelGroupEnd(next, start, end);
  if (groupOldEnd === null || groupNewEnd === null) return next;
  const delta = groupNewEnd - groupOldEnd;
  if (delta === 0) return next;
  return shiftFrom(next, end + 1, delta);
}

/** 插入到 index 的位置。前後有空檔就先用空檔，不夠才把後面往後推。 */
export function insertSlotAt(
  slots: ScheduleSlot[],
  index: number,
  slot: ScheduleSlot,
  options: { fitGap?: boolean } = {},
): ScheduleSlot[] {
  let at = Math.max(0, Math.min(index, slots.length));
  // 落在平行群組中間時改插到整組平行時段之後
  if (at > 0 && at < slots.length && slots[at - 1].startMinutes === slots[at].startMinutes) {
    const groupStart = slots[at - 1].startMinutes;
    while (at < slots.length && slots[at].startMinutes === groupStart) {
      at++;
    }
  }

  const prev = slots[at - 1];
  const following = slots[at];
  let start: number;
  if (prev) {
    const prevGroup = parallelGroupBounds(slots, at - 1);
    const prevEnd = parallelGroupEnd(slots, prevGroup.start, prevGroup.end);
    start = prevEnd ?? prev.startMinutes + DEFAULT_DURATION;
  } else if (following) {
    start = Math.max(0, following.startMinutes - (slot.durationMinutes ?? DEFAULT_DURATION));
  } else {
    start = slot.startMinutes;
  }

  const gap = following ? following.startMinutes - start : 0;
  const placed: ScheduleSlot = {
    ...slot,
    startMinutes: start,
    durationMinutes:
      options.fitGap && slot.durationMinutes !== null && gap > 0
        ? Math.min(slot.durationMinutes, gap)
        : slot.durationMinutes,
  };
  const next = [...slots.slice(0, at), placed, ...slots.slice(at)];
  const end = endOf(placed);
  if (!following || end === null || end <= following.startMinutes) {
    return sortByStartMinutes(next);
  }
  return sortByStartMinutes(shiftFrom(next, at + 1, end - following.startMinutes));
}

/** 儲存面板新建的時段：保留使用者輸入的時間並按時間排序，只在重疊時往後推，不把後面拉前。 */
export function insertNewSlot(slots: ScheduleSlot[], slot: ScheduleSlot): ScheduleSlot[] {
  const placed: ScheduleSlot = { ...slot };
  const at = slots.findIndex((item) => item.startMinutes > placed.startMinutes);
  const insertIndex = at < 0 ? slots.length : at;
  const next = [...slots.slice(0, insertIndex), placed, ...slots.slice(insertIndex)];
  const end = endOf(placed);
  const following = slots[insertIndex];
  if (!following || end === null || end <= following.startMinutes) {
    return sortByStartMinutes(next);
  }
  return sortByStartMinutes(shiftFrom(next, insertIndex + 1, end - following.startMinutes));
}

function canSimpleReorder(slots: ScheduleSlot[], low: number, high: number): boolean {
  for (let i = low; i <= high; i++) {
    const curr = slots[i];
    if (curr.isPinned || curr.durationMinutes === null) return false;
    if (i > 0 && slots[i - 1].startMinutes === curr.startMinutes) return false;
    if (i + 1 < slots.length && slots[i + 1].startMinutes === curr.startMinutes) return false;
    if (i < high && endOf(curr)! > slots[i + 1].startMinutes) return false;
  }
  if (low > 0) {
    const beforeEnd = endOf(slots[low - 1]);
    if (beforeEnd !== null && beforeEnd > slots[low].startMinutes) return false;
  }
  if (high + 1 < slots.length) {
    const highEnd = endOf(slots[high]);
    if (highEnd !== null && highEnd > slots[high + 1].startMinutes) return false;
  }
  return true;
}

/** 換順序：區段乾淨時保留原本起點與空檔；遇到固定、平行、開放或重疊時改用插入規則重排。 */
export function reorderSlots(slots: ScheduleSlot[], from: number, to: number): ScheduleSlot[] {
  if (from === to || !slots[from] || !slots[to]) return slots;
  if (slots[from].isPinned) return slots;
  const low = Math.min(from, to);
  const high = Math.max(from, to);

  if (!canSimpleReorder(slots, low, high)) {
    const moved = slots[from];
    const remaining = [...slots.slice(0, from), ...slots.slice(from + 1)];
    return insertSlotAt(remaining, to, moved);
  }

  const gaps: number[] = [];
  for (let i = low; i < high; i++) {
    gaps.push(slots[i + 1].startMinutes - endOf(slots[i])!);
  }
  const next = [...slots];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  let cursor = slots[low].startMinutes;
  for (let i = low; i <= high; i++) {
    next[i] = { ...next[i], startMinutes: Math.max(0, cursor) };
    cursor = endOf(next[i])! + (gaps[i - low] ?? 0);
  }
  return next;
}

/** 把這個時段（連同後面）接到前一組平行時段最晚的結束時間，用來一次補掉空檔或解開重疊。 */
export function alignToPrevious(slots: ScheduleSlot[], index: number): ScheduleSlot[] {
  if (index <= 0 || !slots[index] || slots[index].isPinned) return slots;
  if (slots[index].startMinutes === slots[index - 1].startMinutes) return slots;
  const prevGroup = parallelGroupBounds(slots, index - 1);
  const prevEnd = parallelGroupEnd(slots, prevGroup.start, prevGroup.end);
  if (prevEnd === null) return slots;
  return shiftFrom(slots, index, prevEnd - slots[index].startMinutes);
}

/** 搬到別天時照原本的時間插入，不改任何時間。 */
export function insertByTime(slots: ScheduleSlot[], slot: ScheduleSlot): ScheduleSlot[] {
  const at = slots.findIndex((item) => item.startMinutes > slot.startMinutes);
  return at < 0 ? [...slots, slot] : [...slots.slice(0, at), slot, ...slots.slice(at)];
}

// ── 輸入 ───────────────────────────────────────────────────────────────

function toHalfWidth(raw: string): string {
  return raw.replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0));
}

function normalizeClock(raw: string): string | null {
  const text = raw.trim();
  if (!text) return null;
  const separated = /^(\d{1,2})\s*[:：.．點]\s*(\d{2})\s*分?$/.exec(text);
  if (separated) return `${separated[1]}:${separated[2]}`;
  if (/^\d{1,2}\s*點?$/.test(text)) return `${parseInt(text, 10)}:00`;
  const compact = /^(\d{1,2})(\d{2})$/.exec(text);
  return compact ? `${compact[1]}:${compact[2]}` : null;
}

/** 接受 9、930、0930、9:30、9.30、9點30，以及用 - 或 ~ 連起來的範圍。 */
export function parseTimeInput(
  raw: string,
  options: { allowEndOfDay?: boolean } = {},
): { startMinutes: number; durationMinutes: number | null; openEnded?: true } | null {
  const text = toHalfWidth(raw).replace(/\s*[(（][\s\d]+[)）]\s*$/, "").trim();
  const parts = text.split(/\s*[-~–—－～〜]\s*/);
  if (parts.length > 2) return null;
  const start = normalizeClock(parts[0]);
  const end = parts[1] ? normalizeClock(parts[1]) : "";
  if (start === null || end === null) return null;
  if (options.allowEndOfDay && parts.length === 1 && start === "24:00") {
    return { startMinutes: MINUTES_PER_DAY, durationMinutes: null };
  }
  const parsed = parseTimeRange(end ? `${start}-${end}` : start);
  if (!parsed) return null;
  const openEnded = parts.length === 2 && parts[1] === "";
  return openEnded
    ? { startMinutes: parsed.startMinutes, durationMinutes: parsed.durationMinutes, openEnded: true }
    : { startMinutes: parsed.startMinutes, durationMinutes: parsed.durationMinutes };
}

/** 時段已經跨過午夜（分鐘數超過 1440）時，輸入 0:30 指的是隔天，不是當天凌晨。 */
export function keepAcrossMidnight(parsed: number, current: number): number {
  return current >= MINUTES_PER_DAY && parsed < MINUTES_PER_DAY / 2
    ? parsed + MINUTES_PER_DAY
    : parsed;
}

/** 由開始與結束時刻算出時長；結束早於開始視為跨過午夜。 */
export function durationUntil(startMinutes: number, endClockMinutes: number): number {
  if (endClockMinutes === MINUTES_PER_DAY && startMinutes % MINUTES_PER_DAY === 0) {
    return MINUTES_PER_DAY;
  }
  const diff = (endClockMinutes - startMinutes) % MINUTES_PER_DAY;
  return diff < 0 ? diff + MINUTES_PER_DAY : diff;
}

// ── 從 Excel／Word 貼上 ─────────────────────────────────────────────────

export type ScheduleColumn = "time" | "duration" | "title" | "assignee" | "location" | "remarks";

/** 畫面欄位順序，與匯出的 Word／Excel 相同，整塊複製貼上才會對得起來。 */
const PASTE_COLUMNS: ScheduleColumn[] = ["time", "title", "assignee", "location", "remarks"];

const HEADER_NAMES: Array<[RegExp, ScheduleColumn]> = [
  [/^(時間|時段|起訖時間|活動時間|time)$/i, "time"],
  [/^(時長|長度|分鐘|duration|dur\.?)$/i, "duration"],
  [/^(內容|活動|活動內容|流程|流程內容|項目|名稱|項目名稱|title|item|activity)$/i, "title"],
  [/^(負責人|負責|負責人員|主持人|工作人員|assignee|owner)$/i, "assignee"],
  [/^(地點|場地|教室|位置|活動地點|location|venue)$/i, "location"],
  [/^(備註|說明|注意事項|備忘|notes?|remarks?)$/i, "remarks"],
];

/** 確認開頭的雙引號有合法的配對結尾（跳過 "" 逸出），避免把普通文字誤判為引號格。 */
function hasClosingQuote(source: string, openIndex: number): boolean {
  for (let j = openIndex + 1; j < source.length; j++) {
    if (source[j] !== '"') continue;
    if (source[j + 1] === '"') {
      j++;
      continue;
    }
    const after = source[j + 1];
    return after === undefined || after === "\t" || after === "\n";
  }
  return false;
}

/** 拆開剪貼簿的表格文字；Excel 會用引號包住含換行的儲存格。 */
export function parseClipboardTable(text: string): string[][] {
  const rows: string[][] = [[]];
  let cell = "";
  let quoted = false;
  const source = text.replace(/\r\n?/g, "\n").replace(/\n+$/, "");
  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (quoted) {
      if (char === '"' && source[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"' && cell === "" && hasClosingQuote(source, i)) quoted = true;
    else if (char === "\t") {
      rows[rows.length - 1].push(cell);
      cell = "";
    } else if (char === "\n") {
      rows[rows.length - 1].push(cell);
      cell = "";
      rows.push([]);
    } else cell += char;
  }
  rows[rows.length - 1].push(cell);
  return rows
    .map((row) => row.map((value) => value.trim()))
    .filter((row) => row.some((value) => value !== ""));
}

const looksLikeTime = (value: string) => {
  const normalized = toHalfWidth(value).trim();
  return (
    /[:：.．點]|\d\s*[-~–—－～〜]\s*\d|^\d{3,4}\s*[-~–—－～〜]?$/.test(normalized) &&
    parseTimeInput(normalized) !== null
  );
};
const durationText = (value: string) =>
  /^(\d{1,3})\s*(?:分|分鐘|min|′)?$/i.exec(toHalfWidth(value).trim());

function resolvePasteColumns(
  table: string[][],
  focused: ScheduleColumn,
): { columns: Array<ScheduleColumn | null>; rows: string[][] } {
  const width = Math.max(...table.map((row) => row.length));
  const header = table[0].map(
    (cell) => HEADER_NAMES.find(([pattern]) => pattern.test(cell.replace(/\s+/g, "")))?.[1] ?? null,
  );
  if (header.filter(Boolean).length >= 2) return { columns: header, rows: table.slice(1) };

  const filled = (col: number) => table.map((row) => row[col] ?? "").filter(Boolean);
  const firstIsTime = filled(0).length > 0 && filled(0).every(looksLikeTime);
  const columns: Array<ScheduleColumn | null> = [];
  let cursor = PASTE_COLUMNS.indexOf(firstIsTime ? "time" : focused);
  if (cursor < 0) cursor = 1;
  for (let col = 0; col < width; col++) {
    if (
      columns[col - 1] === "time" &&
      filled(col).length > 0 &&
      filled(col).every((value) => durationText(value) !== null)
    ) {
      columns.push("duration");
      continue;
    }
    columns.push(PASTE_COLUMNS[cursor] ?? null);
    cursor++;
  }
  return { columns, rows: table };
}

/**
 * 像 Excel 一樣從游標所在列往下貼：已有的列蓋掉對應欄位，不夠的列自動新增。
 * 沒有貼時間的新列接在前一列後面；其他列的時間不動。
 */
export function pasteIntoSlots(
  slots: ScheduleSlot[],
  rowIndex: number,
  focused: ScheduleColumn,
  table: string[][],
  createSlot: (startMinutes: number) => ScheduleSlot,
): { slots: ScheduleSlot[]; rowCount: number } {
  if (table.length === 0) return { slots, rowCount: 0 };
  const { columns, rows } = resolvePasteColumns(table, focused);
  const next = [...slots];
  rows.forEach((row, offset) => {
    const index = rowIndex + offset;
    if (!next[index]) {
      const prev = next[next.length - 1];
      next.push(createSlot(prev ? (endOf(prev) ?? prev.startMinutes + DEFAULT_DURATION) : 540));
    }
    const slot = { ...next[index] };
    columns.forEach((column, col) => {
      const value = row[col];
      if (!column || value === undefined) return;
      if (column === "time") {
        const parsed = parseTimeInput(value);
        if (!parsed) return;
        const prev = index > 0 ? next[index - 1] : undefined;
        const prevEnd = prev ? endOf(prev) : null;
        const acrossMidnight =
          prev !== undefined &&
          ((prevEnd !== null && prevEnd >= MINUTES_PER_DAY) || prev.startMinutes >= MINUTES_PER_DAY);
        slot.startMinutes =
          acrossMidnight && parsed.startMinutes < MINUTES_PER_DAY / 2
            ? parsed.startMinutes + MINUTES_PER_DAY
            : parsed.startMinutes;
        if (parsed.openEnded) slot.durationMinutes = null;
        else if (parsed.durationMinutes !== null) slot.durationMinutes = parsed.durationMinutes;
      } else if (column === "duration") {
        const match = durationText(value);
        if (match) slot.durationMinutes = Number(match[1]);
      } else slot[column] = value;
    });
    next[index] = slot;
  });
  return { slots: next, rowCount: rows.length };
}

