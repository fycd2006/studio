import { hexToRgb, recolorCyanPixel } from "@/lib/mascot/draw-logic";
import type { EmberExpression } from "@/lib/mascot/ember-dialogue";

export const EMBER_ASSET_BASE = "/mascots/ember";

export const EMBER_PARTS = [
  "machine_base",
  "machine_frame",
  "lever_hub",
  "lever_rod",
  "lever_ball",
  "ember_idle",
  "ember_cheer",
  "ember_pull",
  "ember_tremble",
  "scarf_tail",
  "ember_sleep",
] as const;

export type EmberPartKey = (typeof EMBER_PARTS)[number];

export interface Pt {
  x: number;
  y: number;
}

export interface EmberPoseMeta {
  readonly w: number;
  readonly h: number;
  readonly headCenter: Pt;
  readonly faceCenter: Pt;
  readonly scarfKnot: Pt;
  readonly gripHand?: Pt;
}

export const EMBER_RIG_META = {
  machine_base: {
    w: 320,
    h: 429,
    screenBox: { x: 0.3219, y: 0.338, w: 0.4406, h: 0.2098 },
    screenQuad: [
      [0.3219, 0.3543],
      [0.7594, 0.338],
      [0.7594, 0.5245],
      [0.3219, 0.5455],
    ] as const,
    screenSlices: [
      [0.3254, 0.3527, 0.7245, 0.3369],
      [0.3288, 0.3607, 0.7283, 0.3447],
      [0.332, 0.3687, 0.7318, 0.3524],
      [0.3349, 0.3768, 0.735, 0.3602],
      [0.3376, 0.3848, 0.738, 0.368],
      [0.3401, 0.3928, 0.7407, 0.3758],
      [0.3424, 0.4009, 0.7431, 0.3836],
      [0.3444, 0.4089, 0.7453, 0.3914],
      [0.3462, 0.417, 0.7472, 0.3992],
      [0.3478, 0.4251, 0.7489, 0.407],
      [0.3491, 0.4332, 0.7503, 0.4148],
      [0.3502, 0.4413, 0.7514, 0.4226],
      [0.3511, 0.4494, 0.7523, 0.4305],
      [0.3518, 0.4575, 0.7529, 0.4383],
      [0.3523, 0.4656, 0.7533, 0.4462],
      [0.3525, 0.4737, 0.7534, 0.4541],
      [0.3525, 0.4818, 0.7532, 0.462],
      [0.3522, 0.49, 0.7528, 0.4699],
      [0.3517, 0.4982, 0.7521, 0.4778],
      [0.3511, 0.5063, 0.7511, 0.4858],
      [0.3501, 0.5145, 0.7499, 0.4937],
      [0.349, 0.5227, 0.7485, 0.5017],
      [0.3476, 0.5309, 0.7467, 0.5097],
      [0.346, 0.5392, 0.7448, 0.5177],
      [0.3442, 0.5474, 0.7425, 0.5257],
    ] as const,
    windowBounds: {
      x: 0.2844,
      y: 0.31,
      w: 0.5094,
      h: 0.2634,
      exactX: 0.3156,
      exactY: 0.3333,
      exactW: 0.4469,
      exactH: 0.2168,
    },
    leverSocket: { x: 0.878, y: 0.548 },
  },
  machine_frame: {
    w: 320,
    h: 429,
    windowBounds: {
      x: 0.2844,
      y: 0.31,
      w: 0.5094,
      h: 0.2634,
      exactX: 0.3156,
      exactY: 0.3333,
      exactW: 0.4469,
      exactH: 0.2168,
    },
    leverSocket: { x: 0.878, y: 0.548 },
  },
  lever_hub: {
    w: 79,
    h: 253,
    pivot: { x: 0.4948, y: 0.8864 },
    ball: { x: 0.4962, y: 0.1525, rw: 0.3797, rh: 0.1166 },
    cutY: 0.2846,
  },
  lever_rod: {
    w: 79,
    h: 253,
    pivot: { x: 0.4948, y: 0.8864 },
    ball: { x: 0.4962, y: 0.1525, rw: 0.3797, rh: 0.1166 },
    cutY: 0.2846,
  },
  lever_ball: {
    w: 79,
    h: 253,
    pivot: { x: 0.4948, y: 0.8864 },
    ball: { x: 0.4962, y: 0.1525, rw: 0.3797, rh: 0.1166 },
    cutY: 0.2846,
  },
  ember_idle: {
    w: 247,
    h: 340,
    headCenter: { x: 0.5039, y: 0.3939 },
    faceCenter: { x: 0.5039, y: 0.4339 },
    scarfKnot: { x: 0.7574, y: 0.589 },
  } satisfies EmberPoseMeta,
  ember_cheer: {
    w: 255,
    h: 340,
    headCenter: { x: 0.4944, y: 0.3704 },
    faceCenter: { x: 0.4944, y: 0.4104 },
    scarfKnot: { x: 0.7122, y: 0.5765 },
  } satisfies EmberPoseMeta,
  ember_pull: {
    w: 278,
    h: 340,
    headCenter: { x: 0.504, y: 0.3733 },
    faceCenter: { x: 0.489, y: 0.4133 },
    scarfKnot: { x: 0.705, y: 0.5779 },
    gripHand: { x: 0.0853, y: 0.6176 },
  } satisfies EmberPoseMeta,
  ember_tremble: {
    w: 209,
    h: 340,
    headCenter: { x: 0.4957, y: 0.4115 },
    faceCenter: { x: 0.4957, y: 0.4515 },
    scarfKnot: { x: 0.897, y: 0.6059 },
  } satisfies EmberPoseMeta,
  scarf_tail: {
    w: 83,
    h: 192,
    knot: { x: 0.47, y: 0.12 },
    tailStartY: 0.24,
  },
  ember_sleep: { w: 359, h: 274, groundY: 0.94, breathePivotY: 0.88 },
} as const;

export const TINTABLE_EMBER_PARTS = new Set<EmberPartKey>([
  "ember_idle",
  "ember_cheer",
  "ember_pull",
  "ember_tremble",
  "scarf_tail",
  "ember_sleep",
]);

const PI = Math.PI;
const TAU = PI * 2;
const INK = "#3D2B1F";
const mod = (x: number, n: number) => ((x % n) + n) % n;

let cachedImagesPromise: Promise<Record<EmberPartKey, HTMLImageElement>> | null = null;
const tintedCache = new Map<string, HTMLCanvasElement>();

export function loadEmberImages(): Promise<Record<EmberPartKey, HTMLImageElement>> {
  if (cachedImagesPromise) return cachedImagesPromise;
  cachedImagesPromise = Promise.all(
    EMBER_PARTS.map(
      (key) =>
        new Promise<[EmberPartKey, HTMLImageElement]>((resolve, reject) => {
          const img = new Image();
          img.decoding = "async";
          img.onload = () => resolve([key, img]);
          img.onerror = () => reject(new Error(`Failed to load mascot asset: ${key}`));
          img.src = `${EMBER_ASSET_BASE}/${key}.webp`;
        }),
    ),
  )
    .then((entries) => {
      const out = {} as Record<EmberPartKey, HTMLImageElement>;
      for (const [key, img] of entries) out[key] = img;
      return out;
    })
    .catch((err) => {
      cachedImagesPromise = null;
      throw err;
    });
  return cachedImagesPromise;
}

export function getTintedEmberSprite(
  images: Record<EmberPartKey, HTMLImageElement>,
  key: EmberPartKey,
  hexColor: string,
): CanvasImageSource {
  const image = images[key];
  if (!TINTABLE_EMBER_PARTS.has(key)) return image;

  const normalizedHex = (hexColor || "#F97316").toUpperCase();
  const cacheKey = `${key}|${normalizedHex}`;
  const cached = tintedCache.get(cacheKey);
  if (cached) return cached;

  const meta = EMBER_RIG_META[key];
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
  if (tintedCache.size > 48) {
    const firstKey = tintedCache.keys().next().value;
    if (firstKey) tintedCache.delete(firstKey);
  }
  tintedCache.set(cacheKey, off);
  return off;
}

/**
 * Shared procedural Ember face (8 expressions matched to seamless V2 poses).
 */
export function drawEmberFace(
  ctx: CanvasRenderingContext2D,
  expr: EmberExpression,
  simTime: number,
  lookX = 0,
  dark = false,
) {
  const blinkPhase = mod(simTime + 0.37, 3.87);
  const open = 1 - 0.97 * Math.exp(-((blinkPhase - 0.12) ** 2) / 0.0013);
  ctx.save();
  const blushAlpha = expr === "cozy" ? 0.55 : expr === "tickle" ? 0.52 : 0.4;
  ctx.fillStyle = `rgba(244, 130, 108, ${blushAlpha})`;
  ctx.beginPath();
  ctx.ellipse(-42, 7, 11.5, 6.2, 0, 0, TAU);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(42, 7, 11.5, 6.2, 0, 0, TAU);
  ctx.fill();

  if (expr === "cozy") {
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4.2;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-42, -3);
    ctx.quadraticCurveTo(-30, -14, -18, -3);
    ctx.moveTo(18, -3);
    ctx.quadraticCurveTo(30, -14, 42, -3);
    ctx.stroke();
    ctx.lineWidth = 3.1;
    ctx.beginPath();
    ctx.moveTo(-10, 7);
    ctx.quadraticCurveTo(-5, 14, 0, 8);
    ctx.quadraticCurveTo(5, 14, 10, 7);
    ctx.stroke();
  } else if (expr === "tickle") {
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4.2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(-39, -11);
    ctx.lineTo(-22, -3);
    ctx.lineTo(-39, 5);
    ctx.moveTo(39, -11);
    ctx.lineTo(22, -3);
    ctx.lineTo(39, 5);
    ctx.stroke();
    ctx.lineWidth = 3.1;
    ctx.beginPath();
    ctx.moveTo(-10, 7);
    ctx.quadraticCurveTo(-5, 14, 0, 8);
    ctx.quadraticCurveTo(5, 14, 10, 7);
    ctx.stroke();
  } else if (expr === "happy") {
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4.6;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(-42, -2);
    ctx.quadraticCurveTo(-30, -19, -18, -2);
    ctx.moveTo(18, -2);
    ctx.quadraticCurveTo(30, -19, 42, -2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-12, 5);
    ctx.quadraticCurveTo(0, 12, 12, 5);
    ctx.bezierCurveTo(10, 24, -10, 24, -12, 5);
    ctx.fillStyle = INK;
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(0, 15, 7, 3.3, 0, 0, TAU);
    ctx.fillStyle = "#f58c78";
    ctx.fill();
  } else if (expr === "squint") {
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4.5;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(-40, -10);
    ctx.lineTo(-22, -3);
    ctx.lineTo(-40, 4);
    ctx.moveTo(40, -10);
    ctx.lineTo(22, -3);
    ctx.lineTo(40, 4);
    ctx.stroke();
    ctx.lineWidth = 3.0;
    ctx.beginPath();
    ctx.moveTo(-8, 10);
    ctx.quadraticCurveTo(-3, 5, 0, 9);
    ctx.quadraticCurveTo(4, 5, 8, 10);
    ctx.stroke();
    ctx.fillStyle = "#7DD3FC";
    ctx.strokeStyle = "#4d91ad";
    ctx.lineWidth = 1.9;
    ctx.beginPath();
    ctx.moveTo(52, -34);
    ctx.bezierCurveTo(59, -24, 59, -16, 52, -16);
    ctx.bezierCurveTo(45, -16, 45, -24, 52, -34);
    ctx.fill();
    ctx.stroke();
  } else if (expr === "sleepy") {
    ctx.fillStyle = INK;
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4.0;
    ctx.lineCap = "round";
    for (const ex of [-30, 30]) {
      ctx.beginPath();
      ctx.arc(ex + lookX * 0.4, -4, 5.8, 0, PI);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(ex - 9 + lookX * 0.4, -5);
      ctx.lineTo(ex + 9 + lookX * 0.4, -5);
      ctx.stroke();
    }
    ctx.lineWidth = 2.9;
    ctx.beginPath();
    ctx.ellipse(0, 10.5, 4.6, 3.6, 0, 0, TAU);
    ctx.stroke();
  } else {
    const ex = expr === "curious" ? lookX + 2 : lookX;
    const eh = expr === "panic" ? 10.2 : Math.max(0.6, 9.2 * open);
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.ellipse(-30 + ex, -3, 6.2, eh, 0, 0, TAU);
    ctx.ellipse(30 + ex, -3, 6.2, eh, 0, 0, TAU);
    ctx.fill();
    if (expr === "panic" || open > 0.35) {
      ctx.fillStyle = "#fff5df";
      const hh = expr === "panic" ? 1 : open;
      ctx.beginPath();
      ctx.ellipse(-28.2 + ex, -3 - 3.3 * hh, 1.8, 2.2 * hh, 0, 0, TAU);
      ctx.ellipse(31.8 + ex, -3 - 3.3 * hh, 1.8, 2.2 * hh, 0, 0, TAU);
      ctx.fill();
    }
    if (expr === "panic") {
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.ellipse(0, 9, 6.0, 8.0, 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = "#f58e7c";
      ctx.beginPath();
      ctx.ellipse(0, 11, 3.5, 4.1, 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = "#7DD3FC";
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.3;
      ctx.beginPath();
      ctx.moveTo(52, -38);
      ctx.bezierCurveTo(60, -27, 60, -18, 52, -18);
      ctx.bezierCurveTo(44, -18, 44, -27, 52, -38);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = dark ? "#eed9be" : INK;
      ctx.lineWidth = 2.5;
      const tw = Math.sin(simTime * 42) * 1.5;
      ctx.beginPath();
      ctx.moveTo(-60 + tw, -11);
      ctx.quadraticCurveTo(-64 + tw, 0, -60 + tw, 11);
      ctx.moveTo(60 - tw, -11);
      ctx.quadraticCurveTo(64 - tw, 0, 60 - tw, 11);
      ctx.stroke();
    } else if (expr === "curious") {
      ctx.fillStyle = "#f58e7c";
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.ellipse(0, 10, 4.2, 5.0, 0, 0, TAU);
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3.1;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(-10, 7);
      ctx.quadraticCurveTo(-5, 14, 0, 8);
      ctx.quadraticCurveTo(5, 14, 10, 7);
      ctx.stroke();
    }
  }
  ctx.restore();
}
