"use client";

import React, { useSyncExternalStore } from 'react';
import {
  addNativeAlarmStateListener,
  addNativePreviewEndedListener,
  isCapacitorNative,
  playNativeAlarm,
  playNativePreviewWav,
  requestNativeNotificationPermission,
  showNativeNotification,
  stopNativeAlarm,
  stopNativePreviewWav,
} from '@/lib/capacitor-bridge';
import {
  loopAlarmWavToDuration,
  parseWavPcm,
  stitchAlarmWav,
  uint8ArrayToBase64,
} from '@/lib/alarm-wav';
import {
  buildAlarmSchedule,
  normalizeAlarmDuration,
  normalizeTimeupTrackIndex,
} from '@/lib/timer-state';

/**
 * 警報音效的**能力**，以及全庫唯一碰 `camp-audio-unlocked` 的地方。
 *
 * 為什麼要獨立一支：原本那個旗標把兩件完全不同的事混成一個 boolean ——
 * 「使用者想不想要有聲音」（意願，該持久化）和「瀏覽器現在准不准播」
 * （能力，每個 document 都要重新確認）。
 *
 * 分開之後：
 *   意願 = localStorage（只有 `enable()` / `disable()` 會寫）
 *   能力 = 這個 module 的變數，**永遠不從 storage 讀**，只在真的通過驗證才成立
 *
 * 完整響完修正：
 *   網頁版不再用 setTimeout 每隔 165ms 反覆把同一個 <audio> 拉回 0ms（背景會被節流、
 *   前景連點會截斷上一聲或觸發 AbortError）。改在背景預抓 `/beep.wav` 與 `/alarm-urgent.wav`
 *   原始位元組，依 `buildAlarmSchedule` 拼接成單一連續 WAV Blob URL，交給 `<audio>` 一次播完。
 *   Android 原生交接也不再於 `playNativeAlarm()` 前誤呼叫 `stopNativeAlarm()`，
 *   避免背景 BroadcastReceiver 剛響就被 WebView 殺掉。
 */

const INTENT_KEY = 'camp-audio-unlocked';
/** 同一個 document 裡的多個消費者（以及其他分頁的 `storage`）靠這個事件同步。 */
const SYNC_EVENT = 'camp-audio-sync';

const BEEP_SRC = '/beep.wav';
const URGENT_ALARM_SRC = '/alarm-urgent.wav';

/** 1 秒的靜音迴圈，用來在背景分頁／鎖屏時讓 JS 保持活著（iOS/Android 的解法）。 */
const SILENT_SRC =
  'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';

export type AlarmReadiness = 'off' | 'needs-gesture' | 'ready';
export type AlarmPattern = 'reminder' | 'timeup';

export interface ActiveAlarmAlert {
  title: string;
  body: string;
  roundKey?: number;
  isPreview?: boolean;
}

// ── module 狀態 ─────────────────────────────────────────────────────────────

/** 由 `<AlarmAudioElements/>` 註冊進來的 DOM 元素。 */
let longEl: HTMLAudioElement | null = null;
let shortEl: HTMLAudioElement | null = null;
let silentEl: HTMLAudioElement | null = null;

/** 預載好的原始站內 WAV 資料與已拼接 Blob URL 快取。 */
const rawWavCache = new Map<AlarmPattern, ArrayBuffer>();
const rawWavInflight = new Map<AlarmPattern, Promise<ArrayBuffer | null>>();
const stitchedUrlCache = new Map<string, string>();
let activeLongEndedCleanup: (() => void) | null = null;

/** 目前全體同步的「時間到」輪播 WAV 歌單（由 Firestore 動態載入，不進公開 git）。 */
let customTimeupWavs: Uint8Array[] = [];
let customTimeupVersionKey: string | null = null;

/**
 * 設定或清除「時間到」自訂輪播 WAV 歌單（空陣列代表退回內建 alarm-urgent.wav）。
 */
export function setCustomTimeupPlaylistWavs(
  wavs: Uint8Array[],
  versionKey: string | null,
): void {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return;
  if (
    versionKey !== null &&
    customTimeupVersionKey === versionKey &&
    customTimeupWavs.length === wavs.length
  ) {
    return;
  }

  for (const [key, url] of Array.from(stitchedUrlCache.entries())) {
    if (key.startsWith('timeup-custom:')) {
      URL.revokeObjectURL(url);
      stitchedUrlCache.delete(key);
    }
  }
  customTimeupWavs = wavs.map((bytes) => {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    return copy;
  });
  customTimeupVersionKey = versionKey;
}

/** 目前全體同步的「剩 3 分鐘」自訂音效 Blob URL 快取。 */
let customReminderBlobUrl: string | null = null;
let customReminderDurationMs = 0;
let customReminderVersionKey: string | null = null;

/**
 * 設定或清除「剩 3 分鐘」自訂 WAV 音效（傳入 null 代表還原為系統預設 beep）。
 * 僅在實際播放時才會套用到 `shortEl.src`，保持元件掛載時的相對路徑 `/beep.wav`。
 */
export function setCustomReminderWav(wavBytes: Uint8Array | null, versionKey: string | null): void {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return;
  if (!wavBytes) {
    if (customReminderBlobUrl) {
      URL.revokeObjectURL(customReminderBlobUrl);
      customReminderBlobUrl = null;
    }
    customReminderDurationMs = 0;
    customReminderVersionKey = null;
    return;
  }
  if (versionKey && customReminderVersionKey === versionKey && customReminderBlobUrl) {
    return;
  }
  try {
    const copy = new Uint8Array(wavBytes.byteLength);
    copy.set(wavBytes);
    const parsed = parseWavPcm(copy.buffer);
    const frames = Math.floor(parsed.samples.length / parsed.numChannels);
    const durationMs = Math.max(250, Math.round((frames / parsed.sampleRate) * 1000));
    const nextUrl = URL.createObjectURL(new Blob([copy], { type: 'audio/wav' }));
    if (customReminderBlobUrl) {
      URL.revokeObjectURL(customReminderBlobUrl);
    }
    customReminderBlobUrl = nextUrl;
    customReminderDurationMs = durationMs;
    customReminderVersionKey = versionKey;
  } catch (err) {
    console.warn('[AlarmAudio] 自訂 3 分鐘音效解析失敗，退回預設提示音:', err);
  }
}

let nextPreviewId = 1;
const previewEndCallbacks = new Map<number, () => void>();

/**
 * 供設定視窗內即時試聽錄音／調音後的 WAV，回傳停止與釋放資源的函式。
 * Android App 內會優先走原生的 `USAGE_ALARM`（鬧鐘音量），與實際響鈴音量一致；
 * 網頁版或舊版 APK 則退回瀏覽器 `<audio>`（媒體音量）。
 */
export function playPreviewWavBytes(wavBytes: Uint8Array, onEnded?: () => void): () => void {
  const playViaWebAudio = (): (() => void) => {
    if (typeof window === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
      onEnded?.();
      return () => {};
    }
    const copy = new Uint8Array(wavBytes.byteLength);
    copy.set(wavBytes);
    const url = URL.createObjectURL(new Blob([copy], { type: 'audio/wav' }));
    const audio = new Audio(url);
    audio.volume = 1.0;

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      audio.removeEventListener('ended', handleEnded);
      audio.removeEventListener('error', handleEnded);
      try {
        audio.pause();
        audio.currentTime = 0;
      } catch {
        /* ignore */
      }
      URL.revokeObjectURL(url);
    };

    const handleEnded = () => {
      cleanup();
      onEnded?.();
    };

    audio.addEventListener('ended', handleEnded, { once: true });
    audio.addEventListener('error', handleEnded, { once: true });
    audio.play().catch(() => {
      handleEnded();
    });

    return cleanup;
  };

  if (!isCapacitorNative()) {
    return playViaWebAudio();
  }

  const previewId = nextPreviewId++;
  let stopped = false;
  let webCleanup: (() => void) | null = null;
  previewEndCallbacks.set(previewId, () => {
    if (!stopped) {
      stopped = true;
      onEnded?.();
    }
  });

  const audioBase64 = uint8ArrayToBase64(wavBytes);
  void playNativePreviewWav(audioBase64, previewId).then((played) => {
    if (stopped) {
      if (played) stopNativePreviewWav(previewId);
      return;
    }
    if (!played) {
      previewEndCallbacks.delete(previewId);
      webCleanup = playViaWebAudio();
    }
  });

  return () => {
    if (stopped) return;
    stopped = true;
    previewEndCallbacks.delete(previewId);
    if (webCleanup) {
      webCleanup();
      webCleanup = null;
      return;
    }
    stopNativePreviewWav(previewId);
  };
}

let sharedContext: AudioContext | null = null;
let verified = false;
let initialised = false;
let ringing = false;
let activeAlarmAlert: ActiveAlarmAlert | null = null;
let activeAlarmRun = 0;
let activeTimeouts: number[] = [];

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function getIsRinging(): boolean {
  return ringing;
}

function getActiveAlarmAlert(): ActiveAlarmAlert | null {
  return activeAlarmAlert;
}

function setRinging(next: boolean): void {
  if (ringing === next) return;
  ringing = next;
  emit();
}

export function openAlarmAlert(alert: ActiveAlarmAlert): void {
  activeAlarmAlert = alert;
  emit();
}

export function dismissAlarmAlert(): void {
  if (activeAlarmAlert === null) return;
  activeAlarmAlert = null;
  emit();
}

function clearScheduledTimeouts(): void {
  activeTimeouts.forEach((id) => window.clearTimeout(id));
  activeTimeouts = [];
}

function clearLongEndedListener(): void {
  if (activeLongEndedCleanup) {
    activeLongEndedCleanup();
    activeLongEndedCleanup = null;
  }
}

/** 只停止本頁網頁播放排程與 `<audio>`，不觸碰 Android 原生鬧鐘服務。 */
function stopLocalWebAlarm(): void {
  activeAlarmRun++;
  clearScheduledTimeouts();
  clearLongEndedListener();
  for (const el of [shortEl, longEl]) {
    if (!el) continue;
    try {
      el.pause();
      el.currentTime = 0;
    } catch {
      /* ignore media reset errors */
    }
  }
}

/** 立刻停止目前正在響的鬧鐘（含 Android 原生鬧鐘音軌、網頁 `<audio>` 排程與全螢幕提示）。 */
export function stopAlarm(): void {
  stopLocalWebAlarm();
  stopNativeAlarm();
  activeAlarmAlert = null;
  ringing = false;
  emit();
}

export function readAlarmIntent(): boolean {
  try {
    return localStorage.getItem(INTENT_KEY) === 'true';
  } catch {
    return false;
  }
}

/** 僅在使用者明確按下「關閉音效」寫入 `'false'` 時回傳 `true`（未設定過視為預設開啟原生鬧鐘）。 */
export function hasExplicitlyDisabledAlarm(): boolean {
  try {
    return localStorage.getItem(INTENT_KEY) === 'false';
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
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    sharedContext = new Ctor();
    return sharedContext;
  } catch {
    return null;
  }
}

function preloadRawWav(pattern: AlarmPattern): Promise<ArrayBuffer | null> {
  const cached = rawWavCache.get(pattern);
  if (cached) return Promise.resolve(cached);
  const existing = rawWavInflight.get(pattern);
  if (existing) return existing;
  if (typeof fetch !== 'function') return Promise.resolve(null);

  const src = pattern === 'timeup' ? URGENT_ALARM_SRC : BEEP_SRC;
  const promise = fetch(src)
    .then((res) => (res.ok ? res.arrayBuffer() : null))
    .then((buf) => {
      if (buf && buf.byteLength > 44) {
        rawWavCache.set(pattern, buf);
        return buf;
      }
      return null;
    })
    .catch(() => null)
    .finally(() => {
      rawWavInflight.delete(pattern);
    });
  rawWavInflight.set(pattern, promise);
  return promise;
}

function getStitchedBlobUrl(pattern: AlarmPattern, durationSeconds: number): string | null {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return null;
  const key = `${pattern}:${pattern === 'reminder' ? 'default' : durationSeconds}`;
  const cached = stitchedUrlCache.get(key);
  if (cached) return cached;

  const raw = rawWavCache.get(pattern);
  if (!raw) return null;

  try {
    const offsets = buildAlarmSchedule(pattern, durationSeconds);
    const stitched = stitchAlarmWav(raw, offsets, 250);
    const copy = new Uint8Array(stitched.byteLength);
    copy.set(stitched);
    const blob = new Blob([copy], { type: 'audio/wav' });
    const url = URL.createObjectURL(blob);
    stitchedUrlCache.set(key, url);
    return url;
  } catch (err) {
    console.warn('[AlarmAudio] 拼接 WAV 失敗，改用備援排程:', err);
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

function getLoopedTimeupBlobUrl(trackIndex: number, durationSeconds: number): string | null {
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') return null;
  if (customTimeupWavs.length === 0) return null;

  const idx = normalizeTimeupTrackIndex(trackIndex, customTimeupWavs.length);
  const key = `timeup-custom:${customTimeupVersionKey ?? 'v0'}:${idx}:${durationSeconds}`;
  const cached = stitchedUrlCache.get(key);
  if (cached) return cached;

  const source = customTimeupWavs[idx];
  if (!source) return null;

  try {
    const copy = new Uint8Array(source.byteLength);
    copy.set(source);
    const looped = loopAlarmWavToDuration(copy.buffer, durationSeconds, 250);
    const outCopy = new Uint8Array(looped.byteLength);
    outCopy.set(looped);
    const url = URL.createObjectURL(new Blob([outCopy], { type: 'audio/wav' }));
    stitchedUrlCache.set(key, url);
    return url;
  } catch (err) {
    console.warn('[AlarmAudio] 時間到輪播音檔裁切循環失敗，退回預設警報:', err);
    return null;
  }
}

export function warmUpAlarmAudio(): void {
  if (getReadiness() !== 'ready' || !longEl) return;
  void preloadRawWav('timeup');
  void preloadRawWav('reminder');
  void prime(longEl).catch(() => {});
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

function playFallbackScheduledWebAlarm(
  pattern: AlarmPattern,
  durationSeconds: number,
  runId: number,
): void {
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
      try {
        el.currentTime = 0;
        el.volume = 1.0;
      } catch {
        /* ignore seek errors */
      }
      el.play().catch((err: unknown) => {
        if (runId !== activeAlarmRun) return;
        const errName = (err as { name?: string } | null)?.name;
        console.warn('[AlarmAudio] 播放被拒，改用合成音:', err);
        if (errName === 'NotAllowedError' && verified) {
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

function playWebAlarm(
  pattern: AlarmPattern,
  durationSeconds: number,
  runId: number,
  trackIndex = 0,
): void {
  const isTimeup = pattern === 'timeup';
  const el = isTimeup ? longEl : shortEl;

  // 自訂「剩 3 分鐘」音效：完整單次播放（不做 4 次拼接）
  if (!isTimeup && el && customReminderBlobUrl) {
    const customUrl = customReminderBlobUrl;
    const totalMs = Math.max(500, customReminderDurationMs);
    setRinging(true);
    clearLongEndedListener();
    const onEnded = () => {
      clearLongEndedListener();
      if (runId === activeAlarmRun) {
        clearScheduledTimeouts();
        setRinging(false);
      }
    };
    el.addEventListener('ended', onEnded, { once: true });
    activeLongEndedCleanup = () => el.removeEventListener('ended', onEnded);

    try {
      if (el.src !== customUrl) {
        el.src = customUrl;
        el.load();
      }
      el.currentTime = 0;
      el.volume = 1.0;
    } catch {
      /* ignore seek errors before play */
    }

    el.play().catch((err: unknown) => {
      if (runId !== activeAlarmRun) return;
      clearLongEndedListener();
      const errName = (err as { name?: string } | null)?.name;
      console.warn('[AlarmAudio] 自訂 3 分鐘音效播放失敗，改用備援排程:', err);
      if (errName === 'NotAllowedError' && verified) {
        verified = false;
        emit();
      }
      playFallbackScheduledWebAlarm(pattern, durationSeconds, runId);
    });

    const safetyTid = window.setTimeout(() => {
      if (runId === activeAlarmRun) {
        clearLongEndedListener();
        activeTimeouts = [];
        setRinging(false);
      }
    }, totalMs + 1000);
    activeTimeouts.push(safetyTid);
    return;
  }

  const schedule = buildAlarmSchedule(pattern, durationSeconds);
  const maxDelay = schedule[schedule.length - 1] ?? 0;
  const totalDurationMs = isTimeup
    ? Math.max(durationSeconds * 1000, maxDelay + 400)
    : maxDelay + 500;

  let stitchedUrl: string | null = null;
  if (isTimeup && el) {
    stitchedUrl = getLoopedTimeupBlobUrl(trackIndex, durationSeconds);
  }
  if (!stitchedUrl && el) {
    stitchedUrl = getStitchedBlobUrl(pattern, durationSeconds);
  }
  if (el && stitchedUrl) {
    setRinging(true);
    clearLongEndedListener();
    const onEnded = () => {
      clearLongEndedListener();
      if (runId === activeAlarmRun) {
        clearScheduledTimeouts();
        setRinging(false);
      }
    };
    el.addEventListener('ended', onEnded, { once: true });
    activeLongEndedCleanup = () => el.removeEventListener('ended', onEnded);

    try {
      if (el.src !== stitchedUrl) {
        el.src = stitchedUrl;
        el.load();
      }
      el.currentTime = 0;
      el.volume = 1.0;
    } catch {
      /* ignore seek errors before play */
    }

    el.play().catch((err: unknown) => {
      if (runId !== activeAlarmRun) return;
      clearLongEndedListener();
      const errName = (err as { name?: string } | null)?.name;
      console.warn('[AlarmAudio] 拼接 WAV 播放失敗，改用備援排程:', err);
      if (errName === 'NotAllowedError' && verified) {
        verified = false;
        emit();
      }
      playFallbackScheduledWebAlarm(pattern, durationSeconds, runId);
    });

    const safetyTid = window.setTimeout(() => {
      if (runId === activeAlarmRun) {
        clearLongEndedListener();
        activeTimeouts = [];
        setRinging(false);
      }
    }, totalDurationMs + 800);
    activeTimeouts.push(safetyTid);
    return;
  }

  // 若原始 WAV 還沒載入完，先於背景補抓供下一次使用，當下退回排程播放
  void preloadRawWav(pattern);
  playFallbackScheduledWebAlarm(pattern, durationSeconds, runId);
}

/**
 * 立刻播一組警報。回傳「有沒有真的開始播」。
 *
 * - Android 原生 App 內（且音效意願為開啟）：優先走前景服務 + `AudioTrack` (`USAGE_ALARM`)
 *   連續播放完整長度；若背景 `BroadcastReceiver` 已開響，維持同步狀態而不中斷原聲。
 * - 網頁／iOS：優先播預拼接好的單一 WAV Blob URL，避免節流與 AbortError 截斷。
 */
export function ringAlarm(
  pattern: AlarmPattern,
  options?: { durationSeconds?: number; roundKey?: number; trackIndex?: number },
): boolean {
  const durationSeconds = normalizeAlarmDuration(options?.durationSeconds);
  const trackIndex = normalizeTimeupTrackIndex(
    options?.trackIndex ?? 0,
    customTimeupWavs.length > 0 ? customTimeupWavs.length : undefined,
  );
  const canTryNative = isCapacitorNative() && !hasExplicitlyDisabledAlarm();
  const webReady = getReadiness() === 'ready';

  if (!canTryNative && !webReady) return false;

  // 只停止本頁網頁播放，絕不在呼叫原生 playAlarm() 前誤殺正在響的原生鬧鐘
  stopLocalWebAlarm();
  const runId = activeAlarmRun;

  if (canTryNative) {
    const schedule = buildAlarmSchedule(pattern, durationSeconds);
    const maxDelay = schedule[schedule.length - 1] ?? 0;
    const clearAfterMs =
      pattern === 'timeup' ? Math.max(durationSeconds * 1000, maxDelay + 400) : maxDelay + 500;
    setRinging(true);

    void playNativeAlarm(pattern, durationSeconds, options?.roundKey, trackIndex).then((result) => {
      if (runId !== activeAlarmRun) return;
      if (result.status === 'already-fired') {
        if (result.isCurrentlyRinging && result.remainingMs > 0) {
          setRinging(true);
          const endTid = window.setTimeout(() => {
            if (runId === activeAlarmRun) {
              activeTimeouts = [];
              setRinging(false);
            }
          }, result.remainingMs + 400);
          activeTimeouts.push(endTid);
        } else {
          setRinging(false);
        }
        return;
      }
      if (result.status === 'played') {
        const endTid = window.setTimeout(() => {
          if (runId === activeAlarmRun) {
            activeTimeouts = [];
            setRinging(false);
          }
        }, clearAfterMs + 500);
        activeTimeouts.push(endTid);
        return;
      }
      // 舊版 APK 尚未包含 playAlarm 方法 → 無縫退回網頁音檔播放
      if (getReadiness() === 'ready') {
        playWebAlarm(pattern, durationSeconds, runId, trackIndex);
      } else {
        setRinging(false);
      }
    });
    return true;
  }

  playWebAlarm(pattern, durationSeconds, runId, trackIndex);
  return true;
}

/**
 * 系統通知。
 *
 * - Capacitor 原生 Android App：直接走系統 `NotificationManager`。
 * - 瀏覽器／PWA：走 `ServiceWorkerRegistration.showNotification`。
 *
 * ⚠️ 硬規則：`opts.silent === true` 時**絕不**帶 `vibrate`，否則 Chrome 會拋出
 *    `Silent notifications must not specify vibration patterns`。
 */
export function notifyAlarm(opts: {
  title: string;
  body: string;
  silent?: boolean;
  urgent?: boolean;
  tag?: string;
  roundKey?: number;
  pattern?: AlarmPattern;
  vibrate?: number[];
  requireInteraction?: boolean;
}): void {
  if (isCapacitorNative()) {
    void showNativeNotification(opts);
    return;
  }
  if (!('Notification' in window) || !('serviceWorker' in navigator)) return;
  if (Notification.permission !== 'granted') return;

  navigator.serviceWorker.ready
    .then((registration) => {
      const vibratePattern = opts.silent
        ? undefined
        : opts.vibrate ?? (opts.urgent ? [500, 200, 500, 200, 500] : [200, 100, 200]);
      const requireInteraction =
        typeof opts.requireInteraction === 'boolean' ? opts.requireInteraction : !opts.silent;

      return registration.showNotification(opts.title, {
        body: opts.body,
        silent: opts.silent,
        ...(vibratePattern ? { vibrate: vibratePattern } : {}),
        requireInteraction,
        tag: opts.tag ?? (opts.urgent ? 'timer-end' : 'timer-warning'),
        renotify: true,
        actions: opts.urgent ? [{ action: 'dismiss', title: '關閉鬧鐘 / Stop' }] : [],
      } as NotificationOptions);
    })
    .catch((err) => console.warn('[AlarmAudio] 通知失敗:', err));
}

/** 關閉指定 tag 的網頁通知（對 getNotifications 做防禦性檢查，相容測試 mock）。 */
export function closeWebNotificationsByTag(tag: string): void {
  if (isCapacitorNative()) return;
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  navigator.serviceWorker.ready
    .then((registration) => registration.getNotifications?.({ tag }))
    .then((notifications) => {
      notifications?.forEach((n) => n.close());
    })
    .catch(() => {
      /* ignore cleanup errors */
    });
}

/** 背景保活的靜音迴圈。回合進行中或響鈴中才需要。 */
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
    try {
      if (!shortEl || !longEl) return false;
      const primeEndAlarm = prime(longEl);
      let testSound: Promise<void>;
      if (isCapacitorNative()) {
        testSound = prime(shortEl);
      } else {
        shortEl.currentTime = 0;
        shortEl.volume = 1;
        testSound = shortEl.play();
      }
      const ctx = ensureContext();
      if (ctx?.state === 'suspended') void ctx.resume().catch(() => {});
      void preloadRawWav('timeup');
      void preloadRawWav('reminder');
      if (isCapacitorNative()) {
        void requestNativeNotificationPermission();
      } else if ('Notification' in window && Notification.permission === 'default') {
        void Notification.requestPermission().catch((err) =>
          console.warn('[AlarmAudio] 通知授權失敗:', err),
        );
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

export function useAlarmAlert(): ActiveAlarmAlert | null {
  return useSyncExternalStore(subscribe, getActiveAlarmAlert, () => null);
}

/**
 * 三個隱藏的音檔元素，整個 app 只渲染一次。
 * 掛載時保留站內相對路徑（`/alarm-urgent.wav`、`/beep.wav`）以利離線預快取與測試檢查；
 * 同時在背景預抓原始 WAV 位元組供拼接完整連續音檔，並訂閱 Android 原生響鈴結束狀態。
 */
export function AlarmAudioElements(): React.JSX.Element {
  React.useEffect(() => {
    if (!initialised) {
      initialised = true;
      if (readIntent()) void probe();
    }
    void preloadRawWav('timeup');
    void preloadRawWav('reminder');

    const removeNativeListener = addNativeAlarmStateListener(({ isRinging: nativeRinging }) => {
      if (!nativeRinging) {
        clearScheduledTimeouts();
        clearLongEndedListener();
        activeAlarmAlert = null;
        ringing = false;
        emit();
      }
    });

    const removePreviewListener = addNativePreviewEndedListener((previewId) => {
      const cb = previewEndCallbacks.get(previewId);
      if (cb) {
        previewEndCallbacks.delete(previewId);
        cb();
      }
    });

    return () => {
      removeNativeListener();
      removePreviewListener();
    };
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
