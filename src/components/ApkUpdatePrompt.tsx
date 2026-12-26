"use client";

import { useState } from "react";
import { AnimatePresence, m, useReducedMotion } from "framer-motion";
import { Download, Smartphone, X } from "lucide-react";
import { useApkUpdate } from "@/hooks/use-apk-update";
import { ANDROID_APK_DOWNLOAD_URL } from "@/lib/apk-download";
import { isApkUpdateSnoozed, snoozeApkUpdate } from "@/lib/apk-update";
import { useTranslation } from "@/lib/i18n-context";
import { triggerHaptic } from "@/lib/m3-motion";

/** 只在 Android App 裡、而且真的需要重裝時出現。 */
export function ApkUpdatePrompt({ suppressed = false }: { suppressed?: boolean }) {
  const { language } = useTranslation();
  const isEn = language === "en";
  const version = useApkUpdate();
  const [dismissed, setDismissed] = useState(false);
  const [started, setStarted] = useState(false);
  const prefersReducedMotion = useReducedMotion();

  const visible = version !== null && !suppressed && !dismissed && !isApkUpdateSnoozed(version);

  return (
    <AnimatePresence>
      {visible && (
        <m.aside
          data-testid="apk-update-prompt"
          aria-label={isEn ? "App update" : "App 更新"}
          initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 16 }}
          transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.22, ease: "easeOut" }}
          className="fixed inset-x-3 bottom-[calc(6.25rem+env(safe-area-inset-bottom))] z-[65] md:inset-x-auto md:bottom-24 md:right-6 md:w-[380px]"
        >
          <div className="rounded-[28px] bg-white p-4 shadow-[0_16px_40px_rgba(0,0,0,0.16)] dark:bg-surface-container dark:shadow-[0_16px_40px_rgba(0,0,0,0.55)]">
            <div className="flex items-start gap-3">
              <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl bg-tonal-primary-soft text-tonal-on-primary-soft">
                <Smartphone className="size-5" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1" aria-live="polite">
                <div className="text-sm font-semibold text-foreground">
                  {started
                    ? isEn ? "Open the download to install" : "下載完，點開檔案安裝"
                    : isEn ? "App update available" : "App 有新版"}
                </div>
                <div className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                  {started
                    ? isEn
                      ? "Tap the finished download in your notifications, then Install. If Android asks, allow installs from this source."
                      : "從通知點開下載好的檔案，按「安裝」。手機若詢問，選擇允許這個來源。"
                    : isEn
                      ? `Reinstall once to get v${version}. Your data stays.`
                      : `重裝一次就更新到 v${version}，資料會留著。`}
                </div>
              </div>
              <button
                type="button"
                aria-label={isEn ? "Later" : "稍後再說"}
                onClick={() => {
                  setDismissed(true);
                  snoozeApkUpdate(version);
                }}
                className="-mr-2 -mt-2 inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-surface-container-high hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>
            {/* 不加 download 屬性：要讓 App 把網址交給手機瀏覽器下載，App 自己的視窗不會存檔 */}
            <a
              href={ANDROID_APK_DOWNLOAD_URL}
              data-testid="apk-update-download"
              onClick={() => {
                triggerHaptic(10);
                setStarted(true);
              }}
              className="mt-3 flex min-h-11 items-center justify-center gap-1.5 rounded-full bg-tonal-primary px-4 text-sm font-semibold text-tonal-on-primary transition-[background-color,transform] duration-150 hover:bg-tonal-primary/90 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background motion-reduce:transition-none"
            >
              <Download className="size-4 shrink-0" aria-hidden="true" />
              {started ? (isEn ? "Download again" : "重新下載") : isEn ? "Update" : "更新"}
            </a>
          </div>
        </m.aside>
      )}
    </AnimatePresence>
  );
}
