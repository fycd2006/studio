"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import {
  captureClientFeedback, feedbackClick, flushFeedbackOnHide, flushFeedbackReports, recordFeedbackStep,
} from "@/lib/feedback-client";

export function FeedbackDiagnostics() {
  const pathname = usePathname();

  useEffect(() => {
    recordFeedbackStep("open", pathname);
  }, [pathname]);

  useEffect(() => {
    let lastScroll = 0;
    let touch: { x: number; y: number; homePhotos: boolean } | undefined;
    const onScroll = () => {
      const now = Date.now();
      if (now - lastScroll < 250) return;
      lastScroll = now;
      recordFeedbackStep("scroll");
    };
    const onTouchStart = (event: TouchEvent) => {
      const point = event.touches.length === 1 ? event.touches[0] : null;
      touch = point ? {
        x: point.clientX, y: point.clientY,
        homePhotos: event.target instanceof Element && !!event.target.closest("[data-feedback-home-photos]"),
      } : undefined;
    };
    const onTouchEnd = (event: TouchEvent) => {
      const start = touch;
      touch = undefined;
      const point = event.changedTouches[0];
      if (!start || !point) return;
      const dx = Math.abs(start.x - point.clientX);
      const dy = Math.abs(start.y - point.clientY);
      if (Math.hypot(dx, dy) >= 40) recordFeedbackStep(start.homePhotos && dx > dy ? "home-hero-swipe" : "swipe");
    };
    const onError = (event: Event) => {
      if (event instanceof ErrorEvent) {
        if (event.filename || event.error) captureClientFeedback("script", event.error, {
          url: event.filename, line: event.lineno, column: event.colno,
        });
      } else if (event.target instanceof HTMLScriptElement || event.target instanceof HTMLLinkElement) {
        captureClientFeedback("resource", undefined, {
          url: event.target instanceof HTMLScriptElement ? event.target.src : event.target.href,
        });
      }
    };
    const onRejection = (event: PromiseRejectionEvent) => captureClientFeedback("rejection", event.reason);
    const retry = () => void flushFeedbackReports();

    window.addEventListener("error", onError, true);
    window.addEventListener("unhandledrejection", onRejection);
    window.addEventListener("online", retry);
    window.addEventListener("pagehide", flushFeedbackOnHide);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchend", onTouchEnd, { passive: true });
    window.addEventListener("click", feedbackClick, true);
    document.addEventListener("visibilitychange", flushFeedbackOnHide);
    const timer = window.setInterval(retry, 30_000);
    retry();
    return () => {
      window.removeEventListener("error", onError, true);
      window.removeEventListener("unhandledrejection", onRejection);
      window.removeEventListener("online", retry);
      window.removeEventListener("pagehide", flushFeedbackOnHide);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("click", feedbackClick, true);
      document.removeEventListener("visibilitychange", flushFeedbackOnHide);
      window.clearInterval(timer);
    };
  }, []);
  return null;
}
