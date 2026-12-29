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
  drawShimaBirdWithTail,
  drawShimaSparkle,
  getTintedShimaSprite,
  loadShimaImages,
  pickShimaFlapPose,
  SHIMA_RIG_META,
  type ShimaBodyPoseKey,
  type ShimaPartKey,
} from "@/lib/mascot/shima-enaga-meta";
import type { DrawItem } from "@/lib/mascot/draw-logic";
import type { EmberExpression } from "@/lib/mascot/ember-dialogue";
import type {
  EmberSlotCanvasHandle,
  EmberSlotCanvasProps,
} from "@/components/mascot/EmberSlotCanvas";

const W = 820;
const H = 540;
const DT = 1 / 200;
const BRANCH_POS = { x: 88, y: 24, w: 320 };
const BELL_H = 148;
const TAG_H = 142;

type ChimePhase = "idle" | "flap" | "flutter" | "done";

const PHASE_LABELS: Record<ChimePhase, string> = {
  idle: "輕甩風鈴或點一下吹風抽籤",
  flap: "小雪球拍翅吹風中…",
  flutter: "籤牌飄下來囉…",
  done: "抽籤完成",
};

interface HangingTag {
  restAngle: number;
  angle: number;
  vel: number;
  attached: boolean;
  lenScale: number;
}

interface WinnerTagState {
  item: DrawItem;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  angVel: number;
  flutterPhase: number;
  settled: boolean;
  scale: number;
}

interface WindGust {
  x: number;
  y: number;
  vx: number;
  life: number;
  maxLife: number;
  amp: number;
}

export const ShimaChimeCanvas = forwardRef<EmberSlotCanvasHandle, EmberSlotCanvasProps>(
  function ShimaChimeCanvas(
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
    const prefersReducedMotion = Boolean(useReducedMotion());
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const [loaded, setLoaded] = useState(false);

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

    const apiRef = useRef<{
      triggerDraw: (item: DrawItem) => boolean;
      reset: () => void;
      isBusy: () => boolean;
    }>({
      triggerDraw: () => false,
      reset: () => {},
      isBusy: () => false,
    });

    useImperativeHandle(
      ref,
      () => ({
        triggerDraw: (item: DrawItem) => apiRef.current.triggerDraw(item),
        reset: () => apiRef.current.reset(),
        isBusy: () => apiRef.current.isBusy(),
      }),
      [],
    );

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      let disposed = false;
      let rafId = 0;
      let images: Record<ShimaPartKey, HTMLImageElement> | null = null;
      let audioCtx: AudioContext | null = null;

      let phase: ChimePhase = "idle";
      let phaseT = 0;
      let simTime = 0;
      let lastFrame = 0;
      let acc = 0;
      let branchFlex = 0;
      let branchVel = 0;
      let bellAngle = 0;
      let bellVel = 0;
      let birdX = 605;
      let birdY = 462;
      let birdVx = 0;
      let birdVy = 0;
      let flapPhase = 0;
      let lastGustBeat = -1;
      let tailAngle = 0;
      let tailVel = 0;
      let pose: ShimaBodyPoseKey = "bird_idle";
      let expr: EmberExpression = "normal";
      let pingCooldown = 0;
      let pendingWinner: DrawItem | null = null;
      let winnerTag: WinnerTagState | null = null;
      let windGusts: WindGust[] = [];
      let dragging = false;
      let dragLastX = 0;
      let pointerDownX = 0;
      let pointerDownY = 0;
      let dragMoved = false;

      const tags: HangingTag[] = [-0.2, -0.1, 0.0, 0.1, 0.2].map((rest, i) => ({
        restAngle: rest,
        angle: rest,
        vel: 0,
        attached: true,
        lenScale: 0.96 + (i % 2) * 0.04,
      }));

      const emitPhase = (next: ChimePhase) => {
        phase = next;
        const busy = next === "flap" || next === "flutter";
        propsRef.current.onPhaseChange?.(PHASE_LABELS[next], busy);
      };

      const playChimePing = (pitchMul = 1, gainPeak = 0.085) => {
        if (!propsRef.current.soundEnabled) return;
        try {
          if (!audioCtx) {
            const Ctor =
              window.AudioContext ||
              (window as unknown as { webkitAudioContext?: typeof AudioContext })
                .webkitAudioContext;
            if (!Ctor) return;
            audioCtx = new Ctor();
          }
          if (audioCtx.state === "suspended") {
            void audioCtx.resume();
          }
          const now = audioCtx.currentTime;
          const osc = audioCtx.createOscillator();
          const osc2 = audioCtx.createOscillator();
          const g = audioCtx.createGain();
          osc.type = "sine";
          osc2.type = "triangle";
          osc.frequency.setValueAtTime(1568 * pitchMul, now);
          osc2.frequency.setValueAtTime(3136 * pitchMul, now);
          g.gain.setValueAtTime(0.0001, now);
          g.gain.exponentialRampToValueAtTime(gainPeak, now + 0.015);
          g.gain.exponentialRampToValueAtTime(0.0001, now + 1.15);
          osc.connect(g);
          osc2.connect(g);
          g.connect(audioCtx.destination);
          osc.start(now);
          osc2.start(now);
          osc.stop(now + 1.2);
          osc2.stop(now + 1.2);
        } catch {
          // Ignore WebAudio restrictions cleanly.
        }
      };

      const getChimeKinematics = () => {
        const bm = SHIMA_RIG_META.branch;
        const cm = SHIMA_RIG_META.chime_bell;
        const bScale = BRANCH_POS.w / bm.w;
        const bh = bm.h * bScale;
        const pivotX = BRANCH_POS.x + bm.chimeAttach.x * BRANCH_POS.w;
        const pivotY = BRANCH_POS.y + bm.chimeAttach.y * bh + branchFlex;
        const cScale = BELL_H / cm.h;
        const cw = cm.w * cScale;
        const ch = BELL_H;
        const dxHook = (cm.bottomHook.x - cm.topPivot.x) * cw;
        const dyHook = (cm.bottomHook.y - cm.topPivot.y) * ch;
        const cosB = Math.cos(bellAngle);
        const sinB = Math.sin(bellAngle);
        return {
          bh,
          pivotX,
          pivotY,
          cw,
          ch,
          hookX: pivotX + dxHook * cosB - dyHook * sinB,
          hookY: pivotY + dxHook * sinB + dyHook * cosB,
        };
      };

      const resetState = () => {
        phaseT = 0;
        winnerTag = null;
        pendingWinner = null;
        windGusts = [];
        lastGustBeat = -1;
        bellAngle = 0;
        bellVel = 0;
        branchFlex = 0;
        branchVel = 0;
        pose = "bird_idle";
        expr = "normal";
        for (const t of tags) {
          t.attached = true;
          t.angle = t.restAngle;
          t.vel = 0;
        }
        emitPhase("idle");
      };

      const settleWinnerNow = (item: DrawItem) => {
        tags[2].attached = false;
        winnerTag = {
          item,
          x: 170,
          y: 392,
          vx: 0,
          vy: 0,
          angle: -0.04,
          angVel: 0,
          flutterPhase: 0,
          settled: true,
          scale: 1.24,
        };
        windGusts = [];
        pose = "bird_cheer";
        expr = "happy";
        phaseT = 0;
        emitPhase("done");
        playChimePing(1.5, 0.085);
        propsRef.current.onDrawSettled(item);
      };

      const triggerDraw = (item: DrawItem): boolean => {
        if (phase === "flap" || phase === "flutter") return false;
        propsRef.current.onDrawStart?.();
        if (propsRef.current.reduced) {
          for (const t of tags) {
            t.attached = true;
            t.angle = t.restAngle;
            t.vel = 0;
          }
          settleWinnerNow(item);
          return true;
        }
        for (const t of tags) {
          t.attached = true;
          t.angle = t.restAngle;
          t.vel = 0;
        }
        winnerTag = null;
        windGusts = [];
        lastGustBeat = -1;
        pendingWinner = item;
        phaseT = 0;
        pose = "bird_flap";
        expr = "squint";
        emitPhase("flap");
        return true;
      };

      apiRef.current = {
        triggerDraw,
        reset: resetState,
        isBusy: () => phase === "flap" || phase === "flutter",
      };

      const releaseWinnerTag = () => {
        const kin = getChimeKinematics();
        const item = pendingWinner;
        if (!item) {
          resetState();
          return;
        }
        tags[2].attached = false;
        winnerTag = {
          item,
          x: kin.hookX,
          y: kin.hookY + 12,
          vx: -62,
          vy: -36,
          angle: bellAngle + 0.14,
          angVel: 1.6,
          flutterPhase: 0,
          settled: false,
          scale: 1.0,
        };
        phaseT = 0;
        pose = "bird_idle";
        expr = "curious";
        emitPhase("flutter");
        playChimePing(1.26, 0.1);
      };

      const step = (dt: number) => {
        simTime += dt;
        if (pingCooldown > 0) pingCooldown -= dt;

        branchVel += (-branchFlex * 140 - branchVel * 14) * dt;
        branchFlex += branchVel * dt;

        const breeze = propsRef.current.reduced
          ? 0
          : Math.sin(simTime * 0.9) * 0.03 + Math.sin(simTime * 1.7) * 0.015;
        let windForce = 0;

        if (phase === "flap") {
          phaseT += dt;
          flapPhase += dt * 11.5;
          pose = pickShimaFlapPose(flapPhase);
          const gustEnv = Math.sin(Math.min(1, phaseT / 1.25) * Math.PI);
          const downBoost = Math.floor(flapPhase) % 4 === 2 ? 1.35 : 0.85;
          windForce = 10.5 * (0.45 + 0.85 * gustEnv) * downBoost;
          const beatIdx = Math.floor(flapPhase / 2);
          if (beatIdx !== lastGustBeat && Math.floor(flapPhase) % 4 === 2) {
            lastGustBeat = beatIdx;
            for (let k = 0; k < 2; k++) {
              windGusts.push({
                x: birdX - 72 - k * 14,
                y: birdY - 120 + (Math.random() - 0.5) * 62,
                vx: -290 - Math.random() * 140,
                life: 0,
                maxLife: 0.72 + Math.random() * 0.25,
                amp: 6 + Math.random() * 8,
              });
            }
          }
          if (phaseT > 0.3 && pingCooldown <= 0 && Math.abs(bellAngle) > 0.16) {
            playChimePing(0.95 + Math.random() * 0.28, 0.075);
            pingCooldown = 0.28;
          }
          if (phaseT >= 1.28) {
            lastGustBeat = -1;
            releaseWinnerTag();
          }
        } else if (phase === "flutter" || phase === "done") {
          phaseT += dt;
        }

        const bellAcc = -24 * (bellAngle - breeze) - 2.3 * bellVel + windForce;
        bellVel += bellAcc * dt;
        bellAngle = Math.max(-0.78, Math.min(0.78, bellAngle + bellVel * dt));

        for (const t of tags) {
          if (!t.attached) continue;
          const target = t.restAngle + bellAngle * 0.32;
          const coupling = -bellAcc * 0.18;
          const accTag = -32 * (t.angle - target) - 3.6 * t.vel + coupling + windForce * 0.26;
          t.vel += accTag * dt;
          t.angle = Math.max(-0.98, Math.min(0.98, t.angle + t.vel * dt));
        }

        for (let i = windGusts.length - 1; i >= 0; i--) {
          const g = windGusts[i];
          g.life += dt;
          g.x += g.vx * dt;
          g.y += Math.sin(g.life * 12) * g.amp * dt;
          if (g.life >= g.maxLife) windGusts.splice(i, 1);
        }

        if (winnerTag && !winnerTag.settled) {
          winnerTag.flutterPhase += dt * 4.8;
          const targetX = 170;
          const targetY = 392;
          const sway = Math.sin(winnerTag.flutterPhase) * 95;
          const gx = (targetX - winnerTag.x) * 3.8 + sway;
          const dragX = -winnerTag.vx * 3.4;
          const dragY = -winnerTag.vy * 1.9;
          winnerTag.vx += (gx + dragX) * dt;
          winnerTag.vy += (158 + dragY) * dt;
          winnerTag.x += winnerTag.vx * dt;
          winnerTag.y += winnerTag.vy * dt;
          const targetAng = Math.sin(winnerTag.flutterPhase - 0.5) * 0.34;
          winnerTag.angVel += ((targetAng - winnerTag.angle) * 26 - winnerTag.angVel * 5.2) * dt;
          winnerTag.angle += winnerTag.angVel * dt;
          winnerTag.scale = Math.min(1.24, winnerTag.scale + dt * 0.22);

          if (winnerTag.y >= targetY) {
            winnerTag.y = targetY;
            winnerTag.vx = 0;
            winnerTag.vy = 0;
            winnerTag.angVel = 0;
            winnerTag.angle = -0.04;
            winnerTag.settled = true;
            winnerTag.scale = 1.24;
            const settledItem = winnerTag.item;
            pendingWinner = null;
            phaseT = 0;
            pose = "bird_cheer";
            expr = "happy";
            emitPhase("done");
            playChimePing(1.5, 0.085);
            propsRef.current.onDrawSettled(settledItem);
          }
        }

        const targetBirdX = phase === "flap" ? 545 : 605;
        const flapLift = Math.sin(flapPhase * Math.PI * 0.5 - 0.7) * 11;
        const targetBirdY =
          phase === "flap"
            ? 348 + flapLift
            : phase === "done"
              ? 458 - Math.abs(Math.sin(phaseT * 6.5)) * (phaseT < 1.2 ? 22 : 6)
              : 462;
        const oldVy = birdVy;
        birdVx += ((targetBirdX - birdX) * 55 - birdVx * 10) * dt;
        birdVy += ((targetBirdY - birdY) * 55 - birdVy * 10) * dt;
        birdX += birdVx * dt;
        birdY += birdVy * dt;

        const birdAy = (birdVy - oldVy) / Math.max(0.001, dt);
        const tailTarget =
          phase === "flap"
            ? Math.sin(simTime * 18) * 0.24 - 0.06
            : phase === "done"
              ? Math.sin(simTime * 9) * 0.16 + 0.05
              : Math.sin(simTime * 2.1) * 0.08;
        tailVel += ((tailTarget - tailAngle) * 120 - tailVel * 11 - birdAy * 0.0005) * dt;
        tailAngle = Math.max(-0.52, Math.min(0.52, tailAngle + tailVel * dt));
      };

      const render = () => {
        if (!images) return;
        const imgs = images;
        const dpr = Math.min(2.5, window.devicePixelRatio || 1);
        const targetW = Math.round(W * dpr);
        const targetH = Math.round(H * dpr);
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, W, H);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = "high";

        const isDark = propsRef.current.theme === "dark";
        if (!propsRef.current.transparent) {
          const bg = ctx.createLinearGradient(0, 0, 0, H);
          if (isDark) {
            bg.addColorStop(0, "#1A2128");
            bg.addColorStop(1, "#0F1418");
          } else {
            bg.addColorStop(0, "#FFFBF3");
            bg.addColorStop(1, "#F1E8DB");
          }
          ctx.fillStyle = bg;
          ctx.fillRect(0, 0, W, H);
        }

        // Ground shadow band
        ctx.fillStyle = isDark ? "rgba(0,0,0,0.34)" : "rgba(130,98,70,0.09)";
        ctx.beginPath();
        ctx.ellipse(410, 474, 320, 22, 0, 0, Math.PI * 2);
        ctx.fill();

        const kin = getChimeKinematics();

        // 1. Plain washi tags hanging from chime bottom ring (never tinted)
        const tm = SHIMA_RIG_META.tag_plain;
        const tagScale = TAG_H / tm.h;
        const tagW = tm.w * tagScale;
        for (const t of tags) {
          if (!t.attached) continue;
          ctx.save();
          ctx.translate(kin.hookX, kin.hookY);
          ctx.rotate(t.angle);
          ctx.scale(t.lenScale, t.lenScale);
          ctx.drawImage(imgs.tag_plain, -tm.topHook.x * tagW, -tm.topHook.y * TAG_H, tagW, TAG_H);
          ctx.restore();
        }

        // 2. Wind chime bell pivoting at topPivot on branch knot (never tinted)
        const cm = SHIMA_RIG_META.chime_bell;
        ctx.save();
        ctx.translate(kin.pivotX, kin.pivotY);
        ctx.rotate(bellAngle);
        ctx.drawImage(
          imgs.chime_bell,
          -cm.topPivot.x * kin.cw,
          -cm.topPivot.y * kin.ch,
          kin.cw,
          kin.ch,
        );
        ctx.restore();

        // 3. Natural honey-wood branch + olive leaves (never tinted)
        ctx.save();
        ctx.translate(BRANCH_POS.x, BRANCH_POS.y);
        ctx.rotate(branchFlex * 0.004);
        ctx.drawImage(imgs.branch, 0, 0, BRANCH_POS.w, kin.bh);
        ctx.restore();

        // 4. Breeze arcs emitted on downstrokes
        for (const g of windGusts) {
          const p = g.life / g.maxLife;
          const a = Math.sin(p * Math.PI) * (isDark ? 0.52 : 0.44);
          ctx.strokeStyle = isDark ? `rgba(226,232,240,${a})` : `rgba(120,165,195,${a})`;
          ctx.lineWidth = 2.6;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(g.x, g.y);
          ctx.quadraticCurveTo(g.x + 28, g.y - 10, g.x + 56, g.y + 4);
          ctx.stroke();
        }

        // 5. Detached winning tag (bottom silk band strictly tinted to winner.colorHex)
        if (winnerTag) {
          const wt = winnerTag;
          const wm = SHIMA_RIG_META.tag_winner;
          const wScale = (TAG_H * wt.scale) / wm.h;
          const ww = wm.w * wScale;
          const wh = TAG_H * wt.scale;
          const sprite = getTintedShimaSprite(imgs, "tag_winner", wt.item.colorHex);

          if (wt.settled) {
            ctx.fillStyle = `${wt.item.colorHex}${isDark ? "28" : "1E"}`;
            ctx.beginPath();
            ctx.ellipse(wt.x, wt.y + 62, 62, 16, 0, 0, Math.PI * 2);
            ctx.fill();
          }

          ctx.save();
          ctx.translate(wt.x, wt.y);
          ctx.rotate(wt.angle);
          if (wt.settled) {
            ctx.shadowColor = `${wt.item.colorHex}55`;
            ctx.shadowBlur = 18;
          }
          ctx.drawImage(sprite, -ww / 2, -wh / 2, ww, wh);
          ctx.shadowBlur = 0;

          const shortLabel = (wt.item.groupLabel || wt.item.label).slice(0, 6);
          ctx.fillStyle = "#3D2418";
          ctx.font = `700 ${Math.round(12.5 * wt.scale)}px "Microsoft JhengHei", "PingFang TC", system-ui, sans-serif`;
          ctx.textAlign = "center";
          ctx.fillText(shortLabel, 0, -wh * 0.04);
          ctx.restore();

          if (wt.settled) {
            drawShimaSparkle(
              ctx,
              wt.x - 46,
              wt.y - 52 + Math.sin(simTime * 4) * 3,
              7,
              wt.item.colorHex,
            );
            drawShimaSparkle(
              ctx,
              wt.x + 48,
              wt.y - 32 + Math.cos(simTime * 3.6) * 3,
              5.5,
              "#FBBF24",
            );
          }
        }

        // 6. Shadow & 小雪球 (beret locked to user's camp group color)
        const groundDist = Math.max(0, 462 - birdY);
        const shScale = Math.max(0.45, 1 - groundDist / 260);
        ctx.fillStyle = isDark ? "rgba(0,0,0,0.42)" : "rgba(61,36,24,0.16)";
        ctx.beginPath();
        ctx.ellipse(birdX, 468, 52 * shScale, 11 * shScale, 0, 0, Math.PI * 2);
        ctx.fill();

        const sx =
          phase === "flap"
            ? 1 + Math.sin(simTime * 24) * 0.035
            : 1 + Math.sin(simTime * 2.4) * 0.014;
        const rot = phase === "flap" ? -0.1 + Math.sin(simTime * 16) * 0.04 : 0;
        drawShimaBirdWithTail(
          ctx,
          imgs,
          pose,
          birdX,
          birdY,
          178,
          tailAngle,
          expr,
          simTime,
          propsRef.current.accentHex || "#F97316",
          { sx, sy: 1 / sx, rot, dark: isDark },
        );
      };

      const tick = (now: number) => {
        if (disposed) return;
        const rawDt = lastFrame ? Math.min(0.05, (now - lastFrame) / 1000) : 1 / 60;
        lastFrame = now;
        const scale = propsRef.current.slowMo ? 0.25 : 1;
        acc += rawDt * scale;
        let guard = 0;
        while (acc >= DT && guard++ < 24) {
          step(DT);
          acc -= DT;
        }
        render();
        rafId = window.requestAnimationFrame(tick);
      };

      const toLogical = (clientX: number, clientY: number) => {
        const rect = canvas.getBoundingClientRect();
        return {
          x: ((clientX - rect.left) * W) / Math.max(1, rect.width),
          y: ((clientY - rect.top) * H) / Math.max(1, rect.height),
        };
      };

      const requestAndStart = () => {
        if (propsRef.current.disabled || phase === "flap" || phase === "flutter") return;
        const next = propsRef.current.onRequestWinner();
        if (next) triggerDraw(next);
      };

      const onPointerDown = (e: PointerEvent) => {
        if (propsRef.current.disabled) return;
        const pt = toLogical(e.clientX, e.clientY);
        if (pt.x < 480 && pt.y < 395) {
          dragging = true;
          dragMoved = false;
          dragLastX = pt.x;
          pointerDownX = pt.x;
          pointerDownY = pt.y;
          canvas.setPointerCapture?.(e.pointerId);
        }
      };

      const onPointerMove = (e: PointerEvent) => {
        if (!dragging) return;
        const pt = toLogical(e.clientX, e.clientY);
        if (Math.hypot(pt.x - pointerDownX, pt.y - pointerDownY) > 6) dragMoved = true;
        const dx = pt.x - dragLastX;
        dragLastX = pt.x;
        bellVel += -dx * 0.085;
        if (Math.abs(dx) > 6 && pingCooldown <= 0) {
          playChimePing(0.9 + Math.random() * 0.3, 0.06);
          pingCooldown = 0.25;
        }
      };

      const onPointerUp = (e: PointerEvent) => {
        if (!dragging) return;
        dragging = false;
        try {
          canvas.releasePointerCapture?.(e.pointerId);
        } catch {
          // Ignore already-released capture.
        }
        if (!dragMoved || Math.abs(bellVel) > 1.6 || Math.abs(bellAngle) > 0.22) {
          requestAndStart();
        }
      };

      canvas.addEventListener("pointerdown", onPointerDown);
      canvas.addEventListener("pointermove", onPointerMove);
      canvas.addEventListener("pointerup", onPointerUp);
      canvas.addEventListener("pointercancel", onPointerUp);

      loadShimaImages()
        .then((loadedImgs) => {
          if (disposed) return;
          images = loadedImgs;
          setLoaded(true);
          emitPhase("idle");
          rafId = window.requestAnimationFrame(tick);
        })
        .catch(() => {
          // Silently degrade if assets fail to load.
        });

      return () => {
        disposed = true;
        window.cancelAnimationFrame(rafId);
        canvas.removeEventListener("pointerdown", onPointerDown);
        canvas.removeEventListener("pointermove", onPointerMove);
        canvas.removeEventListener("pointerup", onPointerUp);
        canvas.removeEventListener("pointercancel", onPointerUp);
        if (audioCtx) {
          void audioCtx.close();
          audioCtx = null;
        }
      };
    }, []);

    return (
      <canvas
        ref={canvasRef}
        aria-label="小雪球樹枝風鈴籤牌抽籤畫布：拖曳輕甩風鈴或點擊即可吹風抽籤"
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            if (propsRef.current.disabled || apiRef.current.isBusy()) return;
            const next = propsRef.current.onRequestWinner();
            if (next) apiRef.current.triggerDraw(next);
          }
        }}
        tabIndex={0}
        className={`block aspect-[820/540] w-full cursor-grab touch-none select-none rounded-[22px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary active:cursor-grabbing ${
          loaded ? "opacity-100" : "opacity-0"
        } transition-opacity duration-200 motion-reduce:transition-none`}
      />
    );
  },
);
