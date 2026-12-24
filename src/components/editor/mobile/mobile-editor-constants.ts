export const FONT_FAMILIES = [
  ["預設字型", ""],
  ["微軟正黑體", "Microsoft JhengHei"],
  ["新細明體", "PMingLiU"],
  ["標楷體", "DFKai-SB"],
  ["思源黑體", "Noto Sans TC"],
  ["思源宋體", "Noto Serif TC"],
  ["Arial", "Arial"],
  ["Georgia", "Georgia"],
  ["Courier New", "Courier New"],
] as const;

export const FONT_SIZES = [12, 14, 16, 18, 20, 24, 32] as const;

export const TEXT_COLORS = [
  "#0f172a",
  "#e11d48",
  "#d97706",
  "#ca8a04",
  "#16a34a",
  "#2563eb",
  "#7c3aed",
  "#db2777",
] as const;

export const HIGHLIGHT_COLORS = [
  "#fef08a",
  "#fed7aa",
  "#bbf7d0",
  "#bfdbfe",
  "#e9d5ff",
  "#fecdd3",
] as const;

export const TABLE_PRESETS = [
  [1, 2],
  [2, 2],
  [2, 3],
  [3, 3],
  [4, 3],
  [4, 4],
] as const;

export const HEADING_OPTIONS = [
  { level: 0 as const, label: "一般文字", description: "內文段落" },
  { level: 1 as const, label: "標題 1", description: "主要章節標題" },
  { level: 2 as const, label: "標題 2", description: "段落子標題" },
  { level: 3 as const, label: "標題 3", description: "細項分類標題" },
] as const;

export function normalizeFontLabel(rawFamily: string | undefined | null): string {
  if (!rawFamily) return "預設字型";
  const first = rawFamily.split(",")[0].replace(/["']/g, "").trim().toLowerCase();
  const matched = FONT_FAMILIES.find(([, val]) => val.toLowerCase() === first);
  if (matched) return matched[0];
  return rawFamily.split(",")[0].replace(/["']/g, "").trim() || "預設字型";
}

export function parseFontSizePx(rawSize: string | undefined | null, fallback = 15): number {
  if (!rawSize) return fallback;
  const parsed = Math.round(parseFloat(rawSize));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}
