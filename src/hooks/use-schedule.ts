"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  doc,
  getDoc,
  setDoc,
  type Firestore,
} from "firebase/firestore";
import { useDoc, useFirestore, useMemoFirebase } from "@/firebase";
import { useAuth } from "@/lib/auth-context";
import type { CampSchedule, ScheduleDay } from "@/types/schedule";

const COLLECTION_NAME = "campSchedules";
const AUTO_SAVE_DEBOUNCE_MS = 500;
const MAX_HISTORY_SNAPSHOTS = 40;

export type ScheduleSaveStatus = "idle" | "saving" | "saved" | "error";

export interface ScheduleSaveOptions {
  immediate?: boolean;
  skipHistory?: boolean;
}

export function createEmptySchedule(campId: string, ownerId: string): CampSchedule {
  return {
    campId,
    ownerId,
    campNotes: "",
    days: [],
    updatedAt: Date.now(),
  };
}

/** Firestore rejects `undefined` values inside objects/arrays; strip them recursively. */
function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

function cloneSchedule(schedule: CampSchedule): CampSchedule {
  return {
    ...schedule,
    days: schedule.days.map((day) => ({
      ...day,
      slots: day.slots.map((slot) => ({
        ...slot,
        subItems: slot.subItems ? slot.subItems.map((sub) => ({ ...sub })) : undefined,
        rotation: slot.rotation ? { ...slot.rotation } : undefined,
      })),
    })),
  };
}

export async function loadCampScheduleOnce(
  db: Firestore,
  campId: string,
): Promise<CampSchedule | null> {
  if (!campId) return null;
  const snap = await getDoc(doc(db, COLLECTION_NAME, campId));
  if (!snap.exists()) return null;
  const data = snap.data() as Partial<CampSchedule>;
  return {
    campId: data.campId || snap.id,
    ownerId: data.ownerId || "",
    campNotes: typeof data.campNotes === "string" ? data.campNotes : "",
    days: Array.isArray(data.days) ? data.days : [],
    updatedAt: typeof data.updatedAt === "number" ? data.updatedAt : Date.now(),
    updatedBy: data.updatedBy,
  };
}

export function useSchedule(campId: string | null | undefined) {
  const firestore = useFirestore();
  const { member } = useAuth();

  const normalizedCampId = campId || null;

  const docRef = useMemoFirebase(
    () => (normalizedCampId ? doc(firestore, COLLECTION_NAME, normalizedCampId) : null),
    [firestore, normalizedCampId],
  );

  const { data: remoteData, isLoading, error } = useDoc<CampSchedule>(docRef);

  const [draft, setDraft] = useState<CampSchedule | null>(null);
  const [saveStatus, setSaveStatus] = useState<ScheduleSaveStatus>("idle");
  const [historyTick, setHistoryTick] = useState(0);

  const activeCampRef = useRef<string | null>(normalizedCampId);
  const draftRef = useRef<CampSchedule | null>(null);
  const pendingSaveRef = useRef<CampSchedule | null>(null);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveSeqRef = useRef(0);
  const hasDirtyLocalRef = useRef(false);
  const pastRef = useRef<CampSchedule[]>([]);
  const futureRef = useRef<CampSchedule[]>([]);

  // Reset local state & history when camp changes.
  useEffect(() => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    activeCampRef.current = normalizedCampId;
    pendingSaveRef.current = null;
    hasDirtyLocalRef.current = false;
    pastRef.current = [];
    futureRef.current = [];
    setDraft(null);
    setSaveStatus("idle");
    setHistoryTick((n) => n + 1);
  }, [normalizedCampId]);

  // Sync incoming remote snapshots unless there is an unsaved local edit waiting.
  useEffect(() => {
    if (!normalizedCampId) {
      draftRef.current = null;
      setDraft(null);
      return;
    }
    if (hasDirtyLocalRef.current) return;
    if (remoteData) {
      const normalized: CampSchedule = {
        campId: remoteData.campId || normalizedCampId,
        ownerId: remoteData.ownerId || "",
        campNotes: typeof remoteData.campNotes === "string" ? remoteData.campNotes : "",
        days: Array.isArray(remoteData.days) ? remoteData.days : [],
        updatedAt: typeof remoteData.updatedAt === "number" ? remoteData.updatedAt : Date.now(),
        updatedBy: remoteData.updatedBy,
      };
      draftRef.current = normalized;
      setDraft(normalized);
    } else if (!isLoading) {
      draftRef.current = null;
      setDraft(null);
    }
  }, [remoteData, isLoading, normalizedCampId]);

  const flushWrite = useCallback(
    async (target: CampSchedule, campKey: string): Promise<boolean> => {
      const seq = ++saveSeqRef.current;
      setSaveStatus("saving");
      try {
        const payload = stripUndefinedDeep<CampSchedule>({
          ...target,
          campId: campKey,
          ownerId: target.ownerId || member?.uid || "",
          updatedAt: Date.now(),
          updatedBy: member?.uid,
        });
        await setDoc(doc(firestore, COLLECTION_NAME, campKey), payload);
        if (activeCampRef.current === campKey && seq === saveSeqRef.current) {
          pendingSaveRef.current = null;
          hasDirtyLocalRef.current = false;
          setSaveStatus("saved");
        }
        return true;
      } catch (err) {
        console.error("[useSchedule] Failed to save schedule:", err);
        if (activeCampRef.current === campKey && seq === saveSeqRef.current) {
          hasDirtyLocalRef.current = false;
          setSaveStatus("error");
        }
        return false;
      }
    },
    [firestore, member?.uid],
  );

  // Flush any pending debounced save on unmount.
  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      const pending = pendingSaveRef.current;
      const campKey = activeCampRef.current;
      if (pending && campKey) {
        const payload = stripUndefinedDeep<CampSchedule>({
          ...pending,
          campId: campKey,
          ownerId: pending.ownerId || member?.uid || "",
          updatedAt: Date.now(),
          updatedBy: member?.uid,
        });
        void setDoc(doc(firestore, COLLECTION_NAME, campKey), payload).catch((err) => {
          console.error("[useSchedule] Unmount flush failed:", err);
        });
      }
    };
  }, [firestore, member?.uid]);

  const pushHistory = useCallback((snapshot: CampSchedule | null) => {
    if (!snapshot) return;
    const nextPast = [...pastRef.current, cloneSchedule(snapshot)];
    if (nextPast.length > MAX_HISTORY_SNAPSHOTS) {
      nextPast.splice(0, nextPast.length - MAX_HISTORY_SNAPSHOTS);
    }
    pastRef.current = nextPast;
    futureRef.current = [];
    setHistoryTick((n) => n + 1);
  }, []);

  const saveSchedule = useCallback(
    async (next: CampSchedule, options?: ScheduleSaveOptions): Promise<boolean> => {
      const campKey = normalizedCampId || next.campId;
      if (!campKey) return false;

      if (!options?.skipHistory && draftRef.current) {
        pushHistory(draftRef.current);
      }

      const stamped: CampSchedule = {
        ...next,
        campId: campKey,
        ownerId: next.ownerId || draftRef.current?.ownerId || member?.uid || "",
        updatedAt: Date.now(),
        updatedBy: member?.uid,
      };

      draftRef.current = stamped;
      pendingSaveRef.current = stamped;
      hasDirtyLocalRef.current = true;
      setDraft(stamped);

      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }

      if (options?.immediate) {
        return flushWrite(stamped, campKey);
      }

      setSaveStatus("saving");
      debounceTimerRef.current = setTimeout(() => {
        debounceTimerRef.current = null;
        const latest = pendingSaveRef.current;
        if (latest && activeCampRef.current === campKey) {
          void flushWrite(latest, campKey);
        }
      }, AUTO_SAVE_DEBOUNCE_MS);

      return true;
    },
    [normalizedCampId, member?.uid, pushHistory, flushWrite],
  );

  const updateDays = useCallback(
    async (
      updater: ScheduleDay[] | ((days: ScheduleDay[]) => ScheduleDay[]),
      options?: ScheduleSaveOptions,
    ): Promise<boolean> => {
      if (!normalizedCampId) return false;
      const base = draftRef.current ?? createEmptySchedule(normalizedCampId, member?.uid || "");
      const nextDays = typeof updater === "function" ? updater(base.days) : updater;
      return saveSchedule({ ...base, days: nextDays }, options);
    },
    [normalizedCampId, member?.uid, saveSchedule],
  );

  const updateCampNotes = useCallback(
    async (campNotes: string, options?: ScheduleSaveOptions): Promise<boolean> => {
      if (!normalizedCampId) return false;
      const base = draftRef.current ?? createEmptySchedule(normalizedCampId, member?.uid || "");
      return saveSchedule({ ...base, campNotes }, options);
    },
    [normalizedCampId, member?.uid, saveSchedule],
  );

  const linkSlotToTable = useCallback(
    async (
      dayId: string,
      slotId: string,
      tableId: string | null,
      options?: { immediate?: boolean },
    ): Promise<boolean> => {
      if (!normalizedCampId) return false;
      const base = draftRef.current ?? createEmptySchedule(normalizedCampId, member?.uid || "");
      let changed = false;
      const nextDays = base.days.map((day) => {
        if (day.id !== dayId) return day;
        return {
          ...day,
          slots: day.slots.map((slot) => {
            if (slot.id !== slotId) return slot;
            changed = true;
            return {
              ...slot,
              rotation: {
                isRotation: slot.rotation?.isRotation ?? true,
                roundMinutes: slot.rotation?.roundMinutes ?? null,
                whistleRule: slot.rotation?.whistleRule,
                linkedTableId: tableId,
              },
            };
          }),
        };
      });
      if (!changed) return false;
      return saveSchedule(
        { ...base, days: nextDays },
        { immediate: options?.immediate ?? true },
      );
    },
    [normalizedCampId, member?.uid, saveSchedule],
  );

  const undo = useCallback(async (): Promise<boolean> => {
    if (pastRef.current.length === 0 || !draftRef.current) return false;
    const previous = pastRef.current[pastRef.current.length - 1];
    pastRef.current = pastRef.current.slice(0, -1);
    futureRef.current = [cloneSchedule(draftRef.current), ...futureRef.current].slice(
      0,
      MAX_HISTORY_SNAPSHOTS,
    );
    setHistoryTick((n) => n + 1);
    return saveSchedule(previous, { skipHistory: true });
  }, [saveSchedule]);

  const redo = useCallback(async (): Promise<boolean> => {
    if (futureRef.current.length === 0 || !draftRef.current) return false;
    const next = futureRef.current[0];
    futureRef.current = futureRef.current.slice(1);
    pastRef.current = [...pastRef.current, cloneSchedule(draftRef.current)].slice(
      -MAX_HISTORY_SNAPSHOTS,
    );
    setHistoryTick((n) => n + 1);
    return saveSchedule(next, { skipHistory: true });
  }, [saveSchedule]);

  const historyFlags = useMemo(
    () => ({
      canUndo: pastRef.current.length > 0,
      canRedo: futureRef.current.length > 0,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [historyTick],
  );

  return {
    schedule: draft,
    isLoading,
    error,
    saveStatus,
    saveSchedule,
    updateDays,
    updateCampNotes,
    linkSlotToTable,
    undo,
    redo,
    canUndo: historyFlags.canUndo,
    canRedo: historyFlags.canRedo,
  };
}
