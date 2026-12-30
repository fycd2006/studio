import type { ScheduleSlot } from "@/types/schedule";

export type AdminScheduleViewMode = "compact" | "full";

export const ADMIN_SCHEDULE_VIEW_STORAGE_KEY = "schedule-admin-view-mode";

export function parseAdminScheduleViewMode(
  raw: string | null | undefined,
): AdminScheduleViewMode | null {
  if (raw === "compact" || raw === "full") return raw;
  return null;
}

export function resolveAdminScheduleViewMode(
  saved: AdminScheduleViewMode | null,
  isMobile: boolean,
): AdminScheduleViewMode {
  return saved ?? (isMobile ? "compact" : "full");
}

export function slotHasExtraDetails(
  slot: ScheduleSlot,
  options?: {
    isRotation?: boolean;
    hasConflict?: boolean;
    hasDoubleBooked?: boolean;
  },
): boolean {
  if (slot.location.trim()) return true;
  if (slot.assignee.trim()) return true;
  if (slot.remarks.trim()) return true;
  if ((slot.subItems?.length ?? 0) > 0) return true;
  if (slot.isPinned || slot.isFlexible) return true;
  if (options?.isRotation || options?.hasConflict || options?.hasDoubleBooked) return true;
  return false;
}

export function computePeekPlacement(
  anchor: { top: number; bottom: number },
  viewportHeight: number,
  estimatedCardHeight = 220,
  margin = 12,
): { side: "above" | "below"; top: number } {
  const gap = 10;
  const maxTop = Math.max(margin, viewportHeight - estimatedCardHeight - margin);
  const spaceAbove = anchor.top - margin;
  const spaceBelow = viewportHeight - margin - anchor.bottom;

  if (anchor.top - margin - estimatedCardHeight >= margin) {
    return {
      side: "above",
      top: Math.max(margin, anchor.top - gap - estimatedCardHeight),
    };
  }

  if (anchor.bottom + gap + estimatedCardHeight <= viewportHeight - margin) {
    return {
      side: "below",
      top: anchor.bottom + gap,
    };
  }

  if (spaceAbove >= spaceBelow) {
    return {
      side: "above",
      top: Math.min(maxTop, Math.max(margin, anchor.top - gap - estimatedCardHeight)),
    };
  }

  return {
    side: "below",
    top: Math.min(maxTop, Math.max(margin, anchor.bottom + gap)),
  };
}
