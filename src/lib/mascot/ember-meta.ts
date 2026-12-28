import { hexToRgb, recolorCyanPixel } from "@/lib/mascot/draw-logic";

export const EMBER_ASSET_BASE = "/mascots/ember";

export const EMBER_PARTS = [
  "machine_base",
  "machine_frame",
  "lever_arm",
  "lever_shaft",
  "lever_ball",
  "ember_body",
  "arm_left",
  "arm_right",
  "scarf_band",
  "scarf_tail",
  "foot_left",
  "foot_right",
  "ember_sleep",
] as const;

export type EmberPartKey = (typeof EMBER_PARTS)[number];

export interface Pt {
  x: number;
  y: number;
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
    leverSocket: { x: 0.905, y: 0.625 },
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
    leverSocket: { x: 0.905, y: 0.625 },
  },
  lever_shaft: {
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
  lever_arm: {
    w: 79,
    h: 253,
    pivot: { x: 0.4948, y: 0.8864 },
    ball: { x: 0.4962, y: 0.1525, rw: 0.3797, rh: 0.1166 },
  },
  scarf_band: { w: 257, h: 354 },
  ember_body: {
    w: 257,
    h: 354,
    scarfBand: {
      bandTop: 0.5537,
      bandBottom: 0.7203,
      bandMidY: 0.637,
      bandLeftX: 0.0545,
      bandRightX: 0.9416,
      bandCenterX: 0.4981,
    },
    faceCenter: { x: 0.495, y: 0.4387 },
    faceSpan: { w: 0.44, h: 0.22 },
    shoulderL: { x: 0.145, y: 0.687 },
    shoulderR: { x: 0.845, y: 0.687 },
    footL: { x: 0.3, y: 0.882 },
    footR: { x: 0.7, y: 0.882 },
    scarfKnot: { x: 0.74, y: 0.642 },
    flameTopY: 0.08,
    bodyCenterX: 0.495,
  },
  arm_left: {
    w: 71,
    h: 100,
    shoulder: { x: 0.6312, y: 0.1789 },
    paw: { x: 0.3537, y: 0.8215 },
  },
  arm_right: {
    w: 71,
    h: 99,
    shoulder: { x: 0.3601, y: 0.1726 },
    paw: { x: 0.6376, y: 0.8246 },
  },
  scarf_tail: {
    w: 83,
    h: 192,
    knot: { x: 0.47, y: 0.12 },
    tailStartY: 0.24,
  },
  foot_left: { w: 57, h: 55, ankle: { x: 0.4634, y: 0.2081 } },
  foot_right: { w: 58, h: 56, ankle: { x: 0.5151, y: 0.2132 } },
  ember_sleep: { w: 359, h: 274, groundY: 0.94, breathePivotY: 0.88 },
} as const;

export const TINTABLE_EMBER_PARTS = new Set<EmberPartKey>([
  "ember_body",
  "scarf_band",
  "scarf_tail",
  "ember_sleep",
]);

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
