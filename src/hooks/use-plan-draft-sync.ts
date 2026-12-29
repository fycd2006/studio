"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { canMarkSaved, hasFailedWrite, recordWrite, type FieldResults } from "@/lib/plan-sync";
import type { LessonPlan } from "@/types/plan";

export function usePlanDraftSync(pendingUpdatesRef: RefObject<Partial<LessonPlan>>) {
  const [syncStatus, setSyncStatus] = useState<"saved" | "saving" | "slow" | "error">("saved");
  const [isOffline, setIsOffline] = useState(false);
  /** 每次有新修改就加一，舊的「已寫入」回報才不會蓋掉新修改的狀態。 */
  const saveSequenceRef = useRef(0);
  const dirtyEditorsRef = useRef(new Set<string>());
  const writeResultsRef = useRef<FieldResults>(new Map());

  const markDirty = useCallback((field?: string) => {
    if (field) dirtyEditorsRef.current.add(field);
    saveSequenceRef.current++;
    setSyncStatus((status) =>
      status === "slow" || status === "error" ? status : "saving"
    );
  }, []);

  // Track the actual write promises, including transactions that have not started yet.
  const outstanding = useRef(new Set<Promise<boolean>>());
  const markFlushedSaved = useCallback((
    write: Promise<boolean>,
    updates: Partial<LessonPlan>,
  ) => {
    const sequence = ++saveSequenceRef.current;
    const writes = outstanding.current;
    const fields = Object.keys(updates).filter(key => key !== "updatedAt");

    setSyncStatus((status) =>
      status === "slow" || status === "error" ? status : "saving"
    );

    const tracked = write.catch((err) => {
      console.error("[PlanEditor] 儲存失敗:", err);
      return false;
    }).then((ok) => {
      writes.delete(tracked);
      writeResultsRef.current = recordWrite(
        writeResultsRef.current,
        fields,
        sequence,
        ok,
      );

      if (hasFailedWrite(writeResultsRef.current)) {
        setSyncStatus("error");
      }

      return ok;
    });

    writes.add(tracked);

    void Promise.all(Array.from(writes)).then((results) => {
      if (results.some(result => !result) && hasFailedWrite(writeResultsRef.current)) {
        setSyncStatus("error");
        return;
      }

      if (canMarkSaved(
        sequence,
        saveSequenceRef.current,
        writes.size,
        pendingUpdatesRef.current,
        dirtyEditorsRef.current.size,
        writeResultsRef.current,
      )) {
        setSyncStatus("saved");
      }
    });
  }, [pendingUpdatesRef]);

  useEffect(() => {
    const update = () => setIsOffline(!navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

  useEffect(() => {
    if (syncStatus !== "saving") return;
    const timer = setTimeout(() => {
      setSyncStatus(status => status === "saving" ? "slow" : status);
    }, 10_000);
    return () => clearTimeout(timer);
  }, [syncStatus]);

  return {
    syncStatus, setSyncStatus, isOffline, saveSequenceRef,
    dirtyEditorsRef, writeResultsRef, outstanding, markDirty, markFlushedSaved,
  };
}
