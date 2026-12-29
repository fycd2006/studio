"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  doc,
  getDoc,
  runTransaction,
  type Firestore,
} from "firebase/firestore";
import { useDoc, useFirestore, useMemoFirebase, useUser } from "@/firebase";
import { useAuth } from "@/lib/auth-context";
import { useTranslation } from "@/lib/i18n-context";
import { hasDuplicateScheduleIds, mergeSchedule, sameScheduleContent, settleWrite } from "@/lib/schedule-merge";
import { formatScheduleSyncError } from "@/lib/schedule-sync";
import type { CampSchedule, ScheduleDay } from "@/types/schedule";

const COLLECTION_NAME = "campSchedules";
const AUTO_SAVE_DEBOUNCE_MS = 500;
const MAX_HISTORY_SNAPSHOTS = 40;
const HISTORY_MERGE_MS = 4000;

export type ScheduleSaveStatus = "idle" | "saving" | "saved" | "error";

export interface ScheduleSaveOptions {
  immediate?: boolean;
  requireUniqueIds?: boolean;
  skipHistory?: boolean;
  /** 同一格連續打字共用一個 key，整段合成一步復原 */
  historyKey?: string;
}

interface HistoryEntry {
  id: number;
  snapshot: CampSchedule;
}

interface ImmediateWaiter {
  campEpoch: number;
  targetRevision: number;
  requireUniqueIds?: boolean;
  before: CampSchedule;
  wasNullBefore: boolean;
  after: CampSchedule;
  historyEntryId: number | null;
  historySeqAfterAction: number;
  savedFuture: HistoryEntry[];
  resolve: (ok: boolean) => void;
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

function emptyScheduleFor(campId: string, ownerId = ""): CampSchedule {
  return {
    campId,
    ownerId,
    campNotes: "",
    days: [],
    updatedAt: 0,
  };
}

function isScheduleDirty(
  draft: CampSchedule | null,
  base: CampSchedule | null,
): boolean {
  if (!draft) return false;
  return !sameScheduleContent(
    draft,
    base ?? emptyScheduleFor(draft.campId, draft.ownerId),
  );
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

function normalizeRemoteSchedule(
  remoteData: Partial<CampSchedule>,
  campId: string,
): CampSchedule {
  return {
    campId: remoteData.campId || campId,
    ownerId: remoteData.ownerId || "",
    campNotes: typeof remoteData.campNotes === "string" ? remoteData.campNotes : "",
    days: Array.isArray(remoteData.days) ? remoteData.days : [],
    updatedAt: typeof remoteData.updatedAt === "number" ? remoteData.updatedAt : Date.now(),
    updatedBy: remoteData.updatedBy,
  };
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

function pendingStorageKey(uid: string, campId: string): string {
  return `schedule-pending:${uid}:${campId}`;
}

function savePendingToStorage(
  uid: string | undefined,
  isAdmin: boolean,
  campId: string,
  base: CampSchedule | null,
  draft: CampSchedule,
): void {
  if (!isAdmin || !uid || !campId) return;
  try {
    localStorage.setItem(
      pendingStorageKey(uid, campId),
      JSON.stringify({
        base: base ?? emptyScheduleFor(campId, uid),
        draft,
      }),
    );
  } catch {
    // 忽略本機空間不足或瀏覽器封鎖儲存
  }
}

function clearPendingFromStorage(
  uid: string | undefined,
  campId: string | null,
): void {
  if (!uid || !campId) return;
  try {
    localStorage.removeItem(pendingStorageKey(uid, campId));
  } catch {
    // ignore
  }
}

function isParsedSchedule(value: unknown): value is CampSchedule {
  return (
    Boolean(value) &&
    typeof value === "object" &&
    Array.isArray((value as CampSchedule).days)
  );
}

function readPendingFromStorage(
  uid: string | undefined,
  isAdmin: boolean,
  campId: string,
): { base: CampSchedule; draft: CampSchedule } | null {
  if (!isAdmin || !uid || !campId) return null;
  const key = pendingStorageKey(uid, campId);
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    if (
      !parsed ||
      typeof parsed !== "object" ||
      !("base" in parsed) ||
      !("draft" in parsed)
    ) {
      localStorage.removeItem(key);
      return null;
    }
    const { base, draft } = parsed as { base: unknown; draft: unknown };
    if (!isParsedSchedule(base) || !isParsedSchedule(draft)) {
      localStorage.removeItem(key);
      return null;
    }
    return { base, draft };
  } catch {
    try {
      localStorage.removeItem(key);
    } catch {
      // ignore
    }
    return null;
  }
}

/** 透過 Firestore 交易讀取最新雲端版本、三方合併並寫回；交易內不含任何副作用。 */
async function commitMergedSchedule(params: {
  db: Firestore;
  campId: string;
  sent: CampSchedule;
  sentBase: CampSchedule | null;
  uid?: string;
  requireUniqueIds?: boolean;
}): Promise<CampSchedule> {
  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    const err = new Error("Offline") as Error & { code?: string };
    err.code = "unavailable";
    throw err;
  }

  const { db, campId, sent, sentBase, uid } = params;
  const ref = doc(db, COLLECTION_NAME, campId);
  const empty = emptyScheduleFor(campId, uid || "");

  return runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    const remote = snap.exists()
      ? normalizeRemoteSchedule(snap.data() as Partial<CampSchedule>, campId)
      : null;

    const merged = remote
      ? mergeSchedule(sentBase ?? empty, sent, remote)
      : sent;

    const updatedAt = remote
      ? Math.max(Date.now(), remote.updatedAt + 1)
      : Date.now();

    const payload = stripUndefinedDeep<CampSchedule>({
      ...merged,
      campId,
      ownerId: merged.ownerId || remote?.ownerId || sent.ownerId || uid || "",
      updatedAt,
      updatedBy: uid,
    });

    if (params.requireUniqueIds && hasDuplicateScheduleIds(payload.days)) {
      throw new Error("Duplicate schedule IDs after merge");
    }
    tx.set(ref, payload);
    return payload;
  });
}

export async function loadCampScheduleOnce(
  db: Firestore,
  campId: string,
): Promise<CampSchedule | null> {
  if (!campId) return null;
  const snap = await getDoc(doc(db, COLLECTION_NAME, campId));
  if (!snap.exists()) return null;
  const data = snap.data() as Partial<CampSchedule>;
  return normalizeRemoteSchedule(data, snap.id);
}

export function useSchedule(campId: string | null | undefined) {
  const firestore = useFirestore();
  const { user: identity, isUserLoading } = useUser();
  const { member, role, isLoading: authLoading } = useAuth();
  const { language } = useTranslation();

  const isAdmin = role === "admin";
  const isEn = language === "en";
  const activeUser = member ? identity : null;
  const normalizedCampId = campId || null;

  // Gate Firestore subscription until both Firebase Auth and membership are ready
  // so onSnapshot does not fail permanently with permission-denied on cold load.
  const docRef = useMemoFirebase(
    () =>
      firestore && activeUser && normalizedCampId
        ? doc(firestore, COLLECTION_NAME, normalizedCampId)
        : null,
    [firestore, activeUser, normalizedCampId],
  );

  const { data: remoteData, isLoading: docLoading, error } = useDoc<CampSchedule>(docRef);

  const isLoading =
    Boolean(normalizedCampId) &&
    (isUserLoading || authLoading || (Boolean(activeUser) && docLoading));

  const [draft, setDraft] = useState<CampSchedule | null>(null);
  const [saveStatus, setSaveStatus] = useState<ScheduleSaveStatus>("idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [hasUnsent, setHasUnsent] = useState(false);
  const [historyTick, setHistoryTick] = useState(0);

  const firestoreRef = useRef(firestore);
  firestoreRef.current = firestore;
  const uidRef = useRef(member?.uid);
  uidRef.current = member?.uid;
  const isAdminRef = useRef(isAdmin);
  isAdminRef.current = isAdmin;
  const isEnRef = useRef(isEn);
  isEnRef.current = isEn;

  const activeCampRef = useRef<string | null>(normalizedCampId);
  const campEpochRef = useRef(0);
  const baseRef = useRef<CampSchedule | null>(null);
  const draftRef = useRef<CampSchedule | null>(null);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const localRevisionRef = useRef(0);
  const inFlightRef = useRef(false);
  const inFlightPromiseRef = useRef<Promise<boolean> | null>(null);
  const pendingImmediateRef = useRef<ImmediateWaiter[]>([]);
  const hasHandledInitialSnapshotRef = useRef(false);
  /** 寫入進行中暫存的最新遠端快照：undefined = 尚未收到、null = 文件被刪除 */
  const heldRemoteRef = useRef<CampSchedule | null | undefined>(undefined);
  const lastSeenRemoteRef = useRef<CampSchedule | null | undefined>(undefined);
  const pastRef = useRef<HistoryEntry[]>([]);
  const futureRef = useRef<HistoryEntry[]>([]);
  const historySeqRef = useRef(0);
  const lastEditRef = useRef<{ key: string; at: number } | null>(null);

  const syncDirtyState = useCallback((campKey: string | null): boolean => {
    const dirty = isScheduleDirty(draftRef.current, baseRef.current);
    setHasUnsent(dirty);
    if (!dirty && campKey) {
      clearPendingFromStorage(uidRef.current, campKey);
    }
    return dirty;
  }, []);

  const rebase = useCallback((from: CampSchedule, to: CampSchedule) => {
    if (pastRef.current.length > 0) {
      pastRef.current = pastRef.current.map((entry) => ({
        ...entry,
        snapshot: mergeSchedule(from, entry.snapshot, to),
      }));
    }
    if (futureRef.current.length > 0) {
      futureRef.current = futureRef.current.map((entry) => ({
        ...entry,
        snapshot: mergeSchedule(from, entry.snapshot, to),
      }));
    }
    if (pendingImmediateRef.current.length > 0) {
      pendingImmediateRef.current = pendingImmediateRef.current.map((w) => ({
        ...w,
        before: mergeSchedule(from, w.before, to),
        after: mergeSchedule(from, w.after, to),
        savedFuture: w.savedFuture.map((entry) => ({
          ...entry,
          snapshot: mergeSchedule(from, entry.snapshot, to),
        })),
      }));
    }

    if (!draftRef.current) {
      draftRef.current = to;
      setDraft(to);
      return;
    }

    const nextDraft = mergeSchedule(from, draftRef.current, to);
    if (!sameScheduleContent(draftRef.current, nextDraft)) {
      draftRef.current = nextDraft;
      setDraft(nextDraft);
    }
  }, []);

  const rollbackImmediateWaiter = useCallback(
    (w: ImmediateWaiter, campKey: string) => {
      if (draftRef.current) {
        const nextDraft = mergeSchedule(w.after, draftRef.current, w.before);
        const empty = emptyScheduleFor(campKey, uidRef.current || "");
        if (w.wasNullBefore && sameScheduleContent(nextDraft, empty)) {
          draftRef.current = null;
          setDraft(null);
        } else {
          draftRef.current = nextDraft;
          setDraft(nextDraft);
        }
      }

      const hadLaterHistory = pastRef.current.some(
        (entry) => entry.id > w.historySeqAfterAction,
      );
      pastRef.current = pastRef.current
        .filter((entry) => entry.id !== w.historyEntryId)
        .map((entry) =>
          entry.id > w.historySeqAfterAction
            ? { ...entry, snapshot: mergeSchedule(w.after, entry.snapshot, w.before) }
            : entry,
        );

      if (!hadLaterHistory && w.historyEntryId !== null) {
        futureRef.current = w.savedFuture;
      } else {
        futureRef.current = futureRef.current.map((entry) =>
          entry.id > w.historySeqAfterAction
            ? { ...entry, snapshot: mergeSchedule(w.after, entry.snapshot, w.before) }
            : entry,
        );
      }

      setHistoryTick((n) => n + 1);
    },
    [],
  );

  const triggerWrite = useCallback(
    (campKey: string): Promise<boolean> => {
      if (inFlightRef.current && inFlightPromiseRef.current) {
        return inFlightPromiseRef.current;
      }

      const epoch = campEpochRef.current;
      inFlightRef.current = true;

      const loopPromise = (async (): Promise<boolean> => {
        let lastOk = true;
        try {
          while (true) {
            if (campEpochRef.current !== epoch || activeCampRef.current !== campKey) {
              return lastOk;
            }
            const sent = draftRef.current;
            const db = firestoreRef.current;
            if (!sent || !db) {
              return lastOk;
            }

            const hasWaiters = pendingImmediateRef.current.some(
              (w) => w.campEpoch === epoch,
            );
            if (!isScheduleDirty(sent, baseRef.current) && !hasWaiters) {
              syncDirtyState(campKey);
              setSaveStatus("saved");
              setSaveError(null);
              return true;
            }

            if (debounceTimerRef.current) {
              clearTimeout(debounceTimerRef.current);
              debounceTimerRef.current = null;
            }

            const sentBase = baseRef.current;
            const sentRevision = localRevisionRef.current;
            const coveredWaiters = pendingImmediateRef.current.filter(
              (w) => w.campEpoch === epoch && w.targetRevision <= sentRevision,
            );
            const coveredSet = new Set(coveredWaiters);

            setSaveStatus("saving");

            try {
              const merged = await commitMergedSchedule({
                db,
                campId: campKey,
                sent,
                sentBase,
                uid: uidRef.current,
                requireUniqueIds: coveredWaiters.some((w) => w.requireUniqueIds),
              });

              if (campEpochRef.current !== epoch || activeCampRef.current !== campKey) {
                clearPendingFromStorage(uidRef.current, campKey);
                for (const w of coveredWaiters) w.resolve(true);
                return true;
              }

              pendingImmediateRef.current = pendingImmediateRef.current.filter(
                (w) => !coveredSet.has(w),
              );

              const held = heldRemoteRef.current;
              heldRemoteRef.current = undefined;
              const settled = settleWrite({
                base: baseRef.current,
                sent,
                merged,
                held,
                empty: emptyScheduleFor(campKey, uidRef.current || ""),
              });
              for (const [from, to] of settled.rebases) {
                rebase(from, to);
              }
              baseRef.current = settled.nextBase;

              for (const w of coveredWaiters) {
                w.resolve(true);
              }

              lastOk = true;
              const stillDirty = syncDirtyState(campKey);
              const moreWaiters = pendingImmediateRef.current.some(
                (w) => w.campEpoch === epoch,
              );

              if (!stillDirty && !moreWaiters) {
                setSaveStatus("saved");
                setSaveError(null);
                return true;
              }
            } catch (err) {
              console.error("[useSchedule] Failed to save schedule:", err);
              if (campEpochRef.current !== epoch || activeCampRef.current !== campKey) {
                for (const w of coveredWaiters) w.resolve(false);
                return false;
              }

              // 寫入失敗：反序回滾所有等待中的即時操作，保留其他未送出的打字
              const waitersToRollback = pendingImmediateRef.current.filter(
                (w) => w.campEpoch === epoch,
              );
              pendingImmediateRef.current = pendingImmediateRef.current.filter(
                (w) => w.campEpoch !== epoch,
              );
              for (let i = waitersToRollback.length - 1; i >= 0; i--) {
                const w = waitersToRollback[i];
                rollbackImmediateWaiter(w, campKey);
                w.resolve(false);
              }

              const held = heldRemoteRef.current;
              heldRemoteRef.current = undefined;
              const settled = settleWrite({
                base: baseRef.current,
                sent,
                merged: null,
                held,
                empty: emptyScheduleFor(campKey, uidRef.current || ""),
              });
              for (const [from, to] of settled.rebases) {
                rebase(from, to);
              }
              baseRef.current = settled.nextBase;

              const stillDirty = syncDirtyState(campKey);
              if (stillDirty && draftRef.current) {
                savePendingToStorage(
                  uidRef.current,
                  isAdminRef.current,
                  campKey,
                  baseRef.current,
                  draftRef.current,
                );
              }

              setSaveStatus("error");
              setSaveError(formatScheduleSyncError(err, isEnRef.current, stillDirty));
              lastOk = false;
              return false;
            }
          }
        } finally {
          if (campEpochRef.current === epoch) {
            inFlightRef.current = false;
            inFlightPromiseRef.current = null;
          }
        }
      })();

      inFlightPromiseRef.current = loopPromise;
      return loopPromise;
    },
    [rebase, rollbackImmediateWaiter, syncDirtyState],
  );

  // 切換營隊時以交易合併送出前一個營隊的未存修改，再重設本機狀態
  useEffect(() => {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }

    const prevCampKey = activeCampRef.current;
    const prevDraft = draftRef.current;
    const prevBase = baseRef.current;
    const prevWaiters = pendingImmediateRef.current;

    campEpochRef.current += 1;
    pendingImmediateRef.current = [];
    inFlightRef.current = false;
    inFlightPromiseRef.current = null;

    if (
      prevCampKey &&
      prevCampKey !== normalizedCampId &&
      prevDraft &&
      isScheduleDirty(prevDraft, prevBase) &&
      firestoreRef.current
    ) {
      const uid = uidRef.current;
      const admin = isAdminRef.current;
      void commitMergedSchedule({
        db: firestoreRef.current,
        campId: prevCampKey,
        sent: prevDraft,
        sentBase: prevBase,
        requireUniqueIds: prevWaiters.some((w) => w.requireUniqueIds),
        uid,
      })
        .then(() => {
          clearPendingFromStorage(uid, prevCampKey);
          for (const w of prevWaiters) w.resolve(true);
        })
        .catch((err) => {
          console.error("[useSchedule] Camp-switch flush failed:", err);
          savePendingToStorage(uid, admin, prevCampKey, prevBase, prevDraft);
          for (const w of prevWaiters) w.resolve(false);
        });
    } else if (prevWaiters.length > 0) {
      for (const w of prevWaiters) w.resolve(false);
    }

    activeCampRef.current = normalizedCampId;
    baseRef.current = null;
    draftRef.current = null;
    heldRemoteRef.current = undefined;
    lastSeenRemoteRef.current = undefined;
    pastRef.current = [];
    futureRef.current = [];
    lastEditRef.current = null;
    hasHandledInitialSnapshotRef.current = false;
    setDraft(null);
    setHasUnsent(false);
    setSaveStatus("idle");
    setSaveError(null);
    setHistoryTick((n) => n + 1);
  }, [normalizedCampId, member?.uid]);

  // 接收雲端即時快照並 rebase，讓兩位管理員打字時彼此的修改即時浮現
  useEffect(() => {
    if (!normalizedCampId) {
      baseRef.current = null;
      draftRef.current = null;
      heldRemoteRef.current = undefined;
      lastSeenRemoteRef.current = undefined;
      setDraft(null);
      setHasUnsent(false);
      return;
    }

    if (!activeUser || isLoading || error) return;

    const uid = uidRef.current;
    const admin = isAdminRef.current;
    const empty = emptyScheduleFor(normalizedCampId, uid || "");

    if (!hasHandledInitialSnapshotRef.current) {
      hasHandledInitialSnapshotRef.current = true;
      lastSeenRemoteRef.current = remoteData;
      const remote = remoteData
        ? normalizeRemoteSchedule(remoteData, normalizedCampId)
        : null;
      const pendingEntry = readPendingFromStorage(uid, admin, normalizedCampId);

      if (pendingEntry) {
        baseRef.current = remote;
        const recovered = mergeSchedule(
          pendingEntry.base,
          pendingEntry.draft,
          remote ?? empty,
        );
        draftRef.current = recovered;
        setDraft(recovered);
        const dirty = syncDirtyState(normalizedCampId);
        if (dirty) {
          void triggerWrite(normalizedCampId);
        }
        return;
      }

      if (remote) {
        baseRef.current = remote;
        if (!draftRef.current) {
          draftRef.current = remote;
          setDraft(remote);
        } else {
          rebase(empty, remote);
        }
      } else {
        baseRef.current = null;
        if (!isScheduleDirty(draftRef.current, null)) {
          if (draftRef.current !== null) {
            draftRef.current = null;
            setDraft(null);
          }
        }
      }
      syncDirtyState(normalizedCampId);
      return;
    }

    if (remoteData === lastSeenRemoteRef.current) return;
    lastSeenRemoteRef.current = remoteData;

    const incoming = remoteData
      ? normalizeRemoteSchedule(remoteData, normalizedCampId)
      : null;

    // 交易寫入進行中先暫存最新快照，等交易結束再以 settleWrite 結算，避免自己寫回的快照先以 base->remote 吃掉復原紀錄
    if (inFlightRef.current) {
      if (incoming === null) {
        heldRemoteRef.current = null;
      } else if (
        !heldRemoteRef.current ||
        incoming.updatedAt >= heldRemoteRef.current.updatedAt
      ) {
        heldRemoteRef.current = incoming;
      }
      return;
    }

    if (incoming) {
      if (baseRef.current && incoming.updatedAt < baseRef.current.updatedAt) {
        return;
      }
      const from = baseRef.current ?? empty;
      rebase(from, incoming);
      baseRef.current = incoming;
      syncDirtyState(normalizedCampId);
    } else if (baseRef.current) {
      const from = baseRef.current;
      rebase(from, empty);
      baseRef.current = null;
      syncDirtyState(normalizedCampId);
    } else if (!isScheduleDirty(draftRef.current, null) && draftRef.current !== null) {
      draftRef.current = null;
      setDraft(null);
      syncDirtyState(normalizedCampId);
    }
  }, [remoteData, isLoading, error, activeUser, normalizedCampId, rebase, syncDirtyState, triggerWrite]);

  // 網路恢復自動重試、關閉分頁前提示與本機暫存
  useEffect(() => {
    const onOnline = () => {
      const campKey = activeCampRef.current;
      if (campKey && draftRef.current && isScheduleDirty(draftRef.current, baseRef.current)) {
        if (debounceTimerRef.current) {
          clearTimeout(debounceTimerRef.current);
          debounceTimerRef.current = null;
        }
        void triggerWrite(campKey);
      }
    };

    const onPageHide = () => {
      const campKey = activeCampRef.current;
      if (campKey && draftRef.current && isScheduleDirty(draftRef.current, baseRef.current)) {
        savePendingToStorage(
          uidRef.current,
          isAdminRef.current,
          campKey,
          baseRef.current,
          draftRef.current,
        );
      }
    };

    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isScheduleDirty(draftRef.current, baseRef.current)) {
        e.preventDefault();
        e.returnValue = "";
      }
    };

    window.addEventListener("online", onOnline);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("beforeunload", onBeforeUnload);
    };
  }, [triggerWrite]);

  // 卸載時以交易合併送出尚未寫入的修改
  useEffect(() => {
    return () => {
      campEpochRef.current += 1;
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      const campKey = activeCampRef.current;
      const currentDraft = draftRef.current;
      const currentBase = baseRef.current;
      const db = firestoreRef.current;
      const uid = uidRef.current;
      const admin = isAdminRef.current;
      const waiters = pendingImmediateRef.current;
      pendingImmediateRef.current = [];

      if (campKey && currentDraft && isScheduleDirty(currentDraft, currentBase) && db) {
        void commitMergedSchedule({
          db,
          campId: campKey,
          sent: currentDraft,
          sentBase: currentBase,
          requireUniqueIds: waiters.some((w) => w.requireUniqueIds),
          uid,
        })
          .then(() => {
            clearPendingFromStorage(uid, campKey);
            for (const w of waiters) w.resolve(true);
          })
          .catch((err) => {
            console.error("[useSchedule] Unmount flush failed:", err);
            savePendingToStorage(uid, admin, campKey, currentBase, currentDraft);
            for (const w of waiters) w.resolve(false);
          });
      } else {
        for (const w of waiters) w.resolve(false);
      }
    };
  }, []);

  const pushHistory = useCallback((snapshot: CampSchedule | null): number | null => {
    if (!snapshot) return null;
    const id = ++historySeqRef.current;
    const nextPast = [...pastRef.current, { id, snapshot: cloneSchedule(snapshot) }];
    if (nextPast.length > MAX_HISTORY_SNAPSHOTS) {
      nextPast.splice(0, nextPast.length - MAX_HISTORY_SNAPSHOTS);
    }
    pastRef.current = nextPast;
    futureRef.current = [];
    setHistoryTick((n) => n + 1);
    return id;
  }, []);

  const saveSchedule = useCallback(
    async (next: CampSchedule, options?: ScheduleSaveOptions): Promise<boolean> => {
      const campKey = normalizedCampId || next.campId;
      if (!campKey) return false;

      const beforeDraft = draftRef.current;
      const savedFuture = [...futureRef.current];

      const now = Date.now();
      const lastEdit = lastEditRef.current;
      const continuesLastEdit = Boolean(
        options?.historyKey &&
          lastEdit?.key === options.historyKey &&
          now - lastEdit.at < HISTORY_MERGE_MS,
      );
      let pushedHistoryId: number | null = null;
      if (!options?.skipHistory && !continuesLastEdit && beforeDraft) {
        pushedHistoryId = pushHistory(beforeDraft);
      }
      const historySeqAfterAction = historySeqRef.current;
      lastEditRef.current = options?.historyKey ? { key: options.historyKey, at: now } : null;

      const revision = ++localRevisionRef.current;
      const stamped: CampSchedule = {
        ...next,
        campId: campKey,
        ownerId: next.ownerId || beforeDraft?.ownerId || uidRef.current || "",
        updatedAt: Date.now(),
        updatedBy: uidRef.current,
      };

      draftRef.current = stamped;
      setDraft(stamped);
      const dirty = syncDirtyState(campKey);

      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }

      if (options?.immediate) {
        const epoch = campEpochRef.current;
        const empty = emptyScheduleFor(campKey, uidRef.current || "");
        return new Promise<boolean>((resolve) => {
          pendingImmediateRef.current.push({
            campEpoch: epoch,
            targetRevision: revision,
            requireUniqueIds: options.requireUniqueIds,
            before: beforeDraft ? cloneSchedule(beforeDraft) : empty,
            wasNullBefore: beforeDraft === null,
            after: cloneSchedule(stamped),
            historyEntryId: pushedHistoryId,
            historySeqAfterAction,
            savedFuture,
            resolve,
          });
          setSaveStatus("saving");
          void triggerWrite(campKey);
        });
      }

      if (!dirty && !inFlightRef.current) {
        setSaveStatus("saved");
        return true;
      }

      setSaveStatus("saving");
      debounceTimerRef.current = setTimeout(() => {
        debounceTimerRef.current = null;
        if (activeCampRef.current === campKey) {
          void triggerWrite(campKey);
        }
      }, AUTO_SAVE_DEBOUNCE_MS);

      return true;
    },
    [normalizedCampId, pushHistory, syncDirtyState, triggerWrite],
  );

  const retrySave = useCallback(async (): Promise<boolean> => {
    const campKey = activeCampRef.current;
    if (!campKey || !draftRef.current || !isScheduleDirty(draftRef.current, baseRef.current)) {
      return false;
    }
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    return triggerWrite(campKey);
  }, [triggerWrite]);

  const updateDays = useCallback(
    async (
      updater: ScheduleDay[] | ((days: ScheduleDay[]) => ScheduleDay[]),
      options?: ScheduleSaveOptions,
    ): Promise<boolean> => {
      if (!normalizedCampId) return false;
      const base = draftRef.current ?? createEmptySchedule(normalizedCampId, uidRef.current || "");
      const nextDays = typeof updater === "function" ? updater(base.days) : updater;
      return saveSchedule({ ...base, days: nextDays }, options);
    },
    [normalizedCampId, saveSchedule],
  );

  const updateCampNotes = useCallback(
    async (campNotes: string, options?: ScheduleSaveOptions): Promise<boolean> => {
      if (!normalizedCampId) return false;
      const base = draftRef.current ?? createEmptySchedule(normalizedCampId, uidRef.current || "");
      return saveSchedule({ ...base, campNotes }, options);
    },
    [normalizedCampId, saveSchedule],
  );

  const linkSlotToTable = useCallback(
    async (
      dayId: string,
      slotId: string,
      tableId: string | null,
      options?: { immediate?: boolean },
    ): Promise<boolean> => {
      if (!normalizedCampId) return false;
      const base = draftRef.current ?? createEmptySchedule(normalizedCampId, uidRef.current || "");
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
    [normalizedCampId, saveSchedule],
  );

  const undo = useCallback(async (): Promise<boolean> => {
    if (pastRef.current.length === 0 || !draftRef.current) return false;
    const previous = pastRef.current[pastRef.current.length - 1];
    pastRef.current = pastRef.current.slice(0, -1);
    futureRef.current = [
      { id: ++historySeqRef.current, snapshot: cloneSchedule(draftRef.current) },
      ...futureRef.current,
    ].slice(0, MAX_HISTORY_SNAPSHOTS);
    setHistoryTick((n) => n + 1);
    return saveSchedule(previous.snapshot, { skipHistory: true });
  }, [saveSchedule]);

  const redo = useCallback(async (): Promise<boolean> => {
    if (futureRef.current.length === 0 || !draftRef.current) return false;
    const next = futureRef.current[0];
    futureRef.current = futureRef.current.slice(1);
    pastRef.current = [
      ...pastRef.current,
      { id: ++historySeqRef.current, snapshot: cloneSchedule(draftRef.current) },
    ].slice(-MAX_HISTORY_SNAPSHOTS);
    setHistoryTick((n) => n + 1);
    return saveSchedule(next.snapshot, { skipHistory: true });
  }, [saveSchedule]);

  const historyFlags = useMemo(
    () => ({
      canUndo: pastRef.current.length > 0,
      canRedo: futureRef.current.length > 0,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [historyTick],
  );

  const canRetry = saveStatus === "error" && hasUnsent;

  return {
    schedule: draft,
    isLoading,
    error,
    saveStatus,
    saveError,
    canRetry,
    retrySave,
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
