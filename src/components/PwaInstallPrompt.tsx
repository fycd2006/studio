"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, m, useReducedMotion } from "framer-motion";
import {
  ChevronDown,
  Download,
  ExternalLink,
  PlusSquare,
  Share,
  ShieldCheck,
  Smartphone,
  X,
} from "lucide-react";
import { detectBrowserEnv, type BrowserEnv } from "@/lib/browser-env";
import { isCapacitorNative } from "@/lib/capacitor-bridge";
import {
  ANDROID_APK_DOWNLOAD_URL,
  ANDROID_APK_RELEASES_URL,
  OPEN_ANDROID_INSTALL_PROMPT_EVENT,
} from "@/lib/apk-download";
import { useTranslation } from "@/lib/i18n-context";
import { triggerHaptic } from "@/lib/m3-motion";
import { Button } from "@/components/ui/button";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

const DISMISS_STORAGE_KEY = "pwa_install_dismissed_until";
const ANDROID_APK_DISMISS_KEY = "android_apk_install_dismissed_until_v1";
const VISIT_COUNT_KEY = "pwa_install_visit_count";
const SESSION_COUNTED_KEY = "pwa_install_session_counted";
const SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;
const ANDROID_AUTO_DELAY_MS = 1500;
const IOS_ENGAGEMENT_DELAY_MS = 3000;

export function PwaInstallPrompt({ suppressed = false }: { suppressed?: boolean }) {
  const { language } = useTranslation();
  const isEn = language === "en";
  const [env, setEnv] = useState<BrowserEnv | null>(null);
  const [isNativeApp, setIsNativeApp] = useState(false);
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isVisible, setIsVisible] = useState(false);
  const [forcedOpen, setForcedOpen] = useState(false);
  const [showSteps, setShowSteps] = useState(false);
  const [apkDownloadStarted, setApkDownloadStarted] = useState(false);
  const [installing, setInstalling] = useState(false);
  const prefersReducedMotion = useReducedMotion();

  useEffect(() => {
    const native = isCapacitorNative();
    setIsNativeApp(native);
    const detected = detectBrowserEnv();
    setEnv(detected);

    if (native || !detected.isMobileOrTablet || detected.isInAppBrowser) {
      return;
    }
    // iOS standalone PWA stays hidden; Android standalone PWA is still offered the native APK upgrade.
    if (!detected.isAndroid && detected.isStandalonePwa) {
      return;
    }

    const onOpenManual = () => {
      setForcedOpen(true);
      setShowSteps(true);
      setIsVisible(true);
    };
    window.addEventListener(OPEN_ANDROID_INSTALL_PROMPT_EVENT, onOpenManual);

    const onBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
    };

    const onAppInstalled = () => {
      setDeferredPrompt(null);
      setIsVisible(false);
      setForcedOpen(false);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    window.addEventListener("appinstalled", onAppInstalled);

    let snoozed = false;
    let visitCount = 0;
    try {
      const dismissKey = detected.isAndroid ? ANDROID_APK_DISMISS_KEY : DISMISS_STORAGE_KEY;
      const dismissedUntil = Number(window.localStorage.getItem(dismissKey) || "0");
      if (Date.now() < dismissedUntil) {
        snoozed = true;
      }
      visitCount = Number(window.localStorage.getItem(VISIT_COUNT_KEY) || "0");
      if (!Number.isFinite(visitCount) || visitCount < 0) visitCount = 0;
      if (!window.sessionStorage.getItem(SESSION_COUNTED_KEY)) {
        visitCount += 1;
        window.localStorage.setItem(VISIT_COUNT_KEY, String(visitCount));
        window.sessionStorage.setItem(SESSION_COUNTED_KEY, "1");
      }
    } catch {
      // Ignore storage failures in restricted contexts
    }

    let timer: number | undefined;
    let shown = false;

    const cleanupEngage = () => {
      window.removeEventListener("scroll", onEngage);
      window.removeEventListener("pointerdown", onEngage);
    };

    const onEngage = () => {
      cleanupEngage();
      if (shown || timer !== undefined) return;
      timer = window.setTimeout(() => {
        shown = true;
        setIsVisible(true);
      }, IOS_ENGAGEMENT_DELAY_MS);
    };

    // Android web & Android PWA visitors see the native CD CAMP APK prompt automatically
    // shortly after load (unless snoozed with the dedicated Android APK key).
    // iOS stays on polite 2nd-visit engagement prompt.
    if (!snoozed && detected.isAndroid) {
      timer = window.setTimeout(() => {
        shown = true;
        setIsVisible(true);
      }, ANDROID_AUTO_DELAY_MS);
    } else if (!snoozed && visitCount >= 2) {
      window.addEventListener("scroll", onEngage, { passive: true, once: true });
      window.addEventListener("pointerdown", onEngage, { passive: true, once: true });
    }

    return () => {
      cleanupEngage();
      if (timer !== undefined) window.clearTimeout(timer);
      window.removeEventListener(OPEN_ANDROID_INSTALL_PROMPT_EVENT, onOpenManual);
      window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt);
      window.removeEventListener("appinstalled", onAppInstalled);
    };
  }, []);

  const snoozeDismiss = () => {
    setIsVisible(false);
    setForcedOpen(false);
    try {
      const dismissKey = env?.isAndroid ? ANDROID_APK_DISMISS_KEY : DISMISS_STORAGE_KEY;
      window.localStorage.setItem(dismissKey, String(Date.now() + SNOOZE_MS));
    } catch {
      // Ignore storage failures
    }
  };

  const handleNativePwaInstall = async () => {
    if (!deferredPrompt) return;
    const promptEvent = deferredPrompt;
    setDeferredPrompt(null);
    setInstalling(true);
    try {
      await promptEvent.prompt();
      const { outcome } = await promptEvent.userChoice;
      if (outcome === "accepted") {
        setIsVisible(false);
        setForcedOpen(false);
      } else {
        snoozeDismiss();
      }
    } catch {
      snoozeDismiss();
    } finally {
      setInstalling(false);
    }
  };

  const handleApkDownloadClick = () => {
    triggerHaptic(10);
    setApkDownloadStarted(true);
    setShowSteps(true);
  };

  const shouldShow = Boolean(
    isVisible &&
      (!suppressed || forcedOpen) &&
      !isNativeApp &&
      env?.isMobileOrTablet &&
      !env.isInAppBrowser &&
      (env.isAndroid || !env.isStandalonePwa),
  );

  const isAndroidFlow = Boolean(env?.isAndroid);
  const isAndroidPwaUpgrade = Boolean(env?.isAndroid && env.isStandalonePwa);

  return (
    <AnimatePresence>
      {shouldShow && env && (
        <m.aside
          data-testid="pwa-install-prompt"
          initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 20, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 16, scale: 0.97 }}
          transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.22, ease: "easeOut" }}
          aria-label={isEn ? "Install NTUT CD Camp App" : "安裝北科崇德營隊 App"}
          className="fixed inset-x-3 bottom-[calc(5.25rem+env(safe-area-inset-bottom))] z-[65] md:inset-x-auto md:bottom-24 md:right-6 md:w-[396px]"
        >
          <div className="max-h-[calc(100dvh-6.25rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] overflow-y-auto overscroll-contain rounded-[28px] border border-foreground/[0.08] bg-[#FAF8F5]/[0.97] p-4 md:max-h-[calc(100dvh-7.5rem)] shadow-[0_16px_40px_rgba(0,0,0,0.16)] backdrop-blur-xl dark:border-white/[0.10] dark:bg-[#161B1E]/[0.97] dark:shadow-[0_16px_40px_rgba(0,0,0,0.55)]">
            <div className="flex items-start gap-3">
              <div className="size-11 shrink-0 overflow-hidden rounded-2xl border border-foreground/[0.08] bg-surface-container dark:border-white/10">
                <img
                  src="/NTUTCDlogo.png"
                  alt="NTUT CD Camp"
                  className="size-full object-cover"
                />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <h3 className="text-sm font-semibold text-foreground">
                        {isAndroidFlow
                          ? isEn
                            ? "Install CD CAMP Android App"
                            : "安裝 CD CAMP Android App"
                          : isEn
                            ? "Install as App"
                            : "安裝成 App，體驗更流暢"}
                      </h3>
                      {isAndroidFlow && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-tonal-ok-soft px-2 py-0.5 text-xs font-semibold text-tonal-on-ok-soft whitespace-nowrap">
                          <ShieldCheck className="size-3 shrink-0" aria-hidden="true" />
                          {isEn ? "Official Club Build" : "社團官方自建"}
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label={isEn ? "Dismiss install prompt" : "關閉安裝提示"}
                    onClick={snoozeDismiss}
                    className="-mr-2 -mt-2 inline-flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground hover:bg-surface-container hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary sm:-mr-1 sm:-mt-1 sm:min-h-8 sm:min-w-8"
                  >
                    <X className="size-4" aria-hidden="true" />
                  </button>
                </div>
                <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                  {isAndroidPwaUpgrade
                    ? isEn
                      ? "Upgrade to the native CD CAMP app: synced system bars, native Google Sign-In, and no stale cache."
                      : "升級為 CD CAMP 原生 App：頂底列同色、支援原生 Google 登入、告別快取殘留"
                    : isAndroidFlow
                      ? isEn
                        ? "Fullscreen experience, synced system bars, and native Google Sign-In."
                        : "全螢幕操作、頂底系統列同色，並支援原生 Google 登入"
                      : isEn
                        ? "Fullscreen workspace with faster startup—no need to search the link."
                        : "全螢幕操作、載入更快，不用每次重新找網址"}
                </p>
              </div>
            </div>

            {isAndroidFlow && (
              <div className="mt-3 rounded-2xl border border-emerald-600/20 bg-tonal-ok-soft/65 px-3 py-2 text-xs leading-relaxed text-tonal-on-ok-soft dark:border-emerald-400/20">
                <span className="font-semibold">
                  {isEn ? "Safe to install: " : "安心安裝說明："}
                </span>
                {isEn
                  ? "Built directly from our public GitHub repo. Because it is not on Google Play, Android shows a standard sideload notice."
                  : "本 App 由北科崇德營隊透過 GitHub 官方開源自動打包，因未上架 Google Play，下載與安裝時出現系統安全提醒屬正常現象。"}
              </div>
            )}

            {showSteps && (
              <div className="mt-2.5 space-y-2 rounded-2xl border border-foreground/[0.08] bg-surface-container/75 p-3 text-xs leading-relaxed text-foreground dark:border-white/10">
                {isAndroidFlow ? (
                  <>
                    <div className="flex items-start gap-2">
                      <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-tonal-primary-soft text-xs font-semibold tabular-nums text-tonal-on-primary-soft">
                        1
                      </span>
                      <span>
                        {isEn
                          ? 'If Chrome warns "File might be harmful", tap "Download anyway".'
                          : "若瀏覽器提示「檔案可能有害」，請安心點選「仍要下載」。"}
                      </span>
                    </div>
                    <div className="flex items-start gap-2">
                      <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-tonal-primary-soft text-xs font-semibold tabular-nums text-tonal-on-primary-soft">
                        2
                      </span>
                      <span>
                        {isEn
                          ? 'Open the downloaded .apk → allow "Install from this source", and tap "Install anyway" if Play Protect asks.'
                          : "點開下載完成的 .apk 檔 → 開啟「允許來自此來源」，若跳出 Play Protect 掃描點「仍要安裝」即完成。"}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-t border-foreground/[0.07] pt-2 dark:border-white/[0.08]">
                      <a
                        href={ANDROID_APK_RELEASES_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-11 min-w-11 items-center gap-1 rounded-lg text-xs font-medium text-tonal-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
                      >
                        <span>{isEn ? "Verify GitHub Release" : "檢視 GitHub 開源建置版本"}</span>
                        <ExternalLink className="size-3" aria-hidden="true" />
                      </a>
                      {deferredPrompt && (
                        <button
                          type="button"
                          disabled={installing}
                          onClick={() => void handleNativePwaInstall()}
                          className="min-h-11 min-w-11 cursor-pointer rounded-lg text-xs font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {installing
                            ? isEn
                              ? "Adding…"
                              : "新增中…"
                            : isEn
                              ? "Use web shortcut instead"
                              : "改用免下載網頁捷徑"}
                        </button>
                      )}
                    </div>
                  </>
                ) : env.isIOS ? (
                  <>
                    <div className="flex items-center gap-2">
                      <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-tonal-primary-soft text-xs font-semibold tabular-nums text-tonal-on-primary-soft">
                        1
                      </span>
                      <span className="flex flex-wrap items-center gap-1">
                        {isEn ? 'Tap the "Share" button in Safari' : "點選瀏覽器工具列的「分享」圖示"}
                        <Share className="inline size-3.5 text-tonal-primary" aria-hidden="true" />
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-tonal-primary-soft text-xs font-semibold tabular-nums text-tonal-on-primary-soft">
                        2
                      </span>
                      <span className="flex flex-wrap items-center gap-1">
                        {isEn ? 'Select "Add to Home Screen"' : "選擇「加入主畫面」"}
                        <PlusSquare className="inline size-3.5 text-tonal-primary" aria-hidden="true" />
                        {isEn ? ' → tap "Add"' : "→ 點擊「新增」"}
                      </span>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="flex items-center gap-2">
                      <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-tonal-primary-soft text-xs font-semibold tabular-nums text-tonal-on-primary-soft">
                        1
                      </span>
                      <span>
                        {isEn ? 'Open browser menu "⋮"' : "點選瀏覽器右上角「⋮」選單"}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-tonal-primary-soft text-xs font-semibold tabular-nums text-tonal-on-primary-soft">
                        2
                      </span>
                      <span>
                        {isEn
                          ? 'Choose "Install app" or "Add to Home screen"'
                          : "選擇「安裝應用程式」或「加到主畫面」"}
                      </span>
                    </div>
                  </>
                )}
              </div>
            )}

            <div className="mt-3 flex flex-wrap items-center justify-end gap-2">
              {isAndroidFlow ? (
                <>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="min-h-11 px-3 text-xs text-muted-foreground hover:text-foreground sm:h-9 sm:min-h-9"
                    onClick={() => (showSteps ? snoozeDismiss() : setShowSteps(true))}
                  >
                    {showSteps
                      ? isEn
                        ? "Later (7 days)"
                        : "7 天內不再提醒"
                      : isEn
                        ? "Install guide"
                        : "安裝步驟"}
                  </Button>
                  <a
                    href={ANDROID_APK_DOWNLOAD_URL}
                    download="NTUT-CD-Camp-android.apk"
                    onClick={handleApkDownloadClick}
                    data-testid="android-apk-download-cta"
                    className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full bg-tonal-primary px-4 text-xs font-semibold text-tonal-on-primary transition-transform duration-150 ease-camp-enter hover:bg-tonal-primary/90 motion-safe:active:scale-[0.97] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background sm:h-9 sm:min-h-9"
                  >
                    {apkDownloadStarted ? (
                      <>
                        <Smartphone className="size-3.5 shrink-0" aria-hidden="true" />
                        <span>{isEn ? "Download again (.apk)" : "再次下載 (.apk)"}</span>
                      </>
                    ) : (
                      <>
                        <Download className="size-3.5 shrink-0" aria-hidden="true" />
                        <span>{isEn ? "Download App (.apk)" : "下載安裝 App (.apk)"}</span>
                      </>
                    )}
                  </a>
                </>
              ) : (
                <>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="min-h-11 px-3 text-xs text-muted-foreground hover:text-foreground sm:h-9 sm:min-h-9"
                    onClick={snoozeDismiss}
                  >
                    {isEn ? "Snooze 7 days" : "7 天內不再提醒"}
                  </Button>
                  {deferredPrompt ? (
                    <Button
                      type="button"
                      size="sm"
                      disabled={installing}
                      onClick={() => void handleNativePwaInstall()}
                      className="min-h-11 gap-1.5 rounded-full bg-tonal-primary px-4 text-xs font-semibold text-tonal-on-primary hover:bg-tonal-primary/90 sm:h-9 sm:min-h-9"
                    >
                      <Download className="size-3.5" aria-hidden="true" />
                      {installing
                        ? isEn
                          ? "Installing…"
                          : "安裝中…"
                        : isEn
                          ? "Install App"
                          : "立即安裝 App"}
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => (showSteps ? snoozeDismiss() : setShowSteps(true))}
                      className="min-h-11 gap-1 rounded-full bg-tonal-primary px-4 text-xs font-semibold text-tonal-on-primary hover:bg-tonal-primary/90 sm:h-9 sm:min-h-9"
                    >
                      {showSteps ? (
                        isEn ? "Got it" : "我知道了"
                      ) : (
                        <>
                          {isEn ? "View steps" : "查看安裝步驟"}
                          <ChevronDown className="size-3.5" aria-hidden="true" />
                        </>
                      )}
                    </Button>
                  )}
                </>
              )}
            </div>
          </div>
        </m.aside>
      )}
    </AnimatePresence>
  );
}
