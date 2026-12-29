"use client";

import React, { useEffect, useRef, useState } from "react";
import { m, AnimatePresence, useReducedMotion } from "framer-motion";
import type { VersionHistoryEntry } from "@/data/version-history";
import { Button } from "@/components/ui/button";
import { Sparkles, X } from "lucide-react";
import { VersionReleaseNotes } from "@/components/VersionReleaseNotes";
import { useOverlayScrim } from "@/lib/theme-color";
import { useAlarmAlert } from "@/lib/alarm-audio";

function ReleaseDialogSurface({
  children,
  onDismiss,
}: {
  children: React.ReactNode;
  onDismiss: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  React.useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog || !dialog.isConnected) return;

    const opener =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    if (!dialog.open && typeof dialog.showModal === "function") {
      try {
        dialog.showModal();
      } catch {
        /* ignore if already open or detached */
      }
    }

    return () => {
      if (dialog.open) dialog.close();

      if (
        opener?.isConnected &&
        opener !== document.body &&
        !opener.matches(":disabled") &&
        !opener.closest('[inert], [aria-hidden="true"]') &&
        document.activeElement === document.body
      ) {
        opener.focus({ preventScroll: true });
      }
    };
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby="whats-new-title"
      onCancel={(event) => {
        event.preventDefault();
        onDismiss();
      }}
      className="fixed inset-0 m-0 h-[100dvh] max-h-none w-full max-w-none overflow-hidden border-0 bg-transparent p-0 text-foreground backdrop:bg-transparent open:flex open:items-center open:justify-center open:p-4"
    >
      {children}
    </dialog>
  );
}

export function WhatsNewDialog() {
  const [isOpen, setIsOpen] = useState(false);
  const [missedVersions, setMissedVersions] = useState<VersionHistoryEntry[]>([]);
  const latestIdRef = useRef<string | null>(null);
  const prefersReducedMotion = useReducedMotion();

  const alarmAlert = useAlarmAlert();
  const isVisible = isOpen && alarmAlert === null;

  useOverlayScrim(isVisible, 0.6);

  useEffect(() => {
    let cancelled = false;

    // Only run on client
    const checkVersion = async () => {
      try {
        const appVersion = process.env.NEXT_PUBLIC_APP_VERSION;
        const expectedLatestId =
          appVersion && appVersion !== "0.0.0" ? `release-${appVersion}` : null;
        const lastSeen = window.localStorage.getItem("lastSeenReleaseId");

        // Fast path: skip loading the full changelog when the user has already seen this release.
        if (expectedLatestId && lastSeen === expectedLatestId) {
          latestIdRef.current = expectedLatestId;
          return;
        }

        const { VERSION_HISTORY } = await import("@/data/version-history");
        if (cancelled) return;

        const latest = VERSION_HISTORY[0];
        if (!latest) return;
        latestIdRef.current = latest.id;

        // If no record exists, or it's an old record
        if (lastSeen !== latest.id) {
          // Find all versions since last seen
          let missed: VersionHistoryEntry[] = [];
          if (!lastSeen) {
            // First time, just show the latest 3
            missed = VERSION_HISTORY.slice(0, 3);
          } else {
            // Find index of last seen
            const index = VERSION_HISTORY.findIndex((v) => v.id === lastSeen);
            if (index === -1) {
              // Last seen not found (maybe very old), show latest 3
              missed = VERSION_HISTORY.slice(0, 3);
            } else if (index > 0) {
              // Show all versions up to the last seen
              missed = VERSION_HISTORY.slice(0, index);
            }
          }

          if (missed.length > 0) {
            setMissedVersions(missed);
            setIsOpen(true);
          } else {
            // Edge case: maybe they have a completely new id but we found no missed versions.
            window.localStorage.setItem("lastSeenReleaseId", latest.id);
          }
        }
      } catch (e) {
        console.error("Failed to check version history", e);
      }
    };

    void checkVersion();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleDismiss = () => {
    setIsOpen(false);
    if (latestIdRef.current) {
      window.localStorage.setItem("lastSeenReleaseId", latestIdRef.current);
    }
  };

  return (
    <AnimatePresence>
      {isVisible && (
        <ReleaseDialogSurface key="whats-new" onDismiss={handleDismiss}>
          <m.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={prefersReducedMotion ? { duration: 0 } : undefined}
            className="absolute inset-0 bg-black/60 backdrop-blur-md"
            onClick={handleDismiss}
          />
          <m.div
            initial={prefersReducedMotion ? false : { opacity: 0, scale: 0.98, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, scale: 0.98, y: 6 }}
            transition={
              prefersReducedMotion
                ? { duration: 0 }
                : { duration: 0.2, ease: [0.22, 1, 0.36, 1] }
            }
            className="relative w-full max-w-lg bg-[#FAF8F5]/[0.98] dark:bg-[#161B1E]/[0.98] backdrop-blur-3xl rounded-[28px] shadow-2xl overflow-hidden border border-foreground/[0.08] flex flex-col max-h-[min(85dvh,calc(100dvh-2rem-env(safe-area-inset-top)-env(safe-area-inset-bottom)))]"
          >
            <div className="flex shrink-0 items-center justify-between border-b border-border px-4 py-3 sm:px-6">
              <div className="flex items-center gap-2.5">
                <span className="flex size-8 items-center justify-center rounded-lg bg-orange-500/10 text-orange-600 dark:text-orange-400">
                  <Sparkles className="size-4" aria-hidden="true" />
                </span>
                <h2 id="whats-new-title" className="text-lg font-semibold text-foreground">最新更新</h2>
              </div>
              <Button variant="ghost" size="icon" aria-label="關閉更新通知" onClick={handleDismiss}>
                <X className="size-4" />
              </Button>
            </div>
            <div className="min-h-0 space-y-6 overflow-y-auto overscroll-contain p-4 sm:p-6">
              {missedVersions.map((entry, index) => <VersionReleaseNotes key={entry.id} entry={entry} defaultOpen={index === 0} />)}
            </div>

            {/* Footer */}
            <div className="p-6 pt-4 bg-white/50 dark:bg-[#0B1012]/50 backdrop-blur-md border-t border-stone-200/80 dark:border-white/10">
              <Button
                onClick={handleDismiss}
                className="w-full h-12 rounded-full bg-tonal-primary hover:bg-tonal-primary/90 text-tonal-on-primary font-semibold text-sm motion-safe:active:scale-[0.98] transition-transform duration-150 motion-reduce:transition-none"
              >
                開始體驗 / Let's Go
              </Button>
            </div>
          </m.div>
        </ReleaseDialogSurface>
      )}
    </AnimatePresence>
  );
}
