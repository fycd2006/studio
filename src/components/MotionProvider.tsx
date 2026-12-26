"use client"

import { LazyMotion, MotionConfig, domMax } from "framer-motion";

/**
 * Provides framer-motion features via lazy loading.
 * Uses domMax so `m.*` supports layout, layoutId, and gestures across the app.
 * Wrap this around components that use framer-motion's `m` component.
 */
export function MotionProvider({ children }: { children: React.ReactNode }) {
  return (
    <MotionConfig reducedMotion="user">
      <LazyMotion features={domMax}>
        {children}
      </LazyMotion>
    </MotionConfig>
  );
}
