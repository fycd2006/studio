import type { Transition } from "framer-motion";
import { triggerNativeHaptic } from "@/lib/capacitor-bridge";

/**
 * Google Material 3 Expressive (M3E) Spring Physics Tokens.
 * - Spatial springs: position, scale, shape morphing (expressive overshoot).
 * - Effects springs: opacity, color (critically damped, zero bounce).
 */
export const M3_SPRING_FAST_SPATIAL: Transition = {
  type: "spring",
  stiffness: 800,
  damping: 34, // ζ ≈ 0.60
  mass: 1,
};

export const M3_SPRING_DEFAULT_SPATIAL: Transition = {
  type: "spring",
  stiffness: 380,
  damping: 31, // ζ ≈ 0.80
  mass: 1,
};

export const M3_SPRING_SLOW_SPATIAL: Transition = {
  type: "spring",
  stiffness: 200,
  damping: 23, // ζ ≈ 0.80
  mass: 1,
};

export const M3_SPRING_FAST_EFFECTS: Transition = {
  type: "spring",
  stiffness: 3800,
  damping: 123, // ζ = 1.00 (critically damped)
  mass: 1,
};

/** Subtle tactile haptic tap on supported mobile devices (respects reduced motion). */
export function triggerHaptic(durationMs = 8): void {
  if (typeof window === "undefined" || typeof navigator === "undefined") return;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  if (triggerNativeHaptic(durationMs)) return;
  if (!("vibrate" in navigator)) return;
  try {
    navigator.vibrate(durationMs);
  } catch {
    // Ignore unsupported environments.
  }
}
