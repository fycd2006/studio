import { hexToRgb, recolorCyanPixel, type RecolorCyanOptions } from "@/lib/mascot/draw-logic";
import type { Pt } from "@/lib/mascot/ember-meta";
import type { EmberExpression } from "@/lib/mascot/ember-dialogue";

export const SHIMA_ASSET_BASE = "/mascots/shima-enaga";

export const SHIMA_PARTS = [
  "bird_idle",
  "bird_flap",
  "bird_flap_mid",
  "bird_flap_down",
  "bird_cheer",
  "bird_tremble",
  "bird_tail",
  "bird_sleep",
  "branch",
  "chime_bell",
  "tag_plain",
  "tag_winner",
] as const;

export type ShimaPartKey = (typeof SHIMA_PARTS)[number];

export const SHIMA_FLAP_CYCLE = [
  "bird_flap",
  "bird_flap_mid",
  "bird_flap_down",
  "bird_flap_mid",
] as const;

export type ShimaFlapPoseKey = (typeof SHIMA_FLAP_CYCLE)[number];
export type ShimaBodyPoseKey = "bird_idle" | ShimaFlapPoseKey | "bird_cheer" | "bird_tremble";

export function pickShimaFlapPose(phase: number): ShimaFlapPoseKey {
  const idx = ((Math.floor(phase) % 4) + 4) % 4;
  return SHIMA_FLAP_CYCLE[idx];
}

export interface ShimaPoseMeta {
  readonly w: number;
  readonly h: number;
  readonly headCenter: Pt;
  readonly faceCenter: Pt;
  readonly tailRoot: Pt;
  readonly footBottom: number;
  readonly coreTorsoH?: number;
}

export const SHIMA_RIG_META = {
  bird_idle: {
    w: 192,
    h: 240,
    headCenter: { x: 0.4181, y: 0.3508 },
    faceCenter: { x: 0.4181, y: 0.3908 },
    tailRoot: { x: 0.72, y: 0.68 },
    footBottom: 0.9875,
  } satisfies ShimaPoseMeta,
  bird_flap: {
    w: 264,
    h: 241,
    headCenter: { x: 0.4364, y: 0.3658 },
    faceCenter: { x: 0.4364, y: 0.4058 },
    tailRoot: { x: 0.6956, y: 0.7042 },
    footBottom: 0.9876,
    coreTorsoH: 232,
  } satisfies ShimaPoseMeta,
  bird_flap_mid: {
    w: 286,
    h: 236,
    headCenter: { x: 0.4413, y: 0.3702 },
    faceCenter: { x: 0.4413, y: 0.4102 },
    tailRoot: { x: 0.6806, y: 0.7149 },
    footBottom: 0.9873,
    coreTorsoH: 232,
  } satisfies ShimaPoseMeta,
  bird_flap_down: {
    w: 251,
    h: 240,
    headCenter: { x: 0.447, y: 0.3675 },
    faceCenter: { x: 0.447, y: 0.4075 },
    tailRoot: { x: 0.7197, y: 0.7072 },
    footBottom: 0.9917,
    coreTorsoH: 232,
  } satisfies ShimaPoseMeta,
  bird_cheer: {
    w: 230,
    h: 240,
    headCenter: { x: 0.4703, y: 0.3455 },
    faceCenter: { x: 0.4703, y: 0.3855 },
    tailRoot: { x: 0.73, y: 0.68 },
    footBottom: 0.9875,
  } satisfies ShimaPoseMeta,
  bird_tremble: {
    w: 192,
    h: 240,
    headCenter: { x: 0.4746, y: 0.3622 },
    faceCenter: { x: 0.4746, y: 0.4022 },
    tailRoot: { x: 0.76, y: 0.73 },
    footBottom: 0.9875,
  } satisfies ShimaPoseMeta,
  bird_tail: {
    w: 175,
    h: 79,
    pivot: { x: 0.0964, y: 0.5756 },
  },
  bird_sleep: {
    w: 230,
    h: 185,
    bottom: 0.9838,
  },
  branch: {
    w: 300,
    h: 136,
    chimeAttach: { x: 0.6742, y: 0.6838 },
  },
  chime_bell: {
    w: 137,
    h: 210,
    topPivot: { x: 0.4976, y: 0.068 },
    bottomHook: { x: 0.4988, y: 0.9238 },
  },
  tag_plain: {
    w: 81,
    h: 220,
    topHook: { x: 0.5549, y: 0.0545 },
    cardTop: 0.2227,
  },
  tag_winner: {
    w: 82,
    h: 220,
    topHook: { x: 0.5588, y: 0.0545 },
    cardTop: 0.2227,
  },
} as const;

/**
 * Strict 3-way color separation:
 * - Personal accessories (mini beret & sleeping nest cushion): locked to user's camp group.
 * - Branch, leaves, ceramic wind chime bell, plain tags, and tail: NEVER tinted.
 * - Winning tag bottom silk band/bow: tinted strictly to drawn item's group color.
 */
export const TINTABLE_SHIMA_PARTS = new Set<ShimaPartKey>([
  "bird_idle",
  "bird_flap",
  "bird_flap_mid",
  "bird_flap_down",
  "bird_cheer",
  "bird_tremble",
  "bird_sleep",
  "tag_winner",
]);

const SLEEP_TINT_OPTIONS: RecolorCyanOptions = {
  minSat: 0.14,
  minHue: 175,
  maxHue: 232,
};

const INK = "#3D2418";
const TAU = Math.PI * 2;

let cachedShimaPromise: Promise<Record<ShimaPartKey, HTMLImageElement>> | null = null;
const tintedShimaCache = new Map<string, HTMLCanvasElement>();

export function loadShimaImages(): Promise<Record<ShimaPartKey, HTMLImageElement>> {
  if (cachedShimaPromise) return cachedShimaPromise;
  cachedShimaPromise = Promise.all(
    SHIMA_PARTS.map(
      (key) =>
        new Promise<[ShimaPartKey, HTMLImageElement]>((resolve, reject) => {
          const img = new Image();
          img.decoding = "async";
          img.onload = () => resolve([key, img]);
          img.onerror = () => reject(new Error(`Failed to load shima-enaga asset: ${key}`));
          img.src = `${SHIMA_ASSET_BASE}/${key}.webp`;
        }),
    ),
  )
    .then((entries) => {
      const out = {} as Record<ShimaPartKey, HTMLImageElement>;
      for (const [key, img] of entries) out[key] = img;
      return out;
    })
    .catch((err) => {
      cachedShimaPromise = null;
      throw err;
    });
  return cachedShimaPromise;
}

export function getTintedShimaSprite(
  images: Record<ShimaPartKey, HTMLImageElement>,
  key: ShimaPartKey,
  hexColor: string,
): CanvasImageSource {
  const image = images[key];
  if (!TINTABLE_SHIMA_PARTS.has(key)) return image;

  const normalizedHex = (hexColor || "#F97316").toUpperCase();
  const cacheKey = `${key}|${normalizedHex}`;
  const cached = tintedShimaCache.get(cacheKey);
  if (cached) return cached;

  const meta = SHIMA_RIG_META[key];
  const off = document.createElement("canvas");
  off.width = meta.w;
  off.height = meta.h;
  const c = off.getContext("2d", { willReadFrequently: true });
  if (!c) return image;

  c.drawImage(image, 0, 0, meta.w, meta.h);
  const data = c.getImageData(0, 0, meta.w, meta.h);
  const targetRgb = hexToRgb(normalizedHex);
  const options = key === "bird_sleep" ? SLEEP_TINT_OPTIONS : undefined;
  const px = data.data;
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] < 20) continue;
    const [nr, ng, nb] = recolorCyanPixel(px[i], px[i + 1], px[i + 2], targetRgb, options);
    px[i] = nr;
    px[i + 1] = ng;
    px[i + 2] = nb;
  }
  c.putImageData(data, 0, 0);
  if (tintedShimaCache.size > 64) {
    const firstKey = tintedShimaCache.keys().next().value;
    if (firstKey) tintedShimaCache.delete(firstKey);
  }
  tintedShimaCache.set(cacheKey, off);
  return off;
}

export function drawShimaSparkle(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  color: string,
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, -r);
  ctx.quadraticCurveTo(0, 0, r, 0);
  ctx.quadraticCurveTo(0, 0, 0, r);
  ctx.quadraticCurveTo(0, 0, -r, 0);
  ctx.quadraticCurveTo(0, 0, 0, -r);
  ctx.fill();
  ctx.restore();
}

export function drawShimaFace(
  ctx: CanvasRenderingContext2D,
  expr: EmberExpression,
  simTime: number,
  lookX = 0,
  dark = false,
) {
  ctx.save();
  if (expr === "curious") ctx.rotate(-0.18);

  const eyeDx = 20;
  const eyeY = -2;
  const blinkWave = (Math.sin(simTime * 1.1) + Math.sin(simTime * 0.43 + 1.3)) * 0.5;
  const isBlink =
    blinkWave > 0.88 &&
    expr !== "cozy" &&
    expr !== "sleepy" &&
    expr !== "squint" &&
    expr !== "panic";

  const blushA =
    expr === "cozy" ? 0.56 : expr === "happy" || expr === "tickle" ? 0.45 : expr === "panic" ? 0.4 : 0.3;
  ctx.fillStyle = `rgba(244, 152, 148, ${blushA})`;
  ctx.beginPath();
  ctx.ellipse(-eyeDx - 6, eyeY + 11, 8.5, 5.2, 0, 0, TAU);
  ctx.ellipse(eyeDx + 6, eyeY + 11, 8.5, 5.2, 0, 0, TAU);
  ctx.fill();

  ctx.strokeStyle = INK;
  ctx.fillStyle = INK;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  if (expr === "cozy" || expr === "sleepy") {
    ctx.lineWidth = 3.2;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      if (expr === "cozy") {
        ctx.arc(s * eyeDx, eyeY + 2, 6.2, Math.PI * 1.12, Math.PI * 1.88, false);
      } else {
        ctx.arc(s * eyeDx, eyeY - 1, 5.8, Math.PI * 0.14, Math.PI * 0.86, false);
      }
      ctx.stroke();
    }
  } else if (expr === "happy" || expr === "tickle") {
    ctx.lineWidth = 3.3;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(s * eyeDx, eyeY + 3, 6.8, Math.PI * 1.12, Math.PI * 1.88, false);
      ctx.stroke();
    }
  } else if (expr === "squint") {
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(-eyeDx - 6, eyeY - 5);
    ctx.lineTo(-eyeDx + 3, eyeY);
    ctx.lineTo(-eyeDx - 6, eyeY + 5);
    ctx.moveTo(eyeDx + 6, eyeY - 5);
    ctx.lineTo(eyeDx - 3, eyeY);
    ctx.lineTo(eyeDx + 6, eyeY + 5);
    ctx.stroke();
  } else if (expr === "panic") {
    for (const s of [-1, 1]) {
      ctx.fillStyle = "#FFFFFF";
      ctx.strokeStyle = INK;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(s * eyeDx, eyeY, 6.8, 0, TAU);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.arc(s * eyeDx + lookX * 0.4, eyeY, 2.7, 0, TAU);
      ctx.fill();
    }
    ctx.fillStyle = "#7DD3FC";
    ctx.strokeStyle = "#0369A1";
    ctx.lineWidth = 1.6;
    const dy = Math.sin(simTime * 9) * 1.5;
    ctx.beginPath();
    ctx.moveTo(eyeDx + 16, eyeY - 22 + dy);
    ctx.quadraticCurveTo(eyeDx + 23, eyeY - 12 + dy, eyeDx + 16, eyeY - 9 + dy);
    ctx.quadraticCurveTo(eyeDx + 9, eyeY - 12 + dy, eyeDx + 16, eyeY - 22 + dy);
    ctx.fill();
    ctx.stroke();
  } else if (isBlink) {
    ctx.lineWidth = 3.0;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(s * eyeDx - 5.5, eyeY);
      ctx.lineTo(s * eyeDx + 5.5, eyeY);
      ctx.stroke();
    }
  } else {
    for (const s of [-1, 1]) {
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.ellipse(s * eyeDx + lookX * 0.5, eyeY, 5.2, 5.7, 0, 0, TAU);
      ctx.fill();
      ctx.fillStyle = "#FFFFFF";
      ctx.beginPath();
      ctx.arc(s * eyeDx - 1.7 + lookX * 0.35, eyeY - 1.9, 1.9, 0, TAU);
      ctx.fill();
    }
    if (expr === "curious") {
      ctx.fillStyle = dark ? "#F5E9DA" : INK;
      ctx.font = "700 18px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("?", eyeDx + 24, eyeY - 20);
    }
  }

  const by = eyeY + 7;
  if (expr === "happy" || expr === "tickle") {
    ctx.fillStyle = "#B87A4B";
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(-6, by - 1);
    ctx.lineTo(6, by - 1);
    ctx.lineTo(0, by + 11);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#E88B84";
    ctx.beginPath();
    ctx.ellipse(0, by + 5.5, 2.8, 2.2, 0, 0, TAU);
    ctx.fill();
  } else if (expr === "panic") {
    ctx.fillStyle = "#B87A4B";
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.ellipse(0, by + 4, 4.8, 5.4, 0, 0, TAU);
    ctx.fill();
    ctx.stroke();
  } else if (expr === "squint") {
    ctx.fillStyle = "#8C5832";
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(-5.5, by);
    ctx.lineTo(5.5, by);
    ctx.lineTo(0, by + 7.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else {
    ctx.fillStyle = "#8C5832";
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.9;
    ctx.beginPath();
    ctx.moveTo(-5, by);
    ctx.lineTo(5, by);
    ctx.lineTo(0, by + 7);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  if (expr === "cozy") {
    drawShimaSparkle(ctx, -eyeDx - 20, eyeY - 22 + Math.sin(simTime * 5) * 2, 6, "#FBBF24");
    drawShimaSparkle(ctx, eyeDx + 22, eyeY - 18 + Math.cos(simTime * 4.5) * 2, 5.2, "#F59E0B");
  }

  ctx.restore();
}

export interface DrawShimaBirdOptions {
  flipX?: boolean;
  rot?: number;
  sx?: number;
  sy?: number;
  lookX?: number;
  dark?: boolean;
}

export function drawShimaBirdWithTail(
  ctx: CanvasRenderingContext2D,
  images: Record<ShimaPartKey, HTMLImageElement>,
  poseKey: ShimaBodyPoseKey,
  x: number,
  y: number,
  height: number,
  tailAngle: number,
  expr: EmberExpression,
  simTime: number,
  accentHex: string,
  opts: DrawShimaBirdOptions = {},
) {
  const m = SHIMA_RIG_META[poseKey] as ShimaPoseMeta;
  const tm = SHIMA_RIG_META.bird_tail;
  // Lock scale by shared 240px reference when coreTorsoH is present so wide wings never shrink/grow the torso.
  const isFlap = Boolean(m.coreTorsoH);
  const scale = isFlap ? height / 240 : height / m.h;
  const dw = m.w * scale;
  const dh = m.h * scale;
  const flipX = opts.flipX ? -1 : 1;
  const anchorX = isFlap ? m.faceCenter.x + 0.025 : 0.5;
  const anchorY = m.footBottom || 0.99;
  const ox = -anchorX * dw;
  const oy = -anchorY * dh;

  ctx.save();
  ctx.translate(x, y);
  ctx.scale(flipX, 1);
  ctx.rotate(opts.rot || 0);
  ctx.scale(opts.sx ?? 1, opts.sy ?? 1);

  // Long fluffy tail strictly behind bird body anchored at tailRoot
  const trX = ox + m.tailRoot.x * dw;
  const trY = oy + m.tailRoot.y * dh;
  const tailScale = scale * 0.72;
  const tw = tm.w * tailScale;
  const th = tm.h * tailScale;
  ctx.save();
  ctx.translate(trX, trY);
  ctx.rotate(-0.22 + tailAngle);
  ctx.drawImage(images.bird_tail, -tm.pivot.x * tw, -tm.pivot.y * th, tw, th);
  ctx.restore();

  // Seamless one-piece body + wings + feet + user-group-locked mini beret
  const bodySprite = getTintedShimaSprite(images, poseKey, accentHex);
  ctx.drawImage(bodySprite, ox, oy, dw, dh);

  // Programmatic face strictly pinned to faceCenter
  ctx.save();
  ctx.translate(ox + m.faceCenter.x * dw, oy + m.faceCenter.y * dh);
  ctx.scale(scale, scale);
  drawShimaFace(ctx, expr, simTime, opts.lookX ?? 0, Boolean(opts.dark));
  ctx.restore();

  ctx.restore();
}
