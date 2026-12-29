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
  drawOtterFace,
  getTintedOtterSprite,
  loadOtterImages,
  OTTER_RIG_META,
  type OtterPartKey,
} from "@/lib/mascot/otter-meta";
import type { Pt } from "@/lib/mascot/ember-meta";
import type { DrawItem } from "@/lib/mascot/draw-logic";
import type {
  EmberSlotCanvasHandle,
  EmberSlotCanvasProps,
} from "@/components/mascot/EmberSlotCanvas";

const DRAW_W = 800;
const DRAW_H = 550;
const FLOOR = 486;
const PI = Math.PI;
const TAU = PI * 2;
const DT = 1 / 200;
const INK = "#3D2B1F";

const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const smooth = (t: number) => {
  const c = clamp(t);
  return c * c * (3 - 2 * c);
};
const V = (x = 0, y = 0): Pt => ({ x, y });
const add = (a: Pt, b: Pt): Pt => V(a.x + b.x, a.y + b.y);
const sub = (a: Pt, b: Pt): Pt => V(a.x - b.x, a.y - b.y);
const len = (a: Pt) => Math.hypot(a.x, a.y);
const dist = (a: Pt, b: Pt) => len(sub(a, b));
const rot = (a: Pt, r: number): Pt =>
  V(a.x * Math.cos(r) - a.y * Math.sin(r), a.x * Math.sin(r) + a.y * Math.cos(r));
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
  tick(target: number, k = 160, d = 20, dt = DT) {
    this.v += (k * (target - this.x) - d * this.v) * dt;
    this.x += this.v * dt;
    return this.x;
  }
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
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

function drawSparkles(ctx: CanvasRenderingContext2D, stars: StarParticle[], t: number) {
  for (const q of stars) {
    const st = t - q.delay;
    if (st < 0) continue;
    const op = smooth(st / 0.12) * (1 - smooth((st - 0.55) / 0.34));
    if (op <= 0.01) continue;
    const r = q.r * (0.85 + 0.15 * Math.sin(st * 18 + q.seed));
    ctx.save();
    ctx.globalAlpha = op;
    ctx.translate(q.x + q.vx * st, q.y - q.vy * st);
    ctx.beginPath();
    ctx.moveTo(0, -r);
    ctx.quadraticCurveTo(r * 0.12, -r * 0.14, r * 0.78, 0);
    ctx.quadraticCurveTo(r * 0.12, r * 0.14, 0, r);
    ctx.quadraticCurveTo(-r * 0.12, r * 0.14, -r * 0.78, 0);
    ctx.quadraticCurveTo(-r * 0.12, -r * 0.14, 0, -r);
    ctx.fillStyle = "#FFE192";
    ctx.fill();
    ctx.strokeStyle = "#B98536";
    ctx.lineWidth = 1.1;
    ctx.stroke();
    ctx.restore();
  }
}

type CylinderPhase = "idle" | "anticipate" | "shake" | "pop" | "react" | "done";

interface FlyStick {
  mode: "flight" | "settle";
  item: DrawItem;
  x: number;
  y: number;
  vx: number;
  vy: number;
  ang: number;
  angVel: number;
  flightT: number;
  clearedRim: boolean;
  settleX: Spring;
  settleY: Spring;
  settleAng: Spring;
  targetX: number;
  targetY: number;
  targetAng: number;
  settled: boolean;
  launchMouth: Pt;
  launchU: Pt;
}

const cm = OTTER_RIG_META.cylinder_front;
const hm = OTTER_RIG_META.otter_hold_front;
const tm = OTTER_RIG_META.otter_tail;
const sm = OTTER_RIG_META.stick_winner;
const bm = OTTER_RIG_META.body_cheer;

const OTTER_SCALE = 0.88;
const CYL_SCALE = (hm.cylHeight * hm.h * OTTER_SCALE) / cm.h;
const OTTER_REST_X = 468;
const OTTER_REST_Y = FLOOR - 340 * OTTER_SCALE * 0.5;
const CYL_REST_OFFSET = V(
  (hm.cylCenterX - hm.headCenter.x) * hm.w * OTTER_SCALE,
  (hm.cylCenterY - 0.5) * hm.h * OTTER_SCALE,
);

const STICK_FLY_SCALE = 0.72;
const GRAVITY = 1150;
const LINEAR_DRAG = 0.3;
const ANG_DRAG = 0.75;

const PHASE_LABELS: Record<CylinderPhase, string> = {
  idle: "按住籤筒搖晃，或點一下抽一組",
  anticipate: "抓穩籤筒…",
  shake: "用力搖籤筒中…",
  pop: "竹籤飛出來了！",
  react: "抽出來囉",
  done: "抽出來囉",
};

export const OtterCylinderCanvas = forwardRef<EmberSlotCanvasHandle, EmberSlotCanvasProps>(
  function OtterCylinderCanvas(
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

    const handleRef = useRef<EmberSlotCanvasHandle>({
      triggerDraw: () => false,
      reset: () => {},
      isBusy: () => false,
    });

    useImperativeHandle(ref, () => ({
      triggerDraw: (w) => handleRef.current.triggerDraw(w),
      reset: () => handleRef.current.reset(),
      isBusy: () => handleRef.current.isBusy(),
    }));

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d", { alpha: true });
      if (!ctx) return;

      let disposed = false;
      let rafId = 0;
      let images: Record<OtterPartKey, HTMLImageElement> | null = null;
      let audioCtx: AudioContext | null = null;

      let phase: CylinderPhase = "idle";
      let phaseT = 0;
      let simT = 0;
      let lastFrame = 0;
      let acc = 0;
      let shakeEnergy = 0;
      let manual = false;
      let pointerId: number | null = null;
      let lastPointer = V();
      let downPos = V();
      let downAt = 0;
      let clackCooldown = 0;
      let pendingWinner: DrawItem | null = null;
      let settledItem: DrawItem | null = propsRef.current.winner;
      let stars: StarParticle[] = [];
      let lastPose: "hold" | "body_cheer" = "hold";
      let flyStick: FlyStick | null = null;
      let reducedDrawTimer = 0;

      const sticks = Array.from({ length: 7 }, (_, i) => ({
        slot: (i - 3) / 3.4,
        lift: new Spring(0),
        tilt: new Spring((i - 3) * 0.055),
        baseLift: 34 + (i % 3) * 14 + (i === 3 ? 6 : 0),
      }));

      const cylTilt = new Spring(0);
      const cylPosX = new Spring(0);
      const cylPosY = new Spring(0);
      const bodyTilt = new Spring(0);
      const bodyHop = new Spring(0);
      const tailWag = new Spring(0);
      const posePop = new Spring(0);

      const isBusy = () =>
        phase === "anticipate" || phase === "shake" || phase === "pop" || phase === "react";

      const emitPhase = (next: CylinderPhase) => {
        phase = next;
        phaseT = 0;
        propsRef.current.onPhaseChange?.(PHASE_LABELS[next], isBusy());
      };

      const sfx = (kind: "clack" | "grip" | "pop" | "win") => {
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
            const o = audioCtx.createOscillator();
            const g = audioCtx.createGain();
            o.type = type;
            o.frequency.setValueAtTime(f0, now + delay);
            o.frequency.exponentialRampToValueAtTime(Math.max(30, f1), now + delay + dur);
            g.gain.setValueAtTime(0.0001, now + delay);
            g.gain.linearRampToValueAtTime(vol, now + delay + 0.006);
            g.gain.exponentialRampToValueAtTime(0.0001, now + delay + dur);
            o.connect(g);
            g.connect(audioCtx.destination);
            o.start(now + delay);
            o.stop(now + delay + dur + 0.02);
          };
          if (kind === "clack") tone(920 + Math.random() * 240, 380, 0.045, 0.036, "triangle");
          else if (kind === "grip") tone(280, 160, 0.07, 0.04, "triangle");
          else if (kind === "pop") {
            tone(420, 980, 0.14, 0.06, "sine");
            tone(1080, 1520, 0.16, 0.028, "triangle", 0.07);
          } else if (kind === "win") {
            tone(587, 880, 0.18, 0.05, "sine");
            tone(1174, 1568, 0.22, 0.03, "sine", 0.09);
          }
        } catch {
          // Ignore audio permission errors.
        }
      };

      const finishPop = () => {
        if (pendingWinner) {
          settledItem = pendingWinner;
          pendingWinner = null;
          propsRef.current.onDrawSettled(settledItem);
        }
        stars = [
          [-70, -10, 12, -25, 45, 0],
          [50, -35, 10, 22, 55, 0.06],
          [10, -52, 8, 5, 48, 0.1],
          [-115, 18, 8, -32, 30, 0.14],
          [88, 5, 9, 28, 34, 0.08],
        ].map(([ox, oy, r, vx, vy, delay], i) => ({
          x: OTTER_REST_X + ox,
          y: OTTER_REST_Y - 120 + oy,
          r,
          vx,
          vy,
          delay,
          seed: i * 1.7,
        }));
        sfx("win");
        posePop.set(0.08, 3.0);
        emitPhase("react");
      };

      const startPop = () => {
        if (!pendingWinner) pendingWinner = propsRef.current.onRequestWinner();
        if (!pendingWinner) {
          emitPhase("idle");
          return;
        }
        emitPhase("pop");
        shakeEnergy = 1;
        sfx("pop");

        const cylCenter = V(
          OTTER_REST_X + CYL_REST_OFFSET.x + cylPosX.x,
          OTTER_REST_Y + CYL_REST_OFFSET.y + cylPosY.x,
        );
        const ch = cm.h * CYL_SCALE;
        const mouthWorld = add(cylCenter, rot(V(0, (cm.mouthY - 0.5) * ch), cylTilt.x));
        const launchAng = clamp(cylTilt.x - 0.24, -0.4, -0.22);
        const u = V(Math.sin(launchAng), -Math.cos(launchAng));
        const n = V(Math.cos(launchAng), Math.sin(launchAng));
        const vAxial = 760;
        const vTan = -95 + clamp(cylTilt.v * 18, -80, 40);
        const startDist = -34;
        flyStick = {
          mode: "flight",
          item: pendingWinner,
          x: mouthWorld.x + u.x * startDist,
          y: mouthWorld.y + u.y * startDist,
          vx: u.x * vAxial + n.x * vTan,
          vy: u.y * vAxial + n.y * vTan,
          ang: launchAng,
          angVel: -5.35,
          flightT: 0,
          clearedRim: false,
          settleX: new Spring(0),
          settleY: new Spring(0),
          settleAng: new Spring(0),
          targetX: 248,
          targetY: 204,
          targetAng: -PI + 0.16,
          settled: false,
          launchMouth: mouthWorld,
          launchU: u,
        };
        posePop.set(0.06, 2.2);
      };

      const placeSettledStick = (item: DrawItem) => {
        settledItem = item;
        flyStick = {
          mode: "settle",
          item,
          x: 248,
          y: 204,
          vx: 0,
          vy: 0,
          ang: -PI + 0.16,
          angVel: 0,
          flightT: 0.8,
          clearedRim: true,
          settleX: new Spring(248),
          settleY: new Spring(204),
          settleAng: new Spring(-PI + 0.16),
          targetX: 248,
          targetY: 204,
          targetAng: -PI + 0.16,
          settled: true,
          launchMouth: V(284, 290),
          launchU: V(-0.28, -0.96),
        };
        cylTilt.set(-0.02, 0);
        cylPosX.set(-68, 0);
        cylPosY.set(0, 0);
        bodyTilt.set(0, 0);
        lastPose = "body_cheer";
        posePop.set(0, 0);
      };

      const resetAll = () => {
        manual = false;
        pointerId = null;
        pendingWinner = null;
        settledItem = null;
        flyStick = null;
        shakeEnergy = 0;
        reducedDrawTimer = 0;
        stars = [];
        lastPose = "hold";
        cylTilt.set(0, 0);
        cylPosX.set(0, 0);
        cylPosY.set(0, 0);
        bodyTilt.set(0, 0);
        bodyHop.set(0, 0);
        posePop.set(0, 0);
        sticks.forEach((st, i) => {
          st.lift.set(0, 0);
          st.tilt.set((i - 3) * 0.055, 0);
        });
        emitPhase("idle");
      };

      const triggerAutoDraw = (winnerItem: DrawItem): boolean => {
        if (isBusy() || propsRef.current.disabled) return false;
        pendingWinner = winnerItem;
        settledItem = null;
        flyStick = null;
        manual = false;
        shakeEnergy = 0;
        stars = [];
        propsRef.current.onDrawStart?.();
        sfx("grip");
        if (propsRef.current.reduced) {
          reducedDrawTimer = 0.22;
          emitPhase("shake");
        } else {
          emitPhase("anticipate");
        }
        return true;
      };

      handleRef.current = {
        triggerDraw: triggerAutoDraw,
        reset: resetAll,
        isBusy,
      };

      const stepFlyStick = (dt: number) => {
        if (!flyStick) return;
        if (flyStick.mode === "flight") {
          flyStick.flightT += dt;
          const drag = Math.exp(-LINEAR_DRAG * dt);
          flyStick.vx *= drag;
          flyStick.vy = flyStick.vy * drag + GRAVITY * dt;
          flyStick.x += flyStick.vx * dt;
          flyStick.y += flyStick.vy * dt;
          flyStick.angVel *= Math.exp(-ANG_DRAG * dt);
          flyStick.ang += flyStick.angVel * dt;

          const halfLen = sm.h * STICK_FLY_SCALE * 0.5;
          const rel = sub(V(flyStick.x, flyStick.y), flyStick.launchMouth);
          const centerProj = rel.x * flyStick.launchU.x + rel.y * flyStick.launchU.y;
          if (!flyStick.clearedRim && (centerProj - halfLen * 0.72 > 10 || flyStick.flightT > 0.16)) {
            flyStick.clearedRim = true;
          }

          if (
            flyStick.vy > 0 &&
            flyStick.flightT >= 0.44 &&
            (flyStick.y >= 216 || flyStick.flightT >= 0.74)
          ) {
            flyStick.mode = "settle";
            const isFlipped = Math.cos(flyStick.ang) < 0;
            const base = isFlipped ? -PI + 0.16 : -0.16;
            const k = Math.round((flyStick.ang - base) / TAU);
            flyStick.targetAng = base + k * TAU;
            flyStick.targetX = 248;
            flyStick.targetY = 204;
            flyStick.settleX.set(flyStick.x, flyStick.vx * 0.55);
            flyStick.settleY.set(flyStick.y, flyStick.vy * 0.35);
            flyStick.settleAng.set(flyStick.ang, flyStick.angVel * 0.45);
            flyStick.settled = true;
            finishPop();
          }
        } else {
          flyStick.x = flyStick.settleX.tick(flyStick.targetX, 140, 17, dt);
          flyStick.y = flyStick.settleY.tick(flyStick.targetY, 140, 17, dt);
          flyStick.ang = flyStick.settleAng.tick(flyStick.targetAng, 130, 16, dt);
        }
      };

      const stepPhysics = (dt: number) => {
        simT += dt;
        phaseT += dt;
        clackCooldown = Math.max(0, clackCooldown - dt);

        if (propsRef.current.reduced && phase === "shake" && reducedDrawTimer > 0) {
          reducedDrawTimer -= dt;
          if (reducedDrawTimer <= 0 && pendingWinner) {
            const doneWinner = pendingWinner;
            pendingWinner = null;
            placeSettledStick(doneWinner);
            sfx("win");
            propsRef.current.onDrawSettled(doneWinner);
            emitPhase("done");
          }
          return;
        }

        let targetCylRot = 0;
        let targetCylX = 0;
        let targetCylY = 0;
        let targetBodyRot = 0;
        let targetBodyHop = 0;

        if (phase === "anticipate") {
          const u = smooth(phaseT / 0.18);
          targetCylX = -10 * u;
          targetCylY = 6 * u;
          targetCylRot = -0.14 * u;
          targetBodyRot = -0.07 * u;
          if (phaseT >= 0.18) emitPhase("shake");
        } else if (phase === "shake" && !manual) {
          const beat = Math.sin(phaseT * 19.5);
          const beatY = Math.sin(phaseT * 39);
          targetCylRot = beat * 0.24;
          targetCylX = beat * 12;
          targetCylY = beatY * 10;
          targetBodyRot = beat * 0.08;
          targetBodyHop = Math.abs(beat) * 6;
          shakeEnergy = clamp(phaseT / 1.05);
          if (Math.abs(beatY) > 0.85 && clackCooldown <= 0) {
            sfx("clack");
            clackCooldown = 0.095;
            sticks.forEach((st) => {
              st.lift.v += 180 + Math.random() * 240;
              st.tilt.v += (Math.random() - 0.5) * 4.5;
            });
          }
          if (phaseT >= 1.08) startPop();
        } else if (phase === "shake" && manual) {
          shakeEnergy = Math.max(0, shakeEnergy - dt * 0.18);
          targetCylRot = clamp(cylPosX.x * 0.006, -0.32, 0.32);
          targetBodyRot = targetCylRot * 0.32;
          if (shakeEnergy >= 1) {
            manual = false;
            startPop();
          }
        } else if (phase === "pop") {
          targetCylX = -62;
          targetCylRot = -0.18 * (1 - smooth(phaseT / 0.35)) - 0.03;
          targetBodyHop = 18 * Math.sin(clamp(phaseT / 0.35) * PI);
        } else if (phase === "react") {
          targetCylX = -68;
          targetCylRot = -0.03;
          const u = clamp(phaseT / 0.65);
          targetBodyHop = 4 * u * (1 - u) * 56;
          if (phaseT >= 0.95) emitPhase("done");
        } else if (phase === "done") {
          targetCylX = -68;
          targetCylRot = -0.02;
          shakeEnergy = Math.max(0, shakeEnergy - dt * 1.4);
        } else {
          shakeEnergy = Math.max(0, shakeEnergy - dt * 1.8);
        }

        stepFlyStick(dt);

        if (!manual) {
          cylTilt.tick(targetCylRot, 260, 18, dt);
          cylPosX.tick(targetCylX, 240, 20, dt);
          cylPosY.tick(targetCylY, 260, 20, dt);
        } else {
          cylTilt.tick(targetCylRot, 220, 18, dt);
        }
        bodyTilt.tick(targetBodyRot, 200, 18, dt);
        bodyHop.tick(targetBodyHop, 260, 22, dt);
        posePop.tick(0, 220, 16, dt);
        tailWag.tick(
          Math.sin(simT * (phase === "shake" ? 12 : 3.2)) * (phase === "shake" ? 0.32 : 0.14) -
            bodyTilt.x * 0.8,
          120,
          14,
          dt,
        );

        sticks.forEach((st, i) => {
          st.lift.tick(0, 220, 14, dt);
          st.tilt.tick((i - 3) * 0.055 + cylTilt.x * 0.28, 140, 14, dt);
        });
      };

      const drawFlyStickSprite = (fs: FlyStick) => {
        if (!images) return;
        const wsImg = getTintedOtterSprite(images, "stick_winner", fs.item.colorHex);
        const sw = sm.w * STICK_FLY_SCALE;
        const sh = sm.h * STICK_FLY_SCALE;
        ctx.save();
        ctx.translate(fs.x, fs.y);
        ctx.rotate(fs.ang);
        if (fs.clearedRim) {
          ctx.shadowColor = "rgba(0,0,0,0.22)";
          ctx.shadowBlur = 14;
          ctx.shadowOffsetY = 6;
        }
        ctx.drawImage(wsImg, -sw / 2, -sh / 2, sw, sh);
        ctx.restore();
      };

      const drawShadow = (x: number, y: number, rx: number, ry: number, a: number) => {
        ctx.save();
        ctx.translate(x, y);
        ctx.scale(rx, ry);
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
        g.addColorStop(0, `rgba(42,24,12,${a})`);
        g.addColorStop(1, "rgba(42,24,12,0)");
        ctx.fillStyle = g;
        ctx.fillRect(-1, -1, 2, 2);
        ctx.restore();
      };

      const render = () => {
        if (!canvas.width || !images) return;
        const imgs = images;
        const dark = propsRef.current.theme === "dark";
        const isTransparent = Boolean(propsRef.current.transparent);
        ctx.setTransform(canvas.width / DRAW_W, 0, 0, canvas.height / DRAW_H, 0, 0);
        ctx.clearRect(0, 0, DRAW_W, DRAW_H);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";

        if (!isTransparent) {
          const bg = ctx.createRadialGradient(400, 230, 20, 400, 275, 510);
          bg.addColorStop(0, dark ? "#2C2826" : "#FFFAF2");
          bg.addColorStop(1, dark ? "#161A1E" : "#EFE6D8");
          ctx.fillStyle = bg;
          ctx.fillRect(0, 0, DRAW_W, DRAW_H);
        }

        // Strict 3-way color separation: Otter's shell charm ALWAYS follows user's own group color.
        const userAccent = propsRef.current.accentHex || "#F97316";
        const isHolding = phase === "idle" || phase === "anticipate" || phase === "shake";
        const activeWinner = settledItem ?? propsRef.current.winner;
        const isCheering = (phase === "react" || phase === "done") && Boolean(activeWinner);
        const breathe = Math.sin(simT * 2.4);

        if (isHolding) {
          if (lastPose !== "hold") {
            lastPose = "hold";
            posePop.set(0.05, 2.0);
          }
          const cx = OTTER_REST_X + cylPosX.x * 0.65;
          const cy = OTTER_REST_Y + cylPosY.x * 0.45 - bodyHop.x;
          const sx = OTTER_SCALE * (1 - 0.008 * breathe - posePop.x * 0.5);
          const sy = OTTER_SCALE * (1 + 0.01 * breathe + posePop.x * 0.7);
          const r = cylTilt.x * 0.6 + bodyTilt.x * 0.35;
          const drawX = -hm.w * hm.headCenter.x;
          const drawY = -hm.h * 0.5;
          const anchor = (pt: Pt) =>
            add(
              V(cx, cy),
              rot(V((pt.x - hm.headCenter.x) * hm.w * sx, (pt.y - 0.5) * hm.h * sy), r),
            );

          const barrelGroundX = cx + (hm.cylCenterX - hm.headCenter.x) * hm.w * sx * 0.55;
          drawShadow(barrelGroundX, FLOOR + 3, 152, 15, 0.25);

          // 1. Tail wagging behind Otter's right hip
          const tr = anchor(hm.tailRoot);
          const tp = local(tm, tm.root);
          ctx.save();
          ctx.translate(tr.x - 10, tr.y - 4);
          ctx.rotate(r - 0.08 + tailWag.x);
          ctx.scale(OTTER_SCALE * 0.72, OTTER_SCALE * 0.72);
          ctx.drawImage(images.otter_tail, -tp.x, -tp.y, tm.w, tm.h);
          ctx.restore();

          // 2. Coupled hold transform for barrel back + 7 plain sticks + otter_hold_front
          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate(r);
          ctx.scale(sx, sy);
          ctx.drawImage(images.otter_hold_back, drawX, drawY, hm.w, hm.h);

          // 3. All 7 plain bamboo sticks rattling inside barrel mouth (zero spoiler!)
          const mouthX = drawX + hm.mouthCenterX * hm.w;
          const mouthY = drawY + hm.mouthY * hm.h;
          const mouthW = hm.mouthWidth * hm.w;
          ctx.save();
          ctx.beginPath();
          ctx.rect(mouthX - mouthW * 0.75, drawY - 120, mouthW * 1.5, 120 + (hm.frontLipY + 0.24) * hm.h);
          ctx.clip();
          sticks.forEach((st) => {
            const sxPos = mouthX + st.slot * (mouthW * 0.34);
            const sw = OTTER_RIG_META.stick_plain.w * 0.62;
            const sh = OTTER_RIG_META.stick_plain.h * 0.64;
            const lift = st.baseLift * 0.92 + clamp(st.lift.x, -10, 40);
            ctx.save();
            ctx.translate(sxPos, mouthY - lift + sh * 0.44);
            ctx.rotate(st.tilt.x);
            ctx.drawImage(imgs.stick_plain, -sw / 2, -sh / 2, sw, sh);
            ctx.restore();
          });
          ctx.restore();

          // 4. Seamless Otter + waist-hugging paws + untinted wood barrel (only shell charm tinted)
          const holdImg = getTintedOtterSprite(images, "otter_hold_front", userAccent);
          ctx.drawImage(holdImg, drawX, drawY, hm.w, hm.h);
          ctx.restore();

          // 5. Procedural face on blank cream muzzle
          const facePt = anchor(hm.faceCenter);
          const expr = phase === "shake" ? "squint" : "normal";
          ctx.save();
          ctx.translate(facePt.x + 4, facePt.y);
          ctx.rotate(r);
          ctx.scale(sx * 0.84, sy * 0.84);
          drawOtterFace(ctx, expr, simT, -2.0, dark);
          ctx.restore();
          return;
        }

        // Release / Cheer states: body_cheer + separate natural wood cylinder + ballistic stick
        if (lastPose !== "body_cheer") {
          lastPose = "body_cheer";
          posePop.set(0.085, 2.8);
        }
        const cx = OTTER_REST_X;
        const cy = OTTER_REST_Y - bodyHop.x;
        const sx = OTTER_SCALE * (1 - 0.008 * breathe - posePop.x * 0.65);
        const sy = OTTER_SCALE * (1 + 0.01 * breathe + posePop.x);
        const r = bodyTilt.x;

        const drawBodyX = -bm.w * bm.headCenter.x;
        const drawBodyY = -bm.h * 0.5;
        const anchor = (pt: Pt) =>
          add(
            V(cx, cy),
            rot(V((pt.x - bm.headCenter.x) * bm.w * sx, (pt.y - 0.5) * bm.h * sy), r),
          );

        const cylCenter = V(
          OTTER_REST_X + CYL_REST_OFFSET.x + cylPosX.x,
          OTTER_REST_Y + CYL_REST_OFFSET.y + cylPosY.x,
        );
        const cr = cylTilt.x;

        drawShadow(cx, FLOOR + 2, 92 * (1 - bodyHop.x / 260), 14, 0.24);
        drawShadow(cylCenter.x, FLOOR + 4, 88, 13, 0.27);

        // 1. Tail
        const tr = anchor(bm.tailRoot);
        const tp = local(tm, tm.root);
        ctx.save();
        ctx.translate(tr.x - 10, tr.y - 6);
        ctx.rotate(r - 0.08 + tailWag.x);
        ctx.scale(OTTER_SCALE * 0.72, OTTER_SCALE * 0.72);
        ctx.drawImage(images.otter_tail, -tp.x, -tp.y, tm.w, tm.h);
        ctx.restore();

        // 2. Seamless body_cheer (shell charm stays locked to user's own group)
        const bodyImg = getTintedOtterSprite(images, "body_cheer", userAccent);
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(r);
        ctx.scale(sx, sy);
        ctx.drawImage(bodyImg, drawBodyX, drawBodyY, bm.w, bm.h);
        ctx.restore();

        // 3. Procedural face
        const facePt = anchor(bm.faceCenter);
        ctx.save();
        ctx.translate(facePt.x, facePt.y);
        ctx.rotate(r);
        ctx.scale(sx * 0.88, sy * 0.88);
        drawOtterFace(ctx, isCheering ? "happy" : "panic", simT, 0, dark);
        ctx.restore();

        // 4. Separate natural wood cylinder back
        const cw = cm.w * CYL_SCALE;
        const ch = cm.h * CYL_SCALE;
        ctx.save();
        ctx.translate(cylCenter.x, cylCenter.y);
        ctx.rotate(cr);
        ctx.drawImage(images.cylinder_back, -cw / 2, -ch / 2, cw, ch);

        // 5. 6 remaining plain sticks inside cylinder
        ctx.save();
        ctx.beginPath();
        ctx.rect(-cw * 0.65, -ch * 1.35, cw * 1.3, ch * 1.35 + (cm.frontLipY - 0.5) * ch + 30);
        ctx.clip();
        const mouthY = (cm.mouthY - 0.5) * ch;
        sticks.forEach((st, i) => {
          if (flyStick && i === 3) return;
          const sxPos = st.slot * (cm.mouthWidth * cw * 0.36);
          const sw = OTTER_RIG_META.stick_plain.w * 0.54;
          const sh = OTTER_RIG_META.stick_plain.h * 0.58;
          const lift = st.baseLift + clamp(st.lift.x, -12, 42);
          ctx.save();
          ctx.translate(sxPos, mouthY - lift + sh * 0.45);
          ctx.rotate(st.tilt.x);
          ctx.drawImage(imgs.stick_plain, -sw / 2, -sh / 2, sw, sh);
          ctx.restore();
        });

        // 5.5 Winning stick occluded inside cylinder before colored end clears rim
        if (flyStick && !flyStick.clearedRim) {
          ctx.restore();
          ctx.save();
          ctx.beginPath();
          ctx.rect(-cw * 0.65, -ch * 1.5, cw * 1.3, ch * 1.5 + (cm.frontLipY - 0.5) * ch + 30);
          ctx.clip();
          ctx.rotate(-cr);
          ctx.translate(-cylCenter.x, -cylCenter.y);
          drawFlyStickSprite(flyStick);
          ctx.restore();
        } else {
          ctx.restore();
        }

        // 6. Cylinder front — ALWAYS natural wood + warm dark-brown leather hoop
        ctx.drawImage(images.cylinder_front, -cw / 2, -ch / 2, cw, ch);
        ctx.restore();

        // 7. Winning stick in foreground after clearing rim
        if (flyStick && flyStick.clearedRim) {
          drawFlyStickSprite(flyStick);
        }

        // 8. Floating wooden fortune slip card
        if (flyStick && flyStick.settled && activeWinner) {
          ctx.save();
          const slipW = 224;
          const slipH = 62;
          const px = clamp(flyStick.x - slipW * 0.56, 20, DRAW_W - slipW - 20);
          const py = Math.max(16, flyStick.y - sm.h * STICK_FLY_SCALE * 0.5 - slipH - 12);
          ctx.shadowColor = "rgba(0,0,0,0.22)";
          ctx.shadowBlur = 18;
          ctx.shadowOffsetY = 8;
          ctx.fillStyle = "#FFF7E6";
          ctx.strokeStyle = INK;
          ctx.lineWidth = 2.6;
          drawRoundedRect(ctx, px, py, slipW, slipH, 16);
          ctx.fill();
          ctx.stroke();
          ctx.shadowColor = "transparent";
          ctx.fillStyle = activeWinner.colorHex;
          ctx.beginPath();
          ctx.arc(px + 20, py + 31, 6, 0, TAU);
          ctx.fill();
          ctx.fillStyle = "#7D6252";
          ctx.font = "600 12px Microsoft JhengHei, PingFang TC, sans-serif";
          ctx.textAlign = "left";
          ctx.textBaseline = "middle";
          ctx.fillText(activeWinner.groupLabel || "抽中項目", px + 34, py + 21);
          ctx.fillStyle = INK;
          ctx.font = "700 16px Microsoft JhengHei, PingFang TC, sans-serif";
          const displayLabel =
            activeWinner.label.length > 10
              ? `${activeWinner.label.slice(0, 10)}…`
              : activeWinner.label;
          ctx.fillText(displayLabel, px + 34, py + 42);
          ctx.restore();
        }

        if (phase === "react" || phase === "done") drawSparkles(ctx, stars, phaseT);
      };

      const toWorld = (e: PointerEvent) => {
        const r = canvas.getBoundingClientRect();
        return V(((e.clientX - r.left) * DRAW_W) / r.width, ((e.clientY - r.top) * DRAW_H) / r.height);
      };

      const onPointerDown = (e: PointerEvent) => {
        if (propsRef.current.disabled || isBusy()) return;
        if (phase !== "idle" && phase !== "done") return;
        const p = toWorld(e);
        const cylCenter = V(OTTER_REST_X + CYL_REST_OFFSET.x, OTTER_REST_Y + CYL_REST_OFFSET.y);
        if (dist(p, cylCenter) > 135) return;
        const nextWinner = propsRef.current.onRequestWinner();
        if (!nextWinner) return;

        pointerId = e.pointerId;
        lastPointer = p;
        downPos = p;
        downAt = performance.now();
        canvas.setPointerCapture?.(e.pointerId);
        pendingWinner = nextWinner;
        settledItem = null;
        flyStick = null;
        stars = [];
        propsRef.current.onDrawStart?.();
        sfx("grip");
        manual = true;
        shakeEnergy = 0.08;
        emitPhase("shake");
      };

      const onPointerMove = (e: PointerEvent) => {
        if (pointerId !== e.pointerId || !manual) return;
        const p = toWorld(e);
        const dx = p.x - lastPointer.x;
        const dy = p.y - lastPointer.y;
        lastPointer = p;
        cylPosX.x = clamp(cylPosX.x + dx * 0.65, -42, 42);
        cylPosY.x = clamp(cylPosY.x + dy * 0.5, -28, 28);
        const spd = Math.hypot(dx, dy);
        if (spd > 2.2) {
          shakeEnergy = clamp(shakeEnergy + spd * 0.011);
          if (spd > 6 && clackCooldown <= 0) {
            sfx("clack");
            clackCooldown = 0.09;
            sticks.forEach((st) => {
              st.lift.v += 130 + spd * 6;
              st.tilt.v += (Math.random() - 0.5) * 3.5;
            });
          }
        }
      };

      const onPointerUp = (e: PointerEvent) => {
        if (pointerId !== e.pointerId) return;
        try {
          canvas.releasePointerCapture?.(e.pointerId);
        } catch {
          // Ignore already-released capture.
        }
        pointerId = null;
        const quickTap = dist(toWorld(e), downPos) < 12 && performance.now() - downAt < 280;
        if (quickTap && pendingWinner) {
          manual = false;
          if (propsRef.current.reduced) {
            reducedDrawTimer = 0.22;
            emitPhase("shake");
          } else {
            emitPhase("anticipate");
          }
          return;
        }
        if (manual) {
          manual = false;
          if (shakeEnergy >= 0.72) {
            startPop();
          } else {
            pendingWinner = null;
            emitPhase("idle");
          }
        }
      };

      const syncSize = () => {
        const cssW = canvas.clientWidth || DRAW_W;
        const dpr = Math.min(2.5, window.devicePixelRatio || 1);
        const w = Math.max(DRAW_W, Math.round(cssW * dpr));
        const h = Math.round((w * DRAW_H) / DRAW_W);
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
      loadOtterImages()
        .then((loaded) => {
          if (disposed) return;
          images = loaded;
          setReady(true);
          if (propsRef.current.winner) {
            placeSettledStick(propsRef.current.winner);
          } else {
            emitPhase("idle");
          }
          rafId = window.requestAnimationFrame(loop);
        })
        .catch((err) => {
          if (disposed) return;
          setLoadError(err instanceof Error ? err.message : "無法載入海獺籤筒素材");
        });

      return () => {
        disposed = true;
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
          aria-label="海獺抱籤筒互動抽籤"
          data-testid="otter-cylinder-canvas"
          className={`block aspect-[800/550] w-full touch-none select-none ${
            disabled ? "cursor-default" : "cursor-grab active:cursor-grabbing"
          } ${ready ? "opacity-100" : "opacity-0"} transition-opacity duration-200`}
        />
      </div>
    );
  },
);
