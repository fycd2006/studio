"use client"

import { LazyMotion, MotionConfig } from "framer-motion";

const loadFeatures = () => import("framer-motion").then((mod) => mod.domMax);

/**
 * Provides framer-motion features via lazy loading.
 * Uses domMax so `m.*` supports layout, layoutId, and gestures across the app.
 * Wrap this around components that use framer-motion's `m` component.
 */
export function MotionProvider({ children }: { children: React.ReactNode }) {
  return (
    <MotionConfig reducedMotion="user">
      <LazyMotion features={loadFeatures}>
        {children}
      </LazyMotion>
    </MotionConfig>
  );
}
