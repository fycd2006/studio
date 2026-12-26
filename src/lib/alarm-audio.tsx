"use client";

import React, { useSyncExternalStore } from 'react';
import {
  isCapacitorNative,
  playNativeAlarm,
  requestNativeNotificationPermission,
  showNativeNotification,
  stopNativeAlarm,
} from '@/lib/capacitor-bridge';
import { buildAlarmSchedule, normalizeAlarmDuration } from '@/lib/timer-state';

/**
 * 警報音效的**能力**，以及全庫唯一碰 `camp-audio-unlocked` 的地方。
 *
 * 為什麼要獨立一支：原本那個旗標把兩件完全不同的事混成一個 boolean ——
 * 「使用者想不想要有聲音」（意願，該持久化）和「瀏覽器現在准不准播」
 * （能力，每個 document 都要重新確認）。混在一起的後果是
 * `AdminTimer` 在 document 上掛了一個點擊監聽，把 `play()` 的 rejection 吞掉、
 * `AudioContext.resume()` 不等結果，然後無條件寫入 `true` —— 於是重新整理之後
 * 畫面說「音效已解鎖」，而時間到其實一片安靜（GitHub issue #10 現象 3、預期 3）。
 *
 * 分開之後：
 *   意願 = localStorage（只有 `enable()` / `disable()` 會寫）
 *   能力 = 這個 module 的變數，**永遠不從 storage 讀**，只在真的通過驗證才成立
 *
 * ⚠️ iOS 的疤痕組織（commit 30dd24b → 3599271 → 0d9718f → c4e8932 → 3594961 → 9e983a8）
 *    必須保留，只搬位置不簡化：
 *      · 音檔要是**掛在 DOM 裡的 `<audio>` 元素**，不是用到才 `new Audio()`
 *      · 每一聲 beep 重設 `currentTime` 重播同一個元素
 *      · 驗證成功後用 `volume = 0.01` 暖機一次
 *      · 提示音用站內的 `/beep.wav`（`public/sw.js` 已預快取 → 離線也會響）
 */

const INTENT_KEY = 'camp-audio-unlocked';
/** 同一個 document 裡的多個消費者（以及其他分頁的 `storage`）靠這個事件同步。 */
const SYNC_EVENT = 'camp-audio-sync';

/**
 * 站內音檔。原本時間到的長警報來源是 raw.githubusercontent.com 的跨網域檔案，
 * 而 `public/sw.js` 明確跳過非同源請求 → 離線時連 `readyState` 都過不了，
 * 只能退化成合成音。`/beep.wav` 在 `public/sw.js` 的 STATIC_ASSETS 裡。
 */
const BEEP_SRC = '/beep.wav';
const URGENT_ALARM_SRC = '/alarm-urgent.wav';

/** 1 秒的靜音迴圈，用來在背景分頁／鎖屏時讓 JS 保持活著（iOS/Android 的解法）。 */
const SILENT_SRC =
  'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';

export type AlarmReadiness = 'off' | 'needs-gesture' | 'ready';
export type AlarmPattern = 'reminder' | 'timeup';

// ── module 狀態 ─────────────────────────────────────────────────────────────

/** 由 `<AlarmAudioElements/>` 註冊進來的 DOM 元素。 */
let longEl: HTMLAudioElement | null = null;
let shortEl: HTMLAudioElement | null = null;
let silentEl: HTMLAudioElement | null = null;

let sharedContext: AudioContext | null = null;
/**
 * 這個 document 的播放能力。**不持久化**，重整一定重新驗證。
 * 這一個變數就是「畫面不再說謊」的全部。
 */
let verified = false;
let initialised = false;
let ringing = false;
let activeAlarmRun = 0;
let activeTimeouts: number[] = [];

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function getIsRinging(): boolean {
  return ringing;
}

function setRinging(next: boolean): void {
  if (ringing === next) return;
  ringing = next;
  emit();
}

function clearScheduledTimeouts(): void {
  activeTimeouts.forEach((id) => window.clearTimeout(id));
  activeTimeouts = [];
}

/** 立刻停止目前正在響的鬧鐘（含 Android 原生鬧鐘音軌與網頁 `<audio>` 排程）。 */
export function stopAlarm(): void {
  activeAlarmRun++;
  clearScheduledTimeouts();
  for (const el of [shortEl, longEl]) {
    if (!el) continue;
    try {
      el.pause();
      el.currentTime = 0;
    } catch {
      /* ignore media reset errors */
    }
  }
  stopNativeAlarm();
  setRinging(false);
}

export function readAlarmIntent(): boolean {
  try {
    return localStorage.getItem(INTENT_KEY) === 'true';
  } catch {
    return false;
  }
}

function readIntent(): boolean {
  return readAlarmIntent();
}

function writeIntent(on: boolean): void {
  try {
    localStorage.setItem(INTENT_KEY, on ? 'true' : 'false');
  } catch {
    /* 無痕模式／封鎖 site data：意願記不住，但能力判斷不受影響 */
  }
  window.dispatchEvent(new Event(SYNC_EVENT));
}

function getReadiness(): AlarmReadiness {
  if (!readIntent()) return 'off';
  return verified ? 'ready' : 'needs-gesture';
}

function ensureContext(): AudioContext | null {
  if (sharedContext) return sharedContext;
  try {
    const Ctor =
      window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    sharedContext = new Ctor();
    return sharedContext;
  } catch {
    return null;
  }
}

// Test both actual elements. Some browsers allow Web Audio while still
// requiring a user gesture for individual HTML media elements.
async function prime(el: HTMLAudioElement): Promise<void> {
  const volume = el.volume;
  el.volume = 0.01;
  try {
    await el.play();
    el.pause();
    el.currentTime = 0;
  } finally {
    el.volume = volume;
  }
}

async function probe(): Promise<boolean> {
  if (!shortEl || !longEl) return false;
  try {
    await Promise.all([prime(shortEl), prime(longEl)]);
    verified = true;
  } catch {
    verified = false;
  }
  emit();
  return verified;
}

export function warmUpAlarmAudio(): void {
  if (getReadiness() === 'ready' && longEl) void prime(longEl).catch(() => {});
}

/** 合成音備援：音檔播不出來時至少要有聲音。 */
function playSynthetic(duration: number, frequency: number, urgent = false): void {
  const ctx = ensureContext();
  if (!ctx) return;
  try {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = urgent ? 'square' : 'sine';
    osc.frequency.setValueAtTime(frequency, ctx.currentTime);
    if (urgent) {
      osc.frequency.setValueAtTime(frequency * 1.19, ctx.currentTime + duration * 0.5);
    }
    gain.gain.setValueAtTime(urgent ? 0.72 : 0.5, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(ctx.currentTime);
    osc.stop(ctx.currentTime + duration);
  } catch (err) {
    console.warn('[AlarmAudio] 合成音失敗:', err);
  }
}

function playWebAlarm(pattern: AlarmPattern, durationSeconds: number, runId: number): void {
  const isTimeup = pattern === 'timeup';
  const el = isTimeup ? longEl : shortEl;
  const schedule = buildAlarmSchedule(pattern, durationSeconds);
  const syntheticDuration = isTimeup ? 0.14 : 0.15;
  const syntheticFreq = isTimeup ? 1760 : 880;
  const maxDelay = schedule[schedule.length - 1] ?? 0;
  const clearAfterMs = isTimeup ? Math.max(durationSeconds * 1000, maxDelay + 300) : maxDelay + 500;

  setRinging(true);

  schedule.forEach((delay) => {
    const tid = window.setTimeout(() => {
      if (runId !== activeAlarmRun) return;
      if (!el || el.readyState < 2) {
        playSynthetic(syntheticDuration, syntheticFreq, isTimeup);
        return;
      }
      el.currentTime = 0;
      el.volume = 1.0;
      el.play().catch((err) => {
        if (runId !== activeAlarmRun) return;
        console.warn('[AlarmAudio] 播放被拒，改用合成音:', err);
        if (verified) {
          verified = false;
          emit();
        }
        playSynthetic(syntheticDuration, syntheticFreq, isTimeup);
      });
    }, delay);
    activeTimeouts.push(tid);
  });

  const endTid = window.setTimeout(() => {
    if (runId === activeAlarmRun) {
      activeTimeouts = [];
      setRinging(false);
    }
  }, clearAfterMs);
  activeTimeouts.push(endTid);
}

/**
 * 立刻播一組警報。回傳「有沒有真的開始播」。
 *
 * - Android 原生 App 內（且音效意願為開啟）：優先走系統 `USAGE_ALARM` 鬧鐘音軌
 *   播與網頁完全相同的音檔（媒體靜音仍會響），舊版 APK 自動 fallback 至網頁播放。
 * - 網頁／iOS：依 `buildAlarmSchedule` 排程重播 `<audio>`（失敗時退回合成音）。
 */
export function ringAlarm(
  pattern: AlarmPattern,
  options?: { durationSeconds?: number; roundKey?: number },
): boolean {
  const durationSeconds = normalizeAlarmDuration(options?.durationSeconds);
  const canTryNative = isCapacitorNative() && readIntent();
  const webReady = getReadiness() === 'ready';

  if (!canTryNative && !webReady) return false;

  stopAlarm();
  const runId = activeAlarmRun;

  if (canTryNative) {
    const schedule = buildAlarmSchedule(pattern, durationSeconds);
    const maxDelay = schedule[schedule.length - 1] ?? 0;
    const clearAfterMs = pattern === 'timeup' ? Math.max(durationSeconds * 1000, maxDelay + 300) : maxDelay + 500;
    setRinging(true);

    void playNativeAlarm(pattern, durationSeconds, options?.roundKey).then((result) => {
      if (runId !== activeAlarmRun) return;
      if (result === 'already-fired') {
        setRinging(false);
        return;
      }
      if (result === 'played') {
        const endTid = window.setTimeout(() => {
          if (runId === activeAlarmRun) {
            activeTimeouts = [];
            setRinging(false);
          }
        }, clearAfterMs);
        activeTimeouts.push(endTid);
        return;
      }
      // 舊版 APK 尚未包含 playAlarm 方法 → 無縫退回網頁音檔播放
      if (getReadiness() === 'ready') {
        playWebAlarm(pattern, durationSeconds, runId);
      } else {
        setRinging(false);
      }
    });
    return true;
  }

  playWebAlarm(pattern, durationSeconds, runId);
  return true;
}

/**
 * 系統通知。
 *
 * - Capacitor 原生 Android App：直接走系統 `NotificationManager`（Android WebView 不支援 Web Notification API）。
 * - 瀏覽器／PWA：走 `ServiceWorkerRegistration.showNotification`。
 *
 * ⚠️ 刻意**不**綁在音效意願上。原本 `showNotification` 整段包在
 *    `if (audioUnlocked)` 裡，所以「關閉音效」會連背景通知一起關掉；
 *    而 issue #10 要的是「都會響、都會跳通知」。
 */
export function notifyAlarm(opts: {
  title: string;
  body: string;
  silent?: boolean;
  urgent?: boolean;
  tag?: string;
  roundKey?: number;
  pattern?: AlarmPattern;
}): void {
  if (isCapacitorNative()) {
    void showNativeNotification(opts);
    return;
  }
  if (!('Notification' in window) || !('serviceWorker' in navigator)) return;
  if (Notification.permission !== 'granted') return;

  navigator.serviceWorker.ready
    .then((registration) => {
      return registration.showNotification(opts.title, {
        body: opts.body,
        silent: opts.silent,
        // ⚠️ 靜音通知**不准**同時帶震動樣式，Chrome 會直接丟
        //    `Silent notifications must not specify vibration patterns`，
        //    而那是在 promise 裡 throw 的 —— 沒有 catch 的話整個預喚醒通知
        //    靜靜失敗。實跑才會踩到：要先有通知權限才跑得到這一行。
        ...(opts.silent ? {} : { vibrate: opts.urgent ? [500, 200, 500, 200, 500] : [200, 100, 200] }),
        requireInteraction: !opts.silent,
        tag: opts.tag ?? (opts.urgent ? 'timer-end' : 'timer-warning'),
        renotify: true,
        actions: opts.urgent ? [{ action: 'dismiss', title: '知道了 / Dismiss' }] : [],
      } as NotificationOptions);
    })
    .catch((err) => console.warn('[AlarmAudio] 通知失敗:', err));
}

/** 背景保活的靜音迴圈。回合進行中才需要。 */
export function setKeepAlive(on: boolean): void {
  if (!silentEl) return;
  if (on) {
    silentEl.play().catch(() => {
      /* 還沒被啟動就播不了，等解鎖後的下一次呼叫 */
    });
  } else {
    silentEl.pause();
  }
}

// ── React 介面 ──────────────────────────────────────────────────────────────

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener('storage', listener);
  window.addEventListener(SYNC_EVENT, listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
    window.removeEventListener(SYNC_EVENT, listener);
  };
}

export interface AlarmAudio {
  readiness: AlarmReadiness;
  /** 目前是否正在響鈴（可顯示「關閉鬧鐘」按鈕）。 */
  isRinging: boolean;
  /**
   * 必須在**使用者手勢**裡呼叫。回傳真的播出來了沒有。
   * 失敗時什麼都不寫 —— 意願與能力都保持原狀。
   */
  enable: () => Promise<boolean>;
  disable: () => void;
  stop: () => void;
}

export function useAlarmAudio(): AlarmAudio {
  const readiness = useSyncExternalStore(subscribe, getReadiness, () => 'off' as AlarmReadiness);
  const isRinging = useSyncExternalStore(subscribe, getIsRinging, () => false);

  const enable = React.useCallback(async () => {
    // 這裡刻意播一聲真的聽得到的 beep：使用者按下「Test & Unlock」就是要聽到
    // 它會響。能聽到才算驗證通過（原本 testAudio 也是這個行為）。
    try {
      if (!shortEl || !longEl) return false;
      // Safari grants playback per media element. Prime the end alarm during
      // the same gesture as the audible test, before awaiting either play().
      const primeEndAlarm = prime(longEl);
      shortEl.currentTime = 0;
      shortEl.volume = 1;
      const testSound = shortEl.play();
      const ctx = ensureContext();
      if (ctx?.state === 'suspended') void ctx.resume().catch(() => {});
      if (isCapacitorNative()) {
        void requestNativeNotificationPermission();
      } else if ('Notification' in window && Notification.permission === 'default') {
        void Notification.requestPermission().catch(err => console.warn('[AlarmAudio] 通知授權失敗:', err));
      }
      await Promise.all([primeEndAlarm, testSound]);
      verified = true;
      writeIntent(true);
      emit();
      return true;
    } catch (err) {
      console.warn('[AlarmAudio] 解鎖失敗:', err);
      return false;
    }
  }, []);

  const disable = React.useCallback(() => {
    stopAlarm();
    verified = false;
    setKeepAlive(false);
    writeIntent(false);
    emit();
  }, []);

  return { readiness, isRinging, enable, disable, stop: stopAlarm };
}

/**
 * 三個隱藏的音檔元素，整個 app 只渲染一次。
 *
 * 掛在 DOM 裡而不是用到才 `new Audio()`：2026-03-12 那串 commit 的結論是
 * 「隱藏的 `<audio>` 標籤是 iOS/Safari 唯一最穩定的播放方式」。
 *
 * 同時負責這個 document 的初始化：先探一次（SPA 內部導覽可能帶著 sticky
 * activation），沒過的話在使用者第一次互動時再探一次 —— 這就是原本那個
 * document 監聽想做的事，只是現在會**等** `play()` 的結果，而且**不寫意願**，
 * 所以一次誤觸最多讓 needs-gesture 變成 ready，絕不會讓 off 變成 ready。
 */
export function AlarmAudioElements(): React.JSX.Element {
  React.useEffect(() => {
    if (initialised) return;
    initialised = true;
    if (readIntent()) void probe();
  }, []);

  const readiness = useSyncExternalStore(subscribe, getReadiness, () => 'off' as AlarmReadiness);

  React.useEffect(() => {
    if (readiness !== 'needs-gesture') return;
    const onGesture = () => void probe();
    document.addEventListener('pointerdown', onGesture);
    document.addEventListener('keydown', onGesture);
    return () => {
      document.removeEventListener('pointerdown', onGesture);
      document.removeEventListener('keydown', onGesture);
    };
  }, [readiness]);

  return (
    <>
      <audio
        data-testid="alarm-audio-long"
        ref={(el) => {
          longEl = el;
        }}
        src={URGENT_ALARM_SRC}
        preload="auto"
      />
      <audio
        data-testid="alarm-audio-short"
        ref={(el) => {
          shortEl = el;
        }}
        src={BEEP_SRC}
        preload="auto"
      />
      <audio
        data-testid="alarm-audio-silent"
        ref={(el) => {
          silentEl = el;
          if (el) el.volume = 0.01;
        }}
        src={SILENT_SRC}
        preload="auto"
        loop
      />
    </>
  );
}
