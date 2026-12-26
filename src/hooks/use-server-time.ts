"use client";

import { useEffect, useCallback, useState } from "react";

// Global time offset (shared across all components)
let globalTimeOffset = 0;
let lastSyncTime = 0;
let globalSyncError: string | null = null;
let globalSyncing = false;
const listeners = new Set<() => void>();

const SYNC_INTERVAL = 5 * 60 * 1000; // Re-sync every 5 minutes

export interface ServerTimeState {
  offsetMs: number;
  lastSyncedAt: number | null;
  syncError: string | null;
}

function getSnapshot(): ServerTimeState {
  return {
    offsetMs: globalTimeOffset,
    lastSyncedAt: lastSyncTime > 0 ? lastSyncTime : null,
    syncError: globalSyncError,
  };
}

function emitChange() {
  for (const listener of listeners) listener();
}

/**
 * Returns the corrected current time using the NTP-like offset.
 * Can be called from anywhere after the hook has initialized.
 */
export function getCorrectedNow(): number {
  return Date.now() + globalTimeOffset;
}

/**
 * Returns the current client-to-server time offset in milliseconds.
 */
export function getServerTimeOffset(): number {
  return globalTimeOffset;
}

/**
 * Hook that calculates the time offset between the client and the web server.
 * Uses a lightweight HTTP HEAD request to fetch the standard HTTP Date header.
 */
export function useServerTime(): ServerTimeState {
  const [state, setState] = useState<ServerTimeState>(getSnapshot);

  useEffect(() => {
    const listener = () => setState(getSnapshot());
    listeners.add(listener);
    // Sync in case another caller completed between render and effect
    setState(getSnapshot());
    return () => {
      listeners.delete(listener);
    };
  }, []);

  const syncTime = useCallback(async () => {
    if (globalSyncing) return;
    globalSyncing = true;

    try {
      const sendTime = Date.now();
      
      // Use cache: 'no-store' and a timestamp query parameter to bypass cache
      const res = await fetch(`/?_ts=${sendTime}`, { 
        method: "HEAD",
        cache: "no-store"
      });
      
      const receiveTime = Date.now();
      const serverDateStr = res.headers.get("Date");

      if (serverDateStr) {
        const serverTs = new Date(serverDateStr).getTime();
        if (!isNaN(serverTs)) {
          const latency = (receiveTime - sendTime) / 2;
          globalTimeOffset = (serverTs + latency) - receiveTime;
          lastSyncTime = receiveTime;
          globalSyncError = null;
          emitChange();
          console.log(
            `[ServerTime] HTTP offset: ${globalTimeOffset.toFixed(0)}ms, latency: ${latency.toFixed(0)}ms`
          );
        } else {
          globalSyncError = "伺服器時間格式異常";
          emitChange();
          console.warn("[ServerTime] Failed to parse Date header:", serverDateStr);
        }
      } else {
        globalSyncError = "缺少伺服器時間標頭";
        emitChange();
        console.warn("[ServerTime] Date header missing from response headers");
      }
    } catch (err) {
      globalSyncError = "時間同步失敗";
      emitChange();
      console.warn("[ServerTime] Sync failed:", err);
    } finally {
      globalSyncing = false;
    }
  }, []);

  useEffect(() => {
    // Initial sync (skip if another mounted caller synced very recently)
    if (lastSyncTime === 0 || Date.now() - lastSyncTime >= SYNC_INTERVAL) {
      syncTime();
    }

    // Periodic re-sync
    const interval = setInterval(() => {
      const elapsed = Date.now() - lastSyncTime;
      if (elapsed >= SYNC_INTERVAL) {
        syncTime();
      }
    }, SYNC_INTERVAL);

    // Re-sync when page becomes visible
    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        const elapsed = Date.now() - lastSyncTime;
        if (elapsed >= SYNC_INTERVAL) {
          syncTime();
        }
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [syncTime]);

  return state;
}
