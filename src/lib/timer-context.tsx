"use client"

import React, { createContext, useContext, useState, useEffect, useRef, useMemo, type ReactNode } from 'react';
import { useFirestore } from '@/firebase';
import { useAuth } from '@/lib/auth-context';
import { doc, runTransaction, updateDoc } from 'firebase/firestore';
import { useDoc, useMemoFirebase, useUser } from '@/firebase';
import { UserSettings } from '@/types/plan';
import { getCorrectedNow, getServerTimeOffset, useServerTime } from '@/hooks/use-server-time';
import {
  deriveSnapshot,
  DEFAULT_DURATION_SECONDS,
  normalizeAlarmDuration,
  type TimerPhase,
} from '@/lib/timer-state';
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
  setDuration: (d: number) => Promise<boolean>;
  /** 僅管理員可用：設定全體統一的時間到響鈴秒數。 */
  setAlarmDuration: (seconds: number) => Promise<boolean>;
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
  const finishRound = (expectedTargetEndTime: number | undefined) => {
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
  };

  useEffect(() => {
    if (!settings) return;

    if (typeof Worker !== 'undefined' && !workerRef.current) {
      try {
        workerRef.current = new Worker('/timer-worker.js');
      } catch (err) {
        console.warn('[TimerWorker] Fallback to interval:', err);
      }
    }

    // A queued worker message may belong to the previous round. Always use
    // the current snapshot's deadline and the latest local clock correction.
    const target = settings.targetEndTime;
    const tick = () => {
      if (!settings.isRunning || !target) return;
      const remaining = remainingAt(target);
      setTickState(previous => previous?.target === target && previous.remaining === remaining
        ? previous : { target, remaining });
      if (remaining === 0) finishRound(target);
    };

    if (workerRef.current) {
      workerRef.current.onmessage = (event) => {
        if (event.data.type === 'tick') tick();
      };
      if (settings.isRunning && target) {
        workerRef.current.postMessage({
          type: 'start', data: { targetEndTime: target, timeOffset: getServerTimeOffset() }
        });
      } else {
        workerRef.current.postMessage({ type: 'stop' });
      }
    }

    let interval: ReturnType<typeof setInterval> | null = null;
    if (!workerRef.current) {
      tick();
      interval = setInterval(tick, 1000);
    } else {
      tick();
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        tick();
        if (workerRef.current && settings.isRunning && settings.targetEndTime) {
          workerRef.current.postMessage({
            type: 'start',
            data: { targetEndTime: settings.targetEndTime, timeOffset: getServerTimeOffset() }
          });
        }
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      if (interval) clearInterval(interval);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [settings, db, role]);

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

  const value = useMemo(() => ({
    duration: snapshot.duration,
    remaining: snapshot.remaining,
    phase: snapshot.phase,
    targetEndTime: snapshot.targetEndTime,
    isRunning: snapshot.phase === 'running',
    alarmDurationSeconds: alarmDuration,
    setAlarmDuration: (seconds: number): Promise<boolean> => {
      if (!db || role !== 'admin') return Promise.resolve(false);
      return commit(updateDoc(doc(db, 'userSettings', 'global'), {
        alarmDurationSeconds: normalizeAlarmDuration(seconds),
        updatedAt: getCorrectedNow(),
      }));
    },
    start: async (): Promise<boolean> => {
      if (!db) return false;
      const seconds = snapshot.nextSeedSeconds;
      if (seconds <= 0) return false;
      const nowTime = getCorrectedNow();
      const targetEndTime = nowTime + seconds * 1000;
      const ok = await commit(updateDoc(doc(db, 'userSettings', 'global'), {
        isRunning: true,
        timeLeft: seconds,
        targetEndTime,
        updatedAt: nowTime
      }));
      if (ok) {
        broadcastTimerPush({
          action: 'start',
          roundKey: targetEndTime,
          targetEndTime,
          durationSeconds: seconds,
          alarmDurationSeconds: alarmDuration,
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
      const ok = await commit(updateDoc(doc(db, 'userSettings', 'global'), {
        duration: d,
        timeLeft: d,
        targetEndTime,
        isRunning: true,
        updatedAt: nowTime
      }));
      if (ok) {
        broadcastTimerPush({
          action: 'start',
          roundKey: targetEndTime,
          targetEndTime,
          durationSeconds: d,
          alarmDurationSeconds: alarmDuration,
        });
      }
      return ok;
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [snapshot, settings, db, role, user, alarmDuration]);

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
