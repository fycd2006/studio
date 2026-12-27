"use client";

import { createElement, useCallback, useEffect, useRef } from 'react';
import { doc, getDoc } from 'firebase/firestore';
import { useTimer } from '@/lib/timer-context';
import { useTranslation } from '@/lib/i18n-context';
import { useToast } from '@/hooks/use-toast';
import { useFirestore, useUser } from '@/firebase';
import { useAuth } from '@/lib/auth-context';
import { ToastAction, type ToastActionElement } from '@/components/ui/toast';
import { getCorrectedNow, getServerTimeOffset } from '@/hooks/use-server-time';
import { base64ToUint8Array } from '@/lib/alarm-wav';
import {
  addNativeFcmTokenListener,
  cancelNativeRunningTimerNotification,
  cancelNativeTimerAlarms,
  getNativeFcmToken,
  isCapacitorNative,
  scheduleNativeTimerAlarms,
  setNativeAlarmSoundPreference,
  setNativeCustomReminderSound,
  setNativeCustomTimeupSounds,
  showNativeRunningTimerNotification,
  subscribeNativeTimerTopic,
} from '@/lib/capacitor-bridge';
import type { CustomTimerSound } from '@/types/timer-sound';
import { TIMER_FCM_TOPIC } from '@/lib/timer-push';
import { setNativePushStatus, subscribeNativePushRetry } from '@/lib/timer-push-status';
import {
  computeNativeAlarmTimestamps,
  dueMilestones,
  readClaimed,
  writeClaimed,
  type AlarmMilestone,
} from '@/lib/timer-state';
import {
  ringAlarm,
  stopAlarm,
  notifyAlarm,
  closeWebNotificationsByTag,
  hasExplicitlyDisabledAlarm,
  setCustomReminderWav,
  setCustomTimeupPlaylistWavs,
  warmUpAlarmAudio,
  setKeepAlive,
  openAlarmAlert,
  useAlarmAudio,
} from '@/lib/alarm-audio';

function formatShortDuration(totalSeconds: number, isEn: boolean): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return isEn
      ? `${h}h ${m}m`
      : m > 0
        ? `${h} 小時 ${m} 分鐘`
        : `${h} 小時`;
  }
  if (m > 0 && s === 0) {
    return isEn ? `${m}m` : `${m} 分鐘`;
  }
  if (m > 0) {
    return isEn ? `${m}m ${s}s` : `${m} 分 ${s} 秒`;
  }
  return isEn ? `${s}s` : `${s} 秒`;
}

function formatClockTime(epochMs: number): string {
  try {
    return new Date(epochMs).toLocaleTimeString('zh-TW', {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  } catch {
    return '';
  }
}

/**
 * 全站唯一的響鈴與通知消費者。
 */
export function useTimerAlarms(): void {
  const {
    phase,
    remaining,
    duration,
    targetEndTime,
    alarmDurationSeconds,
    timeupTrackIndex,
    timeupSoundIds,
    timeupSoundUpdatedAt,
    reminderSoundId,
    reminderSoundUpdatedAt,
  } = useTimer();
  const { readiness, isRinging } = useAlarmAudio();
  const db = useFirestore();
  const { user } = useUser();
  const { role } = useAuth();
  const { t, language } = useTranslation();
  const { toast } = useToast();
  const lastSubscribedRef = useRef<string | null>(null);
  const loadedSoundKeyRef = useRef<string | null>(null);
  const loadedTimeupKeyRef = useRef<string | null>(null);

  const run = useCallback(
    (milestone: AlarmMilestone) => {
      switch (milestone.effect) {
        case 'silent-notify':
          notifyAlarm({
            title: `⏱ ${t('ALERT_INCOMING')}`,
            body: t('THREE_MIN_WARNING_STBY'),
            silent: true,
            tag: 'pre-wake-3min',
          });
          break;
        case 'sound-reminder':
          toast({ title: t('THREE_MIN_LEFT'), description: t('PREPARE_ROTATION') });
          ringAlarm('reminder', { roundKey: targetEndTime });
          notifyAlarm({
            title: t('THREE_MIN_LEFT'),
            body: t('PREPARE_ROTATION'),
            roundKey: targetEndTime,
            pattern: 'reminder',
          });
          break;
        case 'warmup-and-notify':
          warmUpAlarmAudio();
          notifyAlarm({
            title: `⏱ ${t('ROTATION_NOW')}`,
            body: t('TIME_IS_UP_DESC'),
            silent: true,
            tag: 'pre-wake-end',
          });
          break;
        case 'sound-timeup':
          if (isCapacitorNative()) {
            cancelNativeRunningTimerNotification();
          } else {
            closeWebNotificationsByTag('timer-running');
          }
          openAlarmAlert({
            title: t('TIME_FOR_ROTATION'),
            body: t('PLEASE_ROTATE'),
            roundKey: targetEndTime,
          });
          toast({
            title: t('TIME_FOR_ROTATION'),
            description: t('PLEASE_ROTATE'),
            variant: 'destructive',
            action: createElement(
              ToastAction,
              { altText: t('TIMER_STOP_ALARM'), onClick: () => stopAlarm() },
              t('TIMER_STOP_ALARM'),
            ) as unknown as ToastActionElement,
          });
          ringAlarm('timeup', {
            durationSeconds: alarmDurationSeconds,
            roundKey: targetEndTime,
            trackIndex: timeupTrackIndex,
          });
          notifyAlarm({
            title: t('TIME_FOR_ROTATION'),
            body: t('PLEASE_ROTATE'),
            urgent: true,
            roundKey: targetEndTime,
            pattern: 'timeup',
          });
          break;
      }
    },
    [t, toast, alarmDurationSeconds, targetEndTime, timeupTrackIndex],
  );

  const evaluate = useCallback(() => {
    if (phase === 'loading' || !targetEndTime) return;

    const claimed = readClaimed(targetEndTime);
    const due = dueMilestones({
      targetEndTime,
      durationSeconds: duration,
      remaining,
      now: getCorrectedNow(),
      claimed,
    });
    if (due.length === 0) return;

    // 先記再響：萬一 `run` 丟出錯誤，也不會變成每秒重響一次
    const next = new Set(claimed);
    due.forEach((m) => next.add(m.id));
    writeClaimed(targetEndTime, next);
    due.forEach(run);
  }, [phase, targetEndTime, duration, remaining, run]);

  useEffect(() => {
    evaluate();
  }, [evaluate]);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') evaluate();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [evaluate]);

  // 偵測到開始計時：跳出明顯提醒橫幅＋短震動；Android 同時常駐系統 Chronometer 即時倒數通知列。
  // 注意：刻意不將 `remaining` 放入依賴，避免每秒重發通知把剛彈出的橫幅壓掉。
  useEffect(() => {
    if (phase === 'loading') return;

    if (phase === 'running' && targetEndTime) {
      if (targetEndTime <= getCorrectedNow()) return;

      const localEndMs = Math.round(targetEndTime - getServerTimeOffset());
      const endClock = formatClockTime(localEndMs);
      const durationText = formatShortDuration(duration, language === 'en');
      const title = t('TIMER_STARTED_TITLE');
      const body = t('TIMER_STARTED_BODY', { time: endClock, duration: durationText });

      if (isCapacitorNative()) {
        void showNativeRunningTimerNotification({
          roundKey: targetEndTime,
          endTimeMs: localEndMs,
          title,
          body,
        }).then((shown) => {
          // 舊版 APK 尚未包含 showRunningTimerNotification → 退回一般原生通知提醒
          if (shown) return;
          const claimed = readClaimed(targetEndTime);
          if (claimed.has('started')) return;
          const next = new Set(claimed);
          next.add('started');
          writeClaimed(targetEndTime, next);
          notifyAlarm({
            title,
            body,
            silent: false,
            urgent: false,
            tag: 'timer-running',
          });
        });
        return;
      }

      const claimed = readClaimed(targetEndTime);
      if (!claimed.has('started')) {
        const next = new Set(claimed);
        next.add('started');
        writeClaimed(targetEndTime, next);

        notifyAlarm({
          title,
          body,
          silent: false,
          tag: 'timer-running',
          vibrate: [140, 80, 140],
          requireInteraction: false,
        });

        try {
          if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
            navigator.vibrate([140, 80, 140]);
          }
        } catch {
          /* ignore unsupported vibrate */
        }
      }
      return;
    }

    if (isCapacitorNative()) {
      cancelNativeRunningTimerNotification();
    } else {
      closeWebNotificationsByTag('timer-running');
    }
  }, [phase, targetEndTime, duration, language, t]);

  // 同步 Android 原生響鈴偏好（預設開啟；僅使用者主動關閉音效才停用，不因未點網頁解鎖誤關）
  useEffect(() => {
    if (!isCapacitorNative()) return;
    setNativeAlarmSoundPreference(!hasExplicitlyDisabledAlarm());
  }, [readiness]);

  // 全營隊同步「剩 3 分鐘」自訂音效（Web 載入 Blob URL、Android 同時寫入本機快取檔）
  useEffect(() => {
    if (!db || !user || !role) return;

    if (!reminderSoundId) {
      if (loadedSoundKeyRef.current !== null) {
        loadedSoundKeyRef.current = null;
        setCustomReminderWav(null, null);
        if (isCapacitorNative()) {
          void setNativeCustomReminderSound({ audioBase64: null });
        }
      }
      return;
    }

    const cacheKey = `${reminderSoundId}:${reminderSoundUpdatedAt ?? 0}`;
    if (loadedSoundKeyRef.current === cacheKey) return;

    let cancelled = false;
    void getDoc(doc(db, 'timerSounds', reminderSoundId))
      .then((snap) => {
        if (cancelled) return;
        const data = snap.data() as Partial<CustomTimerSound> | undefined;
        if (!data || typeof data.audioBase64 !== 'string' || !data.audioBase64.trim()) {
          loadedSoundKeyRef.current = null;
          setCustomReminderWav(null, null);
          if (isCapacitorNative()) {
            void setNativeCustomReminderSound({ audioBase64: null });
          }
          return;
        }
        const bytes = base64ToUint8Array(data.audioBase64);
        setCustomReminderWav(bytes, cacheKey);
        if (isCapacitorNative()) {
          void setNativeCustomReminderSound({ audioBase64: data.audioBase64, versionKey: cacheKey });
        }
        loadedSoundKeyRef.current = cacheKey;
      })
      .catch((err) => {
        if (cancelled) return;
        console.warn('[useTimerAlarms] 載入自訂 3 分鐘音效失敗，退回預設提示音:', err);
        setCustomReminderWav(null, null);
      });

    return () => {
      cancelled = true;
    };
  }, [db, user, role, reminderSoundId, reminderSoundUpdatedAt]);

  // Android 原生 App 登入後同時以原生 SDK 持久化訂閱與伺服器 API 訂閱 FCM Topic，並記錄狀態供設定精靈顯示
  useEffect(() => {
    if (!isCapacitorNative() || !user || !role) return;
    let cancelled = false;

    const subscribeToken = async (fcmToken: string | null, force = false) => {
      if (!fcmToken) {
        if (!cancelled) {
          setNativePushStatus({
            status: 'error',
            token: null,
            error: '尚未取得裝置推播憑證（請確認已安裝最新版 App 且網路正常）',
          });
        }
        return;
      }

      const key = `${user.uid}:${fcmToken}`;
      if (!force && lastSubscribedRef.current === key) return;

      if (!cancelled) {
        setNativePushStatus({ status: 'subscribing', token: fcmToken, error: null });
      }

      try {
        const [sdkOk, idToken] = await Promise.all([
          subscribeNativeTimerTopic(TIMER_FCM_TOPIC),
          user.getIdToken(),
        ]);
        if (cancelled) return;

        const res = await fetch('/api/timer/push-subscribe', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({ token: fcmToken, action: 'subscribe' }),
        });
        if (cancelled) return;

        if (res.ok || sdkOk) {
          lastSubscribedRef.current = key;
          setNativePushStatus({ status: 'ready', token: fcmToken, error: null });
        } else {
          const errData = (await res.json().catch(() => null)) as { error?: string } | null;
          setNativePushStatus({
            status: 'error',
            token: fcmToken,
            error: errData?.error || '背景推播訂閱失敗，請檢查網路或伺服器設定後重試。',
          });
        }
      } catch {
        if (!cancelled) {
          setNativePushStatus({
            status: 'error',
            token: fcmToken,
            error: '背景推播連線異常，請確認網路後點「重新連線」。',
          });
        }
      }
    };

    const runCheck = (force = false) => {
      void getNativeFcmToken().then((token) => {
        if (!cancelled) void subscribeToken(token, force);
      });
    };

    runCheck(false);
    const removeTokenListener = addNativeFcmTokenListener((token) => {
      if (!cancelled) void subscribeToken(token, true);
    });
    const removeRetryListener = subscribeNativePushRetry(() => {
      lastSubscribedRef.current = null;
      runCheck(true);
    });

    return () => {
      cancelled = true;
      removeTokenListener();
      removeRetryListener();
    };
  }, [user, role]);

  // 全營隊同步「時間到」輪播歌單（Web 記憶體快取、Android 寫入本機 filesDir）
  useEffect(() => {
    if (!db || !user || !role) return;

    if (timeupSoundIds.length === 0) {
      if (loadedTimeupKeyRef.current !== null) {
        loadedTimeupKeyRef.current = null;
        setCustomTimeupPlaylistWavs([], null);
        if (isCapacitorNative()) {
          void setNativeCustomTimeupSounds({ tracks: [], versionKey: '' });
        }
      }
      return;
    }

    const cacheKey = `${timeupSoundIds.join(',')}:${timeupSoundUpdatedAt ?? 0}`;
    if (loadedTimeupKeyRef.current === cacheKey) return;

    let cancelled = false;
    void Promise.all(
      timeupSoundIds.map((id) => getDoc(doc(db, 'timerSounds', id)).catch(() => null)),
    )
      .then((snaps) => {
        if (cancelled) return;
        const base64List: string[] = [];
        const bytesList: Uint8Array[] = [];
        for (const snap of snaps) {
          const data = snap?.data() as Partial<CustomTimerSound> | undefined;
          if (!data || typeof data.audioBase64 !== 'string' || !data.audioBase64.trim()) {
            continue;
          }
          try {
            bytesList.push(base64ToUint8Array(data.audioBase64));
            base64List.push(data.audioBase64);
          } catch {
            /* skip corrupt track */
          }
        }
        setCustomTimeupPlaylistWavs(bytesList, bytesList.length > 0 ? cacheKey : null);
        if (isCapacitorNative()) {
          void setNativeCustomTimeupSounds({ tracks: base64List, versionKey: cacheKey });
        }
        loadedTimeupKeyRef.current = cacheKey;
      })
      .catch((err) => {
        if (cancelled) return;
        console.warn('[useTimerAlarms] 載入時間到輪播歌單失敗，退回預設警報:', err);
        setCustomTimeupPlaylistWavs([], null);
      });

    return () => {
      cancelled = true;
    };
  }, [db, user, role, timeupSoundIds, timeupSoundUpdatedAt]);

  // Android 原生 App：同步排程系統 AlarmManager.setAlarmClock，鎖屏／Doze 模式也能準時喚醒
  const syncNativeSchedule = useCallback(() => {
    if (!isCapacitorNative()) return;
    if (phase === 'running' && targetEndTime) {
      const { reminderAtMs, timeupAtMs } = computeNativeAlarmTimestamps({
        targetEndTime,
        durationSeconds: duration,
        serverTimeOffsetMs: getServerTimeOffset(),
      });
      void scheduleNativeTimerAlarms({
        roundKey: targetEndTime,
        reminderAtMs,
        timeupAtMs,
        alarmDurationSeconds,
        trackIndex: timeupTrackIndex,
        playSound: !hasExplicitlyDisabledAlarm(),
        reminderTitle: t('THREE_MIN_LEFT'),
        reminderBody: t('PREPARE_ROTATION'),
        timeupTitle: t('TIME_FOR_ROTATION'),
        timeupBody: t('PLEASE_ROTATE'),
      });
    } else if (phase !== 'loading') {
      cancelNativeTimerAlarms();
    }
  }, [phase, targetEndTime, duration, alarmDurationSeconds, timeupTrackIndex, t]);

  useEffect(() => {
    syncNativeSchedule();
  }, [syncNativeSchedule]);

  useEffect(() => {
    if (!isCapacitorNative()) return;
    const onVisible = () => {
      if (document.visibilityState === 'visible' && phase === 'running') {
        syncNativeSchedule();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [phase, syncNativeSchedule]);

  // 回合進行中或響鈴中用靜音迴圈保住背景的 JS 與音訊會話
  useEffect(() => {
    setKeepAlive(phase === 'running' || isRinging);
    return () => setKeepAlive(false);
  }, [phase, isRinging]);
}
