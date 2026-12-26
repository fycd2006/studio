import { useAuth as useAccount } from "@/lib/auth-context";
import { resolveMemberNickname } from "@/lib/member";
import { usePresenceStore } from "@/store/presence-store";
import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useFirestore, useUser } from '@/firebase';
import { doc, onSnapshot, deleteField, FieldPath, runTransaction, setDoc, type DocumentReference } from 'firebase/firestore';

export interface FieldPresence {
  uid: string;
  name: string;
  timestamp: number;
}

export type PresenceData = Record<string, FieldPresence>;

// A late blur/unmount must not remove a newer lock, even from the same account.
// Wait for this particular write before checking ownership on the server.
function registerPresence(ref: DocumentReference, key: string, uid: string, name: string) {
  const timestamp = Date.now();
  const written = setDoc(ref, { [key]: { uid, name, timestamp } }, { merge: true })
    .then(() => true, error => {
      console.warn('無法更新編輯狀態', error);
      return false;
    });
  return () => {
    void written.then(async ok => {
      if (!ok) return;
      await runTransaction(ref.firestore, async transaction => {
        const snapshot = await transaction.get(ref);
        const current = snapshot.data()?.[key] as FieldPresence | undefined;
        if (current?.uid === uid && current.timestamp === timestamp) {
          transaction.update(ref, new FieldPath(key), deleteField());
        }
      });
    }).catch(error => console.warn('無法釋放編輯狀態，將由逾時機制清除', error));
  };
}

interface UsePresenceOptions {
  onLockDisplaced?: (fieldName: string, displacedByName: string) => void;
}

export function usePresence(planId: string | null, options?: UsePresenceOptions) {
  const { user: firebaseUser } = useUser();
  const { member, memberNicknames } = useAccount();
  const user = member ? firebaseUser : null;
  const nickname = member?.nickname;
  const db = useFirestore();
  const [presenceData, setPresenceData] = useState<PresenceData>({});
  const [viewers, setActiveViewers] = useState<FieldPresence[]>([]);
  const presenceDataRef = useRef<PresenceData>({});
  const memberNicknamesRef = useRef(memberNicknames);
  const onLockDisplacedRef = useRef(options?.onLockDisplaced);
  memberNicknamesRef.current = memberNicknames;
  onLockDisplacedRef.current = options?.onLockDisplaced;

  const activeViewers = useMemo(() => viewers.map(viewer => ({
    ...viewer,
    name: resolveMemberNickname(memberNicknames, viewer.uid, viewer.name, "營隊成員"),
  })), [viewers, memberNicknames]);

  useEffect(() => {
    if (!planId) return;
    usePresenceStore.getState().setPresence(planId, activeViewers);
  }, [planId, activeViewers]);

  useEffect(() => {
    if (!planId) return;
    return () => {
      usePresenceStore.getState().clearPresence(planId);
    };
  }, [planId]);
  
  // Track fields locked by THIS user defensively so we can unlock them on unmount and renew via heartbeat
  const lockedFieldsRef = useRef(new Map<string, () => void>());
  const lockTimersRef = useRef<Map<string, NodeJS.Timeout>>(new Map());

  useEffect(() => {
    if (!db || !planId || !user) {
      presenceDataRef.current = {};
      setPresenceData({});
      setActiveViewers([]);
      return;
    }
    
    let isUnmounted = false;
    const docRef = doc(db, 'planPresence', planId);
    
    const timers = lockTimersRef.current;
    const locks = lockedFieldsRef.current;
    const unsubscribe = onSnapshot(docRef, (snapshot) => {
      if (isUnmounted) return;
      if (snapshot.exists()) {
        const data = snapshot.data();
        const now = Date.now();
        const activeData: PresenceData = {};
        const viewersList: FieldPresence[] = [];
        
        for (const [key, val] of Object.entries(data)) {
          const presence = val as FieldPresence | undefined;
          // Filter out entries older than 2 minutes
          if (presence && presence.uid && presence.timestamp && (now - presence.timestamp < 2 * 60 * 1000)) {
            if (key.startsWith('viewer_')) {
              if (!viewersList.some(v => v.uid === presence.uid)) {
                viewersList.push(presence);
              }
            } else {
              activeData[key] = presence;
            }
          }
        }
        // Detect if another user displaced any field lock currently held by this user
        for (const heldField of Array.from(locks.keys())) {
          const remote = activeData[heldField];
          if (remote && remote.uid !== user.uid) {
            locks.delete(heldField);
            const resolvedName = resolveMemberNickname(
              memberNicknamesRef.current,
              remote.uid,
              remote.name,
              "營隊成員"
            );
            onLockDisplacedRef.current?.(heldField, resolvedName);
          }
        }
        presenceDataRef.current = activeData;
        // Viewer heartbeats alone do not change field locks or the displayed roster.
        setPresenceData(prev => Object.keys(prev).length === Object.keys(activeData).length &&
          Object.entries(activeData).every(([key, entry]) =>
            prev[key]?.uid === entry.uid && prev[key].name === entry.name &&
            prev[key].timestamp === entry.timestamp) ? prev : activeData);
        setActiveViewers(prev => prev.length === viewersList.length &&
          viewersList.every((entry, i) => prev[i].uid === entry.uid && prev[i].name === entry.name)
          ? prev : viewersList);
      } else {
        presenceDataRef.current = {};
        setPresenceData({});
        setActiveViewers([]);
      }
    });

    return () => {
      isUnmounted = true;
      unsubscribe();
      timers.forEach(timer => clearTimeout(timer));
      timers.clear();
      locks.forEach(release => release());
      locks.clear();
    };
  }, [db, planId, user]);

  // Handle active viewer registration & field-lock heartbeat renewal (every 30 seconds, well before 2-min TTL)
  useEffect(() => {
    if (!db || !user || !planId || !nickname) return;

    const docRef = doc(db, 'planPresence', planId);
    
    let releaseViewer: (() => void) | undefined;
    const registerViewer = () => {
      releaseViewer = registerPresence(docRef, 'viewer_' + user.uid, user.uid, nickname);
    };
    const renewHeldLocks = () => {
      for (const fieldName of Array.from(lockedFieldsRef.current.keys())) {
        const current = presenceDataRef.current[fieldName];
        if (current && current.uid !== user.uid) continue;
        lockedFieldsRef.current.set(fieldName, registerPresence(docRef, fieldName, user.uid, nickname));
      }
    };

    const isVisible = () => typeof document === "undefined" || document.visibilityState === "visible";

    if (isVisible()) {
      registerViewer();
    }
    const interval = setInterval(() => {
      if (isVisible()) {
        registerViewer();
        renewHeldLocks();
      }
    }, 30000);
    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        registerViewer();
        renewHeldLocks();
      }
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);

    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      releaseViewer?.();
    };
  }, [db, user, planId, nickname]);

  const lockField = useCallback((fieldName: string) => {
    if (!db || !user || !planId || !nickname) return;

    // Clear any pending timer for this field
    const existing = lockTimersRef.current.get(fieldName);
    if (existing) {
      clearTimeout(existing);
      lockTimersRef.current.delete(fieldName);
    }

    // Micro-debounce 150ms to prevent burst writes on fast Tab navigation
    const timer = setTimeout(() => {
      lockTimersRef.current.delete(fieldName);
      const ref = doc(db, 'planPresence', planId);
      lockedFieldsRef.current.set(fieldName, registerPresence(ref, fieldName, user.uid, nickname));
    }, 150);

    lockTimersRef.current.set(fieldName, timer);
  }, [db, user, planId, nickname]);

  const unlockField = useCallback((fieldName: string) => {
    if (!db || !user || !planId) return;

    // If focus left before the 150ms lock debounce fired, cancel the lock write entirely
    const pendingTimer = lockTimersRef.current.get(fieldName);
    if (pendingTimer) {
      clearTimeout(pendingTimer);
      lockTimersRef.current.delete(fieldName);
    }

    lockedFieldsRef.current.get(fieldName)?.();
    lockedFieldsRef.current.delete(fieldName);
  }, [db, user, planId]);

  // Returns true if locked by SOMEONE ELSE
  const isLockedByOther = useCallback((fieldName: string) => {
    if (!user) return false;
    const presence = presenceData[fieldName];
    return !!(presence && presence.uid !== user.uid);
  }, [presenceData, user]);

  const getLockInfo = useCallback((fieldName: string) => {
    if (!user) return null;
    const presence = presenceData[fieldName];
    if (presence && presence.uid !== user.uid) {
      return {
        ...presence,
        name: resolveMemberNickname(memberNicknames, presence.uid, presence.name, "營隊成員"),
      };
    }
    return null;
  }, [memberNicknames, presenceData, user]);

  const forceTakeoverField = useCallback((fieldName: string) => {
    if (!db || !user || !planId || !nickname) return;
    const docRef = doc(db, 'planPresence', planId);
    const pending = lockTimersRef.current.get(fieldName);
    if (pending) clearTimeout(pending);
    lockTimersRef.current.delete(fieldName);
    lockedFieldsRef.current.set(fieldName, registerPresence(docRef, fieldName, user.uid, nickname));
  }, [db, user, planId, nickname]);

  return { lockField, unlockField, forceTakeoverField, isLockedByOther, getLockInfo, activeViewers };
}
