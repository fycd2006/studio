"use client";

import { createElement, useCallback, useEffect } from 'react';
import { useTimer } from '@/lib/timer-context';
import { useTranslation } from '@/lib/i18n-context';
import { useToast } from '@/hooks/use-toast';
import { ToastAction, type ToastActionElement } from '@/components/ui/toast';
import { getCorrectedNow, getServerTimeOffset } from '@/hooks/use-server-time';
import {
  cancelNativeRunningTimerNotification,
  cancelNativeTimerAlarms,
  isCapacitorNative,
  scheduleNativeTimerAlarms,
  showNativeRunningTimerNotification,
} from '@/lib/capacitor-bridge';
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
  const { phase, remaining, duration, targetEndTime, alarmDurationSeconds } = useTimer();
  const { readiness, isRinging } = useAlarmAudio();
  const { t, language } = useTranslation();
  const { toast } = useToast();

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
    [t, toast, alarmDurationSeconds, targetEndTime],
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

  // 偵測到開始計時：跳出明顯提醒橫幅＋短震動；Android 同時常駐系統 Chronometer 即時倒數通知列
  useEffect(() => {
    if (phase === 'loading') return;

    if (phase === 'running' && targetEndTime && remaining > 0) {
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
  }, [phase, targetEndTime, remaining, duration, language, t]);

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
        playSound: readiness !== 'off',
        reminderTitle: t('THREE_MIN_LEFT'),
        reminderBody: t('PREPARE_ROTATION'),
        timeupTitle: t('TIME_FOR_ROTATION'),
        timeupBody: t('PLEASE_ROTATE'),
      });
    } else if (phase !== 'loading') {
      cancelNativeTimerAlarms();
    }
  }, [phase, targetEndTime, duration, alarmDurationSeconds, readiness, t]);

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
