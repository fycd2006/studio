"use client";

import { Capacitor, registerPlugin } from "@capacitor/core";

interface SystemChromePluginInterface {
  setBars(options: {
    color: string;
    darkIcons: boolean;
    bottomColor?: string;
    bottomDarkIcons?: boolean;
  }): Promise<void>;
  setKeepAwake(options: { enabled: boolean }): Promise<void>;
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
