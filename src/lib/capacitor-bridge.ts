"use client";

import { Capacitor, registerPlugin } from "@capacitor/core";

export interface NativeNotificationPermissionStatus {
  granted: boolean;
  exactAlarmGranted: boolean;
  fullScreenGranted: boolean;
  batteryOptimizationIgnored: boolean;
}

export type NativeAlarmPlayResult =
  | { status: "played" }
  | { status: "already-fired"; isCurrentlyRinging: boolean; remainingMs: number }
  | { status: "unavailable" };

export interface NativeAlarmStateEvent {
  isRinging: boolean;
  remainingMs: number;
  pattern?: string;
}

interface PluginListenerHandleLike {
  remove(): Promise<void>;
}

interface SystemChromePluginInterface {
  setBars(options: {
    color: string;
    darkIcons: boolean;
    bottomColor?: string;
    bottomDarkIcons?: boolean;
  }): Promise<void>;
  setKeepAwake(options: { enabled: boolean }): Promise<void>;
  playAlarm(options: {
    pattern: "reminder" | "timeup";
    durationSeconds?: number;
    roundKey?: number;
    trackIndex?: number;
  }): Promise<{
    played?: boolean;
    alreadyFired?: boolean;
    isCurrentlyRinging?: boolean;
    remainingMs?: number;
  }>;
  stopAlarm(): Promise<void>;
  playPreviewWav(options: { audioBase64: string; previewId: number }): Promise<{ played?: boolean }>;
  stopPreviewWav(options?: { previewId?: number }): Promise<void>;
  getNotificationPermissionStatus(): Promise<Partial<NativeNotificationPermissionStatus>>;
  requestNotificationPermission(): Promise<Partial<NativeNotificationPermissionStatus>>;
  setCustomReminderSound(options: {
    audioBase64: string | null;
    versionKey?: string;
  }): Promise<{ saved?: boolean; cleared?: boolean }>;
  setCustomTimeupSounds(options: {
    tracks: string[];
    versionKey?: string;
  }): Promise<{ saved?: boolean; cleared?: boolean; count?: number }>;
  requestMicrophonePermission(): Promise<{ granted?: boolean }>;
  startNativeRecording(): Promise<{ started?: boolean; denied?: boolean; sampleRate?: number }>;
  stopNativeRecording(): Promise<{ audioBase64?: string; sampleRate?: number; durationMs?: number }>;
  showNotification(options: {
    title: string;
    body: string;
    silent?: boolean;
    urgent?: boolean;
    tag?: string;
    roundKey?: number;
    pattern?: "reminder" | "timeup";
  }): Promise<{ shown?: boolean }>;
  showRunningTimerNotification(options: {
    roundKey: number;
    endTimeMs: number;
    title: string;
    body: string;
  }): Promise<{ shown?: boolean }>;
  cancelRunningTimerNotification(): Promise<void>;
  setAlarmSoundPreference(options: { enabled: boolean }): Promise<void>;
  getFcmToken(): Promise<{ token?: string | null }>;
  subscribeTimerTopic(options: { topic: string }): Promise<{ subscribed?: boolean }>;
  unsubscribeTimerTopic(options: { topic: string }): Promise<{ unsubscribed?: boolean }>;
  testFullScreenAlarm(options: {
    durationSeconds?: number;
    trackIndex?: number;
    title?: string;
    body?: string;
  }): Promise<{ started?: boolean }>;
  scheduleTimerAlarms(options: {
    roundKey: number;
    reminderAtMs?: number;
    timeupAtMs?: number;
    alarmDurationSeconds: number;
    trackIndex?: number;
    playSound: boolean;
    reminderTitle: string;
    reminderBody: string;
    timeupTitle: string;
    timeupBody: string;
  }): Promise<{ scheduled?: boolean; exact?: boolean }>;
  cancelTimerAlarms(): Promise<void>;
  openAlarmSettings(options?: {
    target?: "notifications" | "exact" | "fullscreen" | "battery" | "app-details";
  }): Promise<void>;
  addListener(
    eventName: "alarmStateChanged",
    listenerFunc: (event: NativeAlarmStateEvent) => void,
  ): Promise<PluginListenerHandleLike>;
  addListener(
    eventName: "fcmTokenRefreshed",
    listenerFunc: (event: { token?: string }) => void,
  ): Promise<PluginListenerHandleLike>;
  addListener(
    eventName: "recordingLevel",
    listenerFunc: (event: { level?: number; elapsedMs?: number }) => void,
  ): Promise<PluginListenerHandleLike>;
  addListener(
    eventName: "recordingStopped",
    listenerFunc: () => void,
  ): Promise<PluginListenerHandleLike>;
  addListener(
    eventName: "previewEnded",
    listenerFunc: (event: { previewId?: number }) => void,
  ): Promise<PluginListenerHandleLike>;
}

const SystemChrome = registerPlugin<SystemChromePluginInterface>("SystemChrome");

/** True only when running inside the native Android/iOS Capacitor shell. */
export function isCapacitorNative(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

/** 手機上安裝的 Android App 版本；不在 Android App 裡就回傳 null。 */
export async function getInstalledAndroidVersion(): Promise<string | null> {
  if (!isCapacitorNative() || Capacitor.getPlatform() !== "android") return null;
  const { App } = await import("@capacitor/app");
  return (await App.getInfo()).version;
}

/**
 * Syncs native Android status bar & system navigation bar color + icon contrast
 * in real time with `src/lib/theme-color.ts`. Supports distinct top/bottom
 * colors (e.g. dimmed top scrim with a light BottomSheet at the bottom).
 */
export function syncNativeSystemBars(
  color: string,
  scheme: "light" | "dark",
  bottomColor: string = color,
  bottomScheme: "light" | "dark" = scheme,
): void {
  if (!isCapacitorNative()) return;
  void SystemChrome.setBars({
    color,
    darkIcons: scheme === "light",
    bottomColor,
    bottomDarkIcons: bottomScheme === "light",
  }).catch(() => {
    // Ignore if plugin unavailable during initial bridge bootstrap
  });
}

/** Keeps the Android screen awake natively (FLAG_KEEP_SCREEN_ON) on Timer view. */
export function setNativeKeepAwake(enabled: boolean): boolean {
  if (!isCapacitorNative()) return false;
  void SystemChrome.setKeepAwake({ enabled }).catch(() => {});
  return true;
}

/**
 * Plays the unified camp alarm sound on Android's system alarm stream (USAGE_ALARM),
 * bypassing media volume mute. Returns `'already-fired'` if the background
 * BroadcastReceiver already played this round's pattern, or `'unavailable'` on web
 * or older APK shells without the method so callers can fall back to web audio.
 */
export async function playNativeAlarm(
  pattern: "reminder" | "timeup",
  durationSeconds?: number,
  roundKey?: number,
  trackIndex?: number,
): Promise<NativeAlarmPlayResult> {
  if (!isCapacitorNative()) return { status: "unavailable" };
  try {
    const res = await SystemChrome.playAlarm({ pattern, durationSeconds, roundKey, trackIndex });
    if (res?.alreadyFired) {
      return {
        status: "already-fired",
        isCurrentlyRinging: Boolean(res.isCurrentlyRinging),
        remainingMs: Math.max(0, Number(res.remainingMs ?? 0)),
      };
    }
    return res?.played !== false ? { status: "played" } : { status: "unavailable" };
  } catch {
    return { status: "unavailable" };
  }
}

/** Stops any active native Android alarm playback and clears alarm notifications. */
export function stopNativeAlarm(): void {
  if (!isCapacitorNative()) return;
  void SystemChrome.stopAlarm().catch(() => {});
}

/** Plays a raw WAV preview on Android's USAGE_ALARM stream (returns false on web or older APKs). */
export async function playNativePreviewWav(
  audioBase64: string,
  previewId: number,
): Promise<boolean> {
  if (!isCapacitorNative()) return false;
  try {
    const res = await SystemChrome.playPreviewWav({ audioBase64, previewId });
    return Boolean(res?.played);
  } catch {
    return false;
  }
}

/** Stops the active native preview if it matches previewId (or any preview when omitted). */
export function stopNativePreviewWav(previewId?: number): void {
  if (!isCapacitorNative()) return;
  void SystemChrome.stopPreviewWav(previewId === undefined ? undefined : { previewId }).catch(() => {});
}

/** Subscribes to native preview playback completion events. */
export function addNativePreviewEndedListener(
  listener: (previewId: number) => void,
): () => void {
  if (!isCapacitorNative()) return () => {};
  let disposed = false;
  let removeFn: (() => Promise<void>) | null = null;
  try {
    void SystemChrome.addListener("previewEnded", (event) => {
      if (!disposed) {
        listener(Number(event?.previewId ?? 0));
      }
    })
      .then((handle) => {
        if (disposed) {
          void handle.remove();
        } else {
          removeFn = () => handle.remove();
        }
      })
      .catch(() => {});
  } catch {
    return () => {};
  }
  return () => {
    disposed = true;
    if (removeFn) void removeFn();
  };
}

function normalizePermissionStatus(
  raw: Partial<NativeNotificationPermissionStatus> | undefined,
): NativeNotificationPermissionStatus | null {
  if (!raw || typeof raw.granted !== "boolean") return null;
  return {
    granted: raw.granted,
    exactAlarmGranted: Boolean(raw.exactAlarmGranted),
    fullScreenGranted: Boolean(raw.fullScreenGranted),
    batteryOptimizationIgnored: Boolean(raw.batteryOptimizationIgnored),
  };
}

/** Queries Android native notification, exact alarm, and full-screen intent permissions. */
export async function getNativeNotificationPermissionStatus(): Promise<NativeNotificationPermissionStatus | null> {
  if (!isCapacitorNative()) return null;
  try {
    return normalizePermissionStatus(await SystemChrome.getNotificationPermissionStatus());
  } catch {
    return null;
  }
}

/** Requests Android 13+ POST_NOTIFICATIONS runtime permission (safe no-op on web/older APK). */
export async function requestNativeNotificationPermission(): Promise<NativeNotificationPermissionStatus | null> {
  if (!isCapacitorNative()) return null;
  try {
    return normalizePermissionStatus(await SystemChrome.requestNotificationPermission());
  } catch {
    return null;
  }
}

/** Posts a native Android notification (replaces Web Notification API inside WebView). */
export async function showNativeNotification(options: {
  title: string;
  body: string;
  silent?: boolean;
  urgent?: boolean;
  tag?: string;
  roundKey?: number;
  pattern?: "reminder" | "timeup";
}): Promise<boolean> {
  if (!isCapacitorNative()) return false;
  try {
    const res = await SystemChrome.showNotification(options);
    return Boolean(res?.shown);
  } catch {
    return false;
  }
}

/** Schedules exact AlarmManager.setAlarmClock wake-ups for lock-screen / Doze mode. */
export async function scheduleNativeTimerAlarms(options: {
  roundKey: number;
  reminderAtMs: number | null;
  timeupAtMs: number | null;
  alarmDurationSeconds: number;
  trackIndex?: number;
  playSound: boolean;
  reminderTitle: string;
  reminderBody: string;
  timeupTitle: string;
  timeupBody: string;
}): Promise<{ scheduled: boolean; exact: boolean } | null> {
  if (!isCapacitorNative()) return null;
  try {
    const res = await SystemChrome.scheduleTimerAlarms({
      roundKey: options.roundKey,
      reminderAtMs: options.reminderAtMs ?? 0,
      timeupAtMs: options.timeupAtMs ?? 0,
      alarmDurationSeconds: options.alarmDurationSeconds,
      trackIndex: options.trackIndex ?? 0,
      playSound: options.playSound,
      reminderTitle: options.reminderTitle,
      reminderBody: options.reminderBody,
      timeupTitle: options.timeupTitle,
      timeupBody: options.timeupBody,
    });
    return { scheduled: Boolean(res?.scheduled), exact: Boolean(res?.exact) };
  } catch {
    return null;
  }
}

/** Cancels any pending native Android AlarmManager wake-ups. */
export function cancelNativeTimerAlarms(): void {
  if (!isCapacitorNative()) return;
  void SystemChrome.cancelTimerAlarms().catch(() => {});
}

/** Shows/updates the ongoing Android Chronometer countdown notification when timer starts. */
export async function showNativeRunningTimerNotification(options: {
  roundKey: number;
  endTimeMs: number;
  title: string;
  body: string;
}): Promise<boolean> {
  if (!isCapacitorNative()) return false;
  try {
    const res = await SystemChrome.showRunningTimerNotification(options);
    return Boolean(res?.shown);
  } catch {
    return false;
  }
}

/** Removes the ongoing Android countdown notification on pause/reset/finish. */
export function cancelNativeRunningTimerNotification(): void {
  if (!isCapacitorNative()) return;
  void SystemChrome.cancelRunningTimerNotification().catch(() => {});
}

/** Persists whether alarms should play sound when triggered in background by FCM. */
export function setNativeAlarmSoundPreference(enabled: boolean): void {
  if (!isCapacitorNative()) return;
  void SystemChrome.setAlarmSoundPreference({ enabled }).catch(() => {});
}

/** Retrieves the Android device FCM token (returns null on web or older APK shells). */
export async function getNativeFcmToken(): Promise<string | null> {
  if (!isCapacitorNative()) return null;
  try {
    const res = await SystemChrome.getFcmToken();
    const token = typeof res?.token === "string" ? res.token.trim() : "";
    return token || null;
  } catch {
    return null;
  }
}

/** Subscribes to an FCM topic directly via Android FirebaseMessaging SDK (persistent & auto-retried). */
export async function subscribeNativeTimerTopic(topic: string): Promise<boolean> {
  if (!isCapacitorNative()) return false;
  try {
    const res = await SystemChrome.subscribeTimerTopic({ topic });
    return Boolean(res?.subscribed);
  } catch {
    return false;
  }
}

/** Unsubscribes from an FCM topic via Android FirebaseMessaging SDK on logout. */
export async function unsubscribeNativeTimerTopic(topic: string): Promise<boolean> {
  if (!isCapacitorNative()) return false;
  try {
    const res = await SystemChrome.unsubscribeTimerTopic({ topic });
    return Boolean(res?.unsubscribed);
  } catch {
    return false;
  }
}

/** Subscribes to Android FCM token refreshes so the app can re-subscribe to the timer topic. */
export function addNativeFcmTokenListener(listener: (token: string) => void): () => void {
  if (!isCapacitorNative()) return () => {};
  let disposed = false;
  let removeFn: (() => Promise<void>) | null = null;
  try {
    void SystemChrome.addListener("fcmTokenRefreshed", (event) => {
      const token = typeof event?.token === "string" ? event.token.trim() : "";
      if (!disposed && token) listener(token);
    })
      .then((handle) => {
        if (disposed) {
          void handle.remove();
        } else {
          removeFn = () => handle.remove();
        }
      })
      .catch(() => {});
  } catch {
    return () => {};
  }
  return () => {
    disposed = true;
    if (removeFn) void removeFn();
  };
}

/** Triggers a real native Android full-screen alarm + USAGE_ALARM sound test. */
export async function testNativeFullScreenAlarm(options?: {
  durationSeconds?: number;
  title?: string;
  body?: string;
}): Promise<boolean> {
  if (!isCapacitorNative()) return false;
  try {
    const res = await SystemChrome.testFullScreenAlarm({
      durationSeconds: options?.durationSeconds ?? 5,
      title: options?.title,
      body: options?.body,
    });
    return Boolean(res?.started);
  } catch {
    return false;
  }
}

/** Subscribes to native alarm state changes (e.g. dismissed from notification or lock screen). */
export function addNativeAlarmStateListener(
  listener: (event: NativeAlarmStateEvent) => void,
): () => void {
  if (!isCapacitorNative()) return () => {};
  let disposed = false;
  let removeFn: (() => Promise<void>) | null = null;
  try {
    void SystemChrome.addListener("alarmStateChanged", (event) => {
      if (!disposed) {
        listener({
          isRinging: Boolean(event?.isRinging),
          remainingMs: Math.max(0, Number(event?.remainingMs ?? 0)),
          pattern: typeof event?.pattern === "string" ? event.pattern : undefined,
        });
      }
    })
      .then((handle) => {
        if (disposed) {
          void handle.remove();
        } else {
          removeFn = () => handle.remove();
        }
      })
      .catch(() => {});
  } catch {
    return () => {};
  }
  return () => {
    disposed = true;
    if (removeFn) void removeFn();
  };
}

/** Opens Android app notification, exact-alarm, full-screen intent, battery, or app details settings. */
export function openNativeAlarmSettings(
  target: "notifications" | "exact" | "fullscreen" | "battery" | "app-details" = "notifications",
): void {
  if (!isCapacitorNative()) return;
  void SystemChrome.openAlarmSettings({ target }).catch(() => {});
}

/** Saves or clears the synced custom 3-minute reminder WAV on native Android storage. */
export async function setNativeCustomReminderSound(options: {
  audioBase64: string | null;
  versionKey?: string;
}): Promise<boolean> {
  if (!isCapacitorNative()) return false;
  try {
    const res = await SystemChrome.setCustomReminderSound(options);
    return Boolean(res?.saved || res?.cleared);
  } catch {
    return false;
  }
}

/** Saves or clears the synced custom time-up rotation WAV playlist on native Android storage. */
export async function setNativeCustomTimeupSounds(options: {
  tracks: string[];
  versionKey?: string;
}): Promise<boolean> {
  if (!isCapacitorNative()) return false;
  try {
    const res = await SystemChrome.setCustomTimeupSounds(options);
    return Boolean(res?.saved || res?.cleared);
  } catch {
    return false;
  }
}

/** Requests Android RECORD_AUDIO runtime permission before starting capture. */
export async function requestNativeMicrophonePermission(): Promise<boolean> {
  if (!isCapacitorNative()) return true;
  try {
    const res = await SystemChrome.requestMicrophonePermission();
    return Boolean(res?.granted);
  } catch {
    // Older APK shell without method: fall through to browser getUserMedia prompt
    return true;
  }
}

/** Starts native Android 16kHz mono PCM recording (bypasses OEM WebView MediaRecorder bugs). */
export async function startNativeRecording(): Promise<{
  started: boolean;
  denied?: boolean;
  unavailable?: boolean;
  sampleRate?: number;
}> {
  if (!isCapacitorNative()) return { started: false, unavailable: true };
  try {
    const res = await SystemChrome.startNativeRecording();
    if (res?.denied) return { started: false, denied: true };
    if (res?.started) return { started: true, sampleRate: res.sampleRate ?? 16000 };
    return { started: false };
  } catch {
    // Older APK shell (< 2.15.1) without startNativeRecording
    return { started: false, unavailable: true };
  }
}

/** Stops native Android PCM recording and returns the encoded 16kHz mono WAV in base64. */
export async function stopNativeRecording(): Promise<{
  audioBase64: string;
  sampleRate: number;
  durationMs: number;
} | null> {
  if (!isCapacitorNative()) return null;
  try {
    const res = await SystemChrome.stopNativeRecording();
    if (!res || typeof res.audioBase64 !== "string" || !res.audioBase64) return null;
    return {
      audioBase64: res.audioBase64,
      sampleRate: Number(res.sampleRate ?? 16000),
      durationMs: Number(res.durationMs ?? 0),
    };
  } catch {
    return null;
  }
}

/** Subscribes to native Android microphone level & elapsed timer events. */
export function addNativeRecordingListener(
  onLevel: (event: { level: number; elapsedMs: number }) => void,
  onAutoStop: () => void,
): () => void {
  if (!isCapacitorNative()) return () => {};
  let disposed = false;
  let removeLevel: (() => Promise<void>) | null = null;
  let removeStop: (() => Promise<void>) | null = null;
  try {
    void SystemChrome.addListener("recordingLevel", (ev) => {
      onLevel({
        level: Math.max(0, Math.min(1, Number(ev?.level ?? 0))),
        elapsedMs: Math.max(0, Number(ev?.elapsedMs ?? 0)),
      });
    })
      .then((h) => {
        if (disposed) void h.remove();
        else removeLevel = () => h.remove();
      })
      .catch(() => {});

    void SystemChrome.addListener("recordingStopped", () => {
      onAutoStop();
    })
      .then((h) => {
        if (disposed) void h.remove();
        else removeStop = () => h.remove();
      })
      .catch(() => {});
  } catch {
    return () => {};
  }
  return () => {
    disposed = true;
    if (removeLevel) void removeLevel();
    if (removeStop) void removeStop();
  };
}

/** Fires native Android tactile impact via @capacitor/haptics when inside the app shell. */
export function triggerNativeHaptic(durationMs = 8): boolean {
  if (!isCapacitorNative()) return false;
  void import("@capacitor/haptics")
    .then(({ Haptics, ImpactStyle }) => {
      const style =
        durationMs >= 16
          ? ImpactStyle.Medium
          : durationMs <= 6
            ? ImpactStyle.Light
            : ImpactStyle.Light;
      return Haptics.impact({ style });
    })
    .catch(() => {});
  return true;
}

/**
 * Runs native Android Google Sign-In via @capacitor-firebase/authentication
 * (avoids Google WebView 403 disallowed_useragent) and returns the Google ID token
 * to feed into Firebase Web SDK `GoogleAuthProvider.credential(idToken)`.
 */
export async function getNativeGoogleIdToken(): Promise<string> {
  const { FirebaseAuthentication } = await import("@capacitor-firebase/authentication");
  const result = await FirebaseAuthentication.signInWithGoogle();
  const idToken = result.credential?.idToken;
  if (!idToken) {
    throw new Error("未取得 Google 登入憑證，請稍後再試或改用 Email 密碼登入。");
  }
  return idToken;
}

/**
 * Binds Android hardware/gesture Back button inside Capacitor so back navigates
 * within Next.js history instead of abruptly killing the app.
 */
export function registerNativeBackHandler(): () => void {
  if (!isCapacitorNative()) return () => {};
  let disposed = false;
  let removeFn: (() => Promise<void>) | null = null;

  void import("@capacitor/app")
    .then(({ App }) =>
      App.addListener("backButton", ({ canGoBack }) => {
        if (canGoBack && window.history.length > 1) {
          window.history.back();
        } else {
          void App.minimizeApp();
        }
      }),
    )
    .then((handle) => {
      if (disposed) {
        void handle.remove();
      } else {
        removeFn = () => handle.remove();
      }
    })
    .catch(() => {});

  return () => {
    disposed = true;
    if (removeFn) void removeFn();
  };
}
