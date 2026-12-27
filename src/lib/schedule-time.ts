import type { Camp } from "@/types/plan";
import type { CampSchedule, ScheduleDay, ScheduleSlot } from "@/types/schedule";
import { CAMP_DAYS } from "@/lib/camp-day";

const MINUTES_PER_DAY = 1440;
const MS_PER_DAY = 86_400_000;

export interface ScheduleConflict {
  slotId: string;
  kind: "overlap" | "gap" | "pinned_collision";
  minutes: number;
  flexibleSlotIds: string[];
  message: string;
}

function toDayNumber(value?: string | null): number | null {
  if (!value) return null;
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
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
  return utc / MS_PER_DAY;
}

function fromDayNumber(dayNum: number): string {
  const date = new Date(dayNum * MS_PER_DAY);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

/** 將距午夜分鐘數格式化為 HH:mm，並安全對 1440 取模。 */
export function formatMinutes(minutes: number): string {
  const wrapped = ((Math.round(minutes) % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  const hours = Math.floor(wrapped / 60);
  const mins = wrapped % 60;
  return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}`;
}

/** 將時段格式化為「09:00–09:10」，若無時長則為「21:30–」。 */
export function formatSlotTimeRange(
  slot: Pick<ScheduleSlot, "startMinutes" | "durationMinutes">,
): string {
  const start = formatMinutes(slot.startMinutes);
  if (slot.durationMinutes === null) return `${start}–`;
  return `${start}–${formatMinutes(slot.startMinutes + slot.durationMinutes)}`;
}

/** 將距離下一場的分鐘數格式化為易讀文字（未滿 60 分顯示分鐘，否則顯示小時與分鐘）。 */
export function formatMinutesUntil(minutes: number, isEn: boolean): string {
  const safe = Math.max(0, Math.round(minutes));
  if (safe < 60) {
    return isEn ? `in ${safe}m` : `${safe} 分後`;
  }
  const hours = Math.floor(safe / 60);
  const mins = safe % 60;
  if (mins === 0) {
    return isEn ? `in ${hours}h` : `${hours} 小時後`;
  }
  return isEn ? `in ${hours}h ${mins}m` : `${hours} 小時 ${mins} 分後`;
}

/**
 * 解析多種常見時段字串：
 * - 09:00-09:10(10)
 * - 13:40~14:00(20) / 13:40～14:00（20）
 * - 21:30~ / 15:30-
 * - 容許全形冒號、波浪號、破折號與括號內換行/空白（如 `(2\n0)`）
 */
export function parseTimeRange(raw: string): {
  startMinutes: number;
  durationMinutes: number | null;
  parsedDurationFromText?: number;
  durationMismatch?: boolean;
} | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const match = trimmed.match(
    /^(\d{1,2})\s*[:：]\s*(\d{2})\s*(?:[-~–—－～〜]\s*(?:(\d{1,2})\s*[:：]\s*(\d{2}))?)?\s*(?:[(（]([\s\d]+)[)）])?$/,
  );
  if (!match) return null;

  const startHour = Number(match[1]);
  const startMin = Number(match[2]);
  if (startHour < 0 || startHour > 23 || startMin < 0 || startMin > 59) return null;
  const startMinutes = startHour * 60 + startMin;

  let durationMinutes: number | null = null;
  if (match[3] !== undefined && match[4] !== undefined) {
    const endHour = Number(match[3]);
    const endMin = Number(match[4]);
    const isEndOfDay = endHour === 24 && endMin === 0;
    if (!isEndOfDay && (endHour < 0 || endHour > 23 || endMin < 0 || endMin > 59)) return null;
    let endMinutes = endHour * 60 + endMin;
    if (endMinutes < startMinutes) endMinutes += MINUTES_PER_DAY;
    durationMinutes = endMinutes - startMinutes;
  }

  let parsedDurationFromText: number | undefined;
  let durationMismatch: boolean | undefined;
  if (match[5] !== undefined) {
    const digits = match[5].replace(/\s+/g, "");
    if (digits.length > 0) {
      parsedDurationFromText = Number(digits);
      if (durationMinutes !== null) {
        durationMismatch = parsedDurationFromText !== durationMinutes;
      }
    }
  }

  const result: {
    startMinutes: number;
    durationMinutes: number | null;
    parsedDurationFromText?: number;
    durationMismatch?: boolean;
  } = {
    startMinutes,
    durationMinutes,
  };
  if (parsedDurationFromText !== undefined) {
    result.parsedDurationFromText = parsedDurationFromText;
  }
  if (durationMismatch !== undefined) {
    result.durationMismatch = durationMismatch;
  }
  return result;
}

/** 取得當地時間目前距午夜的分鐘數。 */
export function currentMinutesOfDay(date = new Date()): number {
  return date.getHours() * 60 + date.getMinutes();
}

function buildPinnedCollision(
  nextSlots: ScheduleSlot[],
  index: number,
  pinnedSlot: ScheduleSlot,
  overlapMinutes: number,
): ScheduleConflict {
  const curr = nextSlots[index];
  const flexibleSlots: ScheduleSlot[] = [];
  for (let j = index - 1; j >= 0; j--) {
    const candidate = nextSlots[j];
    if (candidate.isPinned) {
      break;
    }
    if (candidate.isFlexible) {
      flexibleSlots.push(candidate);
    }
    if (candidate.durationMinutes === null) {
      break;
    }
  }
  flexibleSlots.reverse();
  const flexibleSlotIds = flexibleSlots.map((slot) => slot.id);
  const flexHint =
    flexibleSlots.length > 0
      ? `；可優先縮短彈性時段：${flexibleSlots.map((slot) => slot.title).join("、")}`
      : "";
  return {
    slotId: curr.id,
    kind: "pinned_collision",
    minutes: overlapMinutes,
    flexibleSlotIds,
    message: `與固定時段「${pinnedSlot.title}」(${formatMinutes(pinnedSlot.startMinutes)}) 衝突，超時 ${overlapMinutes} 分鐘${flexHint}`,
  };
}

/** 找出時間衝突與空檔，只看現有時間，不改動任何時段。 */
export function detectDayConflicts(nextSlots: ScheduleSlot[]): ScheduleConflict[] {
  const conflicts: ScheduleConflict[] = [];
  for (let i = 1; i < nextSlots.length; i++) {
    const prev = nextSlots[i - 1];
    const curr = nextSlots[i];

    // 同一起點：兩者皆固定或皆未固定才視為平行，僅其中一個固定則屬撞上固定時段
    if (curr.startMinutes === prev.startMinutes) {
      if (Boolean(curr.isPinned) !== Boolean(prev.isPinned)) {
        const overlapMinutes =
          prev.durationMinutes === null
            ? curr.durationMinutes
            : curr.durationMinutes === null
              ? prev.durationMinutes
              : Math.min(prev.durationMinutes, curr.durationMinutes);
        if (overlapMinutes !== null && overlapMinutes > 0) {
          const pinnedSlot = curr.isPinned ? curr : prev;
          conflicts.push(buildPinnedCollision(nextSlots, i, pinnedSlot, overlapMinutes));
        }
      }
      continue;
    }

    // 以前一組平行時段最晚的結束時間作為比較基準；任一成員無結束時間則不判衝突
    let prevEnd: number | null = null;
    let prevRef = prev;
    let hasUnknownEnd = false;
    for (let k = i - 1; k >= 0 && nextSlots[k].startMinutes === prev.startMinutes; k--) {
      const member = nextSlots[k];
      if (member.durationMinutes === null) {
        hasUnknownEnd = true;
        break;
      }
      const memberEnd = member.startMinutes + member.durationMinutes;
      if (prevEnd === null || memberEnd >= prevEnd) {
        prevEnd = memberEnd;
        prevRef = member;
      }
    }
    if (hasUnknownEnd || prevEnd === null) continue;

    const diff = curr.startMinutes - prevEnd;
    if (diff === 0) continue;

    if (diff < 0) {
      const overlapMinutes = -diff;
      if (curr.isPinned) {
        conflicts.push(buildPinnedCollision(nextSlots, i, curr, overlapMinutes));
      } else {
        conflicts.push({
          slotId: curr.id,
          kind: "overlap",
          minutes: overlapMinutes,
          flexibleSlotIds: [],
          message: `「${prevRef.title}」結束時間晚於「${curr.title}」開始時間 ${overlapMinutes} 分鐘（重疊）`,
        });
      }
    } else {
      conflicts.push({
        slotId: curr.id,
        kind: "gap",
        minutes: diff,
        flexibleSlotIds: [],
        message: `「${prevRef.title}」結束後至「${curr.title}」之間有 ${diff} 分鐘空檔`,
      });
    }
  }

  return conflicts;
}

/**
 * 依序重算單日時段開始時間（不覆寫 isPinned 時段，也不跨過 durationMinutes === null 自動推擠），
 * 並偵測固定時段衝突（pinned_collision）、重疊（overlap）與空檔（gap）。
 */
export function recalculateDayTimes(
  slots: ScheduleSlot[],
  changedIndex = 0,
): { slots: ScheduleSlot[]; conflicts: ScheduleConflict[] } {
  const nextSlots = slots.map((slot) => ({ ...slot }));
  if (nextSlots.length === 0) return { slots: nextSlots, conflicts: [] };

  const startIdx = Math.max(0, Math.min(changedIndex, nextSlots.length - 1));
  for (let i = startIdx + 1; i < nextSlots.length; i++) {
    const prev = nextSlots[i - 1];
    const curr = nextSlots[i];
    if (prev.durationMinutes === null) continue;
    if (curr.isPinned) continue;
    curr.startMinutes = prev.startMinutes + prev.durationMinutes;
  }

  return { slots: nextSlots, conflicts: detectDayConflicts(nextSlots) };
}

/** 依今天日期與營期設定，推測流程表應先顯示哪一天。 */
export function resolveDefaultScheduleDay(options: {
  days: ScheduleDay[];
  today: string;
  camp?: Pick<Camp, "trainingStartDate" | "siteStartDate" | "campStartDate" | "campEndDate"> | null;
  pickedDayId?: string | null;
  pickedOn?: string | null;
}): ScheduleDay | null {
  const { days, today, camp, pickedDayId, pickedOn } = options;
  if (days.length === 0) return null;

  if (pickedDayId && pickedOn === today) {
    const picked = days.find((day) => day.id === pickedDayId);
    if (picked) return picked;
  }

  const byExactDate = days.find((day) => day.date === today);
  if (byExactDate) return byExactDate;

  if (camp) {
    const todayNum = toDayNumber(today);
    const campStart = toDayNumber(camp.campStartDate);
    const campEnd = toDayNumber(camp.campEndDate || camp.campStartDate);
    if (todayNum !== null && campStart !== null && campEnd !== null && todayNum >= campStart && todayNum <= campEnd) {
      const targetKey = CAMP_DAYS[todayNum - campStart] ?? `Day ${todayNum - campStart + 1}`;
      const matchedCampDay = days.find((day) => day.campDayKey === targetKey);
      if (matchedCampDay) return matchedCampDay;
    }

    if (camp.trainingStartDate && camp.trainingStartDate === today) {
      const trainingDay = days.find((day) => day.phase === "training");
      if (trainingDay) return trainingDay;
    }

    if (camp.siteStartDate && camp.siteStartDate === today) {
      const siteDay = days.find((day) => day.phase === "stationing");
      if (siteDay) return siteDay;
    }
  }

  return days.find((day) => day.slots.length > 0) ?? days[0] ?? null;
}

/** 計算目前時刻在單日流程中的進行中時段與下一場時段。 */
export function getLiveSlotStatus(
  day: ScheduleDay | null | undefined,
  nowMinutes: number,
): { activeSlot: ScheduleSlot | null; nextSlot: ScheduleSlot | null; minutesToNext: number | null } {
  if (!day || day.slots.length === 0) {
    return { activeSlot: null, nextSlot: null, minutesToNext: null };
  }

  const sorted = [...day.slots].sort((a, b) => a.startMinutes - b.startMinutes);

  let activeSlot: ScheduleSlot | null = null;
  for (let i = 0; i < sorted.length; i++) {
    const slot = sorted[i];
    const effectiveEnd =
      slot.durationMinutes !== null
        ? slot.startMinutes + slot.durationMinutes
        : (sorted[i + 1]?.startMinutes ?? MINUTES_PER_DAY);
    if (slot.startMinutes <= nowMinutes && nowMinutes < effectiveEnd) {
      activeSlot = slot;
      break;
    }
  }

  const nextSlot = sorted.find((slot) => slot.startMinutes > nowMinutes) ?? null;
  const minutesToNext = nextSlot ? nextSlot.startMinutes - nowMinutes : null;

  return { activeSlot, nextSlot, minutesToNext };
}

/** 將 YYYY-MM-DD 日期字串平移指定天數（使用 UTC 避免夏令時間誤差）。 */
export function shiftDateString(dateStr: string, offsetDays: number): string {
  const num = toDayNumber(dateStr);
  if (num === null) return dateStr;
  return fromDayNumber(num + offsetDays);
}

function getSourcePhaseAnchor(
  days: ScheduleDay[],
  phase: ScheduleDay["phase"],
): number | null {
  let earliest: number | null = null;
  for (const day of days) {
    if (day.phase !== phase) continue;
    const num = toDayNumber(day.date);
    if (num === null) continue;
    if (phase === "camp" && day.campDayKey) {
      const idx = CAMP_DAYS.indexOf(day.campDayKey);
      if (idx >= 0) {
        const base = num - idx;
        if (earliest === null || base < earliest) earliest = base;
        continue;
      }
    }
    if (earliest === null || num < earliest) earliest = num;
  }
  return earliest;
}

/** 複製流程表到目標營隊時，依各階段基準日平移日期並更新標籤前綴 MM/DD。 */
export function shiftScheduleDatesForCamp(
  source: CampSchedule,
  targetCamp: Pick<Camp, "id" | "ownerId" | "trainingStartDate" | "siteStartDate" | "campStartDate">,
): CampSchedule {
  const anchors: Partial<Record<ScheduleDay["phase"], { source: number; target: number }>> = {};

  const phaseTargets: Array<[ScheduleDay["phase"], string | undefined]> = [
    ["training", targetCamp.trainingStartDate],
    ["stationing", targetCamp.siteStartDate],
    ["camp", targetCamp.campStartDate],
  ];

  for (const [phase, targetDate] of phaseTargets) {
    const sourceAnchor = getSourcePhaseAnchor(source.days, phase);
    const targetAnchor = toDayNumber(targetDate);
    if (sourceAnchor !== null && targetAnchor !== null) {
      anchors[phase] = { source: sourceAnchor, target: targetAnchor };
    }
  }

  const shiftedDays = source.days.map((day) => {
    const clonedSlots = day.slots.map((slot) => ({
      ...slot,
      subItems: slot.subItems?.map((sub) => ({ ...sub })),
      rotation: slot.rotation ? { ...slot.rotation } : undefined,
    }));

    const anchor = anchors[day.phase];
    if (!anchor || !day.date || toDayNumber(day.date) === null) {
      return { ...day, slots: clonedSlots };
    }

    const offsetDays = anchor.target - anchor.source;
    const newDate = shiftDateString(day.date, offsetDays);
    const mmddMatch = newDate.match(/^\d{4}-(\d{2})-(\d{2})$/);
    const label =
      mmddMatch && /^\d{1,2}\/\d{1,2}/.test(day.label)
        ? day.label.replace(/^\d{1,2}\/\d{1,2}/, `${mmddMatch[1]}/${mmddMatch[2]}`)
        : day.label;

    return {
      ...day,
      date: newDate,
      label,
      slots: clonedSlots,
    };
  });

  return {
    ...source,
    campId: targetCamp.id,
    ownerId: targetCamp.ownerId,
    days: shiftedDays,
    updatedAt: Date.now(),
  };
}

/** 讀取使用者手動選取的流程表日期，僅限當天有效。 */
export function readPickedScheduleDay(
  raw: string | null,
  today: string,
): { dayId: string; on: string } | null {
  try {
    const value = JSON.parse(raw ?? "null");
    if (
      value &&
      typeof value === "object" &&
      value.on === today &&
      typeof value.dayId === "string" &&
      value.dayId.length > 0
    ) {
      return { dayId: value.dayId, on: value.on };
    }
    return null;
  } catch {
    return null;
  }
}
