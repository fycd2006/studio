import { sameValue } from "@/lib/plan-sync";
import type {
  CampSchedule,
  ScheduleDay,
  ScheduleRotationMeta,
  ScheduleSlot,
  ScheduleSubItem,
} from "@/types/schedule";

function scheduleIds(days: ScheduleDay[]): string[] {
  const ids: string[] = [];
  for (const day of days) {
    ids.push(day.id);
    for (const slot of day.slots) {
      ids.push(slot.id);
      for (const sub of slot.subItems ?? []) ids.push(sub.id);
    }
  }
  return ids;
}

export function hasDuplicateScheduleIds(days: ScheduleDay[]): boolean {
  const ids = scheduleIds(days);
  return new Set(ids).size !== ids.length;
}

export function reassignScheduleDayIds(
  days: ScheduleDay[],
  existingDays: ScheduleDay[],
  options: { unlinkRotation?: boolean; batchId?: string } = {},
): ScheduleDay[] {
  const used = new Set(scheduleIds([...existingDays, ...days]));
  let seq = 0;
  const nextId = (prefix: string) => {
    let id: string;
    do {
      id = `${prefix}-${options.batchId ?? "import"}-${++seq}`;
    } while (used.has(id));
    used.add(id);
    return id;
  };

  const result = cloneValue(days);
  for (const day of result) {
    day.id = nextId("day");
    for (const slot of day.slots) {
      slot.id = nextId("slot");
      if (options.unlinkRotation && slot.rotation) slot.rotation.linkedTableId = null;
      for (const sub of slot.subItems ?? []) sub.id = nextId("sub");
    }
  }
  return result;
}

const SLOT_SPECIAL_KEYS = new Set(["rotation", "subItems"]);
const DAY_SKIP_KEYS = new Set(["slots"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function safeArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function cloneValue<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => cloneValue(item)) as unknown as T;
  }
  if (isRecord(value)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      out[k] = cloneValue(v);
    }
    return out as unknown as T;
  }
  return value;
}

function mergeVal<T>(base: T, local: T, remote: T): T {
  return sameValue(local, base) ? cloneValue(remote) : cloneValue(local);
}

function keyByOccurrence<T>(items: T[]): Array<{ key: string; item: T }> {
  const counts = new Map<string, number>();
  const out: Array<{ key: string; item: T }> = [];
  for (const item of items) {
    if (!isRecord(item)) continue;
    const rawId = typeof item.id === "string" ? item.id : "";
    const count = counts.get(rawId) ?? 0;
    counts.set(rawId, count + 1);
    out.push({ key: `${rawId}\0${count}`, item });
  }
  return out;
}

function mergeObjectFields(
  baseObj: Record<string, unknown> | undefined,
  localObj: Record<string, unknown>,
  remoteObj: Record<string, unknown>,
  skipKeys?: Set<string>,
): Record<string, unknown> {
  const keys = new Set<string>([
    ...Object.keys(baseObj ?? {}),
    ...Object.keys(localObj),
    ...Object.keys(remoteObj),
  ]);
  const out: Record<string, unknown> = {};
  for (const key of keys) {
    if (skipKeys?.has(key)) continue;
    const merged = mergeVal(baseObj?.[key], localObj[key], remoteObj[key]);
    if (merged !== undefined) {
      out[key] = merged;
    }
  }
  return out;
}

function mergeOrder(
  baseKeys: string[],
  localKeys: string[],
  remoteKeys: string[],
  keptSet: Set<string>,
): string[] {
  const baseSet = new Set(baseKeys);
  const localSet = new Set(localKeys);
  const baseCommon = baseKeys.filter((k) => localSet.has(k) && keptSet.has(k));
  const localCommon = localKeys.filter((k) => baseSet.has(k) && keptSet.has(k));
  const localChangedOrder =
    baseCommon.length !== localCommon.length ||
    baseCommon.some((k, i) => k !== localCommon[i]);

  const primarySource = localChangedOrder ? localKeys : remoteKeys;
  const secondarySource = localChangedOrder ? remoteKeys : localKeys;

  const result = primarySource.filter((k) => keptSet.has(k));
  const resultSet = new Set(result);

  // 只在另一側出現的項目，插在那一側最接近的前一個鄰居後面
  for (let i = 0; i < secondarySource.length; i++) {
    const key = secondarySource[i];
    if (!keptSet.has(key) || resultSet.has(key)) continue;

    let insertIndex = 0;
    for (let j = i - 1; j >= 0; j--) {
      const prev = secondarySource[j];
      if (resultSet.has(prev)) {
        insertIndex = result.indexOf(prev) + 1;
        break;
      }
    }
    result.splice(insertIndex, 0, key);
    resultSet.add(key);
  }

  for (const key of keptSet) {
    if (!resultSet.has(key)) {
      result.push(key);
      resultSet.add(key);
    }
  }

  return result;
}

function slotContentWithoutTiming(slot: ScheduleSlot): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(slot as unknown as Record<string, unknown>)) {
    if (k === "startMinutes" || k === "durationMinutes") continue;
    out[k] = v;
  }
  return out;
}

function hasSlotContentChanged(baseSlot: ScheduleSlot, otherSlot: ScheduleSlot): boolean {
  return !sameValue(slotContentWithoutTiming(baseSlot), slotContentWithoutTiming(otherSlot));
}

function dayFieldsWithoutSlots(day: ScheduleDay): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(day as unknown as Record<string, unknown>)) {
    if (k === "slots") continue;
    out[k] = v;
  }
  return out;
}

function mergeRotation(
  baseRot: ScheduleRotationMeta | undefined,
  localRot: ScheduleRotationMeta | undefined,
  remoteRot: ScheduleRotationMeta | undefined,
): ScheduleRotationMeta | undefined {
  if (sameValue(localRot, baseRot)) return cloneValue(remoteRot);
  if (sameValue(remoteRot, baseRot)) return cloneValue(localRot);
  if (isRecord(localRot) && isRecord(remoteRot)) {
    return mergeObjectFields(
      isRecord(baseRot) ? baseRot : undefined,
      localRot,
      remoteRot,
    ) as unknown as ScheduleRotationMeta;
  }
  return cloneValue(localRot);
}

function mergeSubItems(
  baseSlot: ScheduleSlot | undefined,
  localSlot: ScheduleSlot,
  remoteSlot: ScheduleSlot,
): ScheduleSubItem[] | undefined {
  const baseList = keyByOccurrence(safeArray<ScheduleSubItem>(baseSlot?.subItems));
  const localList = keyByOccurrence(safeArray<ScheduleSubItem>(localSlot.subItems));
  const remoteList = keyByOccurrence(safeArray<ScheduleSubItem>(remoteSlot.subItems));

  const baseMap = new Map(baseList.map((e) => [e.key, e.item]));
  const localMap = new Map(localList.map((e) => [e.key, e.item]));
  const remoteMap = new Map(remoteList.map((e) => [e.key, e.item]));

  const allKeys = new Set<string>([
    ...baseMap.keys(),
    ...localMap.keys(),
    ...remoteMap.keys(),
  ]);

  const keptMap = new Map<string, ScheduleSubItem>();
  for (const key of allKeys) {
    const b = baseMap.get(key);
    const l = localMap.get(key);
    const r = remoteMap.get(key);

    if (l && r) {
      keptMap.set(
        key,
        mergeObjectFields(
          b as unknown as Record<string, unknown> | undefined,
          l as unknown as Record<string, unknown>,
          r as unknown as Record<string, unknown>,
        ) as unknown as ScheduleSubItem,
      );
    } else if (l && !r) {
      if (!b || !sameValue(l, b)) {
        keptMap.set(key, cloneValue(l));
      }
    } else if (!l && r) {
      if (!b || !sameValue(r, b)) {
        keptMap.set(key, cloneValue(r));
      }
    }
  }

  const keptSet = new Set(keptMap.keys());
  const orderedKeys = mergeOrder(
    baseList.map((e) => e.key),
    localList.map((e) => e.key),
    remoteList.map((e) => e.key),
    keptSet,
  );

  if (orderedKeys.length > 0) {
    return orderedKeys.map((k) => keptMap.get(k)!);
  }

  // 空陣列與 undefined 依變更側保留原格式
  const localMatchesBase = sameValue(localSlot.subItems, baseSlot?.subItems);
  const preferred = localMatchesBase ? remoteSlot.subItems : localSlot.subItems;
  return Array.isArray(preferred) ? [] : undefined;
}

function mergeSlot(
  baseSlot: ScheduleSlot | undefined,
  localSlot: ScheduleSlot,
  remoteSlot: ScheduleSlot,
): ScheduleSlot {
  const merged = mergeObjectFields(
    baseSlot as unknown as Record<string, unknown> | undefined,
    localSlot as unknown as Record<string, unknown>,
    remoteSlot as unknown as Record<string, unknown>,
    SLOT_SPECIAL_KEYS,
  );
  const rotation = mergeRotation(
    baseSlot?.rotation,
    localSlot.rotation,
    remoteSlot.rotation,
  );
  if (rotation !== undefined) {
    merged.rotation = rotation;
  }
  const subItems = mergeSubItems(baseSlot, localSlot, remoteSlot);
  if (subItems !== undefined) {
    merged.subItems = subItems;
  }
  return merged as unknown as ScheduleSlot;
}

interface IndexedDay {
  key: string;
  day: ScheduleDay;
  slotKeys: string[];
}

interface IndexedSlot {
  key: string;
  dayKey: string;
  slot: ScheduleSlot;
}

interface IndexedSchedule {
  days: IndexedDay[];
  dayMap: Map<string, IndexedDay>;
  slotMap: Map<string, IndexedSlot>;
}

function indexSchedule(schedule: CampSchedule | null | undefined): IndexedSchedule {
  const dayEntries = keyByOccurrence(safeArray<ScheduleDay>(schedule?.days));
  const dayMap = new Map<string, IndexedDay>();
  const slotMap = new Map<string, IndexedSlot>();
  const slotCounts = new Map<string, number>();
  const days: IndexedDay[] = [];

  for (const { key: dayKey, item: day } of dayEntries) {
    const slotKeys: string[] = [];
    for (const slot of safeArray<ScheduleSlot>(day.slots)) {
      if (!isRecord(slot)) continue;
      const rawId = typeof slot.id === "string" ? slot.id : "";
      const count = slotCounts.get(rawId) ?? 0;
      slotCounts.set(rawId, count + 1);
      const slotKey = `${rawId}\0${count}`;
      slotKeys.push(slotKey);
      slotMap.set(slotKey, { key: slotKey, dayKey, slot });
    }
    const indexedDay: IndexedDay = { key: dayKey, day, slotKeys };
    days.push(indexedDay);
    dayMap.set(dayKey, indexedDay);
  }

  return { days, dayMap, slotMap };
}

function hasDayChangedOnSide(
  dayKey: string,
  baseDay: IndexedDay,
  sideDay: IndexedDay,
  baseIdx: IndexedSchedule,
  sideIdx: IndexedSchedule,
): boolean {
  if (!sameValue(dayFieldsWithoutSlots(baseDay.day), dayFieldsWithoutSlots(sideDay.day))) {
    return true;
  }
  for (const slotKey of sideDay.slotKeys) {
    const baseEntry = baseIdx.slotMap.get(slotKey);
    if (!baseEntry || baseEntry.dayKey !== dayKey) {
      return true;
    }
    const sideEntry = sideIdx.slotMap.get(slotKey);
    if (sideEntry && hasSlotContentChanged(baseEntry.slot, sideEntry.slot)) {
      return true;
    }
  }
  return false;
}

function isAscendingByStartMinutes(slots: ScheduleSlot[]): boolean {
  let prev = -Infinity;
  for (const slot of slots) {
    if (typeof slot.startMinutes !== "number" || !Number.isFinite(slot.startMinutes)) {
      return false;
    }
    if (slot.startMinutes < prev) return false;
    prev = slot.startMinutes;
  }
  return true;
}

/** 合併單一時段編輯面板的修改：未動到的欄位保留最新狀態，已改動的欄位套用編輯結果。 */
export function mergeSlotEdit(
  opened: ScheduleSlot,
  edited: ScheduleSlot,
  current: ScheduleSlot,
): ScheduleSlot {
  return mergeSlot(opened, edited, current);
}

export interface SettleWriteParams {
  base: CampSchedule | null;
  sent: CampSchedule;
  /** 交易成功時為寫入雲端的合併結果；寫入失敗時為 null */
  merged: CampSchedule | null;
  /** 寫入期間暫存的最新遠端快照：undefined = 無新快照、null = 雲端文件已刪除 */
  held?: CampSchedule | null;
  empty: CampSchedule;
}

export interface SettleWriteResult {
  rebases: Array<[from: CampSchedule, to: CampSchedule]>;
  nextBase: CampSchedule | null;
}

/**
 * 決定一筆交易寫入結束後要依序執行的 rebase 與新的基準版本。
 * 寫入期間收到的快照先暫存，避免自己的提交回彈先以 (base -> remote) 污染復原堆疊。
 */
export function settleWrite({
  base,
  sent,
  merged,
  held,
  empty,
}: SettleWriteParams): SettleWriteResult {
  if (merged !== null) {
    const rebases: Array<[CampSchedule, CampSchedule]> = [[sent, merged]];
    let nextBase: CampSchedule | null = merged;

    if (held === null) {
      rebases.push([merged, empty]);
      nextBase = null;
    } else if (held !== undefined && held.updatedAt > merged.updatedAt) {
      rebases.push([merged, held]);
      nextBase = held;
    }

    return { rebases, nextBase };
  }

  if (held === undefined) {
    return { rebases: [], nextBase: base };
  }
  if (held === null) {
    if (!base) return { rebases: [], nextBase: null };
    return { rebases: [[base, empty]], nextBase: null };
  }
  if (base && held.updatedAt < base.updatedAt) {
    return { rebases: [], nextBase: base };
  }
  return { rebases: [[base ?? empty, held]], nextBase: held };
}

/** 比較兩份流程表的實質內容（僅看 campNotes 與 days，忽略時間戳與更新者）。 */
export function sameScheduleContent(
  a: CampSchedule | null | undefined,
  b: CampSchedule | null | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    sameValue(a.campNotes ?? "", b.campNotes ?? "") &&
    sameValue(safeArray(a.days), safeArray(b.days))
  );
}

/**
 * 流程表三方合併（純函式，不修改任何輸入）。
 * 每個欄位若 local 等於 base 則取 remote，否則取 local。
 */
export function mergeSchedule(
  base: CampSchedule,
  local: CampSchedule,
  remote: CampSchedule,
): CampSchedule {
  const baseIdx = indexSchedule(base);
  const localIdx = indexSchedule(local);
  const remoteIdx = indexSchedule(remote);

  // 1. 決定保留哪些天
  const allDayKeys = new Set<string>([
    ...baseIdx.dayMap.keys(),
    ...localIdx.dayMap.keys(),
    ...remoteIdx.dayMap.keys(),
  ]);

  const keptDayKeys = new Set<string>();
  for (const dayKey of allDayKeys) {
    const b = baseIdx.dayMap.get(dayKey);
    const l = localIdx.dayMap.get(dayKey);
    const r = remoteIdx.dayMap.get(dayKey);

    if (l && r) {
      keptDayKeys.add(dayKey);
    } else if (l && !r) {
      if (!b || hasDayChangedOnSide(dayKey, b, l, baseIdx, localIdx)) {
        keptDayKeys.add(dayKey);
      }
    } else if (!l && r) {
      if (!b || hasDayChangedOnSide(dayKey, b, r, baseIdx, remoteIdx)) {
        keptDayKeys.add(dayKey);
      }
    }
  }

  const orderedDayKeys = mergeOrder(
    baseIdx.days.map((d) => d.key),
    localIdx.days.map((d) => d.key),
    remoteIdx.days.map((d) => d.key),
    keptDayKeys,
  );

  // 2. 跨整份流程表配對時段，並決定每個存活時段要落到哪一天
  const allSlotKeys = new Set<string>([
    ...baseIdx.slotMap.keys(),
    ...localIdx.slotMap.keys(),
    ...remoteIdx.slotMap.keys(),
  ]);

  const slotsByDay = new Map<string, Map<string, ScheduleSlot>>();
  const assignSlot = (dayKey: string, slotKey: string, slot: ScheduleSlot) => {
    let bucket = slotsByDay.get(dayKey);
    if (!bucket) {
      bucket = new Map<string, ScheduleSlot>();
      slotsByDay.set(dayKey, bucket);
    }
    bucket.set(slotKey, slot);
  };

  for (const slotKey of allSlotKeys) {
    const b = baseIdx.slotMap.get(slotKey);
    const l = localIdx.slotMap.get(slotKey);
    const r = remoteIdx.slotMap.get(slotKey);

    let mergedSlot: ScheduleSlot | null = null;
    let targetDayKey: string | undefined;

    if (l && r) {
      mergedSlot = mergeSlot(b?.slot, l.slot, r.slot);
      targetDayKey = mergeVal(b?.dayKey, l.dayKey, r.dayKey);
    } else if (l && !r) {
      if (!b || l.dayKey !== b.dayKey || hasSlotContentChanged(b.slot, l.slot)) {
        mergedSlot = cloneValue(l.slot);
        targetDayKey = l.dayKey;
      }
    } else if (!l && r) {
      if (!b || r.dayKey !== b.dayKey || hasSlotContentChanged(b.slot, r.slot)) {
        mergedSlot = cloneValue(r.slot);
        targetDayKey = r.dayKey;
      }
    }

    if (!mergedSlot || !targetDayKey) continue;

    // 目標天若已不存在，退回另一側所在的日子，絕不遺失時段
    if (!keptDayKeys.has(targetDayKey)) {
      const otherDayKey = targetDayKey === l?.dayKey ? r?.dayKey : l?.dayKey;
      if (otherDayKey && keptDayKeys.has(otherDayKey)) {
        targetDayKey = otherDayKey;
      } else if (l && keptDayKeys.has(l.dayKey)) {
        targetDayKey = l.dayKey;
      } else if (r && keptDayKeys.has(r.dayKey)) {
        targetDayKey = r.dayKey;
      } else if (orderedDayKeys.length > 0) {
        targetDayKey = orderedDayKeys[0];
      } else {
        const sourceDay = l
          ? localIdx.dayMap.get(l.dayKey)
          : r
            ? remoteIdx.dayMap.get(r.dayKey)
            : undefined;
        if (sourceDay) {
          keptDayKeys.add(sourceDay.key);
          orderedDayKeys.push(sourceDay.key);
          targetDayKey = sourceDay.key;
        }
      }
    }

    assignSlot(targetDayKey, slotKey, mergedSlot);
  }

  // 3. 組裝每一天與該天時段順序
  const mergedDays: ScheduleDay[] = orderedDayKeys.map((dayKey) => {
    const b = baseIdx.dayMap.get(dayKey);
    const l = localIdx.dayMap.get(dayKey);
    const r = remoteIdx.dayMap.get(dayKey);

    let dayFields: Record<string, unknown>;
    if (l && r) {
      dayFields = mergeObjectFields(
        b?.day as unknown as Record<string, unknown> | undefined,
        l.day as unknown as Record<string, unknown>,
        r.day as unknown as Record<string, unknown>,
        DAY_SKIP_KEYS,
      );
    } else if (l) {
      dayFields = cloneValue(dayFieldsWithoutSlots(l.day));
    } else {
      dayFields = cloneValue(dayFieldsWithoutSlots(r!.day));
    }

    const bucket = slotsByDay.get(dayKey) ?? new Map<string, ScheduleSlot>();
    const keptSlotKeys = new Set(bucket.keys());
    const orderedSlotKeys = mergeOrder(
      b?.slotKeys ?? [],
      l?.slotKeys ?? [],
      r?.slotKeys ?? [],
      keptSlotKeys,
    );
    const slots = orderedSlotKeys.map((k) => bucket.get(k)!);

    const localDaySlots = l
      ? (safeArray<unknown>(l.day.slots).filter(isRecord) as unknown as ScheduleSlot[])
      : [];
    const remoteDaySlots = r
      ? (safeArray<unknown>(r.day.slots).filter(isRecord) as unknown as ScheduleSlot[])
      : [];
    if (
      isAscendingByStartMinutes(localDaySlots) &&
      isAscendingByStartMinutes(remoteDaySlots) &&
      slots.every((s) => typeof s.startMinutes === "number" && Number.isFinite(s.startMinutes))
    ) {
      slots.sort((a, bSlot) => a.startMinutes - bSlot.startMinutes);
    }

    return {
      ...dayFields,
      slots,
    } as unknown as ScheduleDay;
  });

  const campNotes = mergeVal(
    base?.campNotes ?? "",
    local?.campNotes ?? "",
    remote?.campNotes ?? "",
  );
  const campId = remote?.campId || local?.campId || base?.campId || "";
  const ownerId = remote?.ownerId || local?.ownerId || base?.ownerId || "";
  const updatedAt =
    (typeof remote?.updatedAt === "number" && remote.updatedAt > 0
      ? remote.updatedAt
      : undefined) ??
    (typeof local?.updatedAt === "number" && local.updatedAt > 0
      ? local.updatedAt
      : undefined) ??
    (typeof base?.updatedAt === "number" ? base.updatedAt : 0);
  const updatedBy = remote?.updatedBy || local?.updatedBy;

  const result: CampSchedule = {
    campId,
    ownerId,
    campNotes,
    days: mergedDays,
    updatedAt,
  };
  if (updatedBy) {
    result.updatedBy = updatedBy;
  }
  return result;
}
