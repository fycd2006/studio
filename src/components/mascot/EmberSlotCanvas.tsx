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
const INK = "#3D2B1F";

const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (t: number) => {
  const c = clamp(t);
  return c * c * (3 - 2 * c);
};
const smoother = (t: number) => {
  const c = clamp(t);
  return c * c * c * (c * (c * 6 - 15) + 10);
};
const mod = (x: number, n: number) => ((x % n) + n) % n;
const V = (x = 0, y = 0): Pt => ({ x, y });
const add = (a: Pt, b: Pt): Pt => V(a.x + b.x, a.y + b.y);
const sub = (a: Pt, b: Pt): Pt => V(a.x - b.x, a.y - b.y);
const mul = (a: Pt, s: number): Pt => V(a.x * s, a.y * s);
const lerpPt = (a: Pt, b: Pt, t: number): Pt => V(mix(a.x, b.x, t), mix(a.y, b.y, t));
const len = (a: Pt) => Math.hypot(a.x, a.y);
const dist = (a: Pt, b: Pt) => len(sub(a, b));
const unit = (a: Pt): Pt => mul(a, 1 / Math.max(0.000001, len(a)));
const rot = (a: Pt, r: number): Pt =>
  V(a.x * Math.cos(r) - a.y * Math.sin(r), a.x * Math.sin(r) + a.y * Math.cos(r));
const polar = (r: number, a: number): Pt => V(r * Math.cos(a), r * Math.sin(a));
const local = (m: { w: number; h: number }, p: { x: number; y: number }): Pt =>
  V(m.w * p.x, m.h * p.y);
const hermite = (a: number, b: number, va: number, vb: number, t: number, T: number) => {
  const u = clamp(t / T);
  const u2 = u * u;
  const u3 = u2 * u;
  return (
    (2 * u3 - 3 * u2 + 1) * a +
    (u3 - 2 * u2 + u) * T * va +
    (-2 * u3 + 3 * u2) * b +
    (u3 - u2) * T * vb
  );
};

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

type DrawPhase =
  | "idle"
  | "anticipate"
  | "reach"
  | "contact"
  | "pull"
  | "drag"
  | "latch"
  | "release"
  | "spin"
  | "settle"
  | "pause"
  | "crouch"
  | "react"
  | "done"
  | "return";

const PHASE_LABELS: Record<DrawPhase, string> = {
  idle: "拉下拉桿試試看",
  anticipate: "準備伸手",
  reach: "伸手中",
  contact: "握住紅球",
  pull: "往下拉",
  drag: "握住拉桿",
  latch: "扣住了",
  release: "放手回彈",
  spin: "滾輪轉動中",
  settle: "即將停下",
  pause: "抽到了",
  crouch: "準備起跳",
  react: "抽籤完成",
  done: "抽籤完成",
  return: "拉桿回位",
};

const bm = EMBER_RIG_META.ember_body;
const mb = EMBER_RIG_META.machine_frame;
const lm = EMBER_RIG_META.lever_shaft;
const sm = EMBER_RIG_META.scarf_tail;
const machine = { x: 103, y: FLOOR - mb.h };
const socket = add(V(machine.x, machine.y), local(mb, mb.leverSocket));
const pivot = local(lm, lm.pivot);
const knob = local(lm, lm.ball);
const lv = sub(knob, pivot);
const nativeAngle = Math.atan2(lv.y, lv.x);
const radius = 95;
const leverScale = radius / len(lv);
const REST = 38 * RAD;
const END = 141 * RAD;
const ARC = END - REST;
const bcx = bm.w * 0.495;
const bcy = bm.h * 0.665;
const drawScale = 0.79;
const drawCenterX = 594;
const THRESHOLD = 0.72;
const STEP = 48 * RAD;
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

interface ReleaseState {
  center: Pt;
  vel: Pt;
  rot: number;
  angVel: number;
  scale: number;
  sx: number;
  sy: number;
  scaleVel: number;
  feetAngles: [number, number];
  nearPaw: Pt;
  farPaw: Pt;
  nearVec: Pt;
  farVec: Pt;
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
      disabled = false,
      transparent = false,
      onRequestWinner,
      onDrawStart,
      onDrawSettled,
      onPhaseChange,
    },
    ref,
  ) {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const reduced = Boolean(useReducedMotion());
    const [assetsReady, setAssetsReady] = useState(false);
    const [loadError, setLoadError] = useState(false);

    const propsRef = useRef({
      items,
      winner,
      theme,
      accentHex,
      soundEnabled,
      slowMo,
      disabled,
      transparent,
      reduced,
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
      reduced,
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

      // Offscreen paper/reel buffers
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
      let rootX = drawCenterX;
      let rootY = 388;
      let rootRot = 0;
      let rootVel = V();
      let rootAngVel = 0;
      let rootScale = 1;
      let rootScaleVel = 0;
      let reachWeight = 0;
      let mechanicalPull = 0;
      let leverVel = 0;
      let releaseState: ReleaseState | null = null;
      let releaseElapsed = Infinity;
      let releaseP = 0;
      let manual = false;
      let manualFinish = false;
      let manualStartP = 0;
      let manualTime = 0;
      let dragEnded = false;
      let dragCommit = false;
      let dragRequest = 0;
      let dragV = 0;
      let pointerId: number | null = null;
      let pointerDownAt = 0;
      let pointerDownPos = V();
      let pendingWinner: DrawItem | null = null;
      let angle = 0;
      let omega = 0;
      let spinStart = 0;
      let spinEnd = 0;
      let spinSpeed = 0;
      let reelTime = 0;
      let lastTickIndex = 0;
      let stars: StarParticle[] = [];
      let lastKnot: Pt | null = null;
      let knotVelocity = V();
      let knotAcceleration = V();
      const cloth = Array.from({ length: 6 }, (_, i) => new Spring(-0.1 - i * 0.018));
      const sway = new Spring();
      let localAccent = propsRef.current.accentHex || "#F97316";

      const REEL_ACCEL = 0.25;
      const REEL_CRUISE = 0.95;
      const REEL_DECEL = 0.9;
      const REEL_TOTAL = REEL_ACCEL + REEL_CRUISE + REEL_DECEL;

      const sfx = (kind: "tick" | "grip" | "latch" | "win" | "land") => {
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
            gainVal: number,
            type: OscillatorType = "sine",
            delay = 0,
          ) => {
            if (!audioCtx) return;
            const osc = audioCtx.createOscillator();
            const g = audioCtx.createGain();
            osc.type = type;
            osc.frequency.setValueAtTime(f0, now + delay);
            osc.frequency.exponentialRampToValueAtTime(Math.max(20, f1), now + delay + dur);
            g.gain.setValueAtTime(0.0001, now + delay);
            g.gain.linearRampToValueAtTime(gainVal, now + delay + 0.008);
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
          } else if (kind === "land") tone(125, 58, 0.115, 0.05, "triangle");
          else if (kind === "win") {
            tone(560, 1120, 0.22, 0.05);
            tone(1350, 1650, 0.18, 0.022, "sine", 0.09);
          }
        } catch {
          // Audio blocked or unsupported; keep visuals running.
        }
      };

      const isBusy = () => !["idle", "done"].includes(phase);

      const notifyPhase = () => {
        propsRef.current.onPhaseChange?.(PHASE_LABELS[phase], isBusy());
      };

      const setPhase = (next: DrawPhase) => {
        phase = next;
        phaseTime = 0;
        if (next === "contact") sfx("grip");
        if (next === "latch") sfx("latch");
        if (next === "react") {
          const origin = V(drawCenterX, 182);
          stars = [
            [-91, 5, 11, -10, 39, 0],
            [-55, -42, 7, -7, 52, 0.08],
            [38, -45, 13, 7, 47, 0.035],
            [80, -13, 9, 11, 44, 0.11],
            [110, 24, 6, 14, 30, 0.18],
            [-111, 45, 6, -15, 36, 0.15],
          ].map(([x, y, r, vx, vy, delay], i) => ({
            x: origin.x + x,
            y: origin.y + y,
            r,
            vx,
            vy,
            delay,
            seed: i * 1.8,
          }));
          sfx("win");
        }
        if ((next === "idle" || next === "done") && paperDirty) {
          paperDirty = false;
          buildPaper();
          if (propsRef.current.winner) {
            const idx = displaySeq.findIndex((i) => i.id === propsRef.current.winner?.id);
            if (idx >= 0) angle = idx * STEP;
          }
        }
        notifyPhase();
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

      const leverAngle = (p: number) => REST + ARC * clamp(p, 0, 1);
      const ballAt = (p: number) => add(socket, polar(radius, leverAngle(p) - PI / 2));
      const gripPoints = (p: number) => {
        const a = leverAngle(p);
        const ball = ballAt(p);
        return {
          ball,
          nearGrip: add(ball, V(5, 2)),
          shaft: polar(1, a - PI / 2),
          normal: polar(1, a),
        };
      };
      const projectPull = (pos: Pt) => {
        const d = sub(pos, socket);
        let a = Math.atan2(d.y, d.x) + PI / 2;
        if (a < -0.5) a += TAU;
        return clamp((a - REST) / ARC);
      };

      const rootPlan = (p: number) => {
        const gp = gripPoints(p);
        const s = Math.sin(PI * p);
        const r = -0.1 + 0.36 * p;
        const scale = 1 + 0.012 * s;
        const sc = drawScale * scale;
        const wantDist = 49 + 3 * Math.cos(PI * p);
        const armAng = (-34 + 54 * p) * RAD;
        const wantSL = add(
          gp.nearGrip,
          V(wantDist * Math.cos(-armAng), wantDist * Math.sin(-armAng)),
        );
        const localSL = V((bm.shoulderL.x * bm.w - bcx) * sc, (bm.shoulderL.y * bm.h - bcy) * sc);
        const center = sub(wantSL, rot(localSL, r));
        return { x: center.x, y: center.y, r, scale };
      };

      const approachRoot = (
        target: { x: number; y: number; r: number; scale?: number },
        k = 1150,
        d = 65,
      ) => {
        const ax = k * (target.x - rootX) - d * rootVel.x;
        const ay = k * (target.y - rootY) - d * rootVel.y;
        rootVel.x += ax * DT;
        rootVel.y += ay * DT;
        rootX += rootVel.x * DT;
        rootY += rootVel.y * DT;
        rootAngVel += (k * (target.r - rootRot) - d * rootAngVel) * DT;
        rootRot += rootAngVel * DT;
        rootScaleVel += (k * ((target.scale ?? 1) - rootScale) - d * rootScaleVel) * DT;
        rootScale += rootScaleVel * DT;
      };

      const buildPose = () => {
        const breathe = Math.sin(simTime * 2.4);
        let center = V(rootX, rootY);
        let r = rootRot;
        let s = drawScale * rootScale;
        let sx = s;
        let sy = s;
        let jump = 0;
        let crouch = 0;
        let joy = 0;
        let surprise = 0;
        let effort = 0;

        if (releaseState && ["release", "spin"].includes(phase)) {
          const q = releaseRoot(releaseElapsed);
          center = q.center;
          r = q.r;
          s = q.s;
          sx = q.sx;
          sy = q.sy;
        }
        if (["idle", "done", "pause", "settle"].includes(phase)) {
          const w = phase === "settle" ? smooth(phaseTime / 0.2) : 1;
          sy *= 1 + 0.008 * breathe * w;
          sx *= 1 - 0.005 * breathe * w;
          center.y -= (sy - s) * (bm.h - bcy);
        }
        if (phase === "pull" || phase === "drag" || phase === "latch") {
          effort = smooth((mechanicalPull - 0.32) / 0.42);
        }
        if (phase === "release") effort = 1 - smooth(phaseTime / 0.15);
        if (phase === "pause") surprise = smooth(phaseTime / 0.095);
        if (phase === "crouch") {
          crouch = smooth(phaseTime / 0.085);
          surprise = 1 - crouch;
        }
        if (phase === "react") {
          const t = phaseTime;
          const u = clamp(t / 0.51);
          crouch = 1 - smooth(t / 0.085);
          jump = 4 * u * (1 - u) * (propsRef.current.reduced ? 32 : 76);
          const land = t > 0.51 ? Math.sin((t - 0.51) * 32) * Math.exp(-(t - 0.51) * 13) : 0;
          center.y -= jump;
          center.y += 9 * land;
          sx *= 1 + 0.065 * land - 0.036 * Math.sin(PI * u);
          sy *= 1 - 0.092 * land + 0.055 * Math.sin(PI * u);
          r += 0.035 * Math.sin(TAU * u);
          joy = smooth(t / 0.12) * (1 - smooth((t - 0.62) / 0.31));
        }
        if (crouch) {
          sx *= 1 + 0.072 * crouch;
          sy *= 1 - 0.12 * crouch;
          center.y += 11 * crouch;
        }

        const anchorLocal = (q: Pt) =>
          add(center, rot(V((q.x - bcx) * sx, (q.y - bcy) * sy), r));
        const anchor = (key: "shoulderL" | "shoulderR" | "footL" | "footR" | "scarfKnot" | "faceCenter") =>
          anchorLocal(local(bm, bm[key]));
        const knot = anchor("scarfKnot");
        const facePt = anchor("faceCenter");
        const ka = local(bm, bm.scarfKnot);
        const tangent = sub(anchorLocal(add(ka, V(5, 0))), anchorLocal(add(ka, V(-5, 0))));
        const knotAngle = Math.atan2(tangent.y, tangent.x);
        const gp = gripPoints(mechanicalPull);
        return {
          center,
          r,
          s,
          sx,
          sy,
          anchor,
          face: facePt,
          knot,
          knotAngle,
          ...gp,
          jump,
          crouch,
          joy,
          surprise,
          effort,
        };
      };

      const releaseRoot = (t: number) => {
        const a = releaseState!;
        const T = 0.43;
        const u = clamp(t / T);
        const bounce = t > T ? Math.exp(-(t - T) * 17) * Math.sin((t - T) * 34) : 0;
        const x = hermite(a.center.x, drawCenterX, a.vel.x, 0, t, T);
        const baseY = hermite(a.center.y, 388, a.vel.y, 0, t, T);
        const arc = 4 * u * (1 - u);
        const y = baseY - 49 * arc * arc + 8 * bounce;
        const r = hermite(a.rot, 0, a.angVel, 0, t, T) - 0.075 * arc * arc + 0.025 * bounce;
        const s = hermite(a.scale, drawScale, a.scaleVel, 0, t, T);
        return {
          center: V(x, y),
          r,
          s,
          sx: mix(a.sx, s, smooth(u)) * (1 + 0.055 * bounce),
          sy: mix(a.sy, s, smooth(u)) * (1 - 0.065 * bounce),
        };
      };

      const solveArm = (side: 0 | 1, shoulder: Pt, target: Pt, s: number) => {
        const far = side === 1;
        const key = far ? "arm_right" : "arm_left";
        const m = EMBER_RIG_META[key];
        const nativeLen = dist(local(m, m.shoulder), local(m, m.paw));
        const restLen = nativeLen * s;
        const delta = sub(target, shoulder);
        const distance = len(delta);
        const dir = distance > 0.0001 ? unit(delta) : V(far ? 1 : -1, 0);
        const d = clamp(distance, restLen * 0.62, restLen * 1.18);
        return {
          side,
          shoulder,
          paw: add(shoulder, mul(dir, d)),
        };
      };

      const sweepPolar = (
        shoulder: Pt,
        v0: Pt,
        v1: Pt,
        u: number,
        forceCW: -1 | 0 | 1,
        recoil = 0,
      ) => {
        const a0 = Math.atan2(v0.y, v0.x);
        let a1 = Math.atan2(v1.y, v1.x);
        if (forceCW === 1) {
          while (a1 < a0) a1 += TAU;
        } else if (forceCW === -1) {
          while (a1 > a0) a1 -= TAU;
        } else {
          let da = a1 - a0;
          while (da > PI) da -= TAU;
          while (da < -PI) da += TAU;
          a1 = a0 + da;
        }
        return add(shoulder, polar(mix(len(v0), len(v1), u), mix(a0, a1, u) + recoil));
      };

      const restPaw = (p: ReturnType<typeof buildPose>, side: 0 | 1) => {
        const sign = side ? 1 : -1;
        const shoulder = p.anchor(side ? "shoulderR" : "shoulderL");
        return add(shoulder, rot(V(sign * 22 * p.s, 68 * p.s), p.r));
      };

      const armPose = (p: ReturnType<typeof buildPose>, side: 0 | 1) => {
        const shoulder = p.anchor(side ? "shoulderR" : "shoulderL");
        const sign = side ? 1 : -1;
        const rest = restPaw(p, side);
        let paw = rest;
        if (releaseState && ["release", "spin"].includes(phase)) {
          const startVec = side ? releaseState.farVec : releaseState.nearVec;
          const u = smooth(releaseElapsed / 0.32);
          paw = sweepPolar(
            shoulder,
            startVec,
            sub(rest, shoulder),
            u,
            0,
            (side ? -0.1 : 0.12) * Math.sin(PI * u),
          );
        } else if (
          ["reach", "anticipate", "contact", "pull", "drag", "latch", "return"].includes(phase)
        ) {
          if (side === 0) {
            paw = sweepPolar(shoulder, sub(rest, shoulder), sub(p.nearGrip, shoulder), reachWeight, 1);
          } else {
            const balanceTarget = add(
              shoulder,
              rot(
                V(
                  45 * p.s,
                  (-12 - 18 * mechanicalPull + Math.sin(simTime * 34) * 3.5 * p.effort) * p.s,
                ),
                p.r,
              ),
            );
            paw = sweepPolar(shoulder, sub(rest, shoulder), sub(balanceTarget, shoulder), reachWeight, -1);
          }
        } else if (phase === "react" || phase === "crouch") {
          const raised = add(shoulder, rot(V(sign * 43 * p.s, -48 * p.s), p.r));
          paw = lerpPt(rest, raised, p.joy);
          paw.y += p.crouch * 8;
        }
        return solveArm(side, shoulder, paw, p.s);
      };

      const feetPose = (p: ReturnType<typeof buildPose>) =>
        ([0, 1] as const).map((side) => {
          const sign = side ? 1 : -1;
          const world = p.anchor(side ? "footR" : "footL");
          let a = p.r + sign * 0.075;
          if (["pull", "drag", "latch", "contact", "reach"].includes(phase)) {
            a += sign * 0.22 * mechanicalPull + 0.12 * reachWeight;
          } else if (releaseState && ["release", "spin"].includes(phase)) {
            const u = smooth(releaseElapsed / 0.43);
            a =
              mix(releaseState.feetAngles[side], sign * 0.075, u) +
              sign * 0.22 * Math.sin(PI * clamp(releaseElapsed / 0.43));
          } else if (phase === "react") {
            a += sign * 0.24 * clamp(p.jump / 70);
          }
          return { side, world, angle: a, key: (side ? "foot_right" : "foot_left") as "foot_right" | "foot_left" };
        });

      const captureRelease = () => {
        const p = buildPose();
        const arms = [armPose(p, 0), armPose(p, 1)];
        const feet = feetPose(p);
        releaseState = {
          center: { ...p.center },
          vel: { ...rootVel },
          rot: p.r,
          angVel: rootAngVel,
          scale: p.s,
          sx: p.sx,
          sy: p.sy,
          scaleVel: rootScaleVel * drawScale,
          feetAngles: [feet[0].angle, feet[1].angle],
          nearPaw: { ...arms[0].paw },
          farPaw: { ...arms[1].paw },
          nearVec: sub(arms[0].paw, arms[0].shoulder),
          farVec: sub(arms[1].paw, arms[1].shoulder),
        };
        releaseElapsed = 0;
        releaseP = mechanicalPull;
      };

      const startSpin = () => {
        captureRelease();
        const target = pendingWinner;
        let idx = target ? displaySeq.findIndex((item) => item.id === target.id) : 0;
        if (idx < 0) idx = 0;
        spinStart = angle;
        const current = angle / STEP;
        const laps = propsRef.current.reduced ? 1 : 3;
        const travel = mod(idx - current, displaySeq.length) + displaySeq.length * laps;
        spinEnd = spinStart + travel * STEP;
        spinSpeed = (spinEnd - spinStart) / (REEL_CRUISE + 0.5 * (REEL_ACCEL + REEL_DECEL));
        reelTime = 0;
        lastTickIndex = Math.floor(angle / STEP);
        setPhase("release");
      };

      const beginReturn = () => {
        manual = false;
        manualFinish = false;
        releaseP = mechanicalPull;
        releaseState = null;
        releaseElapsed = Infinity;
        pendingWinner = null;
        setPhase("return");
      };

      const finishManual = () => {
        if (dragCommit) {
          if (!pendingWinner) pendingWinner = propsRef.current.onRequestWinner();
          if (!pendingWinner) {
            beginReturn();
            return;
          }
          manualFinish = true;
          manualStartP = mechanicalPull;
          manualTime = 0;
          propsRef.current.onDrawStart?.();
          setPhase("pull");
        } else {
          beginReturn();
        }
      };

      const stepPhysics = () => {
        simTime += DT;
        phaseTime += DT;
        const t = phaseTime;
        const prev = mechanicalPull;

        if (phase === "anticipate") {
          reachWeight = mechanicalPull = 0;
          if (t >= 0.09 - 1e-8) setPhase("reach");
        } else if (phase === "reach") {
          reachWeight = smoother(t / 0.18);
          mechanicalPull = 0;
          if (t >= 0.18 - 1e-8) {
            reachWeight = 1;
            setPhase("contact");
          }
        } else if (phase === "contact") {
          reachWeight = 1;
          mechanicalPull = 0;
          if (t >= 0.06 - 1e-8) {
            if (manual) {
              setPhase("drag");
              if (dragEnded) finishManual();
            } else {
              setPhase("pull");
            }
          }
        } else if (phase === "pull") {
          reachWeight = 1;
          if (manualFinish) {
            manualTime += DT;
            const T = Math.max(0.1, 0.51 * (1 - manualStartP));
            mechanicalPull = mix(manualStartP, 1, smoother(manualTime / T));
            if (manualTime >= T - 1e-8) {
              mechanicalPull = 1;
              setPhase("latch");
            }
          } else {
            mechanicalPull = smoother(t / 0.51);
            if (t >= 0.51 - 1e-8) {
              mechanicalPull = 1;
              setPhase("latch");
            }
          }
        } else if (phase === "drag") {
          reachWeight = 1;
          dragV += (460 * (dragRequest - mechanicalPull) - 40 * dragV) * DT;
          dragV = clamp(dragV, -2.7, 2.7);
          mechanicalPull = clamp(mechanicalPull + dragV * DT);
          if (dragEnded) finishManual();
        } else if (phase === "latch") {
          mechanicalPull = reachWeight = 1;
          if (t >= 0.11 - 1e-8 && pendingWinner) startSpin();
        } else if (phase === "release" || phase === "spin") {
          releaseElapsed += DT;
          reelTime += DT;
          reachWeight = 1 - smooth(releaseElapsed / 0.32);
          mechanicalPull = releaseP * (1 - smoother((releaseElapsed - 0.035) / 0.225));
          let travel = 0;
          let v = 0;
          if (reelTime < REEL_ACCEL) {
            const u = clamp(reelTime / REEL_ACCEL);
            v = spinSpeed * smooth(u);
            travel = spinSpeed * REEL_ACCEL * (u * u * u - 0.5 * u * u * u * u);
          } else if (reelTime < REEL_ACCEL + REEL_CRUISE) {
            v = spinSpeed;
            travel = spinSpeed * (REEL_ACCEL * 0.5 + reelTime - REEL_ACCEL);
          } else {
            const u = clamp((reelTime - REEL_ACCEL - REEL_CRUISE) / REEL_DECEL);
            v = spinSpeed * (1 - smooth(u));
            travel =
              spinSpeed * (REEL_ACCEL * 0.5 + REEL_CRUISE + REEL_DECEL * (u - u * u * u + 0.5 * u * u * u * u));
          }
          angle = spinStart + travel;
          omega = v;
          const tick = Math.floor(angle / STEP);
          if (tick !== lastTickIndex) {
            if (omega < 14 || tick % 3 === 0) sfx("tick");
            lastTickIndex = tick;
          }
          if (releaseElapsed - DT < 0.43 && releaseElapsed >= 0.43) sfx("land");
          if (phase === "release" && t >= 0.26 - 1e-8) setPhase("spin");
          if (reelTime >= REEL_TOTAL - 1e-8) {
            angle = spinEnd;
            omega = 0;
            mechanicalPull = 0;
            setPhase("settle");
          }
        } else if (phase === "settle") {
          let a = 0;
          if (t < 0.125) a = 8 * smooth(t / 0.125);
          else if (t < 0.245) a = mix(8, -2, smooth((t - 0.125) / 0.12));
          else a = mix(-2, 0, smooth((t - 0.245) / 0.115));
          const next = spinEnd + a * RAD;
          omega = (next - angle) / DT;
          angle = next;
          if (t >= 0.36 - 1e-8) {
            angle = spinEnd;
            omega = 0;
            const settled = pendingWinner;
            pendingWinner = null;
            if (settled) {
              localAccent = settled.colorHex;
              propsRef.current.onDrawSettled(settled);
            }
            setPhase("pause");
          }
        } else if (phase === "pause") {
          if (t >= 0.18 - 1e-8) setPhase("crouch");
        } else if (phase === "crouch") {
          if (t >= 0.085 - 1e-8) setPhase("react");
        } else if (phase === "react") {
          if (t - DT < 0.51 && t >= 0.51) sfx("land");
          if (t >= 0.93 - 1e-8) setPhase("done");
        } else if (phase === "return") {
          mechanicalPull = releaseP * (1 - smoother(t / 0.26));
          reachWeight = 1 - smooth(t / 0.32);
          if (t >= 0.34 - 1e-8) {
            mechanicalPull = reachWeight = 0;
            setPhase("idle");
          }
        }

        leverVel = (mechanicalPull - prev) / DT;
        const idle = { x: drawCenterX, y: 388, r: 0, scale: 1 };
        if (!["release", "spin"].includes(phase)) {
          if (phase === "anticipate") {
            const u = smooth(phaseTime / 0.09);
            approachRoot({ x: drawCenterX + 5 * u, y: 388 + 6 * u, r: 0.042 * u, scale: 1 - 0.035 * u }, 1500, 73);
          } else if (phase === "reach") {
            const u = smoother(phaseTime / 0.18);
            const a = rootPlan(0);
            approachRoot({ x: mix(drawCenterX + 5, a.x, u), y: mix(394, a.y, u), r: mix(0.042, a.r, u), scale: mix(0.965, 1, u) }, 3300, 108);
          } else if (phase === "contact") {
            approachRoot(rootPlan(0), 3900, 116);
          } else if (["pull", "drag", "latch"].includes(phase)) {
            const a = rootPlan(mechanicalPull);
            if (phase === "latch") {
              const u = Math.sin(PI * clamp(phaseTime / 0.11));
              a.y += 6 * u;
              a.r += 0.034 * u;
              a.scale -= 0.032 * u;
            }
            approachRoot(a, 2600, 96);
          } else if (phase === "return") {
            const a = rootPlan(mechanicalPull);
            const u = smooth(phaseTime / 0.34);
            approachRoot({ x: mix(a.x, idle.x, u), y: mix(a.y, idle.y, u), r: mix(a.r, 0, u), scale: 1 }, 1800, 80);
          } else {
            approachRoot(idle, 600, 46);
          }
        } else if (releaseState) {
          const q = releaseRoot(releaseElapsed);
          rootVel = mul(sub(q.center, V(rootX, rootY)), 1 / DT);
          rootAngVel = (q.r - rootRot) / DT;
          rootX = q.center.x;
          rootY = q.center.y;
          rootRot = q.r;
          rootScale = q.s / drawScale;
        }

        const p = buildPose();
        if (!lastKnot) lastKnot = { ...p.knot };
        const v = mul(sub(p.knot, lastKnot), 1 / DT);
        const a = mul(sub(v, knotVelocity), 1 / DT);
        knotAcceleration = lerpPt(knotAcceleration, a, 0.065);
        knotVelocity = lerpPt(knotVelocity, v, 0.32);
        lastKnot = { ...p.knot };
        const force = clamp(knotAcceleration.x * 0.000065 + knotVelocity.x * 0.00065, -0.8, 0.8);
        sway.tick(clamp(-leverVel * 0.035, -0.22, 0.22), 95, 15);
        for (let i = 0; i < 6; i++) {
          const q = (i + 1) / 6;
          const parent = i ? cloth[i - 1].x : -0.1;
          const idleSway = -0.095 - 0.14 * q + Math.sin(simTime * 2.5 - i * 0.26) * 0.018;
          const target = idleSway * 0.52 + parent * 0.48 + force * q * 0.72 - mechanicalPull * 0.36 * q;
          cloth[i].tick(clamp(target, -1.2, 1.2), 125 - i * 10, 16 - i * 0.66);
        }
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

      const drawEllipse = (x: number, y: number, rx: number, ry: number, fill: string) => {
        ctx.beginPath();
        ctx.ellipse(x, y, Math.max(0.01, rx), Math.max(0.01, ry), 0, 0, TAU);
        ctx.fillStyle = fill;
        ctx.fill();
      };
      const drawLine = (pts: Pt[], color = INK, width = 3) => {
        if (pts.length < 2) return;
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.lineCap = "round";
        ctx.lineJoin = "round";
        ctx.stroke();
      };
      const drawCurve = (x: number, y: number, cx: number, cy: number, ex: number, ey: number, width = 3) => {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.quadraticCurveTo(cx, cy, ex, ey);
        ctx.strokeStyle = INK;
        ctx.lineWidth = width;
        ctx.lineCap = "round";
        ctx.stroke();
      };
      const withAlpha = (a: number, fn: () => void) => {
        if (a <= 0.0001) return;
        ctx.save();
        ctx.globalAlpha *= clamp(a);
        fn();
        ctx.restore();
      };

      const render = () => {
        if (!canvas.width) return;
        const dark = propsRef.current.theme === "dark";
        const isTransparent = Boolean(propsRef.current.transparent);
        ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
        ctx.globalAlpha = 1;
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";

        if (isTransparent) {
          ctx.clearRect(0, 0, W, H);
        } else {
          const bg = ctx.createRadialGradient(390, 230, 18, 400, 270, 515);
          bg.addColorStop(0, dark ? "#38302b" : "#fffaf1");
          bg.addColorStop(0.67, dark ? "#282426" : "#f6ecdc");
          bg.addColorStop(1, dark ? "#1c1b1e" : "#e9ddca");
          ctx.fillStyle = bg;
          ctx.fillRect(0, 0, W, H);
        }

        if (!images) return;
        const activeHex = isBusy() ? localAccent : propsRef.current.winner?.colorHex || propsRef.current.accentHex || localAccent;
        const p = buildPose();
        const arms = [armPose(p, 0), armPose(p, 1)];
        const feet = feetPose(p);

        const drawShadow = (x: number, y: number, rx: number, ry: number, a: number) => {
          ctx.save();
          ctx.translate(x, y);
          ctx.scale(rx, ry);
          const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
          g.addColorStop(0, `rgba(58,32,17,${a})`);
          g.addColorStop(0.55, `rgba(58,32,17,${a * 0.47})`);
          g.addColorStop(1, "rgba(58,32,17,0)");
          ctx.fillStyle = g;
          ctx.fillRect(-1, -1, 2, 2);
          ctx.restore();
        };
        drawShadow(machine.x + mb.w * 0.49, FLOOR + 3, 196, 22, 0.27);
        const elevation = Math.max(0, FLOOR - (p.center.y + (bm.h - bcy) * p.sy));
        const shadowScale = 1 - clamp(elevation / 300) * 0.4;
        drawShadow(p.center.x, FLOOR + 5, 134 * p.s * shadowScale, 17 * shadowScale, 0.26 * shadowScale);

        // Machine + cylinder drum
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

        const drawLeverPart = (key: "lever_shaft" | "lever_ball") => {
          ctx.save();
          ctx.translate(socket.x, socket.y);
          ctx.rotate(leverAngle(mechanicalPull) - PI / 2 - nativeAngle);
          ctx.scale(leverScale, leverScale);
          ctx.drawImage(images![key], -pivot.x, -pivot.y, lm.w, lm.h);
          ctx.restore();
        };
        drawLeverPart("lever_shaft");

        // Feet
        for (const f of feet) {
          const fm = EMBER_RIG_META[f.key];
          const q = local(fm, fm.ankle);
          ctx.save();
          ctx.translate(f.world.x, f.world.y);
          ctx.rotate(f.angle);
          ctx.scale(p.s * 0.93, p.s * 0.93);
          ctx.drawImage(images[f.key], -q.x, -q.y, fm.w, fm.h);
          ctx.restore();
        }

        const drawBodyLayer = (key: "ember_body" | "scarf_band") => {
          const sp = getTintedEmberSprite(images!, key, activeHex);
          ctx.save();
          ctx.translate(p.center.x, p.center.y);
          ctx.rotate(p.r);
          ctx.scale(p.sx, p.sy);
          ctx.translate(-bcx, -bcy);
          ctx.drawImage(sp, 0, 0, bm.w, bm.h);
          ctx.restore();
        };
        drawBodyLayer("ember_body");
        drawLeverPart("lever_ball");

        const paintArm = (a: { side: 0 | 1; shoulder: Pt; paw: Pt }) => {
          const key = a.side === 1 ? "arm_right" : "arm_left";
          const m = EMBER_RIG_META[key];
          const nativeS = local(m, m.shoulder);
          const nativeP = local(m, m.paw);
          const src = sub(nativeP, nativeS);
          const srcAngle = Math.atan2(src.y, src.x);
          const nativeLen = len(src);
          const v = sub(a.paw, a.shoulder);
          const curLen = len(v);
          if (curLen < 0.01) return;
          const stretch = clamp(curLen / (nativeLen * p.s), 0.78, 1.22);
          ctx.save();
          ctx.translate(a.shoulder.x, a.shoulder.y);
          ctx.rotate(Math.atan2(v.y, v.x));
          ctx.scale(curLen / nativeLen, p.s / Math.sqrt(stretch));
          ctx.rotate(-srcAngle);
          ctx.translate(-nativeS.x, -nativeS.y);
          ctx.drawImage(images![key], 0, 0, m.w, m.h);
          ctx.restore();
        };
        paintArm(arms[1]);
        paintArm(arms[0]);
        drawBodyLayer("scarf_band");

        // Scarf knot + 6-segment cloth tail
        const scarfImg = getTintedEmberSprite(images, "scarf_tail", activeHex);
        const k = local(sm, sm.knot);
        const split = sm.tailStartY * sm.h;
        const scScale = p.s * 0.86;
        ctx.save();
        ctx.translate(p.knot.x, p.knot.y);
        ctx.rotate(p.knotAngle);
        ctx.scale(scScale, scScale);
        ctx.translate(-k.x, -k.y);
        ctx.drawImage(scarfImg, 0, 0, sm.w, split + 0.8, 0, 0, sm.w, split + 0.8);
        ctx.restore();

        const nodes: Pt[] = [add(p.knot, rot(V(0, (split - k.y) * scScale), p.knotAngle))];
        const angles: number[] = [];
        const seg = ((sm.h - split) * scScale) / 6;
        for (let i = 0; i < 6; i++) {
          const ang = p.knotAngle + cloth[i].x;
          angles.push(ang);
          nodes.push(add(nodes[i], rot(V(0, seg), ang)));
        }
        const halfL = k.x * scScale;
        const halfR = (sm.w - k.x) * scScale;
        const edges = nodes.map((node, i) => {
          const ang =
            i === 0 ? p.knotAngle : i === 6 ? angles[5] : (angles[i - 1] + angles[i]) * 0.5;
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

        // Face
        const blinkPhase = mod(simTime + 0.37, 3.87);
        const open = 1 - 0.97 * Math.exp(-((blinkPhase - 0.12) ** 2) / 0.0013);
        ctx.save();
        ctx.translate(p.face.x, p.face.y);
        ctx.rotate(p.r);
        ctx.scale(p.sx, p.sy);
        withAlpha(clamp(1 - p.effort - p.joy), () => {
          drawEllipse(-34, -3, 6.4, Math.max(0.6, 9.7 * open), INK);
          if (open > 0.35) drawEllipse(-32.2, -3 - 3.6 * open, 1.8, 2.2 * open, "#fff5df");
          drawEllipse(34, -3, 6.4, Math.max(0.6, 9.7 * open), INK);
          if (open > 0.35) drawEllipse(35.8, -3 - 3.6 * open, 1.8, 2.2 * open, "#fff5df");
        });
        withAlpha(p.effort, () => {
          for (const sign of [-1, 1]) {
            const x = sign * 34;
            drawLine([V(x + sign * 9, -10), V(x - sign * 6, -3), V(x + sign * 8, 1)], INK, 4.5);
            drawLine([V(x - sign * 3, -20), V(x + sign * 5, -24)], INK, 3);
          }
        });
        withAlpha(p.joy, () => {
          drawCurve(-45, -2, -34, -20, -23, -2, 4.5);
          drawCurve(23, -2, 34, -20, 45, -2, 4.5);
        });
        withAlpha(clamp(1 - p.joy - p.effort - p.surprise), () => {
          drawCurve(-10, 7, -5, 15, 0, 8, 3.2);
          drawCurve(0, 8, 5, 15, 10, 7, 3.2);
        });
        withAlpha(p.effort, () => {
          drawCurve(4, 3, -7, 4, -1, 10, 3.2);
          drawCurve(-1, 10, -8, 16, 4, 17, 3.2);
        });
        withAlpha(p.surprise * (1 - p.effort) * (1 - p.joy), () => {
          drawEllipse(0, 9, 6.2, 8.2, INK);
          drawEllipse(0, 11, 3.7, 4.3, "#f58e7c");
        });
        withAlpha(p.joy, () => {
          ctx.beginPath();
          ctx.moveTo(-13, 5);
          ctx.quadraticCurveTo(0, 13, 13, 5);
          ctx.bezierCurveTo(11, 25, -10, 25, -13, 5);
          ctx.fillStyle = INK;
          ctx.fill();
          drawEllipse(0, 16, 7.5, 3.5, "#f58c78");
        });
        withAlpha(clamp(p.effort * 0.95 + p.surprise * 0.76), () => {
          ctx.save();
          ctx.translate(64, -29 + Math.sin(simTime * 5) * 2);
          ctx.scale(0.9, 0.9);
          ctx.beginPath();
          ctx.moveTo(0, -12);
          ctx.bezierCurveTo(-2, -5, -10, 1, -5, 7);
          ctx.bezierCurveTo(0, 12, 8, 7, 6, 1);
          ctx.closePath();
          ctx.fillStyle = "#80d8ed";
          ctx.fill();
          ctx.strokeStyle = "#4d91ad";
          ctx.lineWidth = 1.7;
          ctx.stroke();
          drawEllipse(1, -1, 1.5, 3, "#eafaff");
          ctx.restore();
        });
        ctx.restore();

        // Sparkle stars on react
        if (phase === "react") {
          for (const q of stars) {
            const st = phaseTime - q.delay;
            if (st < 0) continue;
            const op = smooth(st / 0.12) * (1 - smooth((st - 0.52) / 0.29));
            const rStar = q.r * (0.83 + 0.17 * Math.sin(st * 19 + q.seed));
            withAlpha(op, () => {
              ctx.save();
              ctx.translate(q.x + q.vx * st, q.y - q.vy * st);
              ctx.beginPath();
              ctx.moveTo(0, -rStar);
              ctx.quadraticCurveTo(rStar * 0.11, -rStar * 0.13, rStar * 0.74, 0);
              ctx.quadraticCurveTo(rStar * 0.11, rStar * 0.13, 0, rStar);
              ctx.quadraticCurveTo(-rStar * 0.11, rStar * 0.13, -rStar * 0.74, 0);
              ctx.quadraticCurveTo(-rStar * 0.11, -rStar * 0.13, 0, -rStar);
              ctx.fillStyle = "#ffe192";
              ctx.fill();
              ctx.strokeStyle = "#b98536";
              ctx.lineWidth = 1.1;
              ctx.stroke();
              ctx.restore();
            });
          }
        }
      };

      const syncSize = () => {
        const cssW = canvas.clientWidth || canvas.getBoundingClientRect().width;
        if (cssW <= 0) return;
        const dpr = Math.min(3, window.devicePixelRatio || 1);
        const w = Math.max(W, Math.round(cssW * dpr));
        const h = Math.max(H, Math.round((w * H) / W));
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }
        render();
      };

      const toWorld = (e: PointerEvent): Pt => {
        const r = canvas.getBoundingClientRect();
        return V(((e.clientX - r.left) * W) / r.width, ((e.clientY - r.top) * H) / r.height);
      };

      const onPointerDown = (e: PointerEvent) => {
        if (!images || propsRef.current.disabled || isBusy() || propsRef.current.items.length === 0) return;
        const pos = toWorld(e);
        if (dist(pos, ballAt(mechanicalPull)) > 36) return;
        e.preventDefault();
        pointerId = e.pointerId;
        pointerDownAt = performance.now();
        pointerDownPos = pos;
        canvas.setPointerCapture?.(e.pointerId);
        manual = true;
        manualFinish = false;
        dragEnded = false;
        dragCommit = false;
        dragRequest = projectPull(pos);
        setPhase("anticipate");
      };

      const onPointerMove = (e: PointerEvent) => {
        if (pointerId !== e.pointerId) return;
        dragRequest = projectPull(toWorld(e));
      };

      const onPointerEnd = (e: PointerEvent) => {
        if (pointerId !== e.pointerId) return;
        try {
          canvas.releasePointerCapture?.(e.pointerId);
        } catch {
          // Ignore already-released capture.
        }
        pointerId = null;
        if (manual) {
          const isQuickTap =
            dist(toWorld(e), pointerDownPos) < 10 &&
            performance.now() - pointerDownAt < 280 &&
            mechanicalPull < 0.25;
          if (isQuickTap) {
            const nextWinner = propsRef.current.onRequestWinner();
            if (nextWinner) {
              manual = false;
              manualFinish = false;
              dragEnded = false;
              dragCommit = false;
              pendingWinner = nextWinner;
              propsRef.current.onDrawStart?.();
              if (phase === "drag") setPhase("pull");
              return;
            }
          }
          dragEnded = true;
          dragCommit = Math.max(mechanicalPull, dragRequest) >= THRESHOLD;
          if (phase === "drag") finishManual();
        }
      };

      canvas.addEventListener("pointerdown", onPointerDown);
      canvas.addEventListener("pointermove", onPointerMove);
      canvas.addEventListener("pointerup", onPointerEnd);
      canvas.addEventListener("pointercancel", onPointerEnd);

      const resizeObs = new ResizeObserver(syncSize);
      resizeObs.observe(canvas);

      controllerRef.current = {
        rebuildPaper: () => {
          if (isBusy()) {
            paperDirty = true;
            return;
          }
          paperDirty = false;
          buildPaper();
          reelCacheKey = "";
          if (propsRef.current.winner) {
            const idx = displaySeq.findIndex((i) => i.id === propsRef.current.winner?.id);
            if (idx >= 0) angle = idx * STEP;
          }
          render();
        },
        triggerDraw: (w) => {
          if (!images || isBusy()) return false;
          pendingWinner = w;
          manual = false;
          manualFinish = false;
          propsRef.current.onDrawStart?.();
          setPhase("anticipate");
          return true;
        },
        reset: () => {
          pointerId = null;
          manual = manualFinish = dragEnded = dragCommit = false;
          dragRequest = dragV = manualStartP = manualTime = 0;
          mechanicalPull = reachWeight = leverVel = 0;
          releaseP = 0;
          releaseState = null;
          releaseElapsed = Infinity;
          rootX = drawCenterX;
          rootY = 388;
          rootRot = 0;
          rootVel = V();
          rootAngVel = 0;
          rootScale = 1;
          rootScaleVel = 0;
          pendingWinner = null;
          stars = [];
          omega = 0;
          reelTime = 0;
          angle = 0;
          reelCacheKey = "";
          sway.set();
          lastKnot = null;
          knotVelocity = V();
          knotAcceleration = V();
          cloth.forEach((a, i) => a.set(-0.1 - i * 0.018));
          setPhase("idle");
          render();
        },
        isBusy,
      };

      const tick = (now: number) => {
        if (disposed) return;
        const rawDt = lastFrame ? Math.min(0.05, (now - lastFrame) / 1000) : 1 / 60;
        lastFrame = now;
        acc += rawDt * (propsRef.current.slowMo ? 0.25 : 1);
        let guard = 0;
        while (acc >= DT && guard++ < 24) {
          stepPhysics();
          acc -= DT;
        }
        render();
        rafId = window.requestAnimationFrame(tick);
      };

      buildPaper();
      loadEmberImages()
        .then((loaded) => {
          if (disposed) return;
          images = loaded;
          setAssetsReady(true);
          syncSize();
          notifyPhase();
          rafId = window.requestAnimationFrame(tick);
        })
        .catch(() => {
          if (!disposed) setLoadError(true);
        });

      return () => {
        disposed = true;
        controllerRef.current = null;
        window.cancelAnimationFrame(rafId);
        resizeObs.disconnect();
        canvas.removeEventListener("pointerdown", onPointerDown);
        canvas.removeEventListener("pointermove", onPointerMove);
        canvas.removeEventListener("pointerup", onPointerEnd);
        canvas.removeEventListener("pointercancel", onPointerEnd);
        if (audioCtx) void audioCtx.close().catch(() => {});
      };
    }, []);

    return (
      <div
        className={
          transparent
            ? "relative w-full"
            : "relative w-full overflow-hidden rounded-[22px] bg-surface-container ring-1 ring-foreground/[0.06]"
        }
      >
        <canvas
          ref={canvasRef}
          role="img"
          aria-label="小炭火拉霸抽籤機：可直接拖曳右側紅球拉桿或按下抽一組按鈕"
          className={
            transparent
              ? "block aspect-[800/550] max-h-[52dvh] w-full touch-none select-none cursor-grab drop-shadow-[0_22px_36px_rgba(24,14,8,0.28)] active:cursor-grabbing dark:drop-shadow-[0_26px_44px_rgba(0,0,0,0.58)]"
              : "block aspect-[800/550] w-full touch-none select-none cursor-grab active:cursor-grabbing"
          }
        />
        {!assetsReady && !loadError && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <span className="rounded-full bg-popover/95 px-4 py-2 text-sm text-muted-foreground shadow-lg ring-1 ring-foreground/10">
              小炭火準備中…
            </span>
          </div>
        )}
        {loadError && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center px-4">
            <span className="rounded-full bg-popover/95 px-4 py-2 text-center text-sm text-muted-foreground shadow-lg ring-1 ring-foreground/10">
              圖片載入失敗，請重新整理再試一次。
            </span>
          </div>
        )}
      </div>
    );
  },
);
