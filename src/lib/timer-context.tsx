"use client"

import React, { createContext, useContext, useState, useEffect, useRef, useMemo, type ReactNode } from 'react';
import { useFirestore } from '@/firebase';
import { useAuth } from '@/lib/auth-context';
import { deleteField, doc, runTransaction, updateDoc, type FieldValue } from 'firebase/firestore';
import { useDoc, useMemoFirebase, useUser } from '@/firebase';
import { UserSettings } from '@/types/plan';
import { getCorrectedNow, getServerTimeOffset, useServerTime } from '@/hooks/use-server-time';
import {
  deriveSnapshot,
  DEFAULT_DURATION_SECONDS,
  nextTimeupTrackIndex,
  normalizeAlarmDuration,
  normalizeTimeupTrackIndex,
  type TimerPhase,
} from '@/lib/timer-state';
import { MAX_TIMEUP_ROTATION_TRACKS } from '@/types/timer-sound';
import type { TimerPushAction } from '@/lib/timer-push';

export interface TimerContextType {
  duration: number;
  /**
   * 要顯示的剩餘秒數。
   * ⚠️ 不要拿它當「下一輪從幾秒開始」—— 那是 `timeLeft` 身兼兩職造成
   *    issue #10 的地方，起算值現在由 `timer-state.ts` 的 `nextSeedSeconds`
   *    決定，而且刻意不對外公開。
   */
  remaining: number;
  phase: TimerPhase;
  /** 這一輪的截止時刻，同時是這一輪的身分（響鈴靠它去重）。 */
  targetEndTime: number | undefined;
  /** `phase === 'running'` 的方便寫法。 */
  isRunning: boolean;
  /** 全體統一的時間到響鈴秒數（1–60，預設 5）。 */
  alarmDurationSeconds: number;
  /** 本輪「時間到」輪播曲目索引（動態對應 timeupSoundIds）。 */
  timeupTrackIndex: number;
  /** 全體同步的「時間到」輪播歌單 ID 清單。 */
  timeupSoundIds: string[];
  /** 全體同步的「時間到」輪播歌單名稱清單。 */
  timeupSoundNames: string[];
  /** 最近一次更新「時間到」輪播歌單的時間戳。 */
  timeupSoundUpdatedAt: number | null;
  /** 全體同步的「剩 3 分鐘」自訂音效 ID（null 代表系統預設 beep）。 */
  reminderSoundId: string | null;
  /** 全體同步的「剩 3 分鐘」自訂音效顯示名稱。 */
  reminderSoundName: string | null;
  /** 最近一次切換「剩 3 分鐘」音效的時間戳。 */
  reminderSoundUpdatedAt: number | null;
  setDuration: (d: number) => Promise<boolean>;
  /** 僅管理員可用：設定全體統一的時間到響鈴秒數。 */
  setAlarmDuration: (seconds: number) => Promise<boolean>;
  /** 僅管理員可用：設定全體同步的「時間到」輪播歌單（傳空陣列還原預設警報聲）。 */
  setTimeupSounds: (sounds: Array<{ id: string; name: string }>) => Promise<boolean>;
  /** 僅管理員可用：設定全體同步的「剩 3 分鐘」音效（傳 null 恢復預設提示音）。 */
  setReminderSound: (sound: { id: string; name: string } | null) => Promise<boolean>;
  /** 開始或續跑。剩餘 0（上一輪剛跑完）時自動從設定時長重新起算。 */
  start: () => Promise<boolean>;
  /** 暫停：把剩餘量停在 `timeLeft`，並清掉截止時刻。 */
  stop: () => Promise<boolean>;
  /** 回到「閒置且等於設定時長」。 */
  reset: () => Promise<boolean>;
  /** 僅管理員可用：加秒數（計時中直接順延截止時刻，不中斷回合）。 */
  addSeconds: (deltaSeconds: number) => Promise<boolean>;
  /** 僅管理員可用：設定新時長並立刻開始倒數（單次寫入避免與 snapshot 競態）。 */
  startWithDuration: (d: number) => Promise<boolean>;
}

const TimerContext = createContext<TimerContextType | undefined>(undefined);

function remainingAt(target: number): number {
  return Math.max(0, Math.ceil((target - getCorrectedNow()) / 1000));
}

export function TimerProvider({ children }: { children: ReactNode }) {
  const db = useFirestore();
  const { role } = useAuth();
  const { user } = useUser();

  /**
   * 時鐘校正搬到這裡（原本只在 `AdminTimer` 裡呼叫一次）。
   *
   * 那個位置的後果是：除了 `/admin?tab=timer` 以外的每一頁，
   * `getCorrectedNow()` 其實就是裸的 `Date.now()` —— admin 寫入的是校正過的
   * 截止時刻，別頁的裝置卻用自己的時鐘去解讀它。響鈴現在在全站都會發生
   * （issue #10 現象 3），所以校正也必須在全站生效。
   */
  useServerTime();

  // 登入頁也會掛載計時器，須等 Firebase 身分與成員權限都就緒才訂閱。
  const settingsRef = useMemoFirebase(() => {
    if (!db || !user || !role) return null;
    return doc(db, 'userSettings', 'global');
  }, [db, user, role]);
  const { data: settings } = useDoc<UserSettings>(settingsRef);

  const [tickState, setTickState] = useState<{ target: number; remaining: number } | null>(null);
  const pendingFinish = useRef(new Set<number>());
  const workerRef = useRef<Worker | null>(null);
  const tickHandlerRef = useRef<(() => void) | null>(null);
  const [workerFailed, setWorkerFailed] = useState(false);

  /**
   * 時間到的自動停止。原本在 worker 分支與 interval 分支各有一份幾乎逐字相同的
   * 複製（兩份都可能跑到），現在只有這一個。
   *
   * ⚠️ 三件事不准動：
   *  1. **只有 admin 會寫**（commit 3f9b307）。非管理員裝置結束回合會「影響活動進度」。
   *     響鈴不經過這裡，所以 crew 不寫任何東西也會響。
   *  2. 寫入前先比對 `targetEndTime`，所以過期的 tick 殺不掉新的一輪（冪等）。
   *  3. **不清 `targetEndTime`** —— 它留著才分得出「跑完」與「閒置」，
   *     也才讓每台裝置都還認得出這是哪一輪。
   */
  const finishRound = React.useCallback((expectedTargetEndTime: number | undefined) => {
    if (!db || role !== 'admin' || !expectedTargetEndTime) return;
    const targetRef = doc(db, 'userSettings', 'global');
    if (pendingFinish.current.has(expectedTargetEndTime)) return;
    pendingFinish.current.add(expectedTargetEndTime);
    runTransaction(db, async (tx) => {
      const latest = (await tx.get(targetRef)).data();
      if (latest?.isRunning && latest.targetEndTime === expectedTargetEndTime) {
        tx.update(targetRef, { isRunning: false, timeLeft: 0, updatedAt: getCorrectedNow() });
      }
    }).catch(console.error).finally(() => pendingFinish.current.delete(expectedTargetEndTime));
  }, [db, role]);

  // Worker 只跟著 Provider 建立與銷毀，設定更新時沿用同一個 instance。
  useEffect(() => {
    if (typeof Worker === 'undefined') return;

    let worker: Worker;
    try {
      worker = new Worker('/timer-worker.js');
    } catch (err) {
      console.warn('[TimerWorker] Fallback to interval:', err);
      return;
    }

    workerRef.current = worker;

    worker.onmessage = (event: MessageEvent) => {
      if (workerRef.current !== worker) return;
      if (event.data?.type === 'tick') {
        tickHandlerRef.current?.();
      }
    };

    worker.onerror = () => {
      if (workerRef.current !== worker) return;

      workerRef.current = null;
      worker.onmessage = null;
      worker.onerror = null;
      worker.terminate();
      setWorkerFailed(true);
    };

    return () => {
      tickHandlerRef.current = null;
      worker.onmessage = null;
      worker.onerror = null;

      if (workerRef.current !== worker) return;

      try {
        worker.postMessage({ type: 'stop' });
      } finally {
        worker.terminate();
        workerRef.current = null;
      }
    };
  }, []);

  // 同步目前這一輪的截止時間，並在設定消失或停止時解除所有計時來源。
  useEffect(() => {
    const worker = workerFailed ? null : workerRef.current;
    const target = settings?.targetEndTime;

    if (!settings?.isRunning || !target || target <= 0) {
      tickHandlerRef.current = null;
      worker?.postMessage({ type: 'stop' });
      return;
    }

    // Worker 訊息可能來自上一輪，剩餘時間一律用目前截止時間與校正時鐘計算。
    const tick = () => {
      if (tickHandlerRef.current !== tick) return;

      const remaining = remainingAt(target);
      setTickState(previous => previous?.target === target && previous.remaining === remaining
        ? previous : { target, remaining });

      if (remaining === 0) finishRound(target);
    };

    tickHandlerRef.current = tick;

    const startWorker = () => {
      worker?.postMessage({
        type: 'start',
        data: {
          targetEndTime: target,
          timeOffset: getServerTimeOffset(),
        },
      });
    };

    startWorker();
    tick();

    const interval = worker ? null : setInterval(tick, 1000);

    const handleVisibilityChange = () => {
      if (document.visibilityState !== 'visible') return;
      if (tickHandlerRef.current !== tick) return;

      tick();
      startWorker();
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      if (tickHandlerRef.current === tick) {
        tickHandlerRef.current = null;
      }
      if (interval !== null) clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [settings?.isRunning, settings?.targetEndTime, finishRound, workerFailed]);

  const target = settings?.targetEndTime;
  const localTimeLeft = target && settings?.isRunning
    ? (tickState?.target === target ? tickState.remaining : remainingAt(target))
    : 0;
  const snapshot = useMemo(() => deriveSnapshot(settings, localTimeLeft), [settings, localTimeLeft]);

  const commit = async (write: Promise<void>): Promise<boolean> => {
    try {
      await write;
      return true;
    } catch (err) {
      console.error('[TimerContext] write failed:', err);
      return false;
    }
  };

  const broadcastTimerPush = (payload: {
    action: TimerPushAction;
    roundKey?: number;
    targetEndTime?: number;
    durationSeconds?: number;
    alarmDurationSeconds?: number;
    trackIndex?: number;
  }) => {
    if (!user || role !== 'admin') return;
    void user
      .getIdToken()
      .then((idToken) =>
        fetch('/api/timer/notify', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify(payload),
        }),
      )
      .catch((err) => {
        console.warn('[TimerContext] FCM broadcast failed:', err);
      });
  };

  const alarmDuration = normalizeAlarmDuration(settings?.alarmDurationSeconds);
  const timeupSoundIds = useMemo(() => {
    const raw = settings?.timeupSoundIds;
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((id): id is string => typeof id === 'string' && id.trim().length > 0)
      .map((id) => id.trim())
      .slice(0, MAX_TIMEUP_ROTATION_TRACKS);
  }, [settings?.timeupSoundIds]);
  const timeupSoundNames = useMemo(() => {
    const raw = settings?.timeupSoundNames;
    if (!Array.isArray(raw)) return timeupSoundIds.map((_, i) => `音效 ${i + 1}`);
    return timeupSoundIds.map((_, i) => {
      const name = raw[i];
      return typeof name === 'string' && name.trim() ? name.trim() : `音效 ${i + 1}`;
    });
  }, [settings?.timeupSoundNames, timeupSoundIds]);
  const timeupSoundUpdatedAt =
    typeof settings?.timeupSoundUpdatedAt === 'number' && Number.isFinite(settings.timeupSoundUpdatedAt)
      ? settings.timeupSoundUpdatedAt
      : null;
  const timeupTrackIndex = normalizeTimeupTrackIndex(
    settings?.timeupTrackIndex,
    timeupSoundIds.length,
  );
  const reminderSoundId =
    typeof settings?.reminderSoundId === 'string' && settings.reminderSoundId.trim()
      ? settings.reminderSoundId.trim()
      : null;
  const reminderSoundName =
    reminderSoundId && typeof settings?.reminderSoundName === 'string' && settings.reminderSoundName.trim()
      ? settings.reminderSoundName.trim()
      : null;
  const reminderSoundUpdatedAt =
    typeof settings?.reminderSoundUpdatedAt === 'number' && Number.isFinite(settings.reminderSoundUpdatedAt)
      ? settings.reminderSoundUpdatedAt
      : null;

  const value = useMemo(() => ({
    duration: snapshot.duration,
    remaining: snapshot.remaining,
    phase: snapshot.phase,
    targetEndTime: snapshot.targetEndTime,
    isRunning: snapshot.phase === 'running',
    alarmDurationSeconds: alarmDuration,
    timeupTrackIndex,
    timeupSoundIds,
    timeupSoundNames,
    timeupSoundUpdatedAt,
    reminderSoundId,
    reminderSoundName,
    reminderSoundUpdatedAt,
    setAlarmDuration: (seconds: number): Promise<boolean> => {
      if (!db || role !== 'admin') return Promise.resolve(false);
      return commit(updateDoc(doc(db, 'userSettings', 'global'), {
        alarmDurationSeconds: normalizeAlarmDuration(seconds),
        updatedAt: getCorrectedNow(),
      }));
    },
    setTimeupSounds: (sounds: Array<{ id: string; name: string }>): Promise<boolean> => {
      if (!db || role !== 'admin') return Promise.resolve(false);
      const trimmed = sounds
        .filter((s) => s.id.trim().length > 0)
        .slice(0, MAX_TIMEUP_ROTATION_TRACKS)
        .map((s) => ({ id: s.id.trim(), name: s.name.trim() || '未命名音效' }));
      const nowTime = getCorrectedNow();
      const updates: {
        timeupSoundIds: string[];
        timeupSoundNames: string[];
        timeupSoundUpdatedAt: number;
        updatedAt: number;
        timeupTrackIndex?: number | FieldValue;
      } = {
        timeupSoundIds: trimmed.map((s) => s.id),
        timeupSoundNames: trimmed.map((s) => s.name),
        timeupSoundUpdatedAt: nowTime,
        updatedAt: nowTime,
      };
      if (trimmed.length === 0) {
        updates.timeupTrackIndex = deleteField();
      } else if (
        typeof settings?.timeupTrackIndex === 'number' &&
        Number.isFinite(settings.timeupTrackIndex) &&
        settings.timeupTrackIndex >= trimmed.length
      ) {
        updates.timeupTrackIndex = normalizeTimeupTrackIndex(
          settings.timeupTrackIndex,
          trimmed.length,
        );
      }
      return commit(updateDoc(doc(db, 'userSettings', 'global'), updates));
    },
    setReminderSound: (sound: { id: string; name: string } | null): Promise<boolean> => {
      if (!db || role !== 'admin') return Promise.resolve(false);
      const nowTime = getCorrectedNow();
      return commit(updateDoc(doc(db, 'userSettings', 'global'), {
        reminderSoundId: sound?.id ?? null,
        reminderSoundName: sound?.name ?? null,
        reminderSoundUpdatedAt: nowTime,
        updatedAt: nowTime,
      }));
    },
    start: async (): Promise<boolean> => {
      if (!db) return false;
      const seconds = snapshot.nextSeedSeconds;
      if (seconds <= 0) return false;
      const nowTime = getCorrectedNow();
      const targetEndTime = nowTime + seconds * 1000;
      const isFreshRound =
        snapshot.phase === 'finished' ||
        (snapshot.remaining >= snapshot.duration && !settings?.timeupMidRoundPaused);
      const nextTrack =
        timeupSoundIds.length === 0
          ? 0
          : isFreshRound
            ? nextTimeupTrackIndex(settings?.timeupTrackIndex, timeupSoundIds.length)
            : timeupTrackIndex;
      const ok = await commit(updateDoc(doc(db, 'userSettings', 'global'), {
        isRunning: true,
        timeLeft: seconds,
        targetEndTime,
        timeupTrackIndex: nextTrack,
        timeupMidRoundPaused: false,
        updatedAt: nowTime
      }));
      if (ok) {
        broadcastTimerPush({
          action: 'start',
          roundKey: targetEndTime,
          targetEndTime,
          durationSeconds: seconds,
          alarmDurationSeconds: alarmDuration,
          trackIndex: nextTrack,
        });
      }
      return ok;
    },
    stop: async (): Promise<boolean> => {
      if (!db) return false;
      const nowTime = getCorrectedNow();
      const ok = await commit(updateDoc(doc(db, 'userSettings', 'global'), {
        isRunning: false,
        timeLeft: snapshot.remaining,
        targetEndTime: 0,
        timeupMidRoundPaused: snapshot.remaining > 0,
        updatedAt: nowTime
      }));
      if (ok) {
        broadcastTimerPush({
          action: 'stop',
          roundKey: snapshot.targetEndTime ?? 0,
        });
      }
      return ok;
    },
    setDuration: (d: number): Promise<boolean> => {
      if (!db) return Promise.resolve(false);
      return commit(updateDoc(doc(db, 'userSettings', 'global'), {
        duration: d,
        timeLeft: d,
        targetEndTime: 0,
        isRunning: false,
        timeupMidRoundPaused: false,
        updatedAt: getCorrectedNow()
      }));
    },
    reset: async (): Promise<boolean> => {
      if (!db) return false;
      const d = settings?.duration || DEFAULT_DURATION_SECONDS;
      const ok = await commit(updateDoc(doc(db, 'userSettings', 'global'), {
        isRunning: false,
        timeLeft: d,
        targetEndTime: 0,
        timeupMidRoundPaused: false,
        updatedAt: getCorrectedNow()
      }));
      if (ok) {
        broadcastTimerPush({
          action: 'reset',
          roundKey: snapshot.targetEndTime ?? 0,
        });
      }
      return ok;
    },
    addSeconds: async (deltaSeconds: number): Promise<boolean> => {
      if (!db || role !== 'admin' || deltaSeconds <= 0) return false;
      const nowTime = getCorrectedNow();
      if (snapshot.phase === 'running' && snapshot.targetEndTime) {
        const nextRemaining = snapshot.remaining + deltaSeconds;
        const nextDuration = Math.max(snapshot.duration, nextRemaining);
        const nextEndTime = snapshot.targetEndTime + deltaSeconds * 1000;
        const ok = await commit(updateDoc(doc(db, 'userSettings', 'global'), {
          duration: nextDuration,
          timeLeft: nextRemaining,
          targetEndTime: nextEndTime,
          updatedAt: nowTime
        }));
        if (ok) {
          broadcastTimerPush({
            action: 'extend',
            roundKey: nextEndTime,
            targetEndTime: nextEndTime,
            durationSeconds: nextRemaining,
            alarmDurationSeconds: alarmDuration,
            trackIndex: timeupTrackIndex,
          });
        }
        return ok;
      }
      const base = snapshot.phase === 'finished' ? 0 : snapshot.remaining;
      const nextSeconds = base + deltaSeconds;
      const nextDuration = Math.max(snapshot.duration, nextSeconds);
      return commit(updateDoc(doc(db, 'userSettings', 'global'), {
        duration: nextDuration,
        timeLeft: nextSeconds,
        targetEndTime: 0,
        isRunning: false,
        updatedAt: nowTime
      }));
    },
    startWithDuration: async (d: number): Promise<boolean> => {
      if (!db || role !== 'admin' || d <= 0) return false;
      const nowTime = getCorrectedNow();
      const targetEndTime = nowTime + d * 1000;
      const nextTrack =
        timeupSoundIds.length === 0
          ? 0
          : nextTimeupTrackIndex(settings?.timeupTrackIndex, timeupSoundIds.length);
      const ok = await commit(updateDoc(doc(db, 'userSettings', 'global'), {
        duration: d,
        timeLeft: d,
        targetEndTime,
        isRunning: true,
        timeupTrackIndex: nextTrack,
        timeupMidRoundPaused: false,
        updatedAt: nowTime
      }));
      if (ok) {
        broadcastTimerPush({
          action: 'start',
          roundKey: targetEndTime,
          targetEndTime,
          durationSeconds: d,
          alarmDurationSeconds: alarmDuration,
          trackIndex: nextTrack,
        });
      }
      return ok;
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [snapshot, settings, db, role, user, alarmDuration, timeupTrackIndex, timeupSoundIds, timeupSoundNames, timeupSoundUpdatedAt, reminderSoundId, reminderSoundName, reminderSoundUpdatedAt]);

  return (
    <TimerContext.Provider value={value}>
      {children}
    </TimerContext.Provider>
  );
}

export function useTimer() {
  const context = useContext(TimerContext);
  if (!context) {
    throw new Error('useTimer must be used within a TimerProvider');
  }
  return context;
}
