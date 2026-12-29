import type {
  ScheduleDay,
  ScheduleHighlightColor,
  SchedulePhase,
  ScheduleSlot,
} from "@/types/schedule";
import type { DoubleBookedConflict } from "@/lib/schedule-day-check";
import type { ScheduleConflict } from "@/lib/schedule-time";

export const SCHEDULE_PHASE_OPTIONS: Array<{
  value: SchedulePhase;
  labelZh: string;
  labelEn: string;
  badgeClass: string;
}> = [
  {
    value: "training",
    labelZh: "集訓",
    labelEn: "Training",
    badgeClass: "bg-sky-500/15 text-sky-800 dark:bg-sky-400/15 dark:text-sky-200",
  },
  {
    value: "stationing",
    labelZh: "駐站",
    labelEn: "Stationing",
    badgeClass: "bg-amber-500/15 text-amber-800 dark:bg-amber-400/15 dark:text-amber-200",
  },
  {
    value: "camp",
    labelZh: "營期",
    labelEn: "Camp",
    badgeClass: "bg-tonal-primary-soft text-tonal-on-primary-soft",
  },
  {
    value: "other",
    labelZh: "其他",
    labelEn: "Other",
    badgeClass: "bg-surface-container-high text-fg-secondary",
  },
];

export const SCHEDULE_PHASE_MAP = new Map(
  SCHEDULE_PHASE_OPTIONS.map((item) => [item.value, item]),
);

export const SCHEDULE_COLOR_OPTIONS: Array<{
  value: ScheduleHighlightColor;
  labelZh: string;
  labelEn: string;
  dotClass: string;
  rowAccentClass: string;
  pillClass: string;
}> = [
  {
    value: "none",
    labelZh: "一般",
    labelEn: "Default",
    dotClass: "bg-muted-foreground/40",
    rowAccentClass: "",
    pillClass: "bg-surface-container-high text-fg-secondary",
  },
  {
    value: "teaching",
    labelZh: "教學",
    labelEn: "Teaching",
    dotClass: "bg-sky-500 dark:bg-sky-400",
    rowAccentClass: "border-l-[3px] border-l-sky-500/80 dark:border-l-sky-400/80",
    pillClass: "bg-sky-500/15 text-sky-800 dark:bg-sky-400/15 dark:text-sky-200",
  },
  {
    value: "activity",
    labelZh: "活動",
    labelEn: "Activity",
    dotClass: "bg-tonal-primary",
    rowAccentClass: "border-l-[3px] border-l-tonal-primary/80",
    pillClass: "bg-tonal-primary-soft text-tonal-on-primary-soft",
  },
  {
    value: "course",
    labelZh: "課程",
    labelEn: "Course",
    dotClass: "bg-emerald-500 dark:bg-emerald-400",
    rowAccentClass: "border-l-[3px] border-l-emerald-500/80 dark:border-l-emerald-400/80",
    pillClass: "bg-tonal-ok-soft text-tonal-on-ok-soft",
  },
  {
    value: "ceremony",
    labelZh: "典禮",
    labelEn: "Ceremony",
    dotClass: "bg-violet-500 dark:bg-violet-400",
    rowAccentClass: "border-l-[3px] border-l-violet-500/80 dark:border-l-violet-400/80",
    pillClass: "bg-violet-500/15 text-violet-800 dark:bg-violet-400/15 dark:text-violet-200",
  },
];

export const SCHEDULE_COLOR_MAP = new Map(
  SCHEDULE_COLOR_OPTIONS.map((item) => [item.value, item]),
);

export function createScheduleId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

export function createBlankSlot(startMinutes = 9 * 60): ScheduleSlot {
  return {
    id: createScheduleId("slot"),
    startMinutes,
    durationMinutes: 30,
    isPinned: false,
    isFlexible: false,
    title: "",
    assignee: "",
    location: "",
    remarks: "",
    color: "none",
    subItems: [],
  };
}

export function createBlankDay(phase: SchedulePhase = "camp", index = 1): ScheduleDay {
  const defaultLabel =
    phase === "training"
      ? `集訓 D${index}`
      : phase === "stationing"
        ? `駐站 D${index}`
        : phase === "camp"
          ? `Day ${index}`
          : `流程 ${index}`;
  return {
    id: createScheduleId("day"),
    phase,
    label: defaultLabel,
    campDayKey: phase === "camp" && index >= 1 && index <= 5 ? `Day ${index}` : undefined,
    slots: [createBlankSlot(9 * 60)],
  };
}

export function scheduleDayStorageKey(campId: string): string {
  return `schedule-selected-day:${campId}`;
}

export function writePickedScheduleDay(campId: string, dayId: string, today: string): void {
  try {
    localStorage.setItem(
      scheduleDayStorageKey(campId),
      JSON.stringify({ on: today, dayId }),
    );
  } catch {
    // ignore storage quota errors
  }
}

export function describeConflict(conflict: ScheduleConflict, isEn: boolean): string {
  switch (conflict.kind) {
    case "pinned_collision":
      return isEn
        ? `Overlaps a fixed slot by ${conflict.minutes} min`
        : `和固定時段重疊 ${conflict.minutes} 分`;
    case "overlap":
      return isEn
        ? `Overlaps previous slot by ${conflict.minutes} min`
        : `和前一段重疊 ${conflict.minutes} 分`;
    case "gap":
      return isEn
        ? `${conflict.minutes} min gap`
        : `空檔 ${conflict.minutes} 分鐘`;
    default:
      return isEn ? "Time conflict" : "時間衝突";
  }
}

export function formatPhaseLabel(phase: SchedulePhase, isEn: boolean): string {
  const meta = SCHEDULE_PHASE_MAP.get(phase);
  if (!meta) return isEn ? "Other" : "其他";
  return isEn ? meta.labelEn : meta.labelZh;
}

export function groupConflictsBySlot<T extends { slotId: string }>(items: readonly T[]) {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const list = map.get(item.slotId) ?? [];
    list.push(item);
    map.set(item.slotId, list);
  }
  return map;
}

export function countDoubleBookedPairs(items: readonly DoubleBookedConflict[]): number {
  const keys = new Set<string>();
  for (const item of items) {
    const pair = [item.slotId, item.otherSlotId].sort().join("|");
    keys.add(`${pair}|${item.assignee.toLowerCase()}`);
  }
  return keys.size;
}
