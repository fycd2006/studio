"use client";

import { useEffect, useState } from "react";

interface VisualViewportState {
  height: number;
  offsetTop: number;
  keyboardOffset: number;
  isKeyboardOpen: boolean;
}

const DEFAULT_STATE: VisualViewportState = {
  height: 0,
  offsetTop: 0,
  keyboardOffset: 0,
  isKeyboardOpen: false,
};

export function useVisualViewport(): VisualViewportState {
  const [state, setState] = useState<VisualViewportState>(DEFAULT_STATE);

  useEffect(() => {
    if (typeof window === "undefined") return;

    let rafId: number | null = null;

    const measure = () => {
      rafId = null;
      const vv = window.visualViewport;
      if (!vv) {
        setState((prev) => {
          const next = {
            height: window.innerHeight,
            offsetTop: 0,
            keyboardOffset: 0,
            isKeyboardOpen: false,
          };
          return prev.height === next.height &&
            prev.offsetTop === next.offsetTop &&
            prev.keyboardOffset === next.keyboardOffset &&
            prev.isKeyboardOpen === next.isKeyboardOpen
            ? prev
            : next;
        });
        return;
      }

      const keyboardOffset = Math.max(0, Math.round(window.innerHeight - (vv.height + vv.offsetTop)));
      const next: VisualViewportState = {
        height: Math.round(vv.height),
        offsetTop: Math.round(vv.offsetTop),
        keyboardOffset,
        isKeyboardOpen: keyboardOffset > 80,
      };

      setState((prev) =>
        prev.height === next.height &&
        prev.offsetTop === next.offsetTop &&
        prev.keyboardOffset === next.keyboardOffset &&
        prev.isKeyboardOpen === next.isKeyboardOpen
          ? prev
          : next,
      );
    };

    const schedule = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(measure);
    };

    const vv = window.visualViewport;
    vv?.addEventListener("resize", schedule);
    vv?.addEventListener("scroll", schedule);
    window.addEventListener("resize", schedule);
    measure();

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      vv?.removeEventListener("resize", schedule);
      vv?.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, []);

  return state;
}
