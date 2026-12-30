import type { Camp, LessonPlan, RotationTableData } from "@/types/plan";
import type { CampSchedule, ScheduleDay, ScheduleSlot } from "@/types/schedule";
import { CAMP_DAYS } from "@/lib/camp-day";
import { stationAssignees } from "@/lib/rotation-personnel";

export const ROTATION_LEAD_MINUTES = 10;

const ROTATION_TITLE_PATTERN = /闖關|跑關|輪站|大地品格|大地遊戲/;
export const NON_ROTATION_TITLE_PATTERN =
  /^(?:休息(?:時間)?|戲劇|準備|備關|集合|宣布|宣佈|早餐|午餐|晚餐|點心|報到|起床|盥洗|就寢)(?:[\s/／、·:：,，(（-]|$)/;
const ROTATION_KEYWORDS = [
  "科學闖關",
  "大地品格",
  "大地遊戲",
  "闖關",
  "跑關",
  "輪站",
  "大地",
  "品格",
];
const MS_PER_DAY = 86_400_000;
const DEFAULT_FALLBACK_DURATION = 60;

function toDayNumber(value?: string | null): number | null {
  if (!value) return null;
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) / MS_PER_DAY;
}

function normalizeTitle(value: string): string {
  return value
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s\-_—–～~()（）[\]【】「」、，,。.:：/\\]+/g, "");
}

function sharedBigramCount(a: string, b: string): number {
  if (a.length < 2 || b.length < 2) return 0;
  const bigramsA = new Set<string>();
  for (let i = 0; i < a.length - 1; i++) bigramsA.add(a.slice(i, i + 2));
  const seen = new Set<string>();
  let count = 0;
  for (let i = 0; i < b.length - 1; i++) {
    const bg = b.slice(i, i + 2);
    if (bigramsA.has(bg) && !seen.has(bg)) {
      seen.add(bg);
      count++;
    }
  }
  return count;
}

function titleMatchScore(slotTitle: string, tableTitle: string): number {
  const normSlot = normalizeTitle(slotTitle);
  const normTable = normalizeTitle(tableTitle);
  if (!normSlot || !normTable) return 0;
  if (normSlot === normTable) return 100;
  if (normSlot.length >= 2 && normTable.length >= 2) {
    if (normSlot.includes(normTable) || normTable.includes(normSlot)) {
      return 80 + Math.min(normSlot.length, normTable.length);
    }
  }

  let keywordScore = 0;
  for (const kw of ROTATION_KEYWORDS) {
    if (normSlot.includes(kw) && normTable.includes(kw)) {
      keywordScore = Math.max(keywordScore, 40 + kw.length);
    }
  }
  const bigrams = sharedBigramCount(normSlot, normTable);
  if (keywordScore > 0) return keywordScore + bigrams;
  return bigrams >= 2 ? bigrams * 5 : 0;
}

function findTodayScheduleDay(
  schedule: CampSchedule,
  today: string,
  camp?: Pick<Camp, "trainingStartDate" | "siteStartDate" | "campStartDate" | "campEndDate"> | null,
): ScheduleDay | null {
  const byDate = schedule.days.find((day) => day.date === today);
  if (byDate) return byDate;

  if (!camp) return null;
  const todayNum = toDayNumber(today);
  const campStart = toDayNumber(camp.campStartDate);
  const campEnd = toDayNumber(camp.campEndDate || camp.campStartDate);
  if (todayNum !== null && campStart !== null && campEnd !== null && todayNum >= campStart && todayNum <= campEnd) {
    const targetKey = CAMP_DAYS[todayNum - campStart] ?? `Day ${todayNum - campStart + 1}`;
    const byKey = schedule.days.find((day) => day.campDayKey === targetKey);
    if (byKey) return byKey;
  }

  if (camp.trainingStartDate === today) {
    return schedule.days.find((day) => day.phase === "training") ?? null;
  }
  if (camp.siteStartDate === today) {
    return schedule.days.find((day) => day.phase === "stationing") ?? null;
  }
  return null;
}

/** 判斷時段標題是否明確屬於過場／休息／餐飲等非闖關類型。 */
export function isNonRotationTitle(title: string): boolean {
  return NON_ROTATION_TITLE_PATTERN.test(title.trim());
}

/** 判斷時段是否為闖關／輪站類型時段。 */
export function detectRotationSlot(slot: Pick<ScheduleSlot, "title" | "rotation">): boolean {
  if (slot.rotation?.isRotation === true) return true;
  if (slot.rotation?.isRotation === false) return false;
  if (isNonRotationTitle(slot.title)) return false;
  return ROTATION_TITLE_PATTERN.test(slot.title);
}

/** 僅回傳明確綁定的輪替表（linkedTableId 或 scheduleSlotId），供刪除解除與跨日同步等寫入操作使用。 */
export function findExplicitRotationTable(
  slot: Pick<ScheduleSlot, "id" | "rotation">,
  tables: RotationTableData[],
): RotationTableData | null {
  if (tables.length === 0) return null;
  if (slot.rotation?.linkedTableId) {
    const linked = tables.find((table) => table.id === slot.rotation?.linkedTableId);
    if (linked && (!linked.scheduleSlotId || linked.scheduleSlotId === slot.id)) {
      return linked;
    }
  }
  return tables.find((table) => table.scheduleSlotId === slot.id) ?? null;
}

/**
 * 將流程時段對應到輪替表：
 * 1. `slot.rotation.linkedTableId`
 * 2. `table.scheduleSlotId === slot.id`
 * 3. 僅限符合 `detectRotationSlot(slot)` 且目標表未被其他時段明確綁定時，才以同 `day.campDayKey === table.day` 模糊對應
 */
export function matchRotationTable(
  slot: ScheduleSlot,
  day: ScheduleDay | null | undefined,
  tables: RotationTableData[],
): RotationTableData | null {
  const explicit = findExplicitRotationTable(slot, tables);
  if (explicit) return explicit;

  if (!day?.campDayKey || !detectRotationSlot(slot)) return null;
  let bestTable: RotationTableData | null = null;
  let bestScore = 0;
  for (const table of tables) {
    if (table.day !== day.campDayKey) continue;
    // 排除已明確綁定給其他時段的輪替表，避免誤搶或誤顯示
    if (table.scheduleSlotId && table.scheduleSlotId !== slot.id) continue;
    const score = titleMatchScore(slot.title, table.title);
    if (score > bestScore) {
      bestScore = score;
      bestTable = table;
    }
  }
  return bestTable;
}

export interface ActiveRotationWindow {
  day: ScheduleDay;
  slot: ScheduleSlot;
  table: RotationTableData;
  isLeadWindow: boolean;
  transitionCue: string | null;
  whistleRule: string | null;
}

/** 從時段 Walk 子項目與下一場標題組出精簡轉場提示。 */
export function extractTransitionCue(
  slot: ScheduleSlot | null | undefined,
  nextSlot?: ScheduleSlot | null,
): string | null {
  const walkItem = slot?.subItems?.find((sub) => /walk/i.test(sub.title));
  const nextTitle = nextSlot?.title.trim() || "";

  if (walkItem) {
    const strippedTitle = walkItem.title.replace(/^walk[\s:：-]*/i, "").trim();
    const detail =
      walkItem.remarks.trim() ||
      strippedTitle ||
      (walkItem.location.trim() ? `前往${walkItem.location.trim()}` : "");

    if (detail) {
      if (nextTitle && !detail.includes(nextTitle)) {
        return `結束後 Walk：${detail}（下一場：${nextTitle}）`;
      }
      return `結束後 Walk：${detail}`;
    }
  }

  if (nextTitle) {
    return `結束後下一場：${nextTitle}`;
  }

  return null;
}

/** 找出當下正在進行（或即將進入前置提醒視窗）的輪站時段與對應輪替表。 */
export function findActiveRotationWindow(options: {
  schedule: CampSchedule | null | undefined;
  tables: RotationTableData[];
  today: string;
  nowMinutes: number;
  camp?: Pick<Camp, "trainingStartDate" | "siteStartDate" | "campStartDate" | "campEndDate"> | null;
  leadMinutes?: number;
}): ActiveRotationWindow | null {
  const { schedule, tables, today, nowMinutes, camp, leadMinutes = ROTATION_LEAD_MINUTES } = options;
  if (!schedule || schedule.days.length === 0 || tables.length === 0) return null;

  const campTables = tables.filter((table) => table.campId === schedule.campId);
  if (campTables.length === 0) return null;

  const day = findTodayScheduleDay(schedule, today, camp);
  if (!day || day.slots.length === 0) return null;

  const sorted = [...day.slots].sort((a, b) => a.startMinutes - b.startMinutes);
  let leadFallback: ActiveRotationWindow | null = null;

  for (let i = 0; i < sorted.length; i++) {
    const slot = sorted[i];
    if (slot.rotation?.isRotation === false) continue;

    const endMinutes = slot.startMinutes + (slot.durationMinutes ?? DEFAULT_FALLBACK_DURATION);
    if (nowMinutes < slot.startMinutes - leadMinutes || nowMinutes >= endMinutes) continue;

    const table = matchRotationTable(slot, day, campTables);
    if (!table) continue;

    const isLeadWindow = nowMinutes < slot.startMinutes;
    const candidate: ActiveRotationWindow = {
      day,
      slot,
      table,
      isLeadWindow,
      transitionCue: extractTransitionCue(slot, sorted[i + 1]),
      whistleRule: slot.rotation?.whistleRule?.trim() || null,
    };

    if (!isLeadWindow) return candidate;
    if (!leadFallback) leadFallback = candidate;
  }

  return leadFallback;
}

/** 依輪替表與教案負責人資料，判定使用者在該輪站的角色為關主（station）或隊輔（team）。 */
export function resolveLiveRotationRole(
  table: RotationTableData,
  plans: LessonPlan[],
  uid: string | null | undefined,
  memberNicknames: ReadonlyMap<string, string>,
  nicknameIndex?: ReadonlyMap<string, readonly string[]>,
): "station" | "team" {
  if (!uid) return "team";
  const planMap = new Map(plans.map((plan) => [plan.id, plan]));

  for (const station of table.stations) {
    const linkedPlan = planMap.get(station.id);
    const leads = stationAssignees(station, "lead", linkedPlan, memberNicknames, nicknameIndex);
    if (leads.some((entry) => entry.uid === uid)) return "station";
    const assistants = stationAssignees(station, "assistant", linkedPlan, memberNicknames, nicknameIndex);
    if (assistants.some((entry) => entry.uid === uid)) return "station";
  }

  return "team";
}

/** 反查某張輪替表對應的流程表時段資訊（含哨音規則、轉場提示與每輪分鐘數）。 */
export function getRotationWindowForTable(
  schedule: CampSchedule | null | undefined,
  table: RotationTableData,
): {
  day: ScheduleDay;
  slot: ScheduleSlot;
  whistleRule: string | null;
  transitionCue: string | null;
  roundMinutes: number | null;
} | null {
  if (!schedule) return null;

  const toResult = (day: ScheduleDay, sorted: ScheduleSlot[], index: number) => {
    const slot = sorted[index];
    return {
      day,
      slot,
      whistleRule: slot.rotation?.whistleRule?.trim() || null,
      transitionCue: extractTransitionCue(slot, sorted[index + 1]),
      roundMinutes: slot.rotation?.roundMinutes ?? null,
    };
  };

  const daysWithSorted = schedule.days.map((day) => ({
    day,
    sorted: [...day.slots].sort((a, b) => a.startMinutes - b.startMinutes),
  }));

  for (const { day, sorted } of daysWithSorted) {
    const idx = sorted.findIndex(
      (slot) =>
        slot.rotation?.linkedTableId === table.id &&
        (!table.scheduleSlotId || table.scheduleSlotId === slot.id),
    );
    if (idx >= 0) return toResult(day, sorted, idx);
  }

  if (table.scheduleSlotId) {
    for (const { day, sorted } of daysWithSorted) {
      const idx = sorted.findIndex((slot) => slot.id === table.scheduleSlotId);
      if (idx >= 0) return toResult(day, sorted, idx);
    }
    return null;
  }

  let best: { day: ScheduleDay; sorted: ScheduleSlot[]; index: number; score: number } | null = null;
  for (const { day, sorted } of daysWithSorted) {
    if (day.campDayKey !== table.day) continue;
    for (let i = 0; i < sorted.length; i++) {
      const slot = sorted[i];
      if (slot.rotation?.isRotation === false || !detectRotationSlot(slot)) continue;
      if (slot.rotation?.linkedTableId && slot.rotation.linkedTableId !== table.id) continue;
      const baseScore = titleMatchScore(slot.title, table.title);
      if (baseScore === 0) continue;
      const score = baseScore + 10;
      if (!best || score > best.score) {
        best = { day, sorted, index: i, score };
      }
    }
  }

  return best ? toResult(best.day, best.sorted, best.index) : null;
}

/** 從流程表建議計時器每輪分鐘數與哨音規則。 */
export function getSuggestedTimerFromSchedule(options: {
  schedule: CampSchedule | null | undefined;
  today: string;
  selectedDayKey?: string;
  nowMinutes: number;
}): {
  slotTitle: string;
  roundMinutes: number;
  whistleRule: string | null;
  isActiveOrUpcoming: boolean;
} | null {
  const { schedule, today, selectedDayKey, nowMinutes } = options;
  if (!schedule || schedule.days.length === 0) return null;

  const hasRoundMinutes = (slot: ScheduleSlot) =>
    slot.rotation?.isRotation !== false &&
    typeof slot.rotation?.roundMinutes === "number" &&
    slot.rotation.roundMinutes > 0;

  let targetDay: ScheduleDay | undefined;
  if (selectedDayKey) {
    targetDay = schedule.days.find((day) => day.campDayKey === selectedDayKey);
  }
  if (!targetDay && !selectedDayKey) {
    targetDay = schedule.days.find((day) => day.date === today);
  }
  if (!targetDay && !selectedDayKey) {
    targetDay = schedule.days.find((day) => day.slots.some(hasRoundMinutes));
  }
  if (!targetDay) return null;

  const candidates = [...targetDay.slots]
    .sort((a, b) => a.startMinutes - b.startMinutes)
    .filter(hasRoundMinutes);
  if (candidates.length === 0) return null;

  const active = candidates.find((slot) => {
    const end = slot.startMinutes + (slot.durationMinutes ?? DEFAULT_FALLBACK_DURATION);
    return slot.startMinutes <= nowMinutes && nowMinutes < end;
  });
  if (active) {
    return {
      slotTitle: active.title,
      roundMinutes: active.rotation!.roundMinutes!,
      whistleRule: active.rotation?.whistleRule?.trim() || null,
      isActiveOrUpcoming: true,
    };
  }

  const upcoming = candidates.find((slot) => slot.startMinutes > nowMinutes);
  if (upcoming) {
    return {
      slotTitle: upcoming.title,
      roundMinutes: upcoming.rotation!.roundMinutes!,
      whistleRule: upcoming.rotation?.whistleRule?.trim() || null,
      isActiveOrUpcoming: true,
    };
  }

  const first = candidates[0];
  return {
    slotTitle: first.title,
    roundMinutes: first.rotation!.roundMinutes!,
    whistleRule: first.rotation?.whistleRule?.trim() || null,
    isActiveOrUpcoming: false,
  };
}
