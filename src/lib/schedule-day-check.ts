import type { ScheduleSlot } from "@/types/schedule";
import { applySlotEdit } from "@/lib/schedule-edit";
import { detectDayConflicts, type ScheduleConflict } from "@/lib/schedule-time";

export interface DoubleBookedConflict {
  slotId: string;
  otherSlotId: string;
  otherTitle: string;
  assignee: string;
}

const EVERYONE_WORDS = new Set([
  "全體",
  "全員",
  "所有人",
  "大家",
  "everyone",
  "all",
  "staff",
  "工作人員",
]);

const MIN_FLEXIBLE_MINUTES = 5;

function splitHeWhenUnambiguous(chunk: string): string[] {
  // 只有在「和」兩側各有至少 2 個字元時才拆，避免把「林和哲」「陳佳和」等人名拆斷
  const parts: string[] = [];
  let rest = chunk;
  while (true) {
    const idx = rest.indexOf("和");
    if (idx < 2 || rest.length - idx - 1 < 2) {
      parts.push(rest);
      break;
    }
    parts.push(rest.slice(0, idx));
    rest = rest.slice(idx + 1);
  }
  return parts;
}

function extractAssignees(raw: string): string[] {
  if (!raw || !raw.trim()) return [];
  const primaryParts = raw.split(/[、,，/／&＆+＋]+|\s+和\s+/);
  const names: string[] = [];
  for (const part of primaryParts) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    for (const piece of splitHeWhenUnambiguous(trimmed)) {
      const name = piece.trim();
      if (!name) continue;
      if (EVERYONE_WORDS.has(name.toLowerCase())) continue;
      names.push(name);
    }
  }
  return names;
}

function collectSlotAssignees(slot: ScheduleSlot): Map<string, string> {
  const map = new Map<string, string>();
  const addAll = (raw: string) => {
    for (const name of extractAssignees(raw)) {
      const key = name.toLowerCase();
      if (!map.has(key)) map.set(key, name);
    }
  };
  addAll(slot.assignee);
  for (const sub of slot.subItems ?? []) {
    addAll(sub.assignee);
  }
  return map;
}

function slotsOverlap(a: ScheduleSlot, b: ScheduleSlot): boolean {
  const aStart = a.startMinutes;
  const bStart = b.startMinutes;
  const aEnd = a.durationMinutes !== null ? aStart + a.durationMinutes : null;
  const bEnd = b.durationMinutes !== null ? bStart + b.durationMinutes : null;

  if (aEnd !== null && bEnd !== null) {
    return aStart < bEnd && bStart < aEnd;
  }
  if (aEnd !== null) {
    return aStart <= bStart && bStart < aEnd;
  }
  if (bEnd !== null) {
    return bStart <= aStart && aStart < bEnd;
  }
  return aStart === bStart;
}

/**
 * 找出同一天內時間確實重疊、且排到同一位負責人的時段衝突（含細項負責人，但不比對時段與自身細項）。
 * 僅做完整名稱比對，略過「全體」「大家」等群體詞。
 */
export function findDoubleBooked(slots: ScheduleSlot[]): DoubleBookedConflict[] {
  const assigneesPerSlot = slots.map(collectSlotAssignees);
  const results: DoubleBookedConflict[] = [];

  for (let i = 0; i < slots.length; i++) {
    if (assigneesPerSlot[i].size === 0) continue;
    for (let j = i + 1; j < slots.length; j++) {
      if (slots[i].id === slots[j].id) continue;
      if (assigneesPerSlot[j].size === 0) continue;
      if (!slotsOverlap(slots[i], slots[j])) continue;

      for (const [key, displayName] of assigneesPerSlot[i]) {
        if (!assigneesPerSlot[j].has(key)) continue;
        results.push(
          {
            slotId: slots[i].id,
            otherSlotId: slots[j].id,
            otherTitle: slots[j].title,
            assignee: displayName,
          },
          {
            slotId: slots[j].id,
            otherSlotId: slots[i].id,
            otherTitle: slots[i].title,
            assignee: assigneesPerSlot[j].get(key) ?? displayName,
          },
        );
      }
    }
  }

  return results;
}

/**
 * 針對固定時段衝突，從最後一段彈性時段往回縮短（每段至少保留 5 分鐘）以吸收全部超時。
 * 若可縮短總量不足以完全消除該筆衝突則回傳 null。
 */
export function shortenFlexibleForCollision(
  slots: ScheduleSlot[],
  conflict: Pick<ScheduleConflict, "slotId" | "kind" | "minutes" | "flexibleSlotIds">,
): ScheduleSlot[] | null {
  if (
    conflict.kind !== "pinned_collision" ||
    conflict.minutes <= 0 ||
    conflict.flexibleSlotIds.length === 0
  ) {
    return null;
  }

  const slotById = new Map(slots.map((s) => [s.id, s]));
  const cuts = new Map<string, number>();
  let remaining = conflict.minutes;

  for (let i = conflict.flexibleSlotIds.length - 1; i >= 0 && remaining > 0; i--) {
    const id = conflict.flexibleSlotIds[i];
    const target = slotById.get(id);
    if (!target || target.durationMinutes === null) continue;
    const available = Math.max(0, target.durationMinutes - MIN_FLEXIBLE_MINUTES);
    if (available <= 0) continue;
    const cut = Math.min(available, remaining);
    cuts.set(id, cut);
    remaining -= cut;
  }

  if (remaining > 0) return null;

  let next = slots;
  for (const id of conflict.flexibleSlotIds) {
    const cut = cuts.get(id);
    if (!cut) continue;
    const current = next.find((s) => s.id === id);
    if (!current || current.durationMinutes === null) continue;
    next = applySlotEdit(next, {
      ...current,
      durationMinutes: current.durationMinutes - cut,
    });
  }

  // 若平行時段等因素導致該固定時段衝突仍未完全解除，不提供一鍵修正
  const stillColliding = detectDayConflicts(next).some(
    (c) => c.slotId === conflict.slotId && c.kind === "pinned_collision",
  );
  if (stillColliding) return null;

  return next;
}
