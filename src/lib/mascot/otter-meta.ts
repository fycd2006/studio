import { hexToRgb, recolorCyanPixel } from "@/lib/mascot/draw-logic";
import type { Pt } from "@/lib/mascot/ember-meta";
import type { EmberExpression } from "@/lib/mascot/ember-dialogue";

export const OTTER_ASSET_BASE = "/mascots/otter";

export const OTTER_PARTS = [
  "otter_hold_back",
  "otter_hold_front",
  "body_cheer",
  "body_idle",
  "otter_tail",
  "otter_sleep",
  "foot_left",
  "foot_right",
  "cylinder_back",
  "cylinder_front",
  "stick_plain",
  "stick_winner",
] as const;

export type OtterPartKey = (typeof OTTER_PARTS)[number];

export interface OtterPoseMeta {
  readonly w: number;
  readonly h: number;
  readonly headCenter: Pt;
  readonly torsoCenter: Pt;
  readonly torsoWidth: number;
  readonly faceCenter: Pt;
  readonly charmCenter: Pt;
  readonly footL: Pt;
  readonly footR: Pt;
  readonly tailRoot: Pt;
}

export const OTTER_RIG_META = {
  otter_hold_back: {
    w: 329,
    h: 340,
    headCenter: { x: 0.7166, y: 0.24 },
    faceCenter: { x: 0.6708, y: 0.3243 },
    charmCenter: { x: 0.6275, y: 0.5103 },
    tailRoot: { x: 0.9172, y: 0.78 },
    mouthCenterX: 0.2961,
    mouthY: 0.4247,
    mouthWidth: 0.4639,
    frontLipY: 0.4406,
    cylCenterX: 0.2961,
    cylCenterY: 0.646,
    cylWidth: 0.5013,
    cylHeight: 0.6873,
    cylBottomY: 0.9897,
  },
  otter_hold_front: {
    w: 329,
    h: 340,
    headCenter: { x: 0.7166, y: 0.24 },
    faceCenter: { x: 0.6708, y: 0.3243 },
    charmCenter: { x: 0.6275, y: 0.5103 },
    tailRoot: { x: 0.9172, y: 0.78 },
    mouthCenterX: 0.2961,
    mouthY: 0.4247,
    mouthWidth: 0.4639,
    frontLipY: 0.4406,
    cylCenterX: 0.2961,
    cylCenterY: 0.646,
    cylWidth: 0.5013,
    cylHeight: 0.6873,
    cylBottomY: 0.9897,
  },
  body_cheer: {
    w: 293,
    h: 340,
    headCenter: { x: 0.4966, y: 0.26 },
    torsoCenter: { x: 0.4966, y: 0.5 },
    torsoWidth: 0.5904,
    faceCenter: { x: 0.4957, y: 0.3265 },
    charmCenter: { x: 0.4974, y: 0.5771 },
    footL: { x: 0.3431, y: 0.96 },
    footR: { x: 0.6501, y: 0.96 },
    tailRoot: { x: 0.7328, y: 0.8 },
  } satisfies OtterPoseMeta,
  body_idle: {
    w: 209,
    h: 340,
    headCenter: { x: 0.4976, y: 0.26 },
    torsoCenter: { x: 0.4988, y: 0.5 },
    torsoWidth: 0.8253,
    faceCenter: { x: 0.4971, y: 0.3265 },
    charmCenter: { x: 0.498, y: 0.5773 },
    footL: { x: 0.2842, y: 0.96 },
    footR: { x: 0.7133, y: 0.96 },
    tailRoot: { x: 0.8289, y: 0.8 },
  } satisfies OtterPoseMeta,
  otter_tail: {
    w: 200,
    h: 150,
    root: { x: 0.1608, y: 0.307 },
  },
  otter_sleep: {
    w: 380,
    h: 353,
    groundY: 0.9,
  },
  foot_left: {
    w: 73,
    h: 87,
    ankle: { x: 0.4311, y: 0.1955 },
  },
  foot_right: {
    w: 73,
    h: 87,
    ankle: { x: 0.5531, y: 0.1953 },
  },
  cylinder_back: {
    w: 273,
    h: 360,
    mouthCenterX: 0.4989,
    mouthY: 0.1405,
    mouthWidth: 0.8401,
    frontLipY: 0.212,
    gripL: { x: 0.0626, y: 0.5576 },
    gripR: { x: 0.9352, y: 0.5576 },
    groundY: 0.96,
  },
  cylinder_front: {
    w: 273,
    h: 360,
    mouthCenterX: 0.4989,
    mouthY: 0.1405,
    mouthWidth: 0.8401,
    frontLipY: 0.212,
    gripL: { x: 0.0626, y: 0.5576 },
    gripR: { x: 0.9352, y: 0.5576 },
    groundY: 0.96,
  },
  stick_plain: { w: 30, h: 280 },
  stick_winner: { w: 32, h: 280 },
} as const;

/**
 * Strict 3-way color separation:
 * - Personal accessories (shell charm & sleeping mug): tinted to logged-in user's camp group.
 * - Wooden cylinder & plain sticks: NEVER tinted (natural wood + warm brown leather hoop).
 * - Winning stick painted end: tinted strictly to the drawn item's group color on launch.
 */
export const TINTABLE_OTTER_PARTS = new Set<OtterPartKey>([
  "otter_hold_front",
  "body_cheer",
  "body_idle",
  "otter_sleep",
  "stick_winner",
]);

const PI = Math.PI;
const TAU = PI * 2;
const INK = "#3D2B1F";

const mod = (x: number, n: number) => ((x % n) + n) % n;

let cachedOtterPromise: Promise<Record<OtterPartKey, HTMLImageElement>> | null = null;
const tintedOtterCache = new Map<string, HTMLCanvasElement>();

export function loadOtterImages(): Promise<Record<OtterPartKey, HTMLImageElement>> {
  if (cachedOtterPromise) return cachedOtterPromise;
  cachedOtterPromise = Promise.all(
    OTTER_PARTS.map(
      (key) =>
        new Promise<[OtterPartKey, HTMLImageElement]>((resolve, reject) => {
          const img = new Image();
          img.decoding = "async";
          img.onload = () => resolve([key, img]);
          img.onerror = () => reject(new Error(`Failed to load otter asset: ${key}`));
          img.src = `${OTTER_ASSET_BASE}/${key}.webp`;
        }),
    ),
  )
    .then((entries) => {
      const out = {} as Record<OtterPartKey, HTMLImageElement>;
      for (const [key, img] of entries) out[key] = img;
      return out;
    })
    .catch((err) => {
      cachedOtterPromise = null;
      throw err;
    });
  return cachedOtterPromise;
}

export function getTintedOtterSprite(
  images: Record<OtterPartKey, HTMLImageElement>,
  key: OtterPartKey,
  hexColor: string,
): CanvasImageSource {
  const image = images[key];
  if (!TINTABLE_OTTER_PARTS.has(key)) return image;

  const normalizedHex = (hexColor || "#F97316").toUpperCase();
  const cacheKey = `${key}|${normalizedHex}`;
  const cached = tintedOtterCache.get(cacheKey);
  if (cached) return cached;

  const meta = OTTER_RIG_META[key];
  const off = document.createElement("canvas");
  off.width = meta.w;
  off.height = meta.h;
  const c = off.getContext("2d", { willReadFrequently: true });
  if (!c) return image;

  c.drawImage(image, 0, 0, meta.w, meta.h);
  const data = c.getImageData(0, 0, meta.w, meta.h);
  const targetRgb = hexToRgb(normalizedHex);
  const px = data.data;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] < 20) continue;
    const [nr, ng, nb] = recolorCyanPixel(px[i], px[i + 1], px[i + 2], targetRgb);
    px[i] = nr;
    px[i + 1] = ng;
    px[i + 2] = nb;
  }
  c.putImageData(data, 0, 0);
  if (tintedOtterCache.size > 48) {
    const firstKey = tintedOtterCache.keys().next().value;
    if (firstKey) tintedOtterCache.delete(firstKey);
  }
  tintedOtterCache.set(cacheKey, off);
  return off;
}

/**
 * Shared procedural Otter face (oval cocoa nose, ω mouth, 3 whiskers per cheek,
 * 8 expressions including cozy petting & playful tickle without sweat drop).
 */
export function drawOtterFace(
  ctx: CanvasRenderingContext2D,
  expr: EmberExpression,
  simTime: number,
  lookX = 0,
  dark = false,
) {
  const blinkPhase = mod(simTime + 0.37, 3.87);
  const open = 1 - 0.97 * Math.exp(-((blinkPhase - 0.12) ** 2) / 0.0013);
  ctx.save();
  const blushAlpha = expr === "cozy" ? 0.56 : expr === "tickle" ? 0.54 : 0.42;
  ctx.fillStyle = `rgba(244, 140, 124, ${blushAlpha})`;
  ctx.beginPath();
  ctx.ellipse(-40, 6, 11.4, 6.4, 0, 0, TAU);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(40, 6, 11.4, 6.4, 0, 0, TAU);
  ctx.fill();

  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.1;
  ctx.lineCap = "round";
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(s * 32, 0);
    ctx.lineTo(s * 56, -6);
    ctx.moveTo(s * 34, 6);
    ctx.lineTo(s * 58, 6);
    ctx.moveTo(s * 32, 12);
    ctx.lineTo(s * 54, 17);
    ctx.stroke();
  }

  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.ellipse(0, 0, 7.6, 5.4, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = "#8B6955";
  ctx.beginPath();
  ctx.ellipse(-2.1, -1.6, 2.2, 1.3, -0.3, 0, TAU);
  ctx.fill();

  if (expr === "cozy") {
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3.9;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-36, -11);
    ctx.quadraticCurveTo(-25, -21, -14, -11);
    ctx.moveTo(14, -11);
    ctx.quadraticCurveTo(25, -21, 36, -11);
    ctx.stroke();
    ctx.lineWidth = 2.9;
    ctx.beginPath();
    ctx.moveTo(0, 5);
    ctx.lineTo(0, 9);
    ctx.moveTo(-11, 11);
    ctx.quadraticCurveTo(-5, 17, 0, 9);
    ctx.quadraticCurveTo(5, 17, 11, 11);
    ctx.stroke();
  } else if (expr === "tickle") {
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3.8;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(-33, -19);
    ctx.lineTo(-18, -13);
    ctx.lineTo(-33, -7);
    ctx.moveTo(33, -19);
    ctx.lineTo(18, -13);
    ctx.lineTo(33, -7);
    ctx.stroke();
    ctx.lineWidth = 2.9;
    ctx.beginPath();
    ctx.moveTo(0, 5);
    ctx.lineTo(0, 9);
    ctx.moveTo(-11, 11);
    ctx.quadraticCurveTo(-5, 17, 0, 9);
    ctx.quadraticCurveTo(5, 17, 11, 11);
    ctx.stroke();
  } else if (expr === "happy") {
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4.2;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-36, -12);
    ctx.quadraticCurveTo(-25, -26, -14, -12);
    ctx.moveTo(14, -12);
    ctx.quadraticCurveTo(25, -26, 36, -12);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-12, 9);
    ctx.quadraticCurveTo(0, 15, 12, 9);
    ctx.bezierCurveTo(10, 28, -10, 28, -12, 9);
    ctx.fillStyle = INK;
    ctx.fill();
    ctx.fillStyle = "#F58C78";
    ctx.beginPath();
    ctx.ellipse(0, 19, 6.8, 3.3, 0, 0, TAU);
    ctx.fill();
  } else if (expr === "squint") {
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4.2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(-35, -21);
    ctx.lineTo(-17, -13);
    ctx.lineTo(-35, -5);
    ctx.moveTo(35, -21);
    ctx.lineTo(17, -13);
    ctx.lineTo(35, -5);
    ctx.stroke();
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-9, 13);
    ctx.quadraticCurveTo(-4, 8, 0, 12);
    ctx.quadraticCurveTo(4, 8, 9, 13);
    ctx.stroke();
    ctx.fillStyle = "#7DD3FC";
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.1;
    ctx.beginPath();
    ctx.moveTo(50, -44);
    ctx.bezierCurveTo(58, -33, 58, -24, 50, -24);
    ctx.bezierCurveTo(42, -24, 42, -33, 50, -44);
    ctx.fill();
    ctx.stroke();
  } else if (expr === "sleepy") {
    ctx.fillStyle = INK;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3.8;
    ctx.lineCap = "round";
    for (const ex of [-25, 25]) {
      ctx.beginPath();
      ctx.arc(ex + lookX * 0.3, -13, 5.4, 0, PI);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(ex - 8 + lookX * 0.3, -14);
      ctx.lineTo(ex + 8 + lookX * 0.3, -14);
      ctx.stroke();
    }
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.ellipse(0, 14, 4.6, 3.6, 0, 0, TAU);
    ctx.stroke();
  } else {
    const ex = expr === "curious" ? lookX + 2 : lookX;
    const eh = expr === "panic" ? 9.4 : Math.max(0.6, 8.6 * open);
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.ellipse(-25 + ex, -13, 5.8, eh, 0, 0, TAU);
    ctx.ellipse(25 + ex, -13, 5.8, eh, 0, 0, TAU);
    ctx.fill();
    if (expr === "panic" || open > 0.35) {
      ctx.fillStyle = "#FFF7E8";
      const hh = expr === "panic" ? 1 : open;
      ctx.beginPath();
      ctx.ellipse(-23.4 + ex, -13 - 3 * hh, 1.7, 2.1 * hh, 0, 0, TAU);
      ctx.ellipse(26.6 + ex, -13 - 3 * hh, 1.7, 2.1 * hh, 0, 0, TAU);
      ctx.fill();
    }
    if (expr === "panic") {
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.ellipse(0, 14, 5.8, 7.6, 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = "#F58E7C";
      ctx.beginPath();
      ctx.ellipse(0, 16, 3.4, 3.9, 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = "#7DD3FC";
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(50, -44);
      ctx.bezierCurveTo(58, -33, 58, -24, 50, -24);
      ctx.bezierCurveTo(42, -24, 42, -33, 50, -44);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = dark ? "#eed9be" : INK;
      ctx.lineWidth = 2.5;
      const tw = Math.sin(simTime * 42) * 1.5;
      ctx.beginPath();
      ctx.moveTo(-60 + tw, -14);
      ctx.quadraticCurveTo(-64 + tw, -2, -60 + tw, 10);
      ctx.moveTo(60 - tw, -14);
      ctx.quadraticCurveTo(64 - tw, -2, 60 - tw, 10);
      ctx.stroke();
    } else if (expr === "curious") {
      ctx.fillStyle = "#F58E7C";
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.ellipse(0, 14, 4.1, 4.8, 0, 0, TAU);
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(0, 5);
      ctx.lineTo(0, 9);
      ctx.moveTo(-11, 11);
      ctx.quadraticCurveTo(-5, 17, 0, 9);
      ctx.quadraticCurveTo(5, 17, 11, 11);
      ctx.stroke();
    }
  }
  ctx.restore();
}
