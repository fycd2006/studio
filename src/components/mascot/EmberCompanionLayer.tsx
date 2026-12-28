"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useTheme } from "next-themes";
import { useReducedMotion } from "framer-motion";
import { EyeOff } from "lucide-react";

function FortuneCylinderIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      {/* Peeking fortune sticks */}
      <path
        d="M9.2 9.5 7.4 4.2M12 9V3.2M14.8 9.5l1.8-5.1"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
      {/* Highlight red tip on center fortune stick */}
      <circle cx="12" cy="3.5" r="1.15" fill="#EF4444" />
      {/* Cylinder body */}
      <path
        d="M6.5 9.8C6.5 8.9 9 8.2 12 8.2s5.5.7 5.5 1.6v9.1c0 1.3-2.5 2.3-5.5 2.3s-5.5-1-5.5-2.3V9.8Z"
        fill="currentColor"
        fillOpacity="0.16"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      {/* Top rim ellipse & decorative band */}
      <path
        d="M6.5 9.8c0 .9 2.5 1.6 5.5 1.6s5.5-.7 5.5-1.6"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      <path
        d="M6.5 15.2c1.4.8 3.4 1.2 5.5 1.2s4.1-.4 5.5-1.2"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}
import {
  getTintedEmberSprite,
  loadEmberImages,
  EMBER_RIG_META,
  type EmberPartKey,
  type Pt,
} from "@/lib/mascot/ember-meta";
import { isLateNightHour } from "@/lib/mascot/draw-logic";
import {
  buildCampCountdownReaction,
  isDeepNightHour,
  pickEmberReaction,
  type EmberExpression,
  type EmberReaction,
} from "@/lib/mascot/ember-dialogue";
import {
  computeSafeFloorY,
  pickSafeWanderTarget,
  type RectBox,
} from "@/lib/mascot/ember-layout";
import { usePlanNavigation } from "@/hooks/use-plans";
import { useActionBarStore } from "@/store/action-bar-store";
import { useMascotStore } from "@/store/mascot-store";
import { cn } from "@/lib/utils";

const CW = 220;
const CH = 220;
const GROUND_Y = 196;
const PI = Math.PI;
const TAU = PI * 2;
const DT = 1 / 120;
const INK = "#3D2B1F";

const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const mod = (x: number, n: number) => ((x % n) + n) % n;
const smooth = (t: number) => {
  const c = clamp(t);
  return c * c * (3 - 2 * c);
};
const V = (x = 0, y = 0): Pt => ({ x, y });
const add = (a: Pt, b: Pt): Pt => V(a.x + b.x, a.y + b.y);
const sub = (a: Pt, b: Pt): Pt => V(a.x - b.x, a.y - b.y);
const mul = (a: Pt, s: number): Pt => V(a.x * s, a.y * s);
const lerpPt = (a: Pt, b: Pt, t: number): Pt => V(mix(a.x, b.x, t), mix(a.y, b.y, t));
const len = (a: Pt) => Math.hypot(a.x, a.y);
const unit = (a: Pt): Pt => mul(a, 1 / Math.max(0.000001, len(a)));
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
  tick(target: number, k = 160, d = 22, dt = DT) {
    this.v += (k * (target - this.x) - d * this.v) * dt;
    this.x += this.v * dt;
    return this.x;
  }
}

const bm = EMBER_RIG_META.ember_body;
const sm = EMBER_RIG_META.scarf_tail;
const bcx = bm.w * 0.495;
const bcy = bm.h * 0.665;
const PET_SCALE = 0.43;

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

function readAdminTabFromLocation(): string {
  if (typeof window === "undefined") return "timer";
  const params = new URLSearchParams(window.location.search);
  const t = params.get("tab")?.toLowerCase();
  if (t) return t;
  const h = window.location.hash.replace("#", "").toLowerCase();
  if (h === "tables" || h === "rotation") return "tables";
  if (h === "props") return "props";
  return "timer";
}

function toRectBox(rect: DOMRect): RectBox {
  return {
    left: rect.left,
    top: rect.top,
    right: rect.right,
    bottom: rect.bottom,
    width: rect.width,
    height: rect.height,
  };
}

function getDockRect(): RectBox | null {
  if (typeof document === "undefined") return null;
  const els = document.querySelectorAll<HTMLElement>('[data-ember-perch="dock"]');
  for (const el of els) {
    const rect = el.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) return toRectBox(rect);
  }
  return null;
}

function getBottomObstacles(): RectBox[] {
  if (typeof document === "undefined" || typeof window === "undefined") return [];
  const vh = window.innerHeight;
  const out: RectBox[] = [];
  const selectors = [
    '[data-ember-perch="dock"]',
    '[data-testid="mobile-format-bar"]',
    '[data-testid="mobile-edit-fab"]',
  ];
  for (const sel of selectors) {
    const els = document.querySelectorAll<HTMLElement>(sel);
    for (const el of els) {
      if (el.getAttribute("aria-hidden") === "true") continue;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0 || rect.top >= vh - 4) continue;
      const style = window.getComputedStyle(el);
      if (
        style.display === "none" ||
        style.visibility === "hidden" ||
        Number.parseFloat(style.opacity || "1") <= 0.1 ||
        style.pointerEvents === "none"
      ) {
        continue;
      }
      const box = toRectBox(rect);
      if (sel === '[data-testid="mobile-format-bar"]') {
        box.top = Math.max(0, box.top - 2);
      }
      out.push(box);
    }
  }
  return out;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) {
    return true;
  }
  if (target instanceof HTMLInputElement) {
    const nonText = new Set([
      "checkbox",
      "radio",
      "button",
      "submit",
      "reset",
      "range",
      "color",
      "file",
      "hidden",
    ]);
    return !nonText.has((target.type || "text").toLowerCase());
  }
  if (target instanceof HTMLElement && target.isContentEditable) return true;
  return Boolean(target.closest('[contenteditable="true"], .ProseMirror'));
}

function getKeyboardHeight(): number {
  if (typeof window === "undefined" || !window.visualViewport) return 0;
  return Math.max(
    0,
    window.innerHeight - (window.visualViewport.height + window.visualViewport.offsetTop),
  );
}

function isPerchObstructed(x: number, y: number): boolean {
  if (typeof document === "undefined") return false;
  const submenu = document.getElementById("desktop-plans-submenu");
  if (submenu) {
    const r = submenu.getBoundingClientRect();
    if (x > r.left - 36 && x < r.right + 36 && y > r.top - 48 && y < r.bottom + 24) {
      return true;
    }
  }
  const dialogs = document.querySelectorAll('[role="dialog"]');
  if (dialogs.length > 0) return true;
  return false;
}

type PetPose = "idle" | "curious" | "tremble" | "sleep";

export function EmberCompanionLayer() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { resolvedTheme } = useTheme();
  const prefersReducedMotion = Boolean(useReducedMotion());

  const enabled = useMascotStore((s) => s.enabled);
  const drawOpen = useMascotStore((s) => s.drawOpen);
  const accentHex = useMascotStore((s) => s.accentHex);
  const celebrateTick = useMascotStore((s) => s.celebrateTick);
  const reactionEvent = useMascotStore((s) => s.reactionEvent);
  const hydratePreferences = useMascotStore((s) => s.hydratePreferences);
  const openDraw = useMascotStore((s) => s.openDraw);
  const setEnabled = useMascotStore((s) => s.setEnabled);
  const isFullscreen = useActionBarStore((s) => s.isFullscreen);
  const { camps, activeCampId } = usePlanNavigation();
  const activeCamp = camps?.find((c) => c.id === activeCampId) ?? null;

  const [adminTab, setAdminTab] = useState<string>("timer");
  const [isMobile, setIsMobile] = useState<boolean>(false);
  const [showActions, setShowActions] = useState<boolean>(false);
  const [isLoaded, setIsLoaded] = useState<boolean>(false);
  const [isTypingHidden, setIsTypingHidden] = useState<boolean>(false);
  const [nearTop, setNearTop] = useState<boolean>(false);
  const [speech, setSpeech] = useState<{ text: string; shiftX: number } | null>(null);
  const hideActionsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const speechTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typingRevealTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typingHiddenRef = useRef(false);
  const speechActiveRef = useRef(false);
  const lastSpeechTextRef = useRef<string | undefined>(undefined);
  const shownHomeCountdownRef = useRef(false);
  const shownLateNightRef = useRef(false);
  const lastReactionIdRef = useRef(0);

  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const celebrateTriggerRef = useRef<(() => void) | null>(null);
  const exprTriggerRef = useRef<((expr: EmberExpression, durationMs: number) => void) | null>(null);

  useEffect(() => {
    hydratePreferences();
  }, [hydratePreferences]);

  useEffect(() => {
    const syncMobile = () => setIsMobile(window.innerWidth < 768);
    syncMobile();
    window.addEventListener("resize", syncMobile);
    return () => window.removeEventListener("resize", syncMobile);
  }, []);

  useEffect(() => {
    setAdminTab(readAdminTabFromLocation());
    const onTab = (e: Event) => {
      const detail = (e as CustomEvent<string>).detail;
      if (detail) setAdminTab(String(detail).toLowerCase());
      else setAdminTab(readAdminTabFromLocation());
    };
    window.addEventListener("admin-tab-change", onTab);
    window.addEventListener("popstate", onTab);
    return () => {
      window.removeEventListener("admin-tab-change", onTab);
      window.removeEventListener("popstate", onTab);
    };
  }, [pathname, searchParams]);

  const isPlanEditor = /^\/plans\/[^/]+$/.test(pathname);
  const isAdminRoute = pathname === "/admin";
  const isSaver = searchParams.get("saver") === "1";

  const visible =
    enabled &&
    !drawOpen &&
    !isFullscreen &&
    !isSaver &&
    !pathname.startsWith("/login") &&
    (!isAdminRoute || adminTab === "props");

  const configRef = useRef({
    visible,
    isPlanEditor,
    isMobile,
    pathname,
    activeCamp,
    theme: resolvedTheme === "dark" ? "dark" : "light",
    accentHex,
    reduced: prefersReducedMotion,
  });
  configRef.current = {
    visible,
    isPlanEditor,
    isMobile,
    pathname,
    activeCamp,
    theme: resolvedTheme === "dark" ? "dark" : "light",
    accentHex,
    reduced: prefersReducedMotion,
  };

  const showReaction = useCallback((reaction: EmberReaction) => {
    if (typingHiddenRef.current) return;
    const durationMs = reaction.durationMs ?? 2200;
    const rect = rootRef.current?.getBoundingClientRect();
    let shiftX = 0;
    if (rect && typeof window !== "undefined") {
      const center = rect.left + rect.width / 2;
      const halfEst = Math.min(110, Math.max(48, reaction.text.length * 8 + 20));
      const pad = 12;
      if (center - halfEst < pad) {
        shiftX = Math.round(pad - (center - halfEst));
      } else if (center + halfEst > window.innerWidth - pad) {
        shiftX = Math.round(window.innerWidth - pad - (center + halfEst));
      }
    }
    speechActiveRef.current = true;
    lastSpeechTextRef.current = reaction.text;
    setSpeech({ text: reaction.text, shiftX });
    exprTriggerRef.current?.(reaction.expression, durationMs);
    if (speechTimerRef.current) clearTimeout(speechTimerRef.current);
    speechTimerRef.current = setTimeout(() => {
      speechActiveRef.current = false;
      setSpeech(null);
    }, durationMs);
  }, []);

  const clearSpeech = useCallback(() => {
    if (speechTimerRef.current) {
      clearTimeout(speechTimerRef.current);
      speechTimerRef.current = null;
    }
    speechActiveRef.current = false;
    setSpeech(null);
  }, []);

  const revealActionsTemporarily = useCallback(() => {
    if (typingHiddenRef.current) return;
    setShowActions(true);
    if (hideActionsTimerRef.current) clearTimeout(hideActionsTimerRef.current);
    hideActionsTimerRef.current = setTimeout(() => setShowActions(false), 3800);
  }, []);

  useEffect(() => {
    return () => {
      if (hideActionsTimerRef.current) clearTimeout(hideActionsTimerRef.current);
      if (speechTimerRef.current) clearTimeout(speechTimerRef.current);
      if (typingRevealTimerRef.current) clearTimeout(typingRevealTimerRef.current);
    };
  }, []);

  // Auto-hide while typing in any editable field or when mobile virtual keyboard opens
  useEffect(() => {
    if (!visible) {
      typingHiddenRef.current = false;
      setIsTypingHidden(false);
      return;
    }

    const setHidden = (hidden: boolean) => {
      if (hidden) {
        if (typingRevealTimerRef.current) {
          clearTimeout(typingRevealTimerRef.current);
          typingRevealTimerRef.current = null;
        }
        if (!typingHiddenRef.current) {
          typingHiddenRef.current = true;
          setIsTypingHidden(true);
          setShowActions(false);
          clearSpeech();
        }
        return;
      }
      if (typingRevealTimerRef.current) clearTimeout(typingRevealTimerRef.current);
      typingRevealTimerRef.current = setTimeout(() => {
        if (isEditableElement(document.activeElement) || getKeyboardHeight() > 100) return;
        typingHiddenRef.current = false;
        setIsTypingHidden(false);
      }, 600);
    };

    const syncState = (target?: EventTarget | null) => {
      const kbOpen = getKeyboardHeight() > 100;
      const editable = isEditableElement(target ?? document.activeElement);
      setHidden(kbOpen || editable);
    };

    const onFocusIn = (e: FocusEvent) => {
      if (isEditableElement(e.target)) setHidden(true);
    };
    const onFocusOut = () => {
      queueMicrotask(() => syncState(document.activeElement));
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (
        e.key === "Shift" ||
        e.key === "Control" ||
        e.key === "Alt" ||
        e.key === "Meta" ||
        e.key === "Escape"
      ) {
        return;
      }
      if (isEditableElement(e.target) || isEditableElement(document.activeElement)) {
        setHidden(true);
      }
    };
    const onInput = (e: Event) => {
      if (isEditableElement(e.target)) setHidden(true);
    };
    const onViewportResize = () => syncState(document.activeElement);

    syncState(document.activeElement);
    document.addEventListener("focusin", onFocusIn, true);
    document.addEventListener("focusout", onFocusOut, true);
    document.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("input", onInput, true);
    window.visualViewport?.addEventListener("resize", onViewportResize);

    return () => {
      if (typingRevealTimerRef.current) {
        clearTimeout(typingRevealTimerRef.current);
        typingRevealTimerRef.current = null;
      }
      document.removeEventListener("focusin", onFocusIn, true);
      document.removeEventListener("focusout", onFocusOut, true);
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("input", onInput, true);
      window.visualViewport?.removeEventListener("resize", onViewportResize);
    };
  }, [visible, clearSpeech]);

  // Dismiss action icons when clicking/tapping outside Ember
  useEffect(() => {
    if (!showActions) return;
    const onOutsideDown = (e: PointerEvent) => {
      if (rootRef.current && e.target instanceof Node && !rootRef.current.contains(e.target)) {
        setShowActions(false);
      }
    };
    document.addEventListener("pointerdown", onOutsideDown);
    return () => document.removeEventListener("pointerdown", onOutsideDown);
  }, [showActions]);

  useEffect(() => {
    if (celebrateTick > 0) {
      celebrateTriggerRef.current?.();
    }
  }, [celebrateTick]);

  useEffect(() => {
    if (!reactionEvent || reactionEvent.id === lastReactionIdRef.current) return;
    lastReactionIdRef.current = reactionEvent.id;
    if (!visible) return;
    showReaction({
      text: reactionEvent.text,
      expression: reactionEvent.expression,
      durationMs: reactionEvent.durationMs,
    });
    if (reactionEvent.celebrate) {
      celebrateTriggerRef.current?.();
    }
  }, [reactionEvent, visible, showReaction]);

  useEffect(() => {
    if (!visible) return;
    const canvas = canvasRef.current;
    const container = rootRef.current;
    if (!canvas || !container) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let disposed = false;
    let rafId = 0;
    let images: Record<EmberPartKey, HTMLImageElement> | null = null;

    const meshCanvas = document.createElement("canvas");
    meshCanvas.width = 360;
    meshCanvas.height = 460;
    const meshCtx = meshCanvas.getContext("2d");
    const meshPad = 14;
    let meshCacheKey = "";

    const getSize = () => {
      const cfg = configRef.current;
      if (cfg.isPlanEditor) return cfg.isMobile ? 104 : 118;
      return cfg.isMobile ? 116 : 140;
    };

    const getInitialSpot = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const cfg = configRef.current;
      const obstacles = getBottomObstacles();
      if (cfg.isPlanEditor) {
        const startX = cfg.isMobile ? 62 : vw - 86;
        return V(startX, computeSafeFloorY(startX, vw, vh, obstacles));
      }
      const dock = getDockRect();
      if (dock) {
        const startX = clamp(
          dock.left + dock.width * (cfg.isMobile ? 0.78 : 0.8),
          64,
          vw - 64,
        );
        return V(startX, Math.min(dock.top, computeSafeFloorY(startX, vw, vh, obstacles)));
      }
      const startX = vw - 86;
      return V(startX, computeSafeFloorY(startX, vw, vh, obstacles));
    };

    const init = getInitialSpot();
    let posX = init.x;
    let posY = init.y;
    let velX = 0;
    let velY = 0;
    let targetX = posX;
    let targetY = posY;
    let perchFrac = configRef.current.isMobile ? 0.78 : 0.8;
    let userPlaced = false;
    let lastNearTop = posY < 170;
    let facing = 1;
    let mode: "idle" | "walk" | "perch" | "lifted" | "air" = "idle";
    let pose: PetPose = "idle";
    let poseUntil = 0;
    let simTime = 0;
    let lastFrame = 0;
    let acc = 0;
    let lastAction = 0;
    let sleepStartedAt = 0;
    let sleepDuration = 22 + Math.random() * 12;
    let nextWander = configRef.current.reduced ? Infinity : 2.2;
    let strokeUntil = 0;
    let strokeSpeechCooldownUntil = 0;
    let celebrateUntil = 0;
    let liftedSpoke = false;
    let wokeOnDown = false;
    let exprOverride: { expr: EmberExpression; until: number } | null = null;
    let pokeTimes: number[] = [];
    let pokePoint = V(bm.w * 0.6, bm.h * 0.55);
    let sleepBlend = 0;
    let trembleBlend = 0;
    let curiousBlend = 0;
    let grabOffset = V();
    let pointerActive: {
      id: number;
      startX: number;
      startY: number;
      lastX: number;
      lastY: number;
      lastT: number;
      dragged: boolean;
    } | null = null;
    let cursorLocal = V(CW / 2, CH / 2);
    let cursorInside = false;

    const dent = new Spring();
    const lean = new Spring();
    const stretch = new Spring();
    const armSwing = new Spring();
    const landing = new Spring();
    const cloth = Array.from({ length: 6 }, (_, i) => new Spring(-0.1 - i * 0.018));

    celebrateTriggerRef.current = () => {
      pose = "idle";
      celebrateUntil = simTime + 1.5;
      landing.v -= 2.2;
      lastAction = simTime;
    };

    exprTriggerRef.current = (expr, durationMs) => {
      exprOverride = { expr, until: simTime + durationMs / 1000 };
    };

    const syncCanvasDpr = () => {
      const size = getSize();
      const dpr = Math.min(2.5, window.devicePixelRatio || 1);
      const px = Math.round(size * dpr);
      if (canvas.width !== px || canvas.height !== px) {
        canvas.width = px;
        canvas.height = px;
      }
      canvas.style.width = `${size}px`;
      canvas.style.height = `${size}px`;
    };

    const enterSleep = () => {
      if (pose !== "sleep") {
        pose = "sleep";
        sleepStartedAt = simTime;
        sleepDuration = 22 + Math.random() * 12;
      }
    };

    const startRandomWander = (
      vw: number,
      vh: number,
      size: number,
      obstacles: RectBox[],
      dock: RectBox | null,
    ) => {
      const next = pickSafeWanderTarget(vw, vh, size, obstacles, dock);
      mode = "walk";
      targetX = next.x;
      targetY = next.y;
      if (next.perchFrac !== null) perchFrac = next.perchFrac;
      pose = "idle";
    };

    const step = () => {
      simTime += DT;
      const cfg = configRef.current;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const size = getSize();
      const obstacles = getBottomObstacles();
      const dock = getDockRect();
      const floorY = computeSafeFloorY(posX, vw, vh, obstacles);
      const idleSleepDelay = isLateNightHour(new Date().getHours()) ? 14 : 18;

      // Smooth blends
      const wantSleep = pose === "sleep" && mode !== "lifted" && mode !== "air" ? 1 : 0;
      const wantTremble = pose === "tremble" ? 1 : 0;
      const wantCurious = pose === "curious" ? 1 : 0;
      sleepBlend = mix(sleepBlend, wantSleep, 1 - Math.exp(-DT * 6.5));
      trembleBlend = mix(trembleBlend, wantTremble, 1 - Math.exp(-DT * 12));
      curiousBlend = mix(curiousBlend, wantCurious, 1 - Math.exp(-DT * 9));

      if (poseUntil > 0 && simTime >= poseUntil && (pose === "tremble" || pose === "curious")) {
        pose = "idle";
        poseUntil = 0;
      }

      if (typingHiddenRef.current && mode !== "lifted") {
        // Keep position safe above any appearing bottom bar while paused during typing
        if (posY > floorY) posY = mix(posY, floorY, 1 - Math.exp(-DT * 30));
        velX = 0;
        velY = 0;
      } else if (mode !== "lifted" && mode !== "air") {
        const obstructed = dock ? isPerchObstructed(posX, posY) : false;

        if (obstructed && (pose === "sleep" || mode === "perch")) {
          pose = "idle";
          mode = "walk";
          targetX = clamp(posX > vw * 0.5 ? vw - 82 : 82, 54, vw - 54);
          targetY = computeSafeFloorY(targetX, vw, vh, obstacles);
          lastAction = simTime;
        }

        // Never cover an active bottom toolbar/dock/FAB — smoothly step up onto it
        if (posY > floorY) {
          posY = mix(posY, floorY, 1 - Math.exp(-DT * 30));
        }

        if (cfg.reduced) {
          if (!userPlaced && dock && mode === "perch") {
            const goalX = clamp(dock.left + dock.width * perchFrac, 56, vw - 56);
            posX = mix(posX, goalX, 1 - Math.exp(-DT * 10));
            posY = mix(posY, Math.min(dock.top, computeSafeFloorY(goalX, vw, vh, obstacles)), 1 - Math.exp(-DT * 10));
          }
          velX = 0;
          velY = 0;
        } else if (mode === "perch") {
          if (dock && !obstructed) {
            const goalX = clamp(dock.left + dock.width * perchFrac, 56, vw - 56);
            const goalY = Math.min(dock.top, computeSafeFloorY(goalX, vw, vh, obstacles));
            posX = mix(posX, goalX, 1 - Math.exp(-DT * 10));
            posY = mix(posY, goalY, 1 - Math.exp(-DT * 10));
          } else if (!dock) {
            mode = "idle";
          }
          velX = 0;
          velY = 0;

          if (pose === "sleep") {
            if (simTime - sleepStartedAt > sleepDuration) {
              pose = "idle";
              lastAction = simTime;
              startRandomWander(vw, vh, size, obstacles, dock);
            }
          } else if (simTime >= nextWander && simTime > celebrateUntil) {
            if (Math.random() < 0.25 && simTime - lastAction > idleSleepDelay) {
              enterSleep();
            } else {
              startRandomWander(vw, vh, size, obstacles, dock);
            }
          } else if (simTime - lastAction > idleSleepDelay && simTime > celebrateUntil) {
            enterSleep();
          }
        } else if (mode === "walk") {
          // Continuously adjust path height so crossing a centered desktop dock steps onto its rim
          const pathSafeY = Math.min(targetY, floorY);
          const dx = targetX - posX;
          const dy = pathSafeY - posY;
          const d = Math.hypot(dx, dy);
          if (Math.abs(targetX - posX) < 5 && d < 6) {
            posX = targetX;
            posY = pathSafeY;
            velX = 0;
            velY = 0;
            if (dock && Math.abs(targetY - dock.top) < 12 && targetX > dock.left + 8 && targetX < dock.right - 8) {
              mode = "perch";
              perchFrac = clamp((posX - dock.left) / Math.max(1, dock.width), 0.12, 0.88);
            } else {
              mode = "idle";
            }
            nextWander = simTime + 4.0 + Math.random() * 3.5;
          } else {
            const speed = cfg.isMobile ? 66 : 92;
            velX = (dx / Math.max(0.001, d)) * speed;
            velY = (dy / Math.max(0.001, d)) * speed;
            posX += velX * DT;
            posY += velY * DT;
            if (Math.abs(velX) > 10) facing = Math.sign(velX);
          }
        } else {
          velX *= Math.exp(-DT * 12);
          velY *= Math.exp(-DT * 12);
          if (pose === "sleep") {
            if (simTime - sleepStartedAt > sleepDuration) {
              pose = "idle";
              lastAction = simTime;
              startRandomWander(vw, vh, size, obstacles, dock);
            }
          } else if (simTime >= nextWander && pose === "idle" && simTime > celebrateUntil) {
            const roll = Math.random();
            if (roll < 0.2) {
              pose = "curious";
              poseUntil = simTime + 2.2;
              nextWander = simTime + 4.6;
            } else if (simTime - lastAction > idleSleepDelay && roll < 0.45) {
              enterSleep();
            } else {
              startRandomWander(vw, vh, size, obstacles, dock);
            }
          }
        }
      } else if (mode === "air") {
        velY += 1180 * DT;
        posX += velX * DT;
        posY += velY * DT;
        const margin = 44;
        if (posX < margin) {
          posX = margin;
          velX = Math.abs(velX) * 0.55;
        } else if (posX > vw - margin) {
          posX = vw - margin;
          velX = -Math.abs(velX) * 0.55;
        }
        if (posY < 96) {
          posY = 96;
          velY = Math.abs(velY) * 0.4;
        }
        const safeLandY = computeSafeFloorY(posX, vw, vh, obstacles);
        const onDock =
          dock &&
          posX > dock.left + 18 &&
          posX < dock.right - 18 &&
          Math.abs(safeLandY - dock.top) < 6;
        if (posY >= safeLandY) {
          posY = safeLandY;
          const impact = Math.abs(velY);
          if (impact > 90) landing.v += Math.min(2.8, impact * 0.0024);
          velY = -impact * 0.34;
          velX *= 0.72;
          if (impact < 95 && Math.abs(velX) < 55) {
            velX = 0;
            velY = 0;
            if (onDock && dock) {
              mode = "perch";
              perchFrac = clamp((posX - dock.left) / Math.max(1, dock.width), 0.12, 0.88);
            } else {
              mode = "idle";
            }
            lastAction = simTime;
            nextWander = simTime + 4.5 + Math.random() * 2.5;
            if (liftedSpoke) {
              liftedSpoke = false;
              showReaction(pickEmberReaction("land", Math.random, lastSpeechTextRef.current));
            }
          }
        }
      }

      // Clamp to viewport safely
      posX = clamp(posX, 42, vw - 42);
      posY = clamp(posY, 84, vh - 10);

      const isNearTop = posY < 170;
      if (isNearTop !== lastNearTop) {
        lastNearTop = isNearTop;
        setNearTop(isNearTop);
      }

      dent.tick(0, 210, 14);
      const walkLean = mode === "walk" ? clamp(velX * 0.0012, -0.14, 0.14) : clamp(-velX * 0.0016, -0.24, 0.24);
      lean.tick(walkLean, 170, 18);
      stretch.tick(clamp(Math.abs(velY) * 0.00018, 0, 0.14), 190, 20);
      armSwing.tick(clamp(velX * 0.002, -0.85, 0.85), 140, 16);
      landing.tick(0, 240, 19);

      for (let i = 0; i < 6; i++) {
        const q = (i + 1) / 6;
        const parent = i ? cloth[i - 1].x : -0.1;
        const idleSway = -0.095 - 0.14 * q + Math.sin(simTime * 2.5 - i * 0.26) * 0.02;
        const target = idleSway * 0.52 + parent * 0.48 + clamp(-velX * 0.0032, -0.6, 0.6) * q;
        cloth[i].tick(clamp(target, -1.2, 1.2), 125 - i * 10, 16 - i * 0.66);
      }

      // Update fixed container transform
      container.style.transform = `translate3d(${Math.round(posX - size / 2)}px, ${Math.round(posY - (size * GROUND_Y) / CH)}px, 0)`;
    };

    const pokeFalloff = (q: Pt): Pt => {
      if (Math.abs(dent.x) < 0.0001 || sleepBlend > 0.96) return V();
      const dx = q.x - pokePoint.x;
      const dy = q.y - pokePoint.y;
      const g = Math.exp(-0.5 * ((dx / 45) ** 2 + (dy / 43) ** 2));
      const outer = Math.exp(-0.5 * ((dx / 76) ** 2 + (dy / 68) ** 2));
      const sign = Math.sign(pokePoint.x - bcx) || 1;
      const pressure = clamp(dent.x, -0.35, 0.68);
      return V(
        -sign * 37 * pressure * g + dx * 0.065 * pressure * (outer - g),
        dy * 0.12 * pressure * (outer - 0.55 * g),
      );
    };

    const render = () => {
      if (!canvas.width || !images) return;
      const scaleOut = canvas.width / CW;
      ctx.setTransform(scaleOut, 0, 0, scaleOut, 0, 0);
      ctx.clearRect(0, 0, CW, CH);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";

      const cfg = configRef.current;
      const accent = cfg.accentHex || "#F97316";
      const breathe = Math.sin(simTime * 2.4);
      const walkHop = mode === "walk" ? Math.abs(Math.sin(simTime * 11)) * 7 : 0;
      const celebT = celebrateUntil - simTime;
      const celebJump = celebT > 0 ? Math.abs(Math.sin(celebT * 8.4)) * 18 : 0;
      const s = PET_SCALE;
      const sx = s * (1 - 0.32 * stretch.x + 0.06 * landing.x - 0.007 * breathe);
      const sy = s * (1 + stretch.x - 0.08 * landing.x + 0.009 * breathe);
      const r =
        lean.x -
        0.14 * curiousBlend +
        0.02 * Math.sin(simTime * 48) * trembleBlend -
        0.1 * sleepBlend;

      const cx = CW / 2 + Math.sin(simTime * 46) * 2.1 * trembleBlend;
      const footLift = (bm.h - bcy) * sy;
      const cy = GROUND_Y - footLift - 6 - walkHop - celebJump + 24 * sleepBlend;

      // Soft contact shadow
      ctx.save();
      ctx.translate(CW / 2, GROUND_Y + 2);
      const shS = clamp(1 - (walkHop + celebJump) / 110, 0.55, 1);
      ctx.scale(52 * shS, 7 * shS);
      const sg = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      sg.addColorStop(0, "rgba(58,32,17,0.24)");
      sg.addColorStop(0.6, "rgba(58,32,17,0.1)");
      sg.addColorStop(1, "rgba(58,32,17,0)");
      ctx.fillStyle = sg;
      ctx.fillRect(-1, -1, 2, 2);
      ctx.restore();

      const standingAlpha = 1 - sleepBlend;
      if (standingAlpha > 0.005) {
        const anchorLocal = (q: Pt) => {
          const d = pokeFalloff(q);
          return add(V(cx, cy), rot(V((q.x + d.x - bcx) * sx, (q.y + d.y - bcy) * sy), r));
        };
        const anchor = (k: "shoulderL" | "shoulderR" | "footL" | "footR" | "scarfKnot" | "faceCenter") =>
          anchorLocal(local(bm, bm[k]));
        const facePt = anchor("faceCenter");
        const knotPt = anchor("scarfKnot");
        const ka = local(bm, bm.scarfKnot);
        const tangent = sub(anchorLocal(add(ka, V(5, 0))), anchorLocal(add(ka, V(-5, 0))));
        const knotAngle = Math.atan2(tangent.y, tangent.x);

        const paintArm = (side: 0 | 1) => {
          const key = side ? "arm_right" : "arm_left";
          const m = EMBER_RIG_META[key];
          const shoulder = anchor(side ? "shoulderR" : "shoulderL");
          const sign = side ? 1 : -1;
          let paw = add(shoulder, rot(V(sign * 22 * s, 68 * s), r));
          const facePaw = add(facePt, rot(V(sign * 47 * s, 22 * s), r));
          paw = lerpPt(paw, facePaw, trembleBlend);
          if (side) paw = lerpPt(paw, add(facePt, rot(V(54 * s, 27 * s), r)), curiousBlend);
          else paw = lerpPt(paw, add(shoulder, rot(V(-30 * s, 35 * s), r)), curiousBlend);
          const liftAmt = clamp(Math.abs(armSwing.x) + (mode === "lifted" ? 0.35 : 0));
          const fall = add(shoulder, rot(V(sign * 25 * s - armSwing.x * 24, 56 * s), r));
          paw = lerpPt(paw, fall, liftAmt);
          if (celebT > 0) {
            paw = lerpPt(paw, add(shoulder, rot(V(sign * 42 * s, -44 * s), r)), 0.9);
          } else if (!trembleBlend && !curiousBlend && mode === "idle" && side) {
            const wave = 0.5 + 0.5 * Math.sin(simTime * 2.6);
            paw = lerpPt(paw, add(shoulder, rot(V(34 * s, -28 * s - wave * 10), r)), 0.8);
          }
          const nativeS = local(m, m.shoulder);
          const nativeP = local(m, m.paw);
          const src = sub(nativeP, nativeS);
          const srcAngle = Math.atan2(src.y, src.x);
          const nativeLen = len(src);
          const v = sub(paw, shoulder);
          const curLen = clamp(len(v), nativeLen * s * 0.65, nativeLen * s * 1.18);
          const stretchA = clamp(curLen / (nativeLen * s), 0.78, 1.2);
          ctx.save();
          ctx.translate(shoulder.x, shoulder.y);
          ctx.rotate(Math.atan2(v.y, v.x));
          ctx.scale(curLen / nativeLen, s / Math.sqrt(stretchA));
          ctx.rotate(-srcAngle);
          ctx.translate(-nativeS.x, -nativeS.y);
          ctx.drawImage(images![key], 0, 0, m.w, m.h);
          ctx.restore();
        };

        const drawBody = (key: "ember_body" | "scarf_band") => {
          const sp = getTintedEmberSprite(images!, key, accent);
          ctx.save();
          ctx.translate(cx, cy);
          ctx.rotate(r);
          ctx.scale(sx, sy);
          ctx.translate(-bcx, -bcy);
          if (Math.abs(dent.x) < 0.0001) {
            ctx.drawImage(sp, 0, 0, bm.w, bm.h);
          } else if (meshCtx) {
            const cacheKey = `${key}|${accent}|${Math.round(dent.x * 100)}|${Math.round(pokePoint.x)}|${Math.round(pokePoint.y)}`;
            if (meshCacheKey !== cacheKey) {
              meshCtx.setTransform(1, 0, 0, 1, 0, 0);
              meshCtx.clearRect(0, 0, meshCanvas.width, meshCanvas.height);
              meshCtx.setTransform(1, 0, 0, 1, meshPad, meshPad);
              const rows = 24;
              const cols = 8;
              const rowPts = (j: number) =>
                Array.from({ length: cols + 1 }, (_, i) => {
                  const q = V((bm.w * i) / cols, (bm.h * j) / rows);
                  return add(q, pokeFalloff(q));
                });
              let prevRow = rowPts(0);
              for (let j = 0; j < rows; j++) {
                const nextRow = rowPts(j + 1);
                const y0 = (bm.h * j) / rows;
                const y1 = (bm.h * (j + 1)) / rows;
                for (let i = 0; i < cols; i++) {
                  quad(
                    sp,
                    bm.w,
                    bm.h,
                    (bm.w * i) / cols,
                    y0,
                    (bm.w * (i + 1)) / cols,
                    y1,
                    prevRow[i],
                    prevRow[i + 1],
                    nextRow[i + 1],
                    nextRow[i],
                    0.36,
                    meshCtx,
                  );
                }
                prevRow = nextRow;
              }
              meshCacheKey = cacheKey;
            }
            ctx.drawImage(meshCanvas, -meshPad, -meshPad, meshCanvas.width, meshCanvas.height);
          }
          ctx.restore();
        };

        ctx.save();
        ctx.globalAlpha = standingAlpha;

        // Feet
        for (const side of [0, 1] as const) {
          const fk = side ? "foot_right" : "foot_left";
          const fm = EMBER_RIG_META[fk];
          const fw = anchor(side ? "footR" : "footL");
          const q = local(fm, fm.ankle);
          const sign = side ? 1 : -1;
          const fa = r + sign * 0.08 + armSwing.x * 0.22 + (mode === "walk" ? Math.sin(simTime * 12 + side * PI) * 0.2 : 0);
          ctx.save();
          ctx.translate(fw.x, fw.y);
          ctx.rotate(fa);
          ctx.scale(s * 0.92, s * 0.92);
          ctx.drawImage(images[fk], -q.x, -q.y, fm.w, fm.h);
          ctx.restore();
        }

        drawBody("ember_body");
        const front0 = trembleBlend > 0.35;
        const front1 = trembleBlend > 0.35 || curiousBlend > 0.35;
        if (!front1) paintArm(1);
        if (!front0) paintArm(0);
        drawBody("scarf_band");

        // Scarf knot + tail
        const scarfImg = getTintedEmberSprite(images, "scarf_tail", accent);
        const k = local(sm, sm.knot);
        const split = sm.tailStartY * sm.h;
        const scScale = s * 0.86;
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
            0.5,
            ctx,
          );
        }

        // Face (6 procedural expressions matched to approved 6-pose sheet)
        const blinkPhase = mod(simTime + 0.37, 3.87);
        const open = 1 - 0.97 * Math.exp(-((blinkPhase - 0.12) ** 2) / 0.0013);
        const overrideActive = exprOverride && simTime < exprOverride.until ? exprOverride.expr : null;
        const activeExpr: EmberExpression =
          overrideActive ??
          (trembleBlend > 0.3 || mode === "lifted" || mode === "air"
            ? "panic"
            : simTime < strokeUntil || celebT > 0
              ? "happy"
              : curiousBlend > 0.35
                ? "curious"
                : "normal");
        const look =
          mode === "walk"
            ? facing * 2.8
            : cursorInside
              ? clamp((cursorLocal.x - facePt.x) / 50, -1, 1) * 2.5
              : 0;
        ctx.save();
        ctx.translate(facePt.x, facePt.y);
        ctx.rotate(r);
        ctx.scale(sx, sy);
        if (activeExpr === "happy") {
          ctx.strokeStyle = INK;
          ctx.lineWidth = 4.6;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(-45, -2);
          ctx.quadraticCurveTo(-34, -20, -23, -2);
          ctx.moveTo(23, -2);
          ctx.quadraticCurveTo(34, -20, 45, -2);
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(-13, 5);
          ctx.quadraticCurveTo(0, 13, 13, 5);
          ctx.bezierCurveTo(11, 25, -10, 25, -13, 5);
          ctx.fillStyle = INK;
          ctx.fill();
          ctx.beginPath();
          ctx.ellipse(0, 16, 7.5, 3.5, 0, 0, TAU);
          ctx.fillStyle = "#f58c78";
          ctx.fill();
        } else if (activeExpr === "squint") {
          ctx.strokeStyle = INK;
          ctx.lineWidth = 4.6;
          ctx.lineCap = "round";
          ctx.lineJoin = "round";
          ctx.beginPath();
          ctx.moveTo(-44, -11);
          ctx.lineTo(-24, -2);
          ctx.lineTo(-44, 7);
          ctx.moveTo(44, -11);
          ctx.lineTo(24, -2);
          ctx.lineTo(44, 7);
          ctx.stroke();
          ctx.lineWidth = 3.2;
          ctx.beginPath();
          ctx.arc(-1, 6, 4.5, -0.35 * PI, 0.55 * PI);
          ctx.arc(-1, 14, 4.8, -0.55 * PI, 0.4 * PI);
          ctx.stroke();
        } else if (activeExpr === "sleepy") {
          ctx.fillStyle = INK;
          ctx.strokeStyle = INK;
          ctx.lineWidth = 4.0;
          ctx.lineCap = "round";
          for (const ex of [-34, 34]) {
            ctx.beginPath();
            ctx.arc(ex + look * 0.4, -5, 6.2, 0, PI);
            ctx.fill();
            ctx.beginPath();
            ctx.moveTo(ex - 9 + look * 0.4, -6);
            ctx.lineTo(ex + 9 + look * 0.4, -6);
            ctx.stroke();
          }
          ctx.lineWidth = 3.0;
          ctx.beginPath();
          ctx.ellipse(0, 10.5, 4.8, 3.8, 0, 0, TAU);
          ctx.stroke();
        } else {
          ctx.fillStyle = INK;
          const eyeLook = activeExpr === "curious" ? look + 2.2 : look;
          const eyeH = activeExpr === "panic" ? 10.6 : Math.max(0.6, 9.7 * open);
          ctx.beginPath();
          ctx.ellipse(-34 + eyeLook, -3, 6.4, eyeH, 0, 0, TAU);
          ctx.ellipse(34 + eyeLook, -3, 6.4, eyeH, 0, 0, TAU);
          ctx.fill();
          if (activeExpr === "panic" || open > 0.35) {
            ctx.fillStyle = "#fff5df";
            ctx.beginPath();
            ctx.ellipse(-32.2 + eyeLook, -3 - 3.6 * (activeExpr === "panic" ? 1 : open), 1.8, 2.2 * (activeExpr === "panic" ? 1 : open), 0, 0, TAU);
            ctx.ellipse(35.8 + eyeLook, -3 - 3.6 * (activeExpr === "panic" ? 1 : open), 1.8, 2.2 * (activeExpr === "panic" ? 1 : open), 0, 0, TAU);
            ctx.fill();
          }
          if (activeExpr === "panic") {
            ctx.fillStyle = INK;
            ctx.beginPath();
            ctx.ellipse(0, 9, 6.2, 8.2, 0, 0, TAU);
            ctx.fill();
            ctx.fillStyle = "#f58e7c";
            ctx.beginPath();
            ctx.ellipse(0, 11, 3.7, 4.3, 0, 0, TAU);
            ctx.fill();
            // Cyan-blue sweat drop
            ctx.beginPath();
            ctx.moveTo(56, -44);
            ctx.bezierCurveTo(64, -33, 64, -24, 56, -24);
            ctx.bezierCurveTo(48, -24, 48, -33, 56, -44);
            ctx.closePath();
            ctx.fillStyle = "#7DD3FC";
            ctx.fill();
            ctx.strokeStyle = INK;
            ctx.lineWidth = 2.6;
            ctx.stroke();
            // Cheek tremble arcs
            ctx.strokeStyle = cfg.theme === "dark" ? "#eed9be" : INK;
            ctx.lineWidth = 2.8;
            ctx.lineCap = "round";
            const tw = Math.sin(simTime * 42) * 1.6;
            ctx.beginPath();
            ctx.moveTo(-66 + tw, -12);
            ctx.quadraticCurveTo(-70 + tw, 0, -66 + tw, 12);
            ctx.moveTo(66 - tw, -12);
            ctx.quadraticCurveTo(70 - tw, 0, 66 - tw, 12);
            ctx.stroke();
          } else if (activeExpr === "curious") {
            ctx.fillStyle = "#f58e7c";
            ctx.strokeStyle = INK;
            ctx.lineWidth = 2.6;
            ctx.beginPath();
            ctx.ellipse(0, 10, 4.4, 5.2, 0, 0, TAU);
            ctx.fill();
            ctx.stroke();
          } else {
            ctx.strokeStyle = INK;
            ctx.lineWidth = 3.2;
            ctx.lineCap = "round";
            ctx.beginPath();
            ctx.moveTo(-10, 7);
            ctx.quadraticCurveTo(-5, 15, 0, 8);
            ctx.quadraticCurveTo(5, 15, 10, 7);
            ctx.stroke();
          }
        }
        ctx.restore();

        if (front1) paintArm(1);
        if (front0) paintArm(0);

        if (curiousBlend > 0.05 || activeExpr === "curious") {
          const qAlpha = standingAlpha * Math.max(curiousBlend, activeExpr === "curious" ? 1 : 0);
          ctx.save();
          ctx.globalAlpha = qAlpha;
          ctx.translate(facePt.x + 42, facePt.y - 40);
          ctx.rotate(0.18);
          ctx.font = "700 22px Georgia,serif";
          ctx.fillStyle = cfg.theme === "dark" ? "#fff5df" : INK;
          ctx.fillText("?", 0, 0);
          ctx.restore();
        }
        if (celebT > 0) {
          const stars = [
            [-36, -50, 7],
            [38, -46, 8],
            [0, -68, 6],
          ] as const;
          for (const [ox, oy, sr] of stars) {
            const p = smooth(Math.min(1, celebT / 0.4));
            ctx.save();
            ctx.globalAlpha = p;
            ctx.translate(cx + ox, cy + oy - (1.5 - celebT) * 14);
            ctx.beginPath();
            ctx.moveTo(0, -sr);
            ctx.quadraticCurveTo(sr * 0.14, -sr * 0.14, sr * 0.78, 0);
            ctx.quadraticCurveTo(sr * 0.14, sr * 0.14, 0, sr);
            ctx.quadraticCurveTo(-sr * 0.14, sr * 0.14, -sr * 0.78, 0);
            ctx.quadraticCurveTo(-sr * 0.14, -sr * 0.14, 0, -sr);
            ctx.fillStyle = "#ffe192";
            ctx.fill();
            ctx.strokeStyle = "#b98536";
            ctx.lineWidth = 1;
            ctx.stroke();
            ctx.restore();
          }
        }
        ctx.restore();
      }

      // Sleeping pillow sprite
      if (sleepBlend > 0.005) {
        const smeta = EMBER_RIG_META.ember_sleep;
        const simg = getTintedEmberSprite(images, "ember_sleep", accent);
        const w = smeta.w * 0.43;
        const h = smeta.h * 0.43;
        const x = CW / 2 - w * 0.5;
        const y = GROUND_Y - h * smeta.groundY + 5 * (1 - sleepBlend);
        const breath = Math.sin(simTime * 2.13);
        ctx.save();
        ctx.globalAlpha = sleepBlend;
        ctx.translate(x, y);
        const rows = 24;
        for (let i = 0; i < rows; i++) {
          const a = i / rows;
          const b = (i + 1) / rows;
          const disp = (v: number) =>
            v <= 0.18 || v >= 0.72 ? 0 : -h * 0.045 * breath * Math.sin(PI * ((v - 0.18) / 0.54)) ** 2;
          const ya = a * h + disp(a);
          const yb = b * h + disp(b);
          ctx.drawImage(simg, 0, a * smeta.h, smeta.w, smeta.h / rows, 0, ya, w, yb - ya + 0.4);
        }
        for (let i = 0; i < 3; i++) {
          const q = mod(simTime * 0.34 + i / 3, 1);
          const op = Math.sin(PI * q) * sleepBlend;
          ctx.save();
          ctx.globalAlpha = op;
          ctx.translate(w * 0.62 + q * 28, h * 0.18 - q * 38);
          ctx.rotate(-0.12);
          ctx.font = `700 ${Math.round(10 + q * 8)}px Georgia,serif`;
          ctx.fillStyle = cfg.theme === "dark" ? "#eed9be" : "#604536";
          ctx.fillText(q > 0.55 ? "Z" : "z", 0, 0);
          ctx.restore();
        }
        ctx.restore();
      }
    };

    const tick = (now: number) => {
      if (disposed) return;
      const rawDt = lastFrame ? Math.min(0.05, (now - lastFrame) / 1000) : 1 / 60;
      lastFrame = now;
      acc += rawDt;
      let guard = 0;
      while (acc >= DT && guard++ < 12) {
        step();
        acc -= DT;
      }
      render();
      rafId = window.requestAnimationFrame(tick);
    };

    const toLocal = (clientX: number, clientY: number) => {
      const r = canvas.getBoundingClientRect();
      return V(((clientX - r.left) * CW) / r.width, ((clientY - r.top) * CH) / r.height);
    };

    const hitBox = container.querySelector<HTMLDivElement>("[data-ember-hitbox]");
    const onPointerDown = (e: PointerEvent) => {
      if (typingHiddenRef.current) return;
      if (e.button !== 0 && e.pointerType === "mouse") return;
      lastAction = simTime;
      const wasSleeping = pose === "sleep";
      wokeOnDown = wasSleeping;
      if (wasSleeping) {
        pose = "idle";
        mode = "idle";
        const deepNight = isDeepNightHour(new Date().getHours());
        if (deepNight) shownLateNightRef.current = true;
        showReaction(
          pickEmberReaction(deepNight ? "lateNight" : "wake", Math.random, lastSpeechTextRef.current),
        );
      }
      pointerActive = {
        id: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        lastX: e.clientX,
        lastY: e.clientY,
        lastT: performance.now(),
        dragged: false,
      };
      hitBox?.setPointerCapture?.(e.pointerId);
      grabOffset = V(posX - e.clientX, posY - e.clientY);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (typingHiddenRef.current) return;
      cursorInside = true;
      cursorLocal = toLocal(e.clientX, e.clientY);
      if (!pointerActive) {
        // Stroke head flame lightly
        if (cursorLocal.y < 125 && pose !== "sleep") {
          strokeUntil = simTime + 0.5;
          lastAction = simTime;
          if (
            !configRef.current.isPlanEditor &&
            !speechActiveRef.current &&
            simTime >= strokeSpeechCooldownUntil &&
            e.pointerType === "mouse" &&
            Math.hypot(cursorLocal.x - CW / 2, cursorLocal.y - 90) < 55
          ) {
            strokeSpeechCooldownUntil = simTime + 6;
            showReaction(pickEmberReaction("stroke", Math.random, lastSpeechTextRef.current));
          }
        }
        return;
      }
      if (pointerActive.id !== e.pointerId) return;
      const moved = Math.hypot(e.clientX - pointerActive.startX, e.clientY - pointerActive.startY);
      if (moved > 8) {
        if (!pointerActive.dragged) {
          setShowActions(false);
        }
        pointerActive.dragged = true;
        userPlaced = true;
        mode = "lifted";
        pose = "idle";
        if (!liftedSpoke) {
          liftedSpoke = true;
          showReaction(pickEmberReaction("lift", Math.random, lastSpeechTextRef.current));
        }
        const now = performance.now();
        const dt = Math.max(0.008, (now - pointerActive.lastT) / 1000);
        velX = clamp((e.clientX - pointerActive.lastX) / dt, -1100, 1100);
        velY = clamp((e.clientY - pointerActive.lastY) / dt, -1100, 1100);
        posX = e.clientX + grabOffset.x;
        posY = e.clientY + grabOffset.y;
        pointerActive.lastX = e.clientX;
        pointerActive.lastY = e.clientY;
        pointerActive.lastT = now;
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!pointerActive || pointerActive.id !== e.pointerId) return;
      try {
        hitBox?.releasePointerCapture?.(e.pointerId);
      } catch {
        // Ignore already-released capture.
      }
      if (pointerActive.dragged) {
        mode = "air";
      } else {
        revealActionsTemporarily();
        if (!wokeOnDown) {
          // Gentle poke!
          const l = toLocal(e.clientX, e.clientY);
          pokePoint = V(
            clamp((l.x - CW / 2) / PET_SCALE + bcx, 30, bm.w - 30),
            clamp((l.y - (GROUND_Y - (bm.h - bcy) * PET_SCALE)) / PET_SCALE + bcy, 40, bm.h - 40),
          );
          dent.set(Math.max(0, dent.x), 10.5);
          pokeTimes = pokeTimes.filter((t) => simTime - t <= 1.5);
          pokeTimes.push(simTime);
          if (pokeTimes.length >= 5) {
            pose = "tremble";
            poseUntil = simTime + 2.6;
            pokeTimes = [];
            showReaction(pickEmberReaction("pokePanic", Math.random, lastSpeechTextRef.current));
          } else {
            const cfgNow = configRef.current;
            const countdown =
              cfgNow.pathname === "/"
                ? buildCampCountdownReaction(cfgNow.activeCamp, Date.now())
                : null;
            if (countdown && (!shownHomeCountdownRef.current || Math.random() < 0.35)) {
              shownHomeCountdownRef.current = true;
              showReaction(countdown);
            } else if (isDeepNightHour(new Date().getHours()) && !shownLateNightRef.current) {
              shownLateNightRef.current = true;
              showReaction(pickEmberReaction("lateNight", Math.random, lastSpeechTextRef.current));
            } else {
              showReaction(pickEmberReaction("poke", Math.random, lastSpeechTextRef.current));
            }
          }
        }
      }
      wokeOnDown = false;
      pointerActive = null;
      lastAction = simTime;
    };

    const onPointerLeave = () => {
      cursorInside = false;
    };

    hitBox?.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
    hitBox?.addEventListener("pointerleave", onPointerLeave);
    window.addEventListener("resize", syncCanvasDpr);

    syncCanvasDpr();
    loadEmberImages()
      .then((loaded) => {
        if (disposed) return;
        images = loaded;
        setIsLoaded(true);
        rafId = window.requestAnimationFrame(tick);
      })
      .catch(() => {
        // Silently degrade if assets fail to load.
      });

    return () => {
      disposed = true;
      celebrateTriggerRef.current = null;
      exprTriggerRef.current = null;
      window.cancelAnimationFrame(rafId);
      hitBox?.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
      hitBox?.removeEventListener("pointerleave", onPointerLeave);
      window.removeEventListener("resize", syncCanvasDpr);
    };
  }, [visible, revealActionsTemporarily, showReaction]);

  if (!visible) return null;

  return (
    <div
      ref={rootRef}
      data-testid="ember-companion"
      data-typing-hidden={isTypingHidden ? "true" : undefined}
      className={cn(
        "no-print pointer-events-none fixed left-0 top-0 z-[51] select-none transition-opacity duration-200 motion-reduce:transition-none",
        isLoaded && !isTypingHidden ? "opacity-100" : "opacity-0",
      )}
    >
      {/* Short expression-matched speech bubble — flips below when near top edge */}
      <div
        role="status"
        aria-live="polite"
        data-testid="ember-speech-bubble"
        style={
          speech?.shiftX
            ? { transform: `translateX(calc(-50% + ${speech.shiftX}px))` }
            : undefined
        }
        className={cn(
          "pointer-events-none absolute left-1/2 max-w-[200px] whitespace-nowrap rounded-2xl bg-[#FFFEFB]/[0.96] px-3 py-1.5 text-xs font-medium text-foreground shadow-lg ring-1 ring-foreground/[0.09] backdrop-blur-md transition-[opacity,transform,top,bottom] duration-200 motion-reduce:transition-none dark:bg-[#161C20]/[0.95] dark:ring-white/[0.14]",
          nearTop
            ? showActions
              ? "-bottom-[84px]"
              : "-bottom-9"
            : showActions
              ? "-top-[88px]"
              : "-top-10",
          speech
            ? "-translate-x-1/2 scale-100 opacity-100"
            : "-translate-x-1/2 translate-y-1 scale-95 opacity-0",
        )}
      >
        {speech?.text ?? ""}
      </div>

      {/* Floating fortune-stick cylinder (籤筒) & hide icons shown on tap / hover */}
      <div
        className={cn(
          "pointer-events-none absolute left-1/2 flex -translate-x-1/2 items-center gap-1.5 transition-[opacity,transform] duration-200 motion-reduce:transition-none",
          nearTop ? "-bottom-12" : "-top-12",
          showActions && !isTypingHidden
            ? "pointer-events-auto translate-y-0 scale-100 opacity-100"
            : "translate-y-2 scale-90 opacity-0",
        )}
      >
        <button
          type="button"
          data-testid="ember-quick-draw"
          aria-label="拉霸抽籤"
          title="叫出拉霸機"
          onClick={() => {
            const rect = rootRef.current?.getBoundingClientRect();
            const origin = rect
              ? { x: rect.left + rect.width / 2, y: rect.top + rect.height * 0.55 }
              : null;
            setShowActions(false);
            openDraw("all", origin);
          }}
          className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-full bg-tonal-primary-soft text-tonal-on-primary-soft shadow-[0_8px_20px_-4px_rgba(194,65,12,0.35)] ring-1 ring-tonal-primary/30 transition-[transform,opacity,background-color] duration-150 hover:scale-105 active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary md:h-10 md:w-10"
        >
          <FortuneCylinderIcon className="h-5 w-5" />
        </button>
        <button
          type="button"
          aria-label="收起營隊夥伴"
          title="暫時收起"
          onClick={() => {
            setShowActions(false);
            setEnabled(false);
          }}
          className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full bg-popover/95 text-muted-foreground shadow-md ring-1 ring-foreground/10 backdrop-blur-md transition-[background-color,color,transform] duration-150 hover:bg-surface-container-high hover:text-foreground active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
        >
          <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>

      <canvas ref={canvasRef} aria-hidden="true" className="block" />

      {/* Tight interactive hitbox centered on Ember so surrounding page clicks pass through */}
      <div
        data-ember-hitbox
        role="button"
        tabIndex={0}
        aria-label="小炭火夥伴：輕點互動、拖曳提起，或按 Enter 打開拉霸抽籤"
        onMouseEnter={revealActionsTemporarily}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            const rect = rootRef.current?.getBoundingClientRect();
            const origin = rect
              ? { x: rect.left + rect.width / 2, y: rect.top + rect.height * 0.55 }
              : null;
            openDraw("all", origin);
          }
        }}
        className={cn(
          "absolute bottom-[8%] left-[16%] h-[68%] w-[68%] cursor-grab touch-none rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary active:cursor-grabbing",
          isTypingHidden ? "pointer-events-none" : "pointer-events-auto",
        )}
      />
    </div>
  );
}
