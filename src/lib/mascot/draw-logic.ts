import type { Group, LessonPlan } from "@/types/plan";
import { getUnifiedGroupBadgeParams } from "@/lib/utils";

export interface DrawItem {
  id: string;
  label: string;
  groupSlug?: string;
  groupLabel?: string;
  colorHex: string;
  planId?: string;
}

const CUSTOM_PALETTE = [
  "#F97316",
  "#10B981",
  "#3B82F6",
  "#8B5CF6",
  "#EC4899",
  "#14B8A6",
] as const;

export function hexToRgb(hex?: string | null): [number, number, number] {
  const fallback: [number, number, number] = [249, 115, 22];
  if (!hex) return fallback;
  const cleaned = hex.trim().replace(/^#/, "");
  const normalized =
    cleaned.length === 3
      ? cleaned
          .split("")
          .map((ch) => ch + ch)
          .join("")
      : cleaned;
  if (!/^[0-9a-fA-F]{6}$/.test(normalized)) return fallback;
  return [
    Number.parseInt(normalized.slice(0, 2), 16),
    Number.parseInt(normalized.slice(2, 4), 16),
    Number.parseInt(normalized.slice(4, 6), 16),
  ];
}

export interface RecolorCyanOptions {
  minSat?: number;
  minHue?: number;
  maxHue?: number;
}

/**
 * Recolor knitted sky-cyan accessory pixels (default HSV: H in [183, 230], S >= 0.34, V >= 0.35)
 * while preserving shading brightness and leaving warm body tones and
 * dark-cocoa (#3D2B1F) outlines completely untouched.
 */
export function recolorCyanPixel(
  r: number,
  g: number,
  b: number,
  targetRgb: [number, number, number],
  options?: RecolorCyanOptions,
): [number, number, number] {
  const minSat = options?.minSat ?? 0.34;
  const minHue = options?.minHue ?? 183;
  const maxHue = options?.maxHue ?? 230;
  const fadeSpan = options?.minSat !== undefined ? Math.max(0.08, minSat * 0.45) : 0.16;

  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const delta = max - min;
  if (delta <= 0.0001 || max < 0.35) return [r, g, b];

  const sat = delta / max;
  if (sat < minSat) return [r, g, b];

  let hue = 0;
  if (max === rn) hue = ((gn - bn) / delta) % 6;
  else if (max === gn) hue = (bn - rn) / delta + 2;
  else hue = (rn - gn) / delta + 4;
  hue *= 60;
  if (hue < 0) hue += 360;

  if (hue < minHue || hue > maxHue) return [r, g, b];

  // Blend edge saturation softly so anti-aliased accessory seams don't fringe.
  const mask = Math.min(1, Math.max(0, (sat - minSat) / fadeSpan));
  const luminance = 0.299 * rn + 0.587 * gn + 0.114 * bn;
  const tr = targetRgb[0] / 255;
  const tg = targetRgb[1] / 255;
  const tb = targetRgb[2] / 255;
  const tMax = Math.max(tr, tg, tb) || 1;
  const tLum = Math.max(0.28, 0.299 * tr + 0.587 * tg + 0.114 * tb);
  const scale = Math.min(1.22, Math.max(0.32, (luminance / tLum) * 0.92 + 0.08));

  const outR = Math.min(255, Math.round((tr / tMax) * max * scale * 255));
  const outG = Math.min(255, Math.round((tg / tMax) * max * scale * 255));
  const outB = Math.min(255, Math.round((tb / tMax) * max * scale * 255));

  return [
    Math.round(r + (outR - r) * mask),
    Math.round(g + (outG - g) * mask),
    Math.round(b + (outB - b) * mask),
  ];
}

export function stripPlanText(raw?: string | null): string {
  return (raw || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/[`*_~#>[\]()!]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function mapSlug(value?: string | null): string {
  const key = (value || "").trim().toLowerCase();
  if (key === "teaching" || key === "教學" || key === "teachinggroup" || key === "teaching-group") {
    return "teaching";
  }
  if (key === "activity" || key === "活動" || key === "activitygroup" || key === "activity-group") {
    return "activity";
  }
  return key;
}

export function buildPlanDrawItems(
  plans: LessonPlan[],
  groups: Group[],
  filterSlug: string,
): DrawItem[] {
  const targetSlug = mapSlug(filterSlug || "all");
  const groupById = new Map<string, Group>();
  const groupBySlug = new Map<string, Group>();
  for (const group of groups) {
    groupById.set(group.id, group);
    groupBySlug.set(mapSlug(group.slug), group);
  }

  return [...plans]
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    .map((plan) => {
      const matched =
        (plan.groupId ? groupById.get(plan.groupId) : undefined) ||
        groupBySlug.get(mapSlug(plan.category));
      const groupSlug = matched ? mapSlug(matched.slug) : mapSlug(plan.category);
      const groupLabel = matched?.nameZh || (groupSlug === "teaching" ? "教學組" : "活動組");
      const colorHex = getUnifiedGroupBadgeParams(groupSlug, groupLabel).uiBg;
      const label = stripPlanText(plan.activityName) || "未命名教案";
      return {
        id: `plan:${plan.id}`,
        label,
        groupSlug,
        groupLabel,
        colorHex,
        planId: plan.id,
      } satisfies DrawItem;
    })
    .filter((item) => targetSlug === "all" || item.groupSlug === targetSlug);
}

export function parseCustomDrawItems(rawText: string): DrawItem[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  return lines.map((label, index) => ({
    id: `custom:${index}:${label}`,
    label,
    colorHex: CUSTOM_PALETTE[index % CUSTOM_PALETTE.length],
  }));
}

export function pickNextDrawItem(
  pool: DrawItem[],
  drawnIds: readonly string[],
  rng: () => number = Math.random,
): { winner: DrawItem; remainingAfter: number } | null {
  const drawn = new Set(drawnIds);
  const candidates = pool.filter((item) => !drawn.has(item.id));
  if (candidates.length === 0) return null;
  const raw = Math.max(0, Math.min(0.999999, rng()));
  const index = Math.floor(raw * candidates.length);
  return {
    winner: candidates[index],
    remainingAfter: candidates.length - 1,
  };
}

export function isLateNightHour(hour: number): boolean {
  const h = ((hour % 24) + 24) % 24;
  return h >= 23 || h < 5;
}
