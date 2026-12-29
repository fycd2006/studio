"use client";

import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { useReducedMotion } from "framer-motion";
import {
  drawEmberFace,
  getTintedEmberSprite,
  loadEmberImages,
  EMBER_RIG_META,
  type EmberPartKey,
  type Pt,
} from "@/lib/mascot/ember-meta";
import type { DrawItem } from "@/lib/mascot/draw-logic";

export interface EmberSlotCanvasHandle {
  triggerDraw: (winner: DrawItem) => boolean;
  reset: () => void;
  isBusy: () => boolean;
}

export interface EmberSlotCanvasProps {
  items: DrawItem[];
  winner: DrawItem | null;
  theme: "light" | "dark";
  accentHex: string;
  soundEnabled: boolean;
  slowMo: boolean;
  disabled?: boolean;
  transparent?: boolean;
  onRequestWinner: () => DrawItem | null;
  onDrawStart?: () => void;
  onDrawSettled: (winner: DrawItem) => void;
  onPhaseChange?: (label: string, busy: boolean) => void;
}

const W = 800;
const H = 550;
const FLOOR = 486;
const PI = Math.PI;
const TAU = PI * 2;
const RAD = PI / 180;
const DT = 1 / 200;

const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (t: number) => {
  const c = clamp(t);
  return c * c * (3 - 2 * c);
};
const mod = (x: number, n: number) => ((x % n) + n) % n;
const V = (x = 0, y = 0): Pt => ({ x, y });
const add = (a: Pt, b: Pt): Pt => V(a.x + b.x, a.y + b.y);
const sub = (a: Pt, b: Pt): Pt => V(a.x - b.x, a.y - b.y);
const mul = (a: Pt, s: number): Pt => V(a.x * s, a.y * s);
const len = (a: Pt) => Math.hypot(a.x, a.y);
const dist = (a: Pt, b: Pt) => len(sub(a, b));
const unit = (a: Pt): Pt => mul(a, 1 / Math.max(0.000001, len(a)));
const rot = (a: Pt, r: number): Pt =>
  V(a.x * Math.cos(r) - a.y * Math.sin(r), a.x * Math.sin(r) + a.y * Math.cos(r));
const polar = (r: number, a: number): Pt => V(r * Math.cos(a), r * Math.sin(a));
const local = (m: { w: number; h: number }, p: { x: number; y: number }): Pt =>
  V(m.w * p.x, m.h * p.y);

class Spring {
  x: number;
  v: number;
  constructor(x = 0) {
    this.x = x;
    this.v = 0;
  }
  set(x = 0, v = 0) {
    this.x = x;
    this.v = v;
  }
  tick(target: number, k = 160, d = 23, dt = DT) {
    this.v += (k * (target - this.x) - d * this.v) * dt;
    this.x += this.v * dt;
    return this.x;
  }
}

type DrawPhase = "idle" | "pull" | "spin" | "settle" | "react" | "done";

const PHASE_LABELS: Record<DrawPhase, string> = {
  idle: "拉下拉桿試試看",
  pull: "用力拉下中…",
  spin: "滾筒旋轉中…",
  settle: "快停下來了…",
  react: "抽出來囉！",
  done: "抽籤完成",
};

const mb = EMBER_RIG_META.machine_frame;
const lm = EMBER_RIG_META.lever_hub;
const sm = EMBER_RIG_META.scarf_tail;
const machine = { x: 103, y: FLOOR - mb.h };
const socket = add(V(machine.x, machine.y), local(mb, mb.leverSocket));
const pivot = local(lm, lm.pivot);
const knob = local(lm, lm.ball);
const lv = sub(knob, pivot);
const nativeAngle = Math.atan2(lv.y, lv.x);
const radius = 95;
const leverScale = radius / len(lv);
const REST = 18 * RAD;
const END = 128 * RAD;
const ARC = END - REST;
const STEP = 48 * RAD;
const EMBER_DRAW_X = 594;
const EMBER_SCALE = 0.8;

const win = mb.windowBounds;
const slices = EMBER_RIG_META.machine_base.screenSlices;
const slopeOf = (s: readonly [number, number, number, number]) =>
  Math.atan2((s[3] - s[1]) * mb.h, (s[2] - s[0]) * mb.w);
const windowSlope = (slopeOf(slices[0]) + slopeOf(slices[slices.length - 1])) * 0.5;
const bounds = {
  x: win.x * mb.w,
  y: win.y * mb.h,
  w: win.w * mb.w,
  h: win.h * mb.h,
  exactX: win.exactX * mb.w,
  exactY: win.exactY * mb.h,
  exactW: win.exactW * mb.w,
  exactH: win.exactH * mb.h,
};

function makeDisplaySequence(items: DrawItem[]): DrawItem[] {
  if (items.length === 0) {
    return Array.from({ length: 8 }, (_, i) => ({
      id: `__empty_${i}`,
      label: "目前沒有可抽項目",
      colorHex: "#93877B",
    }));
  }
  const out: DrawItem[] = [];
  const minSlots = Math.max(8, items.length);
  while (out.length < minSlots) {
    for (const item of items) {
      out.push(item);
      if (out.length >= minSlots && out.length % items.length === 0) break;
    }
    if (out.length >= 24) break;
  }
  return out;
}

function triangle(
  image: CanvasImageSource,
  imgW: number,
  imgH: number,
  src: [Pt, Pt, Pt],
  dst: [Pt, Pt, Pt],
  expand: number,
  c: CanvasRenderingContext2D,
) {
  const [a, b, d] = src;
  const [A, B, D] = dst;
  const x1 = b.x - a.x;
  const y1 = b.y - a.y;
  const x2 = d.x - a.x;
  const y2 = d.y - a.y;
  const det = x1 * y2 - y1 * x2;
  if (Math.abs(det) < 1e-8) return;
  const X1 = B.x - A.x;
  const Y1 = B.y - A.y;
  const X2 = D.x - A.x;
  const Y2 = D.y - A.y;
  const m11 = (X1 * y2 - X2 * y1) / det;
  const m12 = (Y1 * y2 - Y2 * y1) / det;
  const m21 = (X2 * x1 - X1 * x2) / det;
  const m22 = (Y2 * x1 - Y1 * x2) / det;
  const e = A.x - m11 * a.x - m21 * a.y;
  const f = A.y - m12 * a.x - m22 * a.y;
  const center = mul(add(add(A, B), D), 1 / 3);
  const P = dst.map((q) => add(q, mul(unit(sub(q, center)), expand)));
  c.save();
  c.beginPath();
  c.moveTo(P[0].x, P[0].y);
  c.lineTo(P[1].x, P[1].y);
  c.lineTo(P[2].x, P[2].y);
  c.closePath();
  c.clip();
  c.transform(m11, m12, m21, m22, e, f);
  const x = Math.max(0, Math.min(a.x, b.x, d.x) - 2);
  const y = Math.max(0, Math.min(a.y, b.y, d.y) - 2);
  const w = Math.min(imgW, Math.max(a.x, b.x, d.x) + 2) - x;
  const h = Math.min(imgH, Math.max(a.y, b.y, d.y) + 2) - y;
  if (w > 0 && h > 0) c.drawImage(image, x, y, w, h, x, y, w, h);
  c.restore();
}

function quad(
  image: CanvasImageSource,
  imgW: number,
  imgH: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  A: Pt,
  B: Pt,
  C: Pt,
  D: Pt,
  expand: number,
  c: CanvasRenderingContext2D,
) {
  const a = V(x0, y0);
  const b = V(x1, y0);
  const cc = V(x1, y1);
  const d = V(x0, y1);
  triangle(image, imgW, imgH, [a, b, cc], [A, B, C], expand, c);
  triangle(image, imgW, imgH, [a, cc, d], [A, C, D], expand, c);
}

interface StarParticle {
  x: number;
  y: number;
  r: number;
  vx: number;
  vy: number;
  delay: number;
  seed: number;
}

export const EmberSlotCanvas = forwardRef<EmberSlotCanvasHandle, EmberSlotCanvasProps>(
  function EmberSlotCanvas(
    {
      items,
      winner,
      theme,
      accentHex,
      soundEnabled,
      slowMo,
      disabled,
      transparent,
      onRequestWinner,
      onDrawStart,
      onDrawSettled,
      onPhaseChange,
    },
    ref,
  ) {
    const prefersReducedMotion = Boolean(useReducedMotion());
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [ready, setReady] = useState(false);

    const propsRef = useRef({
      items,
      winner,
      theme,
      accentHex,
      soundEnabled,
      slowMo,
      disabled,
      transparent,
      reduced: prefersReducedMotion,
      onRequestWinner,
      onDrawStart,
      onDrawSettled,
      onPhaseChange,
    });
    propsRef.current = {
      items,
      winner,
      theme,
      accentHex,
      soundEnabled,
      slowMo,
      disabled,
      transparent,
      reduced: prefersReducedMotion,
      onRequestWinner,
      onDrawStart,
      onDrawSettled,
      onPhaseChange,
    };

    const controllerRef = useRef<{
      triggerDraw: (w: DrawItem) => boolean;
      reset: () => void;
      isBusy: () => boolean;
      rebuildPaper: () => void;
    } | null>(null);

    useImperativeHandle(ref, () => ({
      triggerDraw: (w) => controllerRef.current?.triggerDraw(w) ?? false,
      reset: () => controllerRef.current?.reset(),
      isBusy: () => controllerRef.current?.isBusy() ?? false,
    }));

    useEffect(() => {
      controllerRef.current?.rebuildPaper();
    }, [items]);

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d", { alpha: true });
      if (!ctx) return;

      let disposed = false;
      let rafId = 0;
      let images: Record<EmberPartKey, HTMLImageElement> | null = null;
      let audioCtx: AudioContext | null = null;

      const paperScale = 3;
      const paperW = 192;
      const paperH = 46;
      const paper = document.createElement("canvas");
      const paperCtx = paper.getContext("2d");
      const barrel = document.createElement("canvas");
      barrel.width = 570;
      barrel.height = 420;
      const barrelCtx = barrel.getContext("2d");
      const reelBuffer = document.createElement("canvas");
      reelBuffer.width = 570;
      reelBuffer.height = 420;
      const reelCtx = reelBuffer.getContext("2d");

      let displaySeq = makeDisplaySequence(propsRef.current.items);
      let reelCacheKey = "";
      let paperDirty = false;

      let simTime = 0;
      let lastFrame = 0;
      let acc = 0;
      let phase: DrawPhase = propsRef.current.winner ? "done" : "idle";
      let phaseTime = 0;
      let mechPull = 0;
      let angle = 0;
      let omega = 0;
      let spinStart = 0;
      let spinEnd = 0;
      let lastTickIndex = 0;
      let manual = false;
      let pointerId: number | null = null;
      let downPos = V();
      let downAt = 0;
      let pendingWinner: DrawItem | null = null;
      let settledItem: DrawItem | null = propsRef.current.winner;
      let stars: StarParticle[] = [];
      let reducedTimer = 0;
      const cloth = Array.from({ length: 6 }, (_, i) => new Spring(-0.1 - i * 0.018));
      const posePop = new Spring(0);

      const isBusy = () => phase !== "idle" && phase !== "done";
      const leverAngle = (p: number) => REST + ARC * clamp(p, 0, 1);
      const ballAt = (p: number) => add(socket, polar(radius, leverAngle(p) - PI / 2));

      const sfx = (kind: "tick" | "grip" | "latch" | "win") => {
        if (!propsRef.current.soundEnabled || typeof window === "undefined") return;
        try {
          if (!audioCtx) {
            const Ctor =
              window.AudioContext ||
              (window as unknown as { webkitAudioContext?: typeof AudioContext })
                .webkitAudioContext;
            if (!Ctor) return;
            audioCtx = new Ctor();
          }
          if (audioCtx.state === "suspended") void audioCtx.resume();
          const now = audioCtx.currentTime;
          const tone = (
            f0: number,
            f1: number,
            dur: number,
            vol: number,
            type: OscillatorType = "triangle",
            delay = 0,
          ) => {
            if (!audioCtx) return;
            const osc = audioCtx.createOscillator();
            const g = audioCtx.createGain();
            osc.type = type;
            osc.frequency.setValueAtTime(f0, now + delay);
            osc.frequency.exponentialRampToValueAtTime(Math.max(30, f1), now + delay + dur);
            g.gain.setValueAtTime(0.0001, now + delay);
            g.gain.linearRampToValueAtTime(vol, now + delay + 0.006);
            g.gain.exponentialRampToValueAtTime(0.0001, now + delay + dur);
            osc.connect(g);
            g.connect(audioCtx.destination);
            osc.start(now + delay);
            osc.stop(now + delay + dur + 0.02);
          };
          if (kind === "tick") tone(730, 300, 0.034, 0.022, "triangle");
          else if (kind === "grip") tone(270, 155, 0.068, 0.048, "triangle");
          else if (kind === "latch") {
            tone(165, 68, 0.12, 0.085, "triangle");
            tone(890, 320, 0.052, 0.028, "square", 0.025);
          } else if (kind === "win") {
            tone(560, 1120, 0.22, 0.05, "triangle");
            tone(1350, 1650, 0.18, 0.022, "sine", 0.09);
          }
        } catch {
          // Ignore audio permission errors.
        }
      };

      const buildPaper = () => {
        displaySeq = makeDisplaySequence(propsRef.current.items);
        paper.width = paperW * paperScale;
        paper.height = paperH * displaySeq.length * paperScale;
        if (!paperCtx) return;
        const c = paperCtx;
        c.setTransform(paperScale, 0, 0, paperScale, 0, 0);
        let seed = 783291;
        const random = () => {
          seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
          return seed / 4294967296;
        };
        displaySeq.forEach((item, i) => {
          const y = i * paperH;
          const g = c.createLinearGradient(0, y, 0, y + paperH);
          g.addColorStop(0, "#f7e8cd");
          g.addColorStop(0.22, "#fff5df");
          g.addColorStop(0.58, "#fff9eb");
          g.addColorStop(1, "#f9ebd3");
          c.fillStyle = g;
          c.fillRect(0, y, paperW, paperH);
          for (let j = 0; j < 110; j++) {
            const x = random() * paperW;
            const v = y + random() * paperH;
            c.beginPath();
            c.moveTo(x, v);
            c.lineTo(x + 1 + random() * 6, v + random() * 0.9 - 0.45);
            c.strokeStyle = `rgba(154,113,67,${0.023 + random() * 0.055})`;
            c.lineWidth = 0.2 + random() * 0.42;
            c.stroke();
          }
          c.fillStyle = "rgba(139,91,54,.18)";
          c.fillRect(0, y, paperW, 0.65);
          const cy = y + paperH / 2;
          c.beginPath();
          c.ellipse(38, cy, 2.5, 2.5, 0, 0, TAU);
          c.fillStyle = item.colorHex;
          c.fill();
          c.font = '600 12.5px "Microsoft JhengHei","PingFang TC","Noto Sans TC",sans-serif';
          c.textAlign = "center";
          c.textBaseline = "middle";
          c.fillStyle = "#674431";
          const txt = item.label.length > 9 ? `${item.label.slice(0, 8)}…` : item.label;
          c.fillText(txt, paperW / 2 + 5, cy + 0.3, 102);
        });
        reelCacheKey = "";
      };

      const setPhase = (next: DrawPhase) => {
        phase = next;
        phaseTime = 0;
        if (next === "react") {
          stars = [
            [-85, -18, 11, -20, 42, 0],
            [-42, -52, 8, -8, 52, 0.08],
            [46, -48, 12, 14, 48, 0.04],
            [88, -14, 9, 20, 44, 0.1],
            [108, 22, 6, 26, 32, 0.16],
          ].map(([ox, oy, r, vx, vy, delay], i) => ({
            x: EMBER_DRAW_X + ox,
            y: FLOOR - 180 + oy,
            r,
            vx,
            vy,
            delay,
            seed: i * 1.7,
          }));
          posePop.set(0.08, 2.8);
          sfx("win");
        }
        if ((next === "idle" || next === "done") && paperDirty) {
          paperDirty = false;
          buildPaper();
          if (settledItem) {
            const idx = displaySeq.findIndex((i) => i.id === settledItem?.id);
            if (idx >= 0) angle = idx * STEP;
          }
        }
        propsRef.current.onPhaseChange?.(PHASE_LABELS[next], isBusy());
      };

      const beginSpin = () => {
        if (!pendingWinner) pendingWinner = propsRef.current.onRequestWinner();
        if (!pendingWinner) {
          setPhase("idle");
          return;
        }
        const idx = displaySeq.findIndex((i) => i.id === pendingWinner?.id);
        spinStart = angle;
        const cycle = STEP * displaySeq.length;
        spinEnd = Math.ceil((spinStart + 2.4 * TAU) / cycle) * cycle + Math.max(0, idx) * STEP;
        lastTickIndex = Math.floor(angle / STEP);
        sfx("latch");
        setPhase("spin");
      };

      const finishSpin = () => {
        angle = spinEnd;
        omega = 0;
        if (pendingWinner) {
          settledItem = pendingWinner;
          pendingWinner = null;
          propsRef.current.onDrawSettled(settledItem);
        }
        setPhase("react");
      };

      controllerRef.current = {
        triggerDraw: (winnerItem) => {
          if (isBusy() || propsRef.current.disabled) return false;
          pendingWinner = winnerItem;
          settledItem = null;
          manual = false;
          stars = [];
          propsRef.current.onDrawStart?.();
          sfx("grip");
          if (propsRef.current.reduced) {
            reducedTimer = 0.22;
            setPhase("spin");
          } else {
            posePop.set(0.05, 2.0);
            mechPull = 0;
            setPhase("pull");
          }
          return true;
        },
        reset: () => {
          manual = false;
          pointerId = null;
          pendingWinner = null;
          settledItem = null;
          mechPull = 0;
          reducedTimer = 0;
          stars = [];
          omega = 0;
          posePop.set(0, 0);
          setPhase("idle");
        },
        isBusy,
        rebuildPaper: () => {
          if (isBusy()) {
            paperDirty = true;
            return;
          }
          buildPaper();
          if (propsRef.current.winner) {
            settledItem = propsRef.current.winner;
            const idx = displaySeq.findIndex((i) => i.id === propsRef.current.winner?.id);
            if (idx >= 0) angle = idx * STEP;
          }
        },
      };

      const renderBarrel = (a: number) => {
        if (!barrelCtx) return;
        const c = barrelCtx;
        const S = 3;
        const w = barrel.width / S;
        const h = barrel.height / S;
        c.setTransform(1, 0, 0, 1, 0, 0);
        c.clearRect(0, 0, barrel.width, barrel.height);
        c.setTransform(S, 0, 0, S, 0, 0);
        c.imageSmoothingEnabled = true;
        c.imageSmoothingQuality = "high";
        c.fillStyle = "#FEF5E0";
        c.fillRect(0, 0, w, h);
        const center = h / 2;
        const maxTheta = 72 * RAD;
        const R = (bounds.exactH * 0.53) / Math.sin(maxTheta);
        const total = paperH * displaySeq.length;
        for (let j = 0; j < barrel.height; j++) {
          const y = (j + 0.5) / S - center;
          const theta = Math.asin(clamp(y / R, -Math.sin(maxTheta), Math.sin(maxTheta)));
          const theta2 = Math.asin(clamp((y + 1 / S) / R, -Math.sin(maxTheta), Math.sin(maxTheta)));
          const sy = mod(((a + theta) / STEP) * paperH + paperH * 0.5, total);
          const sh = Math.max(0.32, Math.abs(((theta2 - theta) / STEP) * paperH) * S);
          const srcY = sy * S;
          const srcH = Math.min(sh, paper.height - srcY);
          if (srcH > 0.001) c.drawImage(paper, 0, srcY, paper.width, srcH, 0, j / S, w, 1.15 / S);
        }
        const g = c.createLinearGradient(0, center - R, 0, center + R);
        g.addColorStop(0, "rgba(104,56,27,.42)");
        g.addColorStop(0.12, "rgba(151,93,45,.21)");
        g.addColorStop(0.33, "rgba(208,159,94,.035)");
        g.addColorStop(0.5, "rgba(255,249,222,.035)");
        g.addColorStop(0.7, "rgba(166,111,58,.025)");
        g.addColorStop(0.88, "rgba(145,83,39,.21)");
        g.addColorStop(1, "rgba(100,53,25,.42)");
        c.fillStyle = g;
        c.fillRect(0, 0, w, h);
        const side = c.createLinearGradient(0, 0, w, 0);
        side.addColorStop(0, "rgba(102,58,25,.20)");
        side.addColorStop(0.2, "rgba(102,58,25,.025)");
        side.addColorStop(0.75, "rgba(102,58,25,0)");
        side.addColorStop(1, "rgba(102,58,25,.16)");
        c.fillStyle = side;
        c.fillRect(0, 0, w, h);
      };

      const renderScreen = () => {
        const key = `${Math.round(angle * 10000)}|${Math.round(omega * 10000)}`;
        if (key === reelCacheKey || !reelCtx) return;
        reelCacheKey = key;
        renderBarrel(angle);
        const c = reelCtx;
        c.setTransform(1, 0, 0, 1, 0, 0);
        c.clearRect(0, 0, reelBuffer.width, reelBuffer.height);
        c.fillStyle = "#FEF5E0";
        c.fillRect(0, 0, reelBuffer.width, reelBuffer.height);
        const blur = clamp((Math.abs(omega) - 2) / 18) * 15;
        if (blur < 0.15) c.drawImage(barrel, 0, 0);
        else {
          const samples = 9;
          c.drawImage(barrel, 0, 0);
          for (let i = 0; i < samples; i++) {
            const u = (i / (samples - 1)) * 2 - 1;
            c.globalAlpha = 1 / (i + 2);
            c.drawImage(barrel, 0, u * blur * 3);
          }
          c.globalAlpha = 1;
        }
      };

      const drawScarfTail = (
        knotPt: Pt,
        knotAngle: number,
        scScale: number,
        accent: string,
      ) => {
        if (!images) return;
        const scarfImg = getTintedEmberSprite(images, "scarf_tail", accent);
        const k = local(sm, sm.knot);
        const split = sm.tailStartY * sm.h;
        ctx.save();
        ctx.translate(knotPt.x, knotPt.y);
        ctx.rotate(knotAngle);
        ctx.scale(scScale, scScale);
        ctx.translate(-k.x, -k.y);
        ctx.drawImage(scarfImg, 0, 0, sm.w, split + 0.8, 0, 0, sm.w, split + 0.8);
        ctx.restore();

        const nodes: Pt[] = [add(knotPt, rot(V(0, (split - k.y) * scScale), knotAngle))];
        const angles: number[] = [];
        const seg = ((sm.h - split) * scScale) / 6;
        for (let i = 0; i < 6; i++) {
          const ang = knotAngle + cloth[i].x;
          angles.push(ang);
          nodes.push(add(nodes[i], rot(V(0, seg), ang)));
        }
        const halfL = k.x * scScale;
        const halfR = (sm.w - k.x) * scScale;
        const edges = nodes.map((node, i) => {
          const ang =
            i === 0 ? knotAngle : i === 6 ? angles[5] : (angles[i - 1] + angles[i]) * 0.5;
          return [add(node, rot(V(-halfL, 0), ang)), add(node, rot(V(halfR, 0), ang))] as const;
        });
        for (let i = 0; i < 6; i++) {
          const y0 = split + ((sm.h - split) * i) / 6;
          const y1 = split + ((sm.h - split) * (i + 1)) / 6;
          quad(
            scarfImg,
            sm.w,
            sm.h,
            0,
            y0,
            sm.w,
            y1,
            edges[i][0],
            edges[i][1],
            edges[i + 1][1],
            edges[i + 1][0],
            0.52,
            ctx,
          );
        }
      };

      const stepPhysics = (dt: number) => {
        simTime += dt;
        phaseTime += dt;

        if (propsRef.current.reduced && phase === "spin" && reducedTimer > 0) {
          reducedTimer -= dt;
          if (reducedTimer <= 0 && pendingWinner) {
            const doneWinner = pendingWinner;
            pendingWinner = null;
            settledItem = doneWinner;
            const idx = displaySeq.findIndex((i) => i.id === doneWinner.id);
            if (idx >= 0) angle = idx * STEP;
            omega = 0;
            sfx("win");
            propsRef.current.onDrawSettled(doneWinner);
            setPhase("done");
          }
          return;
        }

        if (phase === "pull" && !manual) {
          mechPull = smooth(phaseTime / 0.56);
          if (phaseTime >= 0.62) beginSpin();
        } else if (phase === "spin") {
          const T = 1.65;
          const u = clamp(phaseTime / T);
          const eased = 1 - (1 - u) ** 3;
          const prev = angle;
          angle = mix(spinStart, spinEnd, eased);
          omega = (angle - prev) / dt;
          mechPull = Math.max(0, mechPull - dt * 2.4);
          const tickIdx = Math.floor(angle / STEP);
          if (tickIdx !== lastTickIndex) {
            lastTickIndex = tickIdx;
            sfx("tick");
          }
          if (phaseTime >= T) finishSpin();
        } else if (phase === "react") {
          mechPull = Math.max(0, mechPull - dt * 3.0);
          if (phaseTime >= 0.95) setPhase("done");
        } else if (!manual) {
          mechPull = Math.max(0, mechPull - dt * 3.5);
        }

        posePop.tick(0, 220, 16, dt);
        for (let i = 0; i < 6; i++) {
          const q = (i + 1) / 6;
          const parent = i ? cloth[i - 1].x : -0.1;
          const sway = -0.095 - 0.14 * q + Math.sin(simTime * 2.6 - i * 0.26) * 0.022;
          const pullLag = phase === "pull" ? -0.32 * q * mechPull : 0;
          cloth[i].tick(clamp(sway * 0.52 + parent * 0.48 + pullLag, -1.2, 1.2), 125 - i * 10, 16 - i * 0.66, dt);
        }
      };

      const render = () => {
        if (!canvas.width || !images) return;
        const dark = propsRef.current.theme === "dark";
        const isTransparent = Boolean(propsRef.current.transparent);
        ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
        ctx.clearRect(0, 0, W, H);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";

        if (!isTransparent) {
          const bg = ctx.createRadialGradient(390, 230, 18, 400, 270, 515);
          bg.addColorStop(0, dark ? "#38302b" : "#fffaf1");
          bg.addColorStop(0.67, dark ? "#282426" : "#f6ecdc");
          bg.addColorStop(1, dark ? "#1c1b1e" : "#e9ddca");
          ctx.fillStyle = bg;
          ctx.fillRect(0, 0, W, H);
        }

        const shadow = (x: number, y: number, rx: number, ry: number, a: number) => {
          ctx.save();
          ctx.translate(x, y);
          ctx.scale(rx, ry);
          const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
          g.addColorStop(0, `rgba(58,32,17,${a})`);
          g.addColorStop(1, "rgba(58,32,17,0)");
          ctx.fillStyle = g;
          ctx.fillRect(-1, -1, 2, 2);
          ctx.restore();
        };
        shadow(machine.x + mb.w * 0.49, FLOOR + 3, 196, 22, 0.27);

        // Entire lever axle (silver rod + circular honey-wood boss) rotates smoothly flush against the cabinet wall
        const drawLeverPart = (key: "lever_rod" | "lever_hub" | "lever_ball") => {
          ctx.save();
          ctx.translate(socket.x, socket.y);
          ctx.rotate(leverAngle(mechPull) - PI / 2 - nativeAngle);
          ctx.scale(leverScale, leverScale);
          ctx.drawImage(images![key], -pivot.x, -pivot.y, lm.w, lm.h);
          ctx.restore();
        };
        drawLeverPart("lever_rod");
        drawLeverPart("lever_hub");

        // Wooden slot machine + curved drum drawn ON TOP of the axle's inner edge
        renderScreen();
        ctx.save();
        ctx.translate(machine.x, machine.y);
        ctx.save();
        ctx.fillStyle = "#FEF5E0";
        ctx.fillRect(bounds.x - 0.8, bounds.y - 0.8, bounds.w + 1.6, bounds.h + 1.6);
        ctx.beginPath();
        ctx.rect(bounds.x - 0.5, bounds.y - 0.5, bounds.w + 1, bounds.h + 1);
        ctx.clip();
        const rcx = bounds.exactX + bounds.exactW / 2;
        const rcy = bounds.exactY + bounds.exactH / 2;
        ctx.save();
        ctx.translate(rcx, rcy);
        ctx.rotate(windowSlope);
        ctx.drawImage(reelBuffer, -95, -70, 190, 140);
        ctx.restore();
        const lx = bounds.exactX + 2;
        const rx = bounds.exactX + bounds.exactW - 2;
        const ly = rcy + (lx - rcx) * Math.tan(windowSlope);
        const ry = rcy + (rx - rcx) * Math.tan(windowSlope);
        ctx.fillStyle = "#a46c3d";
        ctx.beginPath();
        ctx.moveTo(lx, ly - 4.4);
        ctx.lineTo(lx + 6.5, ly);
        ctx.lineTo(lx, ly + 4.4);
        ctx.closePath();
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(rx, ry - 4.4);
        ctx.lineTo(rx - 6.5, ry);
        ctx.lineTo(rx, ry + 4.4);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
        ctx.drawImage(images.machine_frame, 0, 0, mb.w, mb.h);
        ctx.restore();

        drawLeverPart("lever_ball");

        // Scarf color strictly locked to logged-in user's own camp group color
        const userAccent = propsRef.current.accentHex || "#F97316";
        const breathe = Math.sin(simTime * 2.4);
        const isPulling = phase === "pull";
        const activeWinner = settledItem ?? propsRef.current.winner;
        const isCheering = (phase === "react" || phase === "done") && Boolean(activeWinner);
        const poseKey = isPulling ? "ember_pull" : isCheering ? "ember_cheer" : "ember_idle";
        const pm = EMBER_RIG_META[poseKey];
        const bodyImg = getTintedEmberSprite(images, poseKey, userAccent);

        let cx = EMBER_DRAW_X;
        let cy = FLOOR;
        let r = 0;
        const sx = EMBER_SCALE * (1 - 0.008 * breathe - posePop.x * 0.55);
        const sy = EMBER_SCALE * (1 + 0.01 * breathe + posePop.x * 0.85);
        let hop = 0;

        if (isPulling) {
          const pullMeta = EMBER_RIG_META.ember_pull;
          const ball = ballAt(mechPull);
          const targetGrip = add(ball, V(11, 2));
          r = -0.1 + 0.3 * mechPull;
          const localGrip = V(
            (pullMeta.gripHand.x - pullMeta.headCenter.x) * pullMeta.w * sx,
            (pullMeta.gripHand.y - 1) * pullMeta.h * sy,
          );
          const baseFoot = sub(targetGrip, rot(localGrip, r));
          cx = baseFoot.x;
          cy = baseFoot.y;
          shadow(cx, FLOOR + 5, 92, 14, 0.22);
        } else {
          if (phase === "react") {
            const u = clamp(phaseTime / 0.56);
            hop = 4 * u * (1 - u) * 68;
            r = 0.03 * Math.sin(TAU * u);
          }
          cy = FLOOR - hop;
          shadow(cx, FLOOR + 5, 102 * (1 - hop / 240), 15, 0.26 * (1 - hop / 300));
        }

        const drawX = -pm.w * pm.headCenter.x;
        const drawY = -pm.h;
        const anchor = (pt: Pt) =>
          add(
            V(cx, cy),
            rot(V((pt.x - pm.headCenter.x) * pm.w * sx, (pt.y - 1) * pm.h * sy), r),
          );

        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(r);
        ctx.scale(sx, sy);
        ctx.drawImage(bodyImg, drawX, drawY, pm.w, pm.h);
        ctx.restore();

        drawScarfTail(anchor(pm.scarfKnot), r, EMBER_SCALE * 0.84, userAccent);

        const facePt = anchor(pm.faceCenter);
        const expr = isPulling
          ? "squint"
          : phase === "spin"
            ? "curious"
            : isCheering
              ? "happy"
              : "normal";
        ctx.save();
        ctx.translate(facePt.x, facePt.y);
        ctx.rotate(r);
        ctx.scale(sx * 0.84, sy * 0.84);
        drawEmberFace(ctx, expr, simTime, isPulling ? -3 : 0, dark);
        ctx.restore();

        if (phase === "react" || phase === "done") {
          for (const q of stars) {
            const st = phaseTime - q.delay;
            if (st < 0) continue;
            const op = smooth(st / 0.12) * (1 - smooth((st - 0.55) / 0.34));
            if (op <= 0.01) continue;
            const sr = q.r * (0.85 + 0.15 * Math.sin(st * 18 + q.seed));
            ctx.save();
            ctx.globalAlpha = op;
            ctx.translate(q.x + q.vx * st, q.y - q.vy * st);
            ctx.beginPath();
            ctx.moveTo(0, -sr);
            ctx.quadraticCurveTo(sr * 0.12, -sr * 0.14, sr * 0.78, 0);
            ctx.quadraticCurveTo(sr * 0.12, sr * 0.14, 0, sr);
            ctx.quadraticCurveTo(-sr * 0.12, sr * 0.14, -sr * 0.78, 0);
            ctx.quadraticCurveTo(-sr * 0.12, -sr * 0.14, 0, -sr);
            ctx.fillStyle = "#FFE192";
            ctx.fill();
            ctx.strokeStyle = "#B98536";
            ctx.lineWidth = 1.1;
            ctx.stroke();
            ctx.restore();
          }
        }
      };

      const toWorld = (e: PointerEvent) => {
        const r = canvas.getBoundingClientRect();
        return V(((e.clientX - r.left) * W) / r.width, ((e.clientY - r.top) * H) / r.height);
      };

      const onPointerDown = (e: PointerEvent) => {
        if (propsRef.current.disabled || isBusy()) return;
        if (phase !== "idle" && phase !== "done") return;
        const p = toWorld(e);
        if (dist(p, ballAt(mechPull)) > 64) return;
        const nextWinner = propsRef.current.onRequestWinner();
        if (!nextWinner) return;

        pointerId = e.pointerId;
        downPos = p;
        downAt = performance.now();
        canvas.setPointerCapture?.(e.pointerId);
        manual = true;
        pendingWinner = nextWinner;
        settledItem = null;
        stars = [];
        propsRef.current.onDrawStart?.();
        sfx("grip");
        setPhase("pull");
      };

      const onPointerMove = (e: PointerEvent) => {
        if (pointerId !== e.pointerId || !manual) return;
        const d = sub(toWorld(e), socket);
        let a = Math.atan2(d.y, d.x) + PI / 2;
        if (a < -0.5) a += TAU;
        mechPull = clamp((a - REST) / ARC);
      };

      const onPointerUp = (e: PointerEvent) => {
        if (pointerId !== e.pointerId) return;
        try {
          canvas.releasePointerCapture?.(e.pointerId);
        } catch {
          // Ignore already-released capture.
        }
        pointerId = null;
        const quick = dist(toWorld(e), downPos) < 12 && performance.now() - downAt < 280;
        manual = false;
        if (quick && pendingWinner) {
          if (propsRef.current.reduced) {
            reducedTimer = 0.22;
            setPhase("spin");
          } else {
            setPhase("pull");
          }
          return;
        }
        if (mechPull >= 0.68) {
          beginSpin();
        } else {
          pendingWinner = null;
          setPhase("idle");
        }
      };

      const syncSize = () => {
        const cssW = canvas.clientWidth || W;
        const dpr = Math.min(2.5, window.devicePixelRatio || 1);
        const w = Math.max(W, Math.round(cssW * dpr));
        const h = Math.round((w * H) / W);
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }
      };

      const ro = new ResizeObserver(syncSize);
      ro.observe(canvas);
      canvas.addEventListener("pointerdown", onPointerDown);
      window.addEventListener("pointermove", onPointerMove);
      window.addEventListener("pointerup", onPointerUp);
      window.addEventListener("pointercancel", onPointerUp);

      buildPaper();
      if (propsRef.current.winner) {
        const idx = displaySeq.findIndex((i) => i.id === propsRef.current.winner?.id);
        if (idx >= 0) angle = idx * STEP;
      }

      const loop = (now: number) => {
        if (disposed) return;
        const rawDt = lastFrame ? Math.min(0.05, (now - lastFrame) / 1000) : 1 / 60;
        lastFrame = now;
        const scaledDt = rawDt * (propsRef.current.slowMo ? 0.25 : 1);
        acc += scaledDt;
        let guard = 0;
        while (acc >= DT && guard++ < 24) {
          stepPhysics(DT);
          acc -= DT;
        }
        render();
        rafId = window.requestAnimationFrame(loop);
      };

      syncSize();
      loadEmberImages()
        .then((loaded) => {
          if (disposed) return;
          images = loaded;
          setReady(true);
          propsRef.current.onPhaseChange?.(PHASE_LABELS[phase], isBusy());
          rafId = window.requestAnimationFrame(loop);
        })
        .catch((err) => {
          if (disposed) return;
          setLoadError(err instanceof Error ? err.message : "無法載入小炭火拉霸機素材");
        });

      return () => {
        disposed = true;
        controllerRef.current = null;
        window.cancelAnimationFrame(rafId);
        ro.disconnect();
        canvas.removeEventListener("pointerdown", onPointerDown);
        window.removeEventListener("pointermove", onPointerMove);
        window.removeEventListener("pointerup", onPointerUp);
        window.removeEventListener("pointercancel", onPointerUp);
        if (audioCtx) {
          void audioCtx.close().catch(() => {});
          audioCtx = null;
        }
      };
    }, []);

    if (loadError) {
      return (
        <div className="flex aspect-[800/550] w-full items-center justify-center rounded-3xl bg-surface-container p-6 text-center text-sm text-muted-foreground">
          {loadError}
        </div>
      );
    }

    return (
      <div className="relative w-full">
        <canvas
          ref={canvasRef}
          aria-label="小炭火木頭拉霸機互動抽籤"
          data-testid="ember-slot-canvas"
          className={`block aspect-[800/550] w-full touch-none select-none ${
            disabled ? "cursor-default" : "cursor-grab active:cursor-grabbing"
          } ${ready ? "opacity-100" : "opacity-0"} transition-opacity duration-200`}
        />
      </div>
    );
  },
);
