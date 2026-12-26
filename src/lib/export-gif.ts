import { sanitizeFileName } from "@/lib/export-filename";
import { rotationStop } from "@/lib/rotation-itinerary";
import { stripHtml } from "@/lib/utils";
import type { RotationTableData } from "@/types/plan";

export interface RotationGifRow {
  teamName: string;
  stationLabel: string;
  detail: string;
  location: string;
  isRest: boolean;
}

export interface RotationGifFrame {
  roundLabel: string;
  roundIndex: number;
  totalRounds: number;
  rows: RotationGifRow[];
}

export interface RgbaSnapshot {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export interface RgbaFrame extends RgbaSnapshot {
  delayMs: number;
}

const BRAND_PAPER = "#F6F2EB";
const BRAND_CARD = "#FFFFFF";
const BRAND_CARD_REST = "#EFEAE0";
const BRAND_ORANGE = "#C03F0C";
const BRAND_ORANGE_SOFT = "#FFE5D6";
const BRAND_ORANGE_TEXT = "#8F2D06";
const BRAND_INK = "#251D18";
const BRAND_INK_SECONDARY = "#5C5149";
const BRAND_INK_MUTED = "#82776E";
const BRAND_BORDER = "rgba(37, 29, 24, 0.10)";
const BRAND_TRACK = "#E5DDD0";

const ROTATION_WIDTH = 960;
const ROTATION_HEIGHT = 540;
const ROTATION_DELAY_MS = 2200;
const BLUEPRINT_STEP_DELAY_MS = 750;
const BLUEPRINT_FINAL_DELAY_MS = 2000;

const CJK_FONT_STACK =
  '"Inter", "PingFang TC", "Microsoft JhengHei", "Noto Sans TC", system-ui, -apple-system, sans-serif';

/**
 * Pure helper: builds structured per-round frame descriptors for a rotation table.
 */
export function buildRotationGifFrames(table: RotationTableData): RotationGifFrame[] {
  const totalRounds = table.rounds?.length ?? 0;
  if (totalRounds === 0) return [];

  const teams = table.teamOrders ?? [];
  return Array.from({ length: totalRounds }, (_, roundIndex) => {
    const rows: RotationGifRow[] = teams.map((team) => {
      const stop = rotationStop(table, team, roundIndex);
      const isRest = !stop.station && stop.label === "休息";
      return {
        teamName: team.name,
        stationLabel: stop.label,
        detail: stop.detail,
        location: stop.station ? stripHtml(stop.station.location).trim() : "",
        isRest,
      };
    });

    return {
      roundLabel: `第 ${roundIndex + 1} 輪`,
      roundIndex,
      totalRounds,
      rows,
    };
  });
}

async function loadGifenc() {
  const mod = await import("gifenc");
  const defaultVal = mod.default;
  const cjs =
    typeof defaultVal !== "function" && defaultVal !== null
      ? defaultVal
      : undefined;
  const GIFEncoder = mod.GIFEncoder ?? cjs?.GIFEncoder;
  const quantize = mod.quantize ?? cjs?.quantize;
  const applyPalette = mod.applyPalette ?? cjs?.applyPalette;
  if (!GIFEncoder || !quantize || !applyPalette) {
    throw new Error("無法載入 gifenc 編碼模組");
  }
  return { GIFEncoder, quantize, applyPalette };
}

/**
 * Pure helper: encodes RGBA frames into an animated GIF89a Uint8Array using dynamic gifenc import.
 */
export async function encodeRgbaFramesToGif(frames: RgbaFrame[]): Promise<Uint8Array> {
  if (!frames.length) {
    throw new Error("沒有可編碼的影格");
  }

  const { GIFEncoder, quantize, applyPalette } = await loadGifenc();
  const gif = GIFEncoder();

  for (const frame of frames) {
    const { data, width, height, delayMs } = frame;
    if (width <= 0 || height <= 0) {
      throw new Error("影格尺寸無效");
    }
    if (data.length !== width * height * 4) {
      throw new Error("影格 RGBA 資料長度與尺寸不相符");
    }

    const palette = quantize(data, 256);
    const index = applyPalette(data, palette);
    gif.writeFrame(index, width, height, {
      palette,
      delay: Math.max(20, Math.round(delayMs)),
      repeat: 0,
    });
  }

  gif.finish();
  return gif.bytes();
}

async function saveGifBytes(bytes: Uint8Array, rawBaseName: string): Promise<void> {
  const fileSaverModule = await import("file-saver");
  const saveAs = fileSaverModule.saveAs ?? fileSaverModule.default;
  const cleanStem = sanitizeFileName(rawBaseName.replace(/\.gif$/i, ""));
  const fileName = `${cleanStem}.gif`;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: "image/gif" });
  saveAs(blob, fileName);
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (maxWidth <= 0) return "";
  if (ctx.measureText(text).width <= maxWidth) return text;
  const ellipsis = "…";
  let low = 0;
  let high = text.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    const candidate = text.slice(0, mid) + ellipsis;
    if (ctx.measureText(candidate).width <= maxWidth) {
      low = mid;
    } else {
      high = mid - 1;
    }
  }
  return low > 0 ? text.slice(0, low) + ellipsis : ellipsis;
}

function renderRotationRoundCanvas(
  ctx: CanvasRenderingContext2D,
  table: RotationTableData,
  frame: RotationGifFrame,
) {
  const w = ROTATION_WIDTH;
  const h = ROTATION_HEIGHT;
  const padX = 36;

  // Warm daylight paper background
  ctx.fillStyle = BRAND_PAPER;
  ctx.fillRect(0, 0, w, h);

  // Subtle campfire-orange top bar
  ctx.fillStyle = BRAND_ORANGE;
  ctx.fillRect(0, 0, w, 5);

  // Right round pill: 第 X / N 輪
  const pillText = `第 ${frame.roundIndex + 1} / ${frame.totalRounds} 輪`;
  ctx.font = `700 17px ${CJK_FONT_STACK}`;
  const pillTextW = ctx.measureText(pillText).width;
  const pillW = Math.ceil(pillTextW + 34);
  const pillH = 38;
  const pillX = w - padX - pillW;
  const pillY = 26;

  drawRoundedRect(ctx, pillX, pillY, pillW, pillH, pillH / 2);
  ctx.fillStyle = BRAND_ORANGE;
  ctx.fill();

  ctx.fillStyle = "#FFFFFF";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(pillText, pillX + pillW / 2, pillY + pillH / 2 + 1);

  // Left day badge + table title
  const dayText = (table.day || "Day 1").trim();
  ctx.font = `700 14px ${CJK_FONT_STACK}`;
  const dayW = Math.ceil(ctx.measureText(dayText).width + 24);
  const dayH = 30;
  const dayX = padX;
  const dayY = 30;

  drawRoundedRect(ctx, dayX, dayY, dayW, dayH, dayH / 2);
  ctx.fillStyle = BRAND_ORANGE_SOFT;
  ctx.fill();

  ctx.fillStyle = BRAND_ORANGE_TEXT;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(dayText, dayX + dayW / 2, dayY + dayH / 2 + 1);

  const titleX = dayX + dayW + 14;
  const titleMaxW = Math.max(120, pillX - titleX - 18);
  const rawTitle = (table.title || "輪站跑關表").trim();
  ctx.font = `700 26px ${CJK_FONT_STACK}`;
  ctx.fillStyle = BRAND_INK;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(truncateText(ctx, rawTitle, titleMaxW), titleX, dayY + dayH / 2 + 1);

  // Round progress bar
  const barX = padX;
  const barY = 82;
  const barW = w - padX * 2;
  const barH = 7;
  drawRoundedRect(ctx, barX, barY, barW, barH, barH / 2);
  ctx.fillStyle = BRAND_TRACK;
  ctx.fill();

  const progressRatio = (frame.roundIndex + 1) / Math.max(1, frame.totalRounds);
  const fillW = Math.max(barH, Math.round(barW * progressRatio));
  drawRoundedRect(ctx, barX, barY, fillW, barH, barH / 2);
  ctx.fillStyle = BRAND_ORANGE;
  ctx.fill();

  // Team rows area
  const gridTop = 106;
  const gridBottom = 496;
  const gridH = gridBottom - gridTop;
  const gridW = w - padX * 2;
  const rows = frame.rows;

  if (rows.length === 0) {
    drawRoundedRect(ctx, padX, gridTop + 40, gridW, 140, 18);
    ctx.fillStyle = BRAND_CARD;
    ctx.fill();
    ctx.strokeStyle = BRAND_BORDER;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.font = `600 18px ${CJK_FONT_STACK}`;
    ctx.fillStyle = BRAND_INK_MUTED;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("目前尚未設定小隊行程", w / 2, gridTop + 110);
  } else {
    const cols = rows.length <= 5 ? 1 : rows.length <= 12 ? 2 : 3;
    const perCol = Math.ceil(rows.length / cols);
    const colGap = cols === 1 ? 0 : cols === 2 ? 16 : 12;
    const rowGap = perCol <= 5 ? 12 : perCol <= 6 ? 10 : 8;
    const cardW = (gridW - colGap * (cols - 1)) / cols;
    const maxCardH = cols === 1 ? 66 : cols === 2 ? 58 : 50;
    const computedCardH = Math.floor((gridH - rowGap * (perCol - 1)) / perCol);
    const cardH = Math.max(36, Math.min(maxCardH, computedCardH));
    const totalContentH = perCol * cardH + (perCol - 1) * rowGap;
    const startY = gridTop + Math.max(0, Math.floor((gridH - totalContentH) / 2));

    rows.forEach((row, index) => {
      const col = Math.floor(index / perCol);
      const rowInCol = index % perCol;
      const x = padX + col * (cardW + colGap);
      const y = startY + rowInCol * (cardH + rowGap);

      // Card container
      drawRoundedRect(ctx, x, y, cardW, cardH, 13);
      ctx.fillStyle = row.isRest ? BRAND_CARD_REST : BRAND_CARD;
      ctx.fill();
      ctx.strokeStyle = BRAND_BORDER;
      ctx.lineWidth = 1;
      ctx.stroke();

      // Left vertical accent stripe
      drawRoundedRect(ctx, x + 8, y + 10, 4, cardH - 20, 2);
      ctx.fillStyle = row.isRest ? "#BDB2A5" : BRAND_ORANGE;
      ctx.fill();

      const compact = cols === 3 || cardH < 48;
      const teamFontSize = compact ? 14 : 16;
      const stationFontSize = compact ? 14 : 16;
      const detailFontSize = compact ? 12 : 13;

      const contentLeft = x + 22;
      const contentRight = x + cardW - 14;
      const midY = y + cardH / 2 + 1;

      // Team name
      ctx.font = `700 ${teamFontSize}px ${CJK_FONT_STACK}`;
      const teamMaxW = Math.min(cols === 1 ? 150 : cols === 2 ? 110 : 84, cardW * 0.34);
      const teamText = truncateText(ctx, row.teamName, teamMaxW);
      ctx.fillStyle = BRAND_INK;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(teamText, contentLeft, midY);

      const teamRenderedW = ctx.measureText(teamText).width;
      const arrowX = contentLeft + teamRenderedW + 10;

      // Arrow
      ctx.font = `700 ${teamFontSize}px ${CJK_FONT_STACK}`;
      ctx.fillStyle = row.isRest ? BRAND_INK_MUTED : BRAND_ORANGE;
      ctx.fillText("→", arrowX, midY);

      const stationX = arrowX + ctx.measureText("→").width + 10;

      // Right-aligned opponent / detail pill if present
      let detailReserve = 0;
      if (row.detail) {
        ctx.font = `600 ${detailFontSize}px ${CJK_FONT_STACK}`;
        const detailMaxW = Math.max(60, (contentRight - stationX) * 0.45);
        const detailText = truncateText(ctx, row.detail, detailMaxW);
        const detailTextW = ctx.measureText(detailText).width;
        const badgeW = Math.ceil(detailTextW + 18);
        const badgeH = compact ? 22 : 26;
        const badgeX = contentRight - badgeW;
        const badgeY = y + (cardH - badgeH) / 2;

        drawRoundedRect(ctx, badgeX, badgeY, badgeW, badgeH, badgeH / 2);
        ctx.fillStyle = row.isRest ? "#E3DBD0" : BRAND_ORANGE_SOFT;
        ctx.fill();

        ctx.fillStyle = row.isRest ? BRAND_INK_SECONDARY : BRAND_ORANGE_TEXT;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(detailText, badgeX + badgeW / 2, badgeY + badgeH / 2 + 1);
        detailReserve = badgeW + 10;
      }

      // Station label (+ optional location on single-column cards)
      const stationMaxW = Math.max(40, contentRight - detailReserve - stationX);
      const hasInlineLocation = cols === 1 && row.location && !row.isRest;
      const stationDisplay = hasInlineLocation
        ? `${row.stationLabel} · ${row.location}`
        : row.stationLabel;

      ctx.font = `${row.isRest ? 500 : 700} ${stationFontSize}px ${CJK_FONT_STACK}`;
      ctx.fillStyle = row.isRest ? BRAND_INK_MUTED : BRAND_INK;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      ctx.fillText(truncateText(ctx, stationDisplay, stationMaxW), stationX, midY);
    });
  }

  // Footer
  ctx.font = `500 13px ${CJK_FONT_STACK}`;
  ctx.fillStyle = BRAND_INK_MUTED;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText("北科崇德營隊工作台 · 輪站跑關動線", padX, h - 22);

  ctx.textAlign = "right";
  ctx.fillText(
    `共 ${table.stations?.length ?? 0} 關 · ${table.teamOrders?.length ?? 0} 小隊`,
    w - padX,
    h - 22,
  );
}

/**
 * Browser helper: renders each round of a rotation table to a 960x540 Canvas 2D frame,
 * encodes an animated GIF via gifenc, and downloads `<sanitizedTitle>.gif`.
 */
export async function exportRotationTableGif(table: RotationTableData): Promise<void> {
  if (typeof document === "undefined") {
    throw new Error("GIF 匯出僅支援在瀏覽器中執行");
  }

  const structuredFrames = buildRotationGifFrames(table);
  if (structuredFrames.length === 0) {
    throw new Error("目前沒有輪次可匯出");
  }

  const canvas = document.createElement("canvas");
  canvas.width = ROTATION_WIDTH;
  canvas.height = ROTATION_HEIGHT;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    throw new Error("瀏覽器無法建立 2D 畫布");
  }

  const rgbaFrames: RgbaFrame[] = [];
  for (const roundFrame of structuredFrames) {
    renderRotationRoundCanvas(ctx, table, roundFrame);
    const imageData = ctx.getImageData(0, 0, ROTATION_WIDTH, ROTATION_HEIGHT);
    rgbaFrames.push({
      data: imageData.data,
      width: ROTATION_WIDTH,
      height: ROTATION_HEIGHT,
      delayMs: ROTATION_DELAY_MS,
    });
  }

  const gifBytes = await encodeRgbaFramesToGif(rgbaFrames);
  const titleBase = (table.title || "").trim() || `${table.day || "輪站"}_跑關表`;
  await saveGifBytes(gifBytes, titleBase);
}

/**
 * Browser helper: captures progressive FabricCanvas snapshots and downloads a step-by-step GIF.
 */
export async function exportBlueprintStepsGif(
  canvasObjectsToSnapshots: () => Promise<RgbaSnapshot[]> | RgbaSnapshot[],
  filename = "手繪藍圖步驟",
): Promise<void> {
  if (typeof document === "undefined") {
    throw new Error("GIF 匯出僅支援在瀏覽器中執行");
  }

  const snapshots = await canvasObjectsToSnapshots();
  if (!snapshots.length) {
    throw new Error("目前藍圖沒有物件可匯出");
  }

  const rgbaFrames: RgbaFrame[] = snapshots.map((snapshot, index) => ({
    ...snapshot,
    delayMs:
      index === snapshots.length - 1
        ? BLUEPRINT_FINAL_DELAY_MS
        : BLUEPRINT_STEP_DELAY_MS,
  }));

  const gifBytes = await encodeRgbaFramesToGif(rgbaFrames);
  await saveGifBytes(gifBytes, filename);
}
