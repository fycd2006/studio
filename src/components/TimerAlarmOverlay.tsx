"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter } from "next/navigation";
import { AlarmClock, BellOff, ArrowRight } from "lucide-react";
import { stopAlarm, useAlarmAlert, useAlarmAudio } from "@/lib/alarm-audio";
import { useTranslation } from "@/lib/i18n-context";
import { triggerHaptic } from "@/lib/m3-motion";
import { pushThemeChromeOverride, popThemeChromeOverride } from "@/lib/theme-color";

const ALARM_OVERLAY_CHROME_ID = "timer-fullscreen-alarm";

/**
 * 全站全螢幕鬧鐘覆蓋層。
 * 依循 Modern Web Guidance `<dialog>` 規範：使用原生 `showModal()` 取得 top layer、
 * focus containment 與 Esc 關閉支援，不修改 `body.style.overflow`。
 */
export function TimerAlarmOverlay() {
  const alert = useAlarmAlert();
  const { isRinging } = useAlarmAudio();
  const { t, language } = useTranslation();
  const pathname = usePathname();
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);

  const isOpen = alert !== null;
  const isOnTimerPage = pathname === "/admin";

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen) {
      pushThemeChromeOverride(ALARM_OVERLAY_CHROME_ID, "#120909", "dark");
      if (!dialog.open && typeof dialog.showModal === "function") {
        try {
          dialog.showModal();
        } catch {
          /* ignore if already open or detached */
        }
      }
      return () => {
        popThemeChromeOverride(ALARM_OVERLAY_CHROME_ID);
      };
    }

    popThemeChromeOverride(ALARM_OVERLAY_CHROME_ID);
    if (dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  const handleStop = () => {
    triggerHaptic(16);
    stopAlarm();
  };

  const handleStopAndOpenTimer = () => {
    triggerHaptic(12);
    stopAlarm();
    router.push("/admin?tab=timer");
  };

  return (
    <dialog
      ref={dialogRef}
      data-testid="timer-fullscreen-alarm"
      aria-labelledby="timer-fullscreen-alarm-title"
      onCancel={(e) => {
        e.preventDefault();
        handleStop();
      }}
      onClose={() => {
        if (alert) stopAlarm();
      }}
      className="alarm-modal fixed inset-0 m-0 h-[100dvh] w-full max-h-none max-w-none overflow-x-hidden overflow-y-auto overscroll-contain border-0 bg-[#120909] p-0 text-[#FFF5F3] backdrop:bg-[#120909]/95"
    >
      {alert && (
        <div
          className="relative flex min-h-full w-full select-none flex-col items-center justify-between gap-6 px-6 py-8"
          style={{
            backgroundImage:
              "radial-gradient(ellipse 80% 55% at 50% 42%, rgba(220, 38, 38, 0.24), transparent 72%)",
            paddingTop: "max(2rem, env(safe-area-inset-top))",
            paddingBottom: "max(2rem, env(safe-area-inset-bottom))",
          }}
        >
          {/* Top badge */}
          <div className="inline-flex items-center gap-2 rounded-full bg-[#3B1414] px-4 py-2 text-[13px] font-semibold text-[#FFB4AB] ring-1 ring-[#FFB4AB]/20">
            <AlarmClock className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              {alert.isPreview
                ? t("TIMER_FULLSCREEN_PREVIEW_BADGE")
                : t("TIMER_FULLSCREEN_BADGE")}
            </span>
          </div>

          {/* Center readout */}
          <div className="flex flex-col items-center text-center max-w-md w-full my-auto">
            <div className="tabular-nums font-bold leading-none tracking-[-0.04em] text-[#FFB4AB] timer-finished-alert text-[clamp(3.5rem,min(20vw,22dvh),7.5rem)]">
              00:00
            </div>
            <h1
              id="timer-fullscreen-alarm-title"
              className="mt-4 text-[clamp(1.75rem,6vw,2.5rem)] font-bold tracking-[-0.02em] text-[#FFF5F3]"
            >
              {alert.title}
            </h1>
            {alert.body && (
              <p className="mt-2.5 text-base leading-relaxed text-[#E3C2BE]">
                {alert.body}
              </p>
            )}
            <p className="mt-5 inline-flex items-center gap-2 rounded-full bg-white/[0.06] px-3.5 py-1.5 text-xs font-medium text-[#E3C2BE]">
              <span>
                {isRinging
                  ? language === "en"
                    ? "Alarm ringing…"
                    : "響鈴提醒中…"
                  : language === "en"
                    ? "Tap below to dismiss"
                    : "點選下方按鈕關閉"}
              </span>
            </p>
          </div>

          {/* Actions */}
          <div className="flex w-full max-w-sm shrink-0 flex-col gap-3">
            <button
              type="button"
              autoFocus
              data-testid="timer-fullscreen-stop"
              onClick={handleStop}
              className="flex min-h-14 w-full cursor-pointer items-center justify-center gap-2.5 rounded-full bg-[#FFB4AB] px-6 text-base font-bold text-[#560C0C] shadow-[0_10px_30px_-8px_rgba(255,180,171,0.45)] transition-[transform,opacity] duration-150 hover:opacity-95 motion-safe:active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#120909] motion-reduce:transition-none"
            >
              <BellOff className="h-5 w-5 shrink-0" aria-hidden="true" />
              <span>{t("TIMER_STOP_ALARM")}</span>
            </button>

            {!isOnTimerPage && !alert.isPreview && (
              <button
                type="button"
                data-testid="timer-fullscreen-open-timer"
                onClick={handleStopAndOpenTimer}
                className="flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-full bg-[#2A1818] px-5 text-sm font-semibold text-[#FFF5F3] transition-transform duration-150 ease-camp-enter hover:bg-[#3A2222] motion-safe:active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FFB4AB] motion-reduce:transition-none"
              >
                <span>{t("TIMER_STOP_AND_OPEN")}</span>
                <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      )}
    </dialog>
  );
}
