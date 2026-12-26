"use client";

import { useEffect, useId } from "react";
import { syncNativeSystemBars } from "@/lib/capacitor-bridge";

export const THEME_COLOR_LIGHT = "#F7F4F0";
export const THEME_COLOR_DARK = "#0B1012";

interface ScrimEntry {
  id: string;
  opacity: number;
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
let bottomSurfaces: OverrideEntry[] = [];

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

export function computeEffectiveChrome(): {
  color: string;
  scheme: "light" | "dark";
  bottomColor: string;
  bottomScheme: "light" | "dark";
} {
  const activeOverride = overrides.length > 0 ? overrides[overrides.length - 1] : null;
  const startColor = activeOverride ? activeOverride.color : baseColor;
  const startScheme = activeOverride ? activeOverride.scheme : baseScheme;

  let color: string;
  let scheme: "light" | "dark";
  if (scrims.length === 0) {
    color = startColor.toUpperCase();
    scheme = startScheme;
  } else {
    // Combine stacked translucent black scrims: 1 - Π(1 - αi)
    const remaining = scrims.reduce((acc, s) => acc * (1 - clamp01(s.opacity)), 1);
    const combinedOpacity = 1 - remaining;
    color = blendHexWithBlackScrim(startColor, combinedOpacity);
    scheme = hexLuminance(color) < 0.45 ? "dark" : startScheme;
  }

  const activeBottom =
    bottomSurfaces.length > 0 ? bottomSurfaces[bottomSurfaces.length - 1] : null;
  const bottomColor = activeBottom ? activeBottom.color.toUpperCase() : color;
  const bottomScheme = activeBottom ? activeBottom.scheme : scheme;

  return { color, scheme, bottomColor, bottomScheme };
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
  document.documentElement.style.backgroundColor = color;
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

export function pushOverlayScrim(id: string, opacity: number) {
  scrims = [...scrims.filter((entry) => entry.id !== id), { id, opacity }];
  applyChromeToDocument();
}

export function popOverlayScrim(id: string) {
  const next = scrims.filter((entry) => entry.id !== id);
  if (next.length === scrims.length) return;
  scrims = next;
  applyChromeToDocument();
}

export function pushBottomSurfaceChrome(
  id: string,
  color: string,
  scheme: "light" | "dark",
) {
  bottomSurfaces = [
    ...bottomSurfaces.filter((entry) => entry.id !== id),
    { id, color, scheme },
  ];
  applyChromeToDocument();
}

export function popBottomSurfaceChrome(id: string) {
  const next = bottomSurfaces.filter((entry) => entry.id !== id);
  if (next.length === bottomSurfaces.length) return;
  bottomSurfaces = next;
  applyChromeToDocument();
}

/** Test helper to reset module state cleanly. */
export function _resetThemeChromeStateForTest() {
  baseColor = THEME_COLOR_LIGHT;
  baseScheme = "light";
  overrides = [];
  scrims = [];
  bottomSurfaces = [];
}

/**
 * Registers a bottom-anchored sheet/drawer surface so Android's system
 * navigation bar matches the sheet's own background instead of the top scrim.
 */
export function useBottomSurfaceChrome(
  active: boolean,
  lightColor = "#FFFFFF",
  darkColor = "#161B1E",
) {
  const id = useId();
  useEffect(() => {
    if (!active || typeof document === "undefined") {
      popBottomSurfaceChrome(id);
      return;
    }

    const sync = () => {
      const isDark = document.documentElement.classList.contains("dark");
      pushBottomSurfaceChrome(
        id,
        isDark ? darkColor : lightColor,
        isDark ? "dark" : "light",
      );
    };

    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class"],
    });

    return () => {
      observer.disconnect();
      popBottomSurfaceChrome(id);
    };
  }, [active, id, lightColor, darkColor]);
}

/**
 * Registers a screen-dimming scrim (Modal / Dialog / AlertDialog / BottomSheet / Sheet)
 * so top status bar & root chrome dim and restore in lockstep with the backdrop.
 */
export function useOverlayScrim(active: boolean, opacity = 0.5) {
  const id = useId();
  useEffect(() => {
    if (!active) {
      popOverlayScrim(id);
      return;
    }
    pushOverlayScrim(id, opacity);
    return () => {
      popOverlayScrim(id);
    };
  }, [active, id, opacity]);
}
