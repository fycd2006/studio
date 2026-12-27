"use client";

import { AlarmAudioElements } from '@/lib/alarm-audio';
import { TimerAlarmOverlay } from '@/components/TimerAlarmOverlay';
import { useTimerAlarms } from '@/hooks/use-timer-alarms';

/**
 * 全站的響鈴宿主。零 props，同時渲染隱藏音檔元素與全螢幕鬧鐘覆蓋層。
 *
 * 掛在 `AppShell` 非 auth 分支裡、`<AppShellInternal/>` 的**兄弟節點**，
 * 所以停在任何頁面（或還在轉圈載入）的裝置時間到都會響鈴並跳出全螢幕鬧鐘。
 */
export function TimerAlarmHost() {
  useTimerAlarms();
  return (
    <>
      <AlarmAudioElements />
      <TimerAlarmOverlay />
    </>
  );
}
