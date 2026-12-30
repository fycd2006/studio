import JSZip from "jszip";
import * as XLSX from "xlsx";
import type {
  ScheduleDay,
  ScheduleHighlightColor,
  SchedulePhase,
  ScheduleSlot,
  ScheduleSubItem,
} from "@/types/schedule";
import { detectRotationSlot, isNonRotationTitle } from "@/lib/schedule-rotation-bridge";

export interface ScheduleImportWarning {
  dayLabel?: string;
  slotTitle?: string;
  message: string;
}

export interface ScheduleImportOptions {
  referenceDate?: string;
}

export interface ScheduleImportResult {
  days: ScheduleDay[];
  campNotes: string;
  warnings: ScheduleImportWarning[];
  sourceKind: "docx" | "xlsx" | "pdf" | "google-docs" | "google-sheets";
}

export interface ParsedTimeRangeInline {
  startMinutes: number;
  durationMinutes: number | null;
  parsedDurationFromText?: number;
  durationMismatch?: boolean;
  warning?: string;
}

export interface GoogleScheduleTarget {
  kind: "google-docs" | "google-sheets";
  docId: string;
  exportUrl: string;
}

const GOOGLE_DOCS_PATH_RE = /^\/document\/d\/([a-zA-Z0-9_-]{10,})(?:\/|$)/;
const GOOGLE_SHEETS_PATH_RE = /^\/spreadsheets\/d\/([a-zA-Z0-9_-]{10,})(?:\/|$)/;

/**
 * 嚴格允許清單解析 Google Docs / Sheets 分享網址，永遠回傳自行重組的匯出網址以防範 SSRF。
 */
export function parseGoogleScheduleUrl(rawUrl: string): GoogleScheduleTarget | null {
  if (typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:") return null;
  if (parsed.username || parsed.password) return null;
  if (parsed.port) return null;
  if (parsed.hostname.toLowerCase() !== "docs.google.com") return null;

  const docsMatch = GOOGLE_DOCS_PATH_RE.exec(parsed.pathname);
  if (docsMatch?.[1]) {
    const docId = docsMatch[1];
    return {
      kind: "google-docs",
      docId,
      exportUrl: `https://docs.google.com/document/d/${docId}/export?format=docx`,
    };
  }

  const sheetsMatch = GOOGLE_SHEETS_PATH_RE.exec(parsed.pathname);
  if (sheetsMatch?.[1]) {
    const docId = sheetsMatch[1];
    return {
      kind: "google-sheets",
      docId,
      exportUrl: `https://docs.google.com/spreadsheets/d/${docId}/export?format=xlsx`,
    };
  }

  return null;
}

/**
 * 確認重新導向後的最終網址仍位於受信任的 Google 網域。
 */
export function isAllowedGoogleRedirectUrl(rawUrl: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== "https:") return false;
  if (parsed.username || parsed.password) return false;
  if (parsed.port) return false;
  const host = parsed.hostname.toLowerCase();
  return (
    host === "google.com" ||
    host.endsWith(".google.com") ||
    host === "googleusercontent.com" ||
    host.endsWith(".googleusercontent.com")
  );
}

const FULL_WIDTH_MAP: Record<string, string> = {
  "：": ":",
  "～": "~",
  "〜": "~",
  "—": "-",
  "–": "-",
  "−": "-",
  "－": "-",
  "（": "(",
  "）": ")",
  "　": " ",
};

function normalizeTimeText(raw: string): string {
  return raw
    .replace(/[\uFF10-\uFF19]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/[：～〜—–−－（）　]/g, (ch) => FULL_WIDTH_MAP[ch] ?? ch)
    .replace(/\r?\n/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function toMinutes(hourStr: string, minStr: string): number | null {
  const hour = Number(hourStr);
  const minute = Number(minStr);
  if (!Number.isInteger(hour) || !Number.isInteger(minute)) return null;
  if (hour < 0 || hour > 24 || minute < 0 || minute > 59) return null;
  if (hour === 24 && minute > 0) return null;
  return (hour * 60 + minute) % 1440;
}

/**
 * 解析流程表中的時間區間（支援 `09:00-09:10(10)`、`13:40~14:00(20)`、斷行 `(2\n0)`、`21:30~`、`15:30-`）。
 * 若括號內分鐘數與起訖差不符，回傳計算後的分鐘數並標記 `durationMismatch`。
 */
export function parseTimeRangeInline(raw: string): ParsedTimeRangeInline | null {
  if (!raw) return null;
  const cleaned = normalizeTimeText(raw).replace(/\s*([:~-])\s*/g, "$1");
  if (!cleaned) return null;

  // Compact spaces inside parentheses e.g. "(2 0)" -> "(20)"
  const compacted = cleaned.replace(/\(([^)]*)\)/g, (_, inner: string) => {
    return `(${inner.replace(/\s+/g, "")})`;
  });

  // Full range: HH:MM-HH:MM(D?)
  const rangeMatch = /^(\d{1,2}):(\d{2})[~-](\d{1,2}):(\d{2})(?:\((\d{1,3})\s*(?:min|m|分|分鐘)?\))?/i.exec(
    compacted
  );
  if (rangeMatch) {
    const start = toMinutes(rangeMatch[1], rangeMatch[2]);
    const end = toMinutes(rangeMatch[3], rangeMatch[4]);
    if (start === null || end === null) return null;
    const computed = end >= start ? end - start : end + 1440 - start;
    const parsedDur = rangeMatch[5] !== undefined ? Number(rangeMatch[5]) : undefined;
    if (parsedDur !== undefined && parsedDur !== computed) {
      return {
        startMinutes: start,
        durationMinutes: computed,
        parsedDurationFromText: parsedDur,
        durationMismatch: true,
        warning: `原檔標示 ${parsedDur} 分鐘，但起訖時間差為 ${computed} 分鐘，已自動依起訖修正。`,
      };
    }
    return {
      startMinutes: start,
      durationMinutes: computed,
      parsedDurationFromText: parsedDur,
      durationMismatch: false,
    };
  }

  // Open-ended range: HH:MM~ or HH:MM-
  const openMatch = /^(\d{1,2}):(\d{2})[~-]$/.exec(compacted);
  if (openMatch) {
    const start = toMinutes(openMatch[1], openMatch[2]);
    if (start === null) return null;
    return {
      startMinutes: start,
      durationMinutes: null,
    };
  }

  // Start time with duration only: HH:MM(15)
  const startDurMatch = /^(\d{1,2}):(\d{2})\((\d{1,3})\s*(?:min|m|分|分鐘)?\)/i.exec(compacted);
  if (startDurMatch) {
    const start = toMinutes(startDurMatch[1], startDurMatch[2]);
    if (start === null) return null;
    const dur = Number(startDurMatch[3]);
    return {
      startMinutes: start,
      durationMinutes: Number.isFinite(dur) && dur >= 0 ? dur : null,
      parsedDurationFromText: dur,
      durationMismatch: false,
    };
  }

  return null;
}

/**
 * 從備註欄萃取闖關每輪分鐘數與哨音規則，不會修改原始備註內容。
 */
export function extractRotationHintsFromRemarks(remarks: string): {
  roundMinutes: number | null;
  whistleRule: string | null;
  isRotationHint: boolean;
} {
  const source = (remarks || "").trim();
  if (!source) {
    return { roundMinutes: null, whistleRule: null, isRotationHint: false };
  }

  const normalized = source
    .replace(/[\uFF10-\uFF19]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/[：～〜—–−－（）]/g, (ch) => FULL_WIDTH_MAP[ch] ?? ch);

  let roundMinutes: number | null = null;

  // 1) Explicit "每輪 10 分" / "每關15分鐘" / "一輪10分" / "10min/關"
  const perRoundMatch =
    /(?:每輪|每關|一輪|一關|各關)\s*(\d{1,3})\s*(?:min\b|分鐘|分)/i.exec(normalized) ??
    /(\d{1,3})\s*(?:min|分鐘|分)\s*\/\s*(?:關|輪)/i.exec(normalized);
  const hasPerRoundDuration = Boolean(perRoundMatch?.[1]);
  if (perRoundMatch?.[1]) {
    const val = Number(perRoundMatch[1]);
    if (val > 0 && val <= 180) roundMinutes = val;
  }

  // 2) "第一關(10:40~10:50) 10min" or standalone "15 min" (metadata only; not sufficient alone to classify as rotation)
  if (roundMinutes === null) {
    const explicitMinMatch = /\b(\d{1,3})\s*min\b/i.exec(normalized);
    if (explicitMinMatch?.[1]) {
      const val = Number(explicitMinMatch[1]);
      if (val > 0 && val <= 180) roundMinutes = val;
    }
  }

  // 3) Compute from "第X關(10:40~10:50)" if no explicit minute count
  const roundTimeMatch =
    /第[一二三四五六七八九十\d]+[關輪站]\s*\(\s*(\d{1,2}:\d{2}\s*[~-]\s*\d{1,2}:\d{2})\s*\)/.exec(
      normalized
    );
  if (roundMinutes === null && roundTimeMatch?.[1]) {
    const parsed = parseTimeRangeInline(roundTimeMatch[1]);
    if (parsed && parsed.durationMinutes !== null && parsed.durationMinutes > 0) {
      roundMinutes = parsed.durationMinutes;
    }
  }

  // 4) Whistle rule clauses (保留原文片段)
  const clauses = source
    .split(/[\r\n;；]+/)
    .map((line) => line.trim())
    .filter(Boolean);
  const whistleClauses = clauses.filter((clause) =>
    /(?:兩短哨|一長哨|長哨|短哨|哨音|哨聲|吹哨|哨子)/.test(clause)
  );
  const whistleRule = whistleClauses.length > 0 ? whistleClauses.join("；") : null;

  const hasRotationWhistle =
    whistleRule !== null && /(?:換關|輪換|跑關|換組|下一關)/.test(whistleRule);
  const isRotationKeyword =
    /(?:跑關|輪換|換關|第一關|第1關|每輪|每關|各關)/.test(normalized);
  const isRotationHint =
    hasPerRoundDuration || Boolean(roundTimeMatch) || hasRotationWhistle || isRotationKeyword;

  return { roundMinutes, whistleRule, isRotationHint };
}

function buildRotationMeta(title: string, remarks: string): ScheduleSlot["rotation"] | undefined {
  if (isNonRotationTitle(title)) return undefined;
  const hints = extractRotationHintsFromRemarks(remarks);
  const titleMatches = detectRotationSlot({ title });
  if (!titleMatches && !hints.isRotationHint) return undefined;
  return {
    isRotation: true,
    ...(hints.roundMinutes !== null ? { roundMinutes: hints.roundMinutes } : {}),
    ...(hints.whistleRule !== null ? { whistleRule: hints.whistleRule } : {}),
  };
}

const CHINESE_DAY_MAP: Record<string, string> = {
  一: "1",
  二: "2",
  三: "3",
  四: "4",
  五: "5",
  "1": "1",
  "2": "2",
  "3": "3",
  "4": "4",
  "5": "5",
};

interface DetectedDayBanner {
  phase: SchedulePhase;
  campDayKey?: string;
  date?: string;
  label: string;
}

function extractDateFromLabel(text: string): string | undefined {
  const full = /(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/.exec(text);
  if (full) {
    return `${full[1]}-${full[2].padStart(2, "0")}-${full[3].padStart(2, "0")}`;
  }
  return undefined;
}

const MS_PER_DAY_UTC = 86_400_000;

function inferDateFromLabel(text: string, referenceDate?: string): string | undefined {
  const explicit = extractDateFromLabel(text);
  if (explicit) return explicit;
  if (!referenceDate) return undefined;

  const refMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(referenceDate.trim());
  if (!refMatch) return undefined;

  const refYear = Number(refMatch[1]);
  const refMonth = Number(refMatch[2]);
  const refDay = Number(refMatch[3]);
  const refUtc = Date.UTC(refYear, refMonth - 1, refDay);

  const mdMatch = /(?:^|\s|[^\d])(\d{1,2})\/(\d{1,2})(?!\d)/.exec(text);
  if (!mdMatch) return undefined;

  const month = Number(mdMatch[1]);
  const day = Number(mdMatch[2]);
  if (!Number.isInteger(month) || !Number.isInteger(day) || month < 1 || month > 12 || day < 1 || day > 31) {
    return undefined;
  }

  let bestDate: string | undefined;
  let bestDiff = Infinity;
  for (const year of [refYear - 1, refYear, refYear + 1]) {
    const candidate = new Date(Date.UTC(year, month - 1, day));
    if (
      candidate.getUTCFullYear() !== year ||
      candidate.getUTCMonth() !== month - 1 ||
      candidate.getUTCDate() !== day
    ) {
      continue;
    }
    const diff = Math.abs(candidate.getTime() - refUtc) / MS_PER_DAY_UTC;
    if (diff < bestDiff) {
      bestDiff = diff;
      bestDate = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
  }
  return bestDate;
}

function detectDayBanner(
  rawText: string,
  options?: ScheduleImportOptions,
  sectionPhase?: SchedulePhase | null
): DetectedDayBanner | null {
  const text = rawText.replace(/\s+/g, " ").trim();
  if (!text || text.length > 80) return null;

  const date = inferDateFromLabel(text, options?.referenceDate);

  if (/(?:集訓|行前訓)/.test(text)) {
    return { phase: "training", date, label: text };
  }
  if (/駐站/.test(text)) {
    return { phase: "stationing", date, label: text };
  }

  const zhDay = /第\s*([一二三四五1-5])\s*天/.exec(text);
  if (zhDay?.[1]) {
    const num = CHINESE_DAY_MAP[zhDay[1]];
    return { phase: "camp", campDayKey: `Day ${num}`, date, label: text };
  }

  const enDay = /\bDay\s*0?([1-5])\b/i.exec(text);
  if (enDay?.[1]) {
    if (sectionPhase === "training") {
      return { phase: "training", date, label: text };
    }
    return { phase: "camp", campDayKey: `Day ${enDay[1]}`, date, label: text };
  }

  return null;
}

function isDivisionOfLaborHeader(cells: string[]): boolean {
  const joined = cells.map((c) => c.replace(/\s+/g, "")).join("|");
  if (/時間|時段/.test(joined)) return false;
  return /組別/.test(joined) && /(?:內容|負責人|工作|事項|備註)/.test(joined);
}

type ColumnRole = "time" | "title" | "assignee" | "location" | "remarks";

function detectColumnRoles(cells: string[]): ColumnRole[] | null {
  const cleanedCells = cells.map((raw) => raw.replace(/\s+/g, "").replace(/[:：]+$/, ""));
  if (cells.some((raw) => parseTimeRangeInline(raw) !== null)) return null;
  if (cleanedCells.some((c) => c.length > 16)) return null;

  const mapped: Array<ColumnRole | null> = cleanedCells.map((c) => {
    if (!c) return null;
    if (/^(時間|時段|起訖時間|活動時間|time)$/i.test(c)) return "time";
    if (/^(內容|活動|活動內容|流程|流程內容|項目|名稱|項目名稱|title|activity|program)$/i.test(c)) return "title";
    if (/^(負責人|負責|負責人員|講員|主持|主持人|工作人員|主責|owner|assignee|lead)$/i.test(c)) return "assignee";
    if (/^(地點|場地|教室|位置|活動地點|location|venue|room)$/i.test(c)) return "location";
    if (/^(備註|說明|注意事項|備忘|note|notes|remark|remarks)$/i.test(c)) return "remarks";
    return null;
  });

  const nonNullCount = mapped.filter(Boolean).length;
  const timeCount = mapped.filter((r) => r === "time").length;
  const hasTitle = mapped.includes("title");
  if (timeCount !== 1 || (!hasTitle && nonNullCount < 2)) return null;

  const used = new Set<ColumnRole>(mapped.filter((r): r is ColumnRole => r !== null));
  const fallbackOrder: ColumnRole[] = ["time", "title", "assignee", "location", "remarks"];
  const remaining = fallbackOrder.filter((role) => !used.has(role));
  return mapped.map((role) => role ?? remaining.shift() ?? "remarks");
}

function defaultColumnRoles(colCount: number): ColumnRole[] {
  if (colCount >= 5) {
    return ["time", "title", "assignee", "location", "remarks", ...Array(colCount - 5).fill("remarks")];
  }
  if (colCount === 4) return ["time", "title", "assignee", "remarks"];
  if (colCount === 3) return ["time", "title", "remarks"];
  if (colCount === 2) return ["time", "title"];
  return ["title"];
}

function hexToRgb(raw: string): [number, number, number] | null {
  const clean = raw.replace(/^#/, "").trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean) && !/^[0-9a-fA-F]{8}$/.test(clean)) return null;
  const hex = clean.length === 8 ? clean.slice(2) : clean;
  return [
    parseInt(hex.slice(0, 2), 16),
    parseInt(hex.slice(2, 4), 16),
    parseInt(hex.slice(4, 6), 16),
  ];
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) / 6;
  else if (max === gn) h = ((bn - rn) / d + 2) / 6;
  else h = ((rn - gn) / d + 4) / 6;
  return [h * 360, s, l];
}

function mapNamedHighlight(name: string): ScheduleHighlightColor {
  const key = name.trim().toLowerCase();
  if (key === "cyan" || key === "blue" || key === "darkblue" || key === "darkcyan") return "teaching";
  if (key === "green" || key === "darkgreen") return "activity";
  if (key === "red" || key === "darkred") return "course";
  if (key === "magenta" || key === "darkmagenta" || key === "purple") return "ceremony";
  return "none";
}

function mapHexColor(hex: string): ScheduleHighlightColor {
  const lower = hex.replace(/^#/, "").trim().toLowerCase();
  if (!lower || lower === "auto" || lower === "ffffff" || lower === "000000") return "none";
  const rgb = hexToRgb(lower);
  if (!rgb) return "none";
  const [h, s, l] = rgbToHsl(rgb[0], rgb[1], rgb[2]);
  if (s < 0.12 || l > 0.97 || l < 0.08) return "none";
  if (h >= 165 && h < 260) return "teaching";
  if (h >= 75 && h < 165) return "activity";
  if (h >= 260 && h < 335) return "ceremony";
  if (h >= 335 || h < 25) return "course";
  return "none";
}

function isBannerFillHex(hex: string | null | undefined): boolean {
  if (!hex) return false;
  const lower = hex.replace(/^#/, "").trim().toLowerCase();
  if (!lower || lower === "auto" || lower === "ffffff") return false;
  const rgb = hexToRgb(lower);
  if (!rgb) return false;
  const [h, s, l] = rgbToHsl(rgb[0], rgb[1], rgb[2]);
  // Yellow/amber header or light-to-medium gray header
  if (h >= 25 && h < 75 && s >= 0.15 && l >= 0.35 && l <= 0.95) return true;
  if (s < 0.12 && l >= 0.65 && l <= 0.95) return true;
  return false;
}

// ---------------------------------------------------------------------------
// Minimal pure-TS XML parser (works in both Node.js and browser without DOMParser)
// ---------------------------------------------------------------------------

interface XmlNode {
  tag: string;
  attrs: Record<string, string>;
  children: XmlNode[];
  text: string;
}

function decodeXmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : "";
    })
    .replace(/&#(\d+);/g, (_, dec: string) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 ? String.fromCodePoint(code) : "";
    });
}

function parseXmlAttrs(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(raw)) !== null) {
    attrs[match[1]] = decodeXmlEntities(match[2] ?? match[3] ?? "");
  }
  return attrs;
}

function parseXml(xml: string): XmlNode {
  const root: XmlNode = { tag: "#root", attrs: {}, children: [], text: "" };
  const stack: XmlNode[] = [root];
  const tokenRe = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<\/([\w:-]+)\s*>|<([\w:-]+)([^>]*?)(\/?)>/g;

  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(xml)) !== null) {
    if (match.index > lastIndex) {
      const textChunk = xml.slice(lastIndex, match.index);
      if (textChunk) {
        stack[stack.length - 1].text += decodeXmlEntities(textChunk);
      }
    }
    lastIndex = tokenRe.lastIndex;

    if (match[1] !== undefined) {
      stack[stack.length - 1].text += match[1];
      continue;
    }

    if (match[2]) {
      // Closing tag
      const closing = match[2];
      for (let i = stack.length - 1; i > 0; i--) {
        if (stack[i].tag === closing) {
          stack.length = i;
          break;
        }
      }
      continue;
    }

    if (match[3]) {
      const node: XmlNode = {
        tag: match[3],
        attrs: parseXmlAttrs(match[4] ?? ""),
        children: [],
        text: "",
      };
      stack[stack.length - 1].children.push(node);
      if (!match[5]) {
        stack.push(node);
      }
    }
  }

  return root;
}

function findChild(node: XmlNode, tag: string): XmlNode | undefined {
  return node.children.find((child) => child.tag === tag);
}

function findChildren(node: XmlNode, tag: string): XmlNode[] {
  return node.children.filter((child) => child.tag === tag);
}

const DOCX_WRAPPER_TAGS = new Set([
  "w:sdt",
  "w:sdtContent",
  "w:ins",
  "w:customXml",
  "w:smartTag",
]);

function collectDocxBodyBlocks(node: XmlNode): XmlNode[] {
  const blocks: XmlNode[] = [];
  for (const child of node.children) {
    if (child.tag === "w:p" || child.tag === "w:tbl") {
      blocks.push(child);
    } else if (DOCX_WRAPPER_TAGS.has(child.tag)) {
      blocks.push(...collectDocxBodyBlocks(child));
    }
  }
  return blocks;
}

function extractParagraphText(p: XmlNode): string {
  const parts: string[] = [];
  const walk = (n: XmlNode) => {
    if (n.tag === "w:t") {
      parts.push(n.text);
      return;
    }
    if (n.tag === "w:br" || n.tag === "w:cr") {
      parts.push("\n");
      return;
    }
    if (n.tag === "w:tab") {
      parts.push("\t");
      return;
    }
    for (const child of n.children) walk(child);
  };
  walk(p);
  return parts.join("");
}

function extractParagraphColor(p: XmlNode): ScheduleHighlightColor {
  const pPr = findChild(p, "w:pPr");
  const pShd = pPr ? findChild(pPr, "w:shd") : undefined;
  if (pShd?.attrs["w:fill"]) {
    const mapped = mapHexColor(pShd.attrs["w:fill"]);
    if (mapped !== "none") return mapped;
  }
  const walk = (n: XmlNode): ScheduleHighlightColor => {
    if (n.tag === "w:highlight" && n.attrs["w:val"]) {
      const mapped = mapNamedHighlight(n.attrs["w:val"]);
      if (mapped !== "none") return mapped;
    }
    if (n.tag === "w:shd" && n.attrs["w:fill"]) {
      const mapped = mapHexColor(n.attrs["w:fill"]);
      if (mapped !== "none") return mapped;
    }
    for (const child of n.children) {
      const found = walk(child);
      if (found !== "none") return found;
    }
    return "none";
  };
  return walk(p);
}

interface ParsedCell {
  text: string;
  color: ScheduleHighlightColor;
  fillHex: string | null;
  gridSpan: number;
  vMerge: "none" | "restart" | "continue";
}

function extractDocxCell(tc: XmlNode): ParsedCell {
  const tcPr = findChild(tc, "w:tcPr");
  const gridSpanNode = tcPr ? findChild(tcPr, "w:gridSpan") : undefined;
  const parsedSpan = gridSpanNode?.attrs["w:val"] ? Number(gridSpanNode.attrs["w:val"]) : 1;
  const gridSpan = Number.isInteger(parsedSpan) && parsedSpan >= 1 ? parsedSpan : 1;

  let vMerge: ParsedCell["vMerge"] = "none";
  const vMergeNode = tcPr ? findChild(tcPr, "w:vMerge") : undefined;
  if (vMergeNode) {
    vMerge = vMergeNode.attrs["w:val"] === "restart" ? "restart" : "continue";
  }

  const shdNode = tcPr ? findChild(tcPr, "w:shd") : undefined;
  const fillHex = shdNode?.attrs["w:fill"] ?? null;
  let color: ScheduleHighlightColor = fillHex ? mapHexColor(fillHex) : "none";

  const paragraphs = findChildren(tc, "w:p");
  const textLines: string[] = [];
  for (const p of paragraphs) {
    const rawLines = extractParagraphText(p).split("\n");
    for (const line of rawLines) {
      const cleaned = line.replace(/\t+/g, " ").trim();
      if (cleaned) textLines.push(cleaned);
    }
    if (color === "none") {
      color = extractParagraphColor(p);
    }
  }

  return {
    text: textLines.join("\n").trim(),
    color,
    fillHex,
    gridSpan,
    vMerge,
  };
}

interface LogicalRowCell {
  text: string;
  inheritedText: string;
  color: ScheduleHighlightColor;
  fillHex: string | null;
  isVMergeContinue: boolean;
  isHMergeSpan: boolean;
  gridSpan: number;
}

interface RowBuilderState {
  days: ScheduleDay[];
  currentDay: ScheduleDay | null;
  currentRoles: ColumnRole[];
  notesLines: string[];
  warnings: ScheduleImportWarning[];
  daySeq: number;
  slotSeq: number;
  subSeq: number;
  options?: ScheduleImportOptions;
  sectionPhase: SchedulePhase | null;
}

function ensureDay(state: RowBuilderState, banner?: DetectedDayBanner | null): ScheduleDay {
  if (banner) {
    const existing = state.days.find(
      (d) => d.label === banner.label && d.slots.length === 0
    );
    if (existing) {
      state.currentDay = existing;
      return existing;
    }
    state.daySeq += 1;
    const day: ScheduleDay = {
      id: `day-${state.daySeq}`,
      phase: banner.phase,
      label: banner.label,
      ...(banner.campDayKey ? { campDayKey: banner.campDayKey } : {}),
      ...(banner.date ? { date: banner.date } : {}),
      slots: [],
    };
    state.days.push(day);
    state.currentDay = day;
    return day;
  }

  if (state.currentDay) return state.currentDay;

  state.daySeq += 1;
  const day: ScheduleDay = {
    id: `day-${state.daySeq}`,
    phase: "camp",
    label: `第 ${state.daySeq} 天`,
    campDayKey: `Day ${state.daySeq}`,
    slots: [],
  };
  state.days.push(day);
  state.currentDay = day;
  return day;
}

function pickRowColor(cells: LogicalRowCell[]): ScheduleHighlightColor {
  // Prefer highlight color on title/time cell, otherwise first colored cell
  for (const cell of cells) {
    if (cell.color !== "none") return cell.color;
  }
  return "none";
}

function processLogicalRow(
  state: RowBuilderState,
  cells: LogicalRowCell[],
  options?: { allowHeaderSwitch?: boolean }
) {
  // Skip visual-height merged spacer rows where every cell is a continuation with no own text
  if (cells.length > 0 && cells.every((c) => (c.isVMergeContinue || c.isHMergeSpan) && !c.text.trim())) {
    return;
  }

  const ownNonEmpty = cells.filter((c) => !c.isHMergeSpan && c.text.trim().length > 0);
  if (ownNonEmpty.length === 0) return;

  const isSingleFullBanner =
    ownNonEmpty.length === 1 &&
    (ownNonEmpty[0].gridSpan >= 2 || cells.length === 1 || cells.some((c) => isBannerFillHex(c.fillHex))) &&
    parseTimeRangeInline(ownNonEmpty[0].text) === null;

  if (isSingleFullBanner) {
    const banner = detectDayBanner(ownNonEmpty[0].text, state.options, state.sectionPhase);
    if (banner) {
      state.sectionPhase = banner.phase === "training" ? "training" : null;
      ensureDay(state, banner);
      return;
    }
    if (cells.some((c) => isBannerFillHex(c.fillHex)) && ownNonEmpty[0].text.trim().length <= 60) {
      state.sectionPhase = null;
      ensureDay(state, { phase: "other", label: ownNonEmpty[0].text.trim() });
      return;
    }
    // Single descriptive row before/after schedule -> keep in campNotes
    state.notesLines.push(ownNonEmpty[0].text.trim());
    return;
  }

  if (options?.allowHeaderSwitch !== false) {
    const maybeRoles = detectColumnRoles(cells.map((c) => (c.isHMergeSpan ? "" : c.text)));
    if (maybeRoles) {
      state.currentRoles = maybeRoles;
      return;
    }
  }

  const roles = state.currentRoles.length > 0 ? state.currentRoles : defaultColumnRoles(cells.length);
  let timeText = "";
  let timeCell: LogicalRowCell | undefined;
  let ownTitle = "";

  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i];
    if (cell.isHMergeSpan) continue;
    const role = roles[i] ?? "remarks";
    const ownVal = cell.text.trim();
    if (role === "time") {
      if (!timeCell) timeCell = cell;
      if (ownVal && !timeText) timeText = ownVal;
    } else if (role === "title" && ownVal && !ownTitle) {
      ownTitle = ownVal;
    }
  }

  // Check if this row is a sub-item (vertically merged time cell OR empty time following an existing slot)
  const day = ensureDay(state);
  const lastSlot = day.slots[day.slots.length - 1];
  const isSubItemRow =
    Boolean(lastSlot) &&
    (timeCell?.isVMergeContinue === true || (!timeText && Boolean(ownTitle)));

  const titleParts: string[] = [];
  const assigneeParts: string[] = [];
  const locationParts: string[] = [];
  const remarksParts: string[] = [];

  for (let i = 0; i < cells.length; i++) {
    const cell = cells[i];
    if (cell.isHMergeSpan) continue;
    const role = roles[i] ?? "remarks";
    if (role === "time") continue;
    const value = isSubItemRow
      ? cell.text.trim()
      : cell.text.trim() || (cell.isVMergeContinue ? cell.inheritedText.trim() : "");
    if (!value) continue;
    if (role === "title") titleParts.push(value);
    else if (role === "assignee") assigneeParts.push(value);
    else if (role === "location") locationParts.push(value);
    else remarksParts.push(value);
  }

  const title = titleParts.join(" / ").trim();
  const assignee = assigneeParts.join("、").trim();
  const location = locationParts.join(" / ").trim();
  const remarks = remarksParts.join("\n").trim();

  if (!timeText && !title && !assignee && !location && !remarks) return;

  if (isSubItemRow && lastSlot) {
    state.subSeq += 1;
    const subItem: ScheduleSubItem = {
      id: `sub-${state.subSeq}`,
      title: title || remarks,
      assignee,
      location,
      remarks: title ? remarks : "",
    };
    if (!lastSlot.subItems) lastSlot.subItems = [];

    // When a time-merged slot starts with "Walk" and the next merged row is the actual activity,
    // promote the real activity to the main slot title so Crew View displays it instead of "Walk".
    if (
      /^walk$/i.test(lastSlot.title.trim()) &&
      subItem.title.trim() &&
      !/^walk$/i.test(subItem.title.trim())
    ) {
      const demotedWalk: ScheduleSubItem = {
        id: subItem.id,
        title: lastSlot.title,
        assignee: lastSlot.assignee,
        location: lastSlot.location,
        remarks: lastSlot.remarks,
      };
      lastSlot.title = subItem.title;
      lastSlot.assignee = subItem.assignee;
      lastSlot.location = subItem.location;
      lastSlot.remarks = subItem.remarks;
      lastSlot.rotation = buildRotationMeta(lastSlot.title, lastSlot.remarks);
      lastSlot.subItems = [demotedWalk, ...lastSlot.subItems];
    } else {
      lastSlot.subItems.push(subItem);
    }
    return;
  }

  const parsedTime = parseTimeRangeInline(timeText);
  if (!parsedTime) {
    // Check if the time column actually holds a day banner
    const fallbackBanner = detectDayBanner(
      ownNonEmpty.map((c) => c.text.trim()).join(" "),
      state.options,
      state.sectionPhase
    );
    if (fallbackBanner) {
      state.sectionPhase = fallbackBanner.phase === "training" ? "training" : null;
      ensureDay(state, fallbackBanner);
      return;
    }
    // If no previous slot and no time, avoid swallowing arbitrary notes as fake 00:00 slots
    if (!timeText) {
      state.notesLines.push(ownNonEmpty.map((c) => c.text.trim()).join(" "));
      return;
    }
    state.warnings.push({
      dayLabel: day.label,
      slotTitle: title || timeText,
      message: `無法解析時間「${timeText.replace(/\s+/g, " ")}」，已暫設為 00:00，請手動確認。`,
    });
  } else if (parsedTime.durationMismatch && parsedTime.warning) {
    state.warnings.push({
      dayLabel: day.label,
      slotTitle: title || timeText,
      message: parsedTime.warning,
    });
  }

  state.slotSeq += 1;
  const color = pickRowColor(cells);
  const rotation = buildRotationMeta(title, remarks);

  const slot: ScheduleSlot = {
    id: `slot-${state.slotSeq}`,
    startMinutes: parsedTime ? parsedTime.startMinutes : 0,
    durationMinutes: parsedTime ? parsedTime.durationMinutes : null,
    title,
    assignee,
    location,
    remarks,
    color,
    ...(rotation ? { rotation } : {}),
  };

  day.slots.push(slot);
}

function finalizeResult(
  state: RowBuilderState,
  sourceKind: ScheduleImportResult["sourceKind"]
): ScheduleImportResult {
  const days = state.days.filter((d) => d.slots.length > 0);
  const campNotes = state.notesLines
    .map((line) => line.trim())
    .filter(Boolean)
    .join("\n");
  return {
    days,
    campNotes,
    warnings: state.warnings,
    sourceKind,
  };
}

/**
 * 解析 Word `.docx` 流程表（使用 `jszip` 直接讀取 `word/document.xml`，純 TypeScript，無外部腳本）。
 */
export async function parseScheduleDocx(
  data: ArrayBuffer | Uint8Array,
  options?: ScheduleImportOptions
): Promise<ScheduleImportResult> {
  const zip = await JSZip.loadAsync(data);
  const docEntry = zip.file("word/document.xml");
  if (!docEntry) {
    throw new Error("找不到 word/document.xml，這可能不是有效的 .docx 檔案。");
  }

  const xmlText = await docEntry.async("string");
  const root = parseXml(xmlText);
  const docNode = findChild(root, "w:document") ?? root;
  const body = findChild(docNode, "w:body");
  if (!body) {
    throw new Error("無法讀取 Word 文件內容（缺少 w:body）。");
  }

  const state: RowBuilderState = {
    days: [],
    currentDay: null,
    currentRoles: [],
    notesLines: [],
    warnings: [],
    daySeq: 0,
    slotSeq: 0,
    subSeq: 0,
    options,
    sectionPhase: null,
  };

  for (const child of collectDocxBodyBlocks(body)) {
    if (child.tag === "w:p") {
      const text = extractParagraphText(child).replace(/\t+/g, " ").trim();
      if (!text) continue;
      const banner = detectDayBanner(text, options, state.sectionPhase);
      if (banner) {
        state.sectionPhase = banner.phase === "training" ? "training" : null;
        ensureDay(state, banner);
      } else {
        state.sectionPhase = null;
        state.notesLines.push(text);
      }
      continue;
    }

    if (child.tag === "w:tbl") {
      const trs = findChildren(child, "w:tr");
      if (trs.length === 0) continue;

      // Expand rows with gridSpan & vMerge awareness (keeping inherited text/color for non-time merges)
      const logicalRows: LogicalRowCell[][] = [];
      const prevRowActiveVMerge: boolean[] = [];
      const prevRowVMergeText: string[] = [];
      const prevRowVMergeColor: ScheduleHighlightColor[] = [];

      for (const tr of trs) {
        const tcs = findChildren(tr, "w:tc");
        const logicalRow: LogicalRowCell[] = [];
        let colIdx = 0;

        for (const tc of tcs) {
          const parsed = extractDocxCell(tc);
          const isContinue = parsed.vMerge === "continue";
          const isRestart = parsed.vMerge === "restart";
          const effectiveContinue = isContinue && (prevRowActiveVMerge[colIdx] ?? true);

          for (let s = 0; s < parsed.gridSpan; s++) {
            const targetCol = colIdx + s;
            if (!effectiveContinue) {
              prevRowVMergeText[targetCol] = s === 0 ? parsed.text : "";
              prevRowVMergeColor[targetCol] = parsed.color;
            }
            const inheritedText = effectiveContinue && s === 0 ? (prevRowVMergeText[targetCol] ?? "") : "";
            const color =
              parsed.color !== "none"
                ? parsed.color
                : effectiveContinue
                  ? (prevRowVMergeColor[targetCol] ?? "none")
                  : "none";

            logicalRow.push({
              text: s === 0 ? parsed.text : "",
              inheritedText,
              color,
              fillHex: parsed.fillHex,
              isVMergeContinue: effectiveContinue,
              isHMergeSpan: s > 0,
              gridSpan: parsed.gridSpan,
            });
            prevRowActiveVMerge[targetCol] = isRestart || isContinue;
          }
          colIdx += parsed.gridSpan;
        }
        logicalRows.push(logicalRow);
      }

      // Skip trailing division-of-labor tables
      const firstTwoHeaders = logicalRows
        .slice(0, 2)
        .map((row) => row.map((cell) => cell.text));
      if (firstTwoHeaders.some((headers) => isDivisionOfLaborHeader(headers))) {
        state.warnings.push({
          message: "已略過分工表（組別 / 內容 / 負責人 / 備註），未納入流程時段。",
        });
        continue;
      }

      // Reset column roles per table so each table auto-detects its own header
      state.currentRoles = [];
      for (const row of logicalRows) {
        // Keep isHMergeSpan placeholders so columns to the right of a horizontal merge stay aligned
        processLogicalRow(state, row);
      }
    }
  }

  return finalizeResult(state, "docx");
}

// ---------------------------------------------------------------------------
// XLSX parser
// ---------------------------------------------------------------------------

interface XlsxCellStyle {
  fgColor?: { rgb?: string };
  bgColor?: { rgb?: string };
  fill?: { fgColor?: { rgb?: string }; bgColor?: { rgb?: string } };
}

function getXlsxCellHex(cell: XLSX.CellObject | undefined): string | null {
  if (!cell || !cell.s) return null;
  const style = cell.s as XlsxCellStyle;
  return (
    style.fgColor?.rgb ??
    style.fill?.fgColor?.rgb ??
    style.bgColor?.rgb ??
    style.fill?.bgColor?.rgb ??
    null
  );
}

function formatXlsxCellText(cell: XLSX.CellObject | undefined): string {
  if (!cell) return "";
  if (typeof cell.w === "string") return cell.w.trim();
  if (cell.v === undefined || cell.v === null) return "";
  return String(cell.v).trim();
}

/**
 * 解析 Excel `.xlsx` / `.xls` 流程表（支援單表多日、多工作表一日一表與 `!merges` 合併儲存格）。
 */
export function parseScheduleXlsx(
  data: ArrayBuffer | Uint8Array,
  options?: ScheduleImportOptions
): ScheduleImportResult {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const workbook = XLSX.read(bytes, { type: "array", cellStyles: true });

  const state: RowBuilderState = {
    days: [],
    currentDay: null,
    currentRoles: [],
    notesLines: [],
    warnings: [],
    daySeq: 0,
    slotSeq: 0,
    subSeq: 0,
    options,
    sectionPhase: null,
  };

  for (const sheetName of workbook.SheetNames) {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet || !sheet["!ref"]) continue;

    // Dedicated notes sheet
    if (/^(備註|說明|注意事項|營期備忘|notes)$/i.test(sheetName.trim())) {
      const rows = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, raw: false });
      for (const row of rows) {
        const line = row.map((v) => String(v ?? "").trim()).filter(Boolean).join(" ");
        if (line) state.notesLines.push(line);
      }
      continue;
    }

    const range = XLSX.utils.decode_range(sheet["!ref"]);
    const merges = sheet["!merges"] ?? [];
    const mergeMap = new Map<string, XLSX.Range>();
    for (const m of merges) {
      for (let r = m.s.r; r <= m.e.r; r++) {
        for (let c = m.s.c; c <= m.e.c; c++) {
          mergeMap.set(`${r}:${c}`, m);
        }
      }
    }

    const logicalRows: LogicalRowCell[][] = [];
    for (let r = range.s.r; r <= range.e.r; r++) {
      const rowCells: LogicalRowCell[] = [];
      for (let c = range.s.c; c <= range.e.c; c++) {
        const addr = XLSX.utils.encode_cell({ r, c });
        const cell = sheet[addr] as XLSX.CellObject | undefined;
        const merge = mergeMap.get(`${r}:${c}`);
        const isVMergeContinue = merge ? r > merge.s.r : false;
        const isHMergeSpan = merge ? c > merge.s.c : false;
        const gridSpan = merge && r === merge.s.r && c === merge.s.c ? merge.e.c - merge.s.c + 1 : 1;
        const anchorCell =
          merge && (isVMergeContinue || isHMergeSpan)
            ? (sheet[XLSX.utils.encode_cell({ r: merge.s.r, c: merge.s.c })] as XLSX.CellObject | undefined)
            : undefined;
        const fillHex = getXlsxCellHex(cell) ?? (isVMergeContinue ? getXlsxCellHex(anchorCell) : null);
        const inheritedText = isVMergeContinue && !isHMergeSpan ? formatXlsxCellText(anchorCell) : "";
        rowCells.push({
          text: isVMergeContinue || isHMergeSpan ? "" : formatXlsxCellText(cell),
          inheritedText,
          color: fillHex ? mapHexColor(fillHex) : "none",
          fillHex,
          isVMergeContinue,
          isHMergeSpan,
          gridSpan,
        });
      }
      logicalRows.push(rowCells);
    }

    const firstTwoHeaders = logicalRows
      .slice(0, 2)
      .map((row) => row.map((cell) => cell.text));
    if (firstTwoHeaders.some((headers) => isDivisionOfLaborHeader(headers))) {
      state.warnings.push({
        dayLabel: sheetName,
        message: `已略過工作表「${sheetName}」的分工表，未納入流程時段。`,
      });
      continue;
    }

    const sheetBanner = detectDayBanner(sheetName, options, state.sectionPhase);
    if (sheetBanner) {
      state.sectionPhase = sheetBanner.phase === "training" ? "training" : null;
      ensureDay(state, sheetBanner);
    }

    state.currentRoles = [];
    for (const row of logicalRows) {
      const ownNonEmpty = row.filter((c) => !c.isHMergeSpan && c.text.trim().length > 0);
      const isAllMergedSpacer = row.length > 0 && row.every((c) => (c.isVMergeContinue || c.isHMergeSpan) && !c.text.trim());
      if (ownNonEmpty.length === 0 && !isAllMergedSpacer) continue;

      // If single cell spans the row (and isn't a time slot), pass single cell for reliable banner detection
      const hasMergedTimeAnchor = row.some(
        (c) => c.isVMergeContinue && parseTimeRangeInline(c.inheritedText) !== null
      );
      if (ownNonEmpty.length === 1 && ownNonEmpty[0].gridSpan >= 2 && !hasMergedTimeAnchor) {
        processLogicalRow(state, [ownNonEmpty[0]]);
        continue;
      }

      processLogicalRow(state, row);
    }
  }

  return finalizeResult(state, "xlsx");
}

// ---------------------------------------------------------------------------
// PDF parser (browser-safe dynamic import of pdfjs-dist)
// ---------------------------------------------------------------------------

interface PdfTextItemLike {
  str: string;
  transform: number[];
  width?: number;
  height?: number;
}

interface PdfLineItem {
  x: number;
  y: number;
  text: string;
}

/**
 * 解析 PDF 流程表（僅動態載入 `pdfjs-dist`，避免 Next.js 15 SSR 觸發 `DOMMatrix is not defined`）。
 */
export async function parseSchedulePdf(
  data: ArrayBuffer | Uint8Array,
  options?: ScheduleImportOptions
): Promise<ScheduleImportResult> {
  const pdfjs = await import("pdfjs-dist");
  try {
    if (pdfjs.GlobalWorkerOptions && !pdfjs.GlobalWorkerOptions.workerSrc) {
      pdfjs.GlobalWorkerOptions.workerSrc = new URL(
        "pdfjs-dist/build/pdf.worker.min.mjs",
        import.meta.url
      ).toString();
    }
  } catch {
    // Graceful fallback if bundler/environment cannot resolve worker URL
  }

  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const loadingTask = pdfjs.getDocument({ data: bytes });
  const pdf = await loadingTask.promise;

  const state: RowBuilderState = {
    days: [],
    currentDay: null,
    currentRoles: [],
    notesLines: [],
    warnings: [],
    daySeq: 0,
    slotSeq: 0,
    subSeq: 0,
    options,
    sectionPhase: null,
  };

  let columnBoundaries: Array<{ role: ColumnRole; xStart: number }> = [];
  let skipDivisionSection = false;

  const assignColumn = (x: number): ColumnRole => {
    if (columnBoundaries.length === 0) return "title";
    let chosen = columnBoundaries[0].role;
    for (const col of columnBoundaries) {
      if (x >= col.xStart - 16) {
        chosen = col.role;
      } else {
        break;
      }
    }
    return chosen;
  };

  for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
    const page = await pdf.getPage(pageNum);
    const content = await page.getTextContent();

    const lineBuckets: Array<{ y: number; items: PdfLineItem[] }> = [];
    for (const rawItem of content.items) {
      if (!("str" in rawItem) || !("transform" in rawItem)) continue;
      const item = rawItem as PdfTextItemLike;
      const str = item.str.trim();
      if (!str) continue;
      const x = item.transform[4] ?? 0;
      const y = item.transform[5] ?? 0;

      const bucket = lineBuckets.find((b) => Math.abs(b.y - y) <= 4);
      if (bucket) {
        bucket.items.push({ x, y, text: str });
      } else {
        lineBuckets.push({ y, items: [{ x, y, text: str }] });
      }
    }

    lineBuckets.sort((a, b) => b.y - a.y);

    for (const bucket of lineBuckets) {
      bucket.items.sort((a, b) => a.x - b.x);
      const joinedLine = bucket.items.map((i) => i.text).join(" ").trim();
      if (!joinedLine) continue;

      const banner = detectDayBanner(joinedLine, options, state.sectionPhase);
      if (banner && bucket.items.length <= 4) {
        skipDivisionSection = false;
        state.sectionPhase = banner.phase === "training" ? "training" : null;
        ensureDay(state, banner);
        continue;
      }

      if (isDivisionOfLaborHeader(bucket.items.map((i) => i.text))) {
        skipDivisionSection = true;
        state.warnings.push({
          message: "已略過 PDF 中的分工表區段，未納入流程時段。",
        });
        continue;
      }

      if (skipDivisionSection) continue;

      // Check column header line
      const detectedRoles = detectColumnRoles(bucket.items.map((i) => i.text));
      if (detectedRoles && bucket.items.length >= 2) {
        columnBoundaries = bucket.items
          .map((item, idx) => ({ role: detectedRoles[idx], xStart: item.x }))
          .sort((a, b) => a.xStart - b.xStart);
        state.currentRoles = columnBoundaries.map((c) => c.role);
        continue;
      }

      if (columnBoundaries.length === 0) {
        // Non-table text before table headers
        state.notesLines.push(joinedLine);
        continue;
      }

      // Group items by detected column X boundary
      const bucketByRole = new Map<ColumnRole, string[]>();
      for (const item of bucket.items) {
        const role = assignColumn(item.x);
        const list = bucketByRole.get(role) ?? [];
        list.push(item.text);
        bucketByRole.set(role, list);
      }

      const rowCells: LogicalRowCell[] = state.currentRoles.map((role) => ({
        text: (bucketByRole.get(role) ?? []).join(" ").trim(),
        inheritedText: "",
        color: "none",
        fillHex: null,
        isVMergeContinue: false,
        isHMergeSpan: false,
        gridSpan: 1,
      }));

      // If this line has no time and no title, treat as wrapped continuation of previous slot remarks
      const timeVal = (bucketByRole.get("time") ?? []).join("").trim();
      const titleVal = (bucketByRole.get("title") ?? []).join("").trim();
      const lastSlot = state.currentDay?.slots[state.currentDay.slots.length - 1];
      if (!timeVal && !titleVal && lastSlot) {
        const extraRemarks = (bucketByRole.get("remarks") ?? []).join(" ").trim();
        const extraLoc = (bucketByRole.get("location") ?? []).join(" ").trim();
        const extraAssignee = (bucketByRole.get("assignee") ?? []).join(" ").trim();
        if (extraRemarks) {
          lastSlot.remarks = lastSlot.remarks ? `${lastSlot.remarks}\n${extraRemarks}` : extraRemarks;
          lastSlot.rotation = buildRotationMeta(lastSlot.title, lastSlot.remarks) ?? lastSlot.rotation;
        }
        if (extraLoc) {
          lastSlot.location = lastSlot.location ? `${lastSlot.location} ${extraLoc}` : extraLoc;
        }
        if (extraAssignee) {
          lastSlot.assignee = lastSlot.assignee ? `${lastSlot.assignee}、${extraAssignee}` : extraAssignee;
        }
        continue;
      }

      processLogicalRow(state, rowCells, { allowHeaderSwitch: false });
    }
  }

  return finalizeResult(state, "pdf");
}

/**
 * 依副檔名自動分派解析 `.docx`、`.xlsx`/`.xls`、`.pdf` 流程表。
 */
export async function parseScheduleFile(
  file: File,
  options?: ScheduleImportOptions
): Promise<ScheduleImportResult> {
  const lowerName = file.name.toLowerCase();
  const buffer = await file.arrayBuffer();

  if (lowerName.endsWith(".docx")) {
    return parseScheduleDocx(buffer, options);
  }
  if (lowerName.endsWith(".xlsx") || lowerName.endsWith(".xls")) {
    return parseScheduleXlsx(buffer, options);
  }
  if (lowerName.endsWith(".pdf")) {
    return parseSchedulePdf(buffer, options);
  }

  throw new Error("不支援的檔案格式，請上傳 .docx、.xlsx 或 .pdf 檔案。");
}
