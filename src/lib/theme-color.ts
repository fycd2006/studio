"use client";

import { useEffect, useId, type RefObject } from "react";
import { syncNativeSystemBars } from "@/lib/capacitor-bridge";

export const THEME_COLOR_LIGHT = "#F7F4F0";
export const THEME_COLOR_DARK = "#0B1012";

interface ScrimEntry {
  id: string;
  opacity: number;
  /** 貼齊螢幕底部的面板底色。用函式是因為面板開著時也可能切換深淺色。 */
  surface?: () => string | null;
}

interface OverrideEntry {
  id: string;
  color: string;
  scheme: "light" | "dark";
}

let baseColor = THEME_COLOR_LIGHT;
let baseScheme: "light" | "dark" = "light";
let overrides: OverrideEntry[] = [];
let scrims: ScrimEntry[] = [];

function clamp01(value: number): number {
  if (Number.isNaN(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function parseHex(hex: string): [number, number, number] {
  const clean = hex.replace(/^#/, "");
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((c) => c + c)
          .join("")
      : clean.padEnd(6, "0").slice(0, 6);
  const num = Number.parseInt(full, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function toHex(r: number, g: number, b: number): string {
  const h = (n: number) =>
    Math.max(0, Math.min(255, Math.round(n)))
      .toString(16)
      .padStart(2, "0")
      .toUpperCase();
  return `#${h(r)}${h(g)}${h(b)}`;
}

/** Alpha-composites a hex surface color under one or more black scrim layers. */
export function blendHexWithBlackScrim(hex: string, scrimOpacity: number): string {
  const alpha = clamp01(scrimOpacity);
  if (alpha <= 0) return hex.toUpperCase();
  const [r, g, b] = parseHex(hex);
  const keep = 1 - alpha;
  return toHex(r * keep, g * keep, b * keep);
}

/** Relative luminance (0..1) used to decide light vs dark system bar chrome. */
export function hexLuminance(hex: string): number {
  const [r, g, b] = parseHex(hex);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

function computePageChrome(): { color: string; scheme: "light" | "dark" } {
  const activeOverride = overrides.length > 0 ? overrides[overrides.length - 1] : null;
  const startColor = activeOverride ? activeOverride.color : baseColor;
  const startScheme = activeOverride ? activeOverride.scheme : baseScheme;

  if (scrims.length === 0) {
    return { color: startColor.toUpperCase(), scheme: startScheme };
  }

  // Combine stacked translucent black scrims: 1 - Π(1 - αi)
  const remaining = scrims.reduce((acc, s) => acc * (1 - clamp01(s.opacity)), 1);
  const combinedOpacity = 1 - remaining;
  const color = blendHexWithBlackScrim(startColor, combinedOpacity);
  const scheme: "light" | "dark" = hexLuminance(color) < 0.45 ? "dark" : startScheme;
  return { color, scheme };
}

/**
 * 螢幕最底下（手勢列、導覽鍵）該用的顏色。底部面板打開時它緊接著面板，
 * 所以要跟面板同色，不能跟著後面的畫面一起變暗；面板上面再蓋對話框時才變暗。
 */
function computeBottomChrome(): { color: string; scheme: "light" | "dark" } {
  for (let i = scrims.length - 1; i >= 0; i--) {
    const surface = scrims[i].surface?.();
    if (!surface) continue;
    const color = scrims.slice(i + 1).reduce((acc, s) => blendHexWithBlackScrim(acc, s.opacity), surface.toUpperCase());
    return { color, scheme: hexLuminance(color) < 0.45 ? "dark" : "light" };
  }
  return computePageChrome();
}

export function computeEffectiveChrome(): {
  color: string;
  scheme: "light" | "dark";
  bottomColor: string;
  bottomScheme: "light" | "dark";
} {
  const bottom = computeBottomChrome();
  return { ...computePageChrome(), bottomColor: bottom.color, bottomScheme: bottom.scheme };
}

function readSurfaceColor(element: HTMLElement | null): string | null {
  if (!element) return null;
  const rgb = /^rgba?\(([\d.]+), ([\d.]+), ([\d.]+)/.exec(getComputedStyle(element).backgroundColor);
  return rgb ? toHex(Number(rgb[1]), Number(rgb[2]), Number(rgb[3])) : null;
}

function applyChromeToDocument() {
  if (typeof document === "undefined") return;
  const { color, scheme, bottomColor, bottomScheme } = computeEffectiveChrome();

  // Mutate all existing Next.js/React-managed theme-color meta tags in place
  // (never call .remove(), which breaks React 19 route transitions).
  const themeMetas = document.querySelectorAll('meta[name="theme-color"]');
  if (themeMetas.length === 0) {
    const meta = document.createElement("meta");
    meta.setAttribute("name", "theme-color");
    meta.setAttribute("content", color);
    document.head.appendChild(meta);
  } else {
    themeMetas.forEach((meta) => {
      meta.setAttribute("content", color);
    });
  }

  // Sync <meta name="color-scheme"> and root style so Android/iOS system chrome
  // (status bar icons, edge-to-edge gesture bar, scrollbars) follows the active surface.
  const schemeMetas = document.querySelectorAll('meta[name="color-scheme"]');
  if (schemeMetas.length === 0) {
    const meta = document.createElement("meta");
    meta.setAttribute("name", "color-scheme");
    meta.setAttribute("content", scheme);
    document.head.appendChild(meta);
  } else {
    schemeMetas.forEach((meta) => {
      meta.setAttribute("content", scheme);
    });
  }

  document.documentElement.style.colorScheme = scheme;
  // Keep <html> canvas aligned with the active surface (Light/Dark, Login wall, Saver Mode, dimmed scrims)
  // 底部面板打開時，露在網頁下緣的是 <html> 的底色，所以用底部的顏色
  document.documentElement.style.backgroundColor = bottomColor;
  // Sync native Android status & navigation bars when running inside Capacitor shell
  syncNativeSystemBars(color, scheme, bottomColor, bottomScheme);
}

export function setBaseThemeChrome(color: string, scheme: "light" | "dark") {
  baseColor = color;
  baseScheme = scheme;
  applyChromeToDocument();
}

/** Re-applies the active chrome color (e.g. after returning from background or native auth sheet). */
export function resyncThemeChrome() {
  applyChromeToDocument();
}

export function pushThemeChromeOverride(
  id: string,
  color: string,
  scheme: "light" | "dark",
) {
  overrides = [...overrides.filter((entry) => entry.id !== id), { id, color, scheme }];
  applyChromeToDocument();
}

export function popThemeChromeOverride(id: string) {
  const next = overrides.filter((entry) => entry.id !== id);
  if (next.length === overrides.length) return;
  overrides = next;
  applyChromeToDocument();
}

export function pushOverlayScrim(id: string, opacity: number, surface?: () => string | null) {
  scrims = [...scrims.filter((entry) => entry.id !== id), { id, opacity, surface }];
  applyChromeToDocument();
}

export function popOverlayScrim(id: string) {
  const next = scrims.filter((entry) => entry.id !== id);
  if (next.length === scrims.length) return;
  scrims = next;
  applyChromeToDocument();
}

/** Test helper to reset module state cleanly. */
export function _resetThemeChromeStateForTest() {
  baseColor = THEME_COLOR_LIGHT;
  baseScheme = "light";
  overrides = [];
  scrims = [];
}

/**
 * Registers a screen-dimming scrim (Modal / Dialog / AlertDialog / BottomSheet / Sheet)
 * so top status bar & root chrome dim and restore in lockstep with the backdrop.
 *
 * 貼齊螢幕底部的面板要傳 `surfaceRef`，底部系統列才會跟面板同色。
 */
export function useOverlayScrim(active: boolean, opacity = 0.5, surfaceRef?: RefObject<HTMLElement | null>) {
  const id = useId();
  useEffect(() => {
    if (!active) {
      popOverlayScrim(id);
      return;
    }
    pushOverlayScrim(id, opacity, surfaceRef && (() => readSurfaceColor(surfaceRef.current)));
    return () => {
      popOverlayScrim(id);
    };
  }, [active, id, opacity, surfaceRef]);
}
