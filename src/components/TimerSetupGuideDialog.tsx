"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, m, useReducedMotion } from "framer-motion";
import {
  AlarmClock,
  BellRing,
  CheckCircle2,
  AlertCircle,
  ChevronDown,
  Info,
  Send,
  Settings,
  X,
} from "lucide-react";
import { ResponsiveSheetDialog, TonalPillButton } from "@/components/ui/studio-primitives";
import { useAlarmAudio, openAlarmAlert, ringAlarm } from "@/lib/alarm-audio";
import {
  getNativeFcmToken,
  isCapacitorNative,
  openNativeAlarmSettings,
  testNativeFullScreenAlarm,
} from "@/lib/capacitor-bridge";
import { useUser } from "@/firebase";
import { useNativePushStatus } from "@/lib/timer-push-status";
import { triggerHaptic } from "@/lib/m3-motion";
import { useTranslation } from "@/lib/i18n-context";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import type { TimerAlertReadiness } from "@/hooks/use-timer-alert-readiness";

const SETUP_GUIDE_SEEN_KEY = "camp-timer-setup-guide-seen-v1";

interface TimerSetupGuideDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  readinessState: TimerAlertReadiness;
}

const BRAND_ANTI_KILL_TIPS = [
  {
    brand: "Samsung（三星 OneUI）",
    steps: "應用程式資訊 → 電池 → 選「不受限制」；設定 → 電池與裝置維護 → 背景使用限制 → 永遠不要休眠的應用程式加入 CD CAMP。",
  },
  {
    brand: "Xiaomi / Redmi / POCO（小米 HyperOS / MIUI）",
    steps: "應用程式資訊 → 開啟「自啟動」；省電策略 → 選「無限制」；最近使用畫面下拉鎖定 CD CAMP 卡片。",
  },
  {
    brand: "OPPO / Realme / OnePlus（ColorOS）",
    steps: "應用程式資訊 → 耗電管理 → 開啟「允許背景執行」與「允許自動啟動」；最近使用畫面點選右上「⋮」鎖定卡片。",
  },
  {
    brand: "vivo / iQOO（Funtouch / OriginOS）",
    steps: "應用程式資訊 → 電池 → 選「不受限制」；權限 → 開啟「背景彈出介面」與「自啟動」。",
  },
  {
    brand: "ASUS（華碩 ZenUI）",
    steps: "設定 → 電力達人 → 自啟動管理 → 允許 CD CAMP；電池用量設為「不受限制」。",
  },
  {
    brand: "Google Pixel / 原生 Android",
    steps: "應用程式資訊 → 應用程式電池用量 → 允許背景使用 → 選「不受限制」。",
  },
] as const;

export function TimerSetupGuideDialog({
  open,
  onOpenChange,
  readinessState,
}: TimerSetupGuideDialogProps) {
  const { language, t } = useTranslation();
  const isEn = language === "en";
  const { toast } = useToast();
  const { user } = useUser();
  const { readiness, enable } = useAlarmAudio();
  const nativePush = useNativePushStatus();
  const [isTestingPush, setIsTestingPush] = useState(false);
  const [showBrandTips, setShowBrandTips] = useState(false);
  const isAndroidNative = readinessState.platform === "android-native";

  const handleTestBackgroundPush = async () => {
    if (!user || isTestingPush) return;
    triggerHaptic(10);
    setIsTestingPush(true);
    try {
      const fcmToken = nativePush.token || (await getNativeFcmToken());
      if (!fcmToken) {
        toast({
          title: "尚未取得裝置推播憑證",
          description: "請先點「重新連線」確認 FCM 已連線後再試。",
          variant: "destructive",
        });
        return;
      }
      const idToken = await user.getIdToken();
      toast({
        title: "已預約 5 秒後背景測試推播",
        description: "現在請把 App 滑掉並鎖定螢幕，確認 5 秒後是否有通知與提示音。",
      });
      const res = await fetch("/api/timer/test-push", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ token: fcmToken, delaySeconds: 5 }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => null)) as { error?: string } | null;
        toast({
          title: "背景推播測試失敗",
          description: err?.error || "無法送出測試推播，請稍後再試。",
          variant: "destructive",
        });
      }
    } catch {
      toast({
        title: "背景推播測試失敗",
        description: "網路連線異常，請確認網路後重試。",
        variant: "destructive",
      });
    } finally {
      setIsTestingPush(false);
    }
  };

  const handleTestFullScreenAlarm = async () => {
    triggerHaptic(12);
    if (isCapacitorNative()) {
      onOpenChange(false);
      const started = await testNativeFullScreenAlarm({
        durationSeconds: 5,
        title: isEn ? "Full-Screen Alarm Test" : "全螢幕鬧鐘測試",
        body: isEn
          ? "Verify full 5s playback, then tap Stop Alarm."
          : "確認 5 秒鈴聲完整響完，再點選「關閉鬧鐘」。",
      });
      if (!started) {
        openAlarmAlert({
          title: isEn ? "Full-Screen Alarm Test" : "全螢幕鬧鐘測試",
          body: isEn
            ? "Verify full 5s playback, then tap Stop Alarm."
            : "確認 5 秒鈴聲完整響完，再點選「關閉鬧鐘」。",
          isPreview: true,
        });
        ringAlarm("timeup", { durationSeconds: 5 });
      }
      return;
    }

    if (readiness !== "ready") {
      const ok = await enable();
      void readinessState.refresh();
      if (!ok) {
        toast({
          title: t("AUDIO_UNLOCK_FAILED_TITLE"),
          description: t("AUDIO_UNLOCK_FAILED_DESC"),
          variant: "destructive",
        });
      }
    }

    onOpenChange(false);
    openAlarmAlert({
      title: isEn ? "Full-Screen Alarm Test" : "全螢幕鬧鐘測試",
      body: isEn
        ? "Verify full 5s playback, then tap Stop Alarm."
        : "確認 5 秒鈴聲完整響完，再點選「關閉鬧鐘」。",
      isPreview: true,
    });
    ringAlarm("timeup", { durationSeconds: 5 });
  };

  return (
    <ResponsiveSheetDialog
      open={open}
      onOpenChange={onOpenChange}
      title={isEn ? "Alarm & Notification Setup" : "鬧鐘與通知設定引導"}
    >
      <div className="space-y-4">
        {/* Progress summary */}
        <div
          className={cn(
            "flex items-center justify-between gap-3 rounded-2xl px-4 py-3 text-xs",
            readinessState.allReady
              ? "bg-tonal-ok-soft text-tonal-on-ok-soft"
              : "bg-surface-container-high text-foreground",
          )}
        >
          <div className="min-w-0">
            <p className="font-semibold">
              {readinessState.allReady
                ? isEn
                  ? "All essential checks are ready"
                  : "必要項目皆已就緒"
                : isEn
                  ? `${readinessState.missingEssentialCount} step(s) left for reliable alerts`
                  : `尚有 ${readinessState.missingEssentialCount} 項未完成，建議逐項開啟`}
            </p>
            <p
              className={cn(
                "mt-0.5",
                readinessState.allReady ? "text-tonal-on-ok-soft/90" : "text-muted-foreground",
              )}
            >
              {isEn ? "Detected device: " : "目前裝置："}
              {readinessState.platformLabel}
            </p>
          </div>
          <span className="shrink-0 rounded-full bg-background/70 px-2.5 py-1 text-xs font-semibold tabular-nums text-foreground">
            {readinessState.items.filter((i) => i.status === "ready").length} /{" "}
            {readinessState.items.filter((i) => i.essential).length || readinessState.items.length}
          </span>
        </div>

        {/* Checklist */}
        <div className="space-y-2.5">
          {readinessState.items.map((item) => {
            const isReady = item.status === "ready";
            const isInfo = item.status === "info";
            return (
              <div
                key={item.id}
                data-testid={`timer-setup-item-${item.id}`}
                className="rounded-2xl bg-surface-container-high/70 p-3.5 ring-1 ring-foreground/[0.05] dark:bg-surface-container-high"
              >
                <div className="flex items-start gap-3">
                  <span
                    className={cn(
                      "mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full",
                      isReady
                        ? "bg-tonal-ok-soft text-tonal-on-ok-soft"
                        : isInfo
                          ? "bg-surface-container text-muted-foreground"
                          : "bg-tonal-alert-soft text-tonal-on-alert-soft",
                    )}
                  >
                    {isReady ? (
                      <CheckCircle2 className="size-4" aria-hidden="true" />
                    ) : isInfo ? (
                      <Info className="size-4" aria-hidden="true" />
                    ) : (
                      <AlertCircle className="size-4" aria-hidden="true" />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-foreground">{item.title}</p>
                      <span
                        className={cn(
                          "rounded-full px-2 py-0.5 text-xs font-medium",
                          isReady
                            ? "bg-tonal-ok-soft text-tonal-on-ok-soft"
                            : isInfo
                              ? "bg-surface-container text-muted-foreground"
                              : "bg-amber-500/15 text-amber-800 dark:text-amber-300",
                        )}
                      >
                        {isReady
                          ? isEn
                            ? "Ready"
                            : "已就緒"
                          : isInfo
                            ? isEn
                              ? "Tip"
                              : "建議"
                            : isEn
                              ? "Pending"
                              : "待設定"}
                      </span>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                      {item.description}
                    </p>
                    {item.actionLabel && item.onAction && (
                      <div className="mt-2.5">
                        <TonalPillButton
                          size="sm"
                          variant={isInfo ? "tonal" : "primary"}
                          onClick={() => void item.onAction?.()}
                          className="min-h-11 sm:min-h-9"
                        >
                          {item.actionLabel}
                        </TonalPillButton>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Android brand-specific background keep-alive guide */}
        {isAndroidNative && (
          <div className="rounded-2xl bg-surface-container-high/60 ring-1 ring-foreground/[0.06] overflow-hidden">
            <button
              type="button"
              aria-expanded={showBrandTips}
              onClick={() => setShowBrandTips((prev) => !prev)}
              className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 px-4 py-2.5 text-left text-xs font-semibold text-foreground hover:bg-surface-container-hover transition-transform duration-150 ease-camp-enter motion-safe:active:scale-[0.97] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
            >
              <span>各品牌手機防殺背景設定速查（三星／小米／OPPO／vivo／ASUS／Pixel）</span>
              <ChevronDown
                className={cn(
                  "size-4 shrink-0 text-muted-foreground transition-transform duration-150 motion-reduce:transition-none",
                  showBrandTips && "rotate-180",
                )}
                aria-hidden="true"
              />
            </button>
            {showBrandTips && (
              <div className="space-y-2.5 border-t border-foreground/[0.08] px-4 py-3 text-xs leading-relaxed">
                {BRAND_ANTI_KILL_TIPS.map((tip) => (
                  <div key={tip.brand}>
                    <p className="font-semibold text-foreground">{tip.brand}</p>
                    <p className="text-muted-foreground">{tip.steps}</p>
                  </div>
                ))}
                <div className="pt-1">
                  <TonalPillButton
                    variant="tonal"
                    size="sm"
                    onClick={() => openNativeAlarmSettings("app-details")}
                    className="min-h-11 sm:min-h-9"
                  >
                    <Settings className="size-3.5 shrink-0" aria-hidden="true" />
                    <span>開啟 App 資訊頁</span>
                  </TonalPillButton>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Footer actions */}
        <div className="flex flex-col gap-2 pt-1">
          {isAndroidNative && (
            <TonalPillButton
              variant="primary"
              data-testid="timer-setup-test-push"
              disabled={isTestingPush}
              onClick={() => void handleTestBackgroundPush()}
              className="min-h-11 w-full"
            >
              <Send className="size-4 shrink-0" aria-hidden="true" />
              <span>
                {isTestingPush
                  ? "已送出，請在 5 秒內關 App 鎖屏…"
                  : "實測關 App 背景推播（5 秒後推送）"}
              </span>
            </TonalPillButton>
          )}
          <div className="flex flex-col gap-2 sm:flex-row">
            <TonalPillButton
              variant="soft"
              data-testid="timer-setup-test-alarm"
              onClick={() => void handleTestFullScreenAlarm()}
              className="min-h-11 flex-1"
            >
              <AlarmClock className="size-4 shrink-0" aria-hidden="true" />
              <span>{isEn ? "Test Full-Screen Alarm" : "試跑全螢幕鬧鐘（5 秒）"}</span>
            </TonalPillButton>
            <TonalPillButton
              variant="tonal"
              onClick={() => onOpenChange(false)}
              className="min-h-11 sm:w-28"
            >
              {isEn ? "Done" : "完成"}
            </TonalPillButton>
          </div>
        </div>
      </div>
    </ResponsiveSheetDialog>
  );
}

interface TimerSetupNudgeProps {
  readinessState: TimerAlertReadiness;
  suppressed?: boolean;
  onStartSetup: () => void;
}

/**
 * 首次進入計時頁且尚有未就緒項目時，滑入非阻擋式引導卡（位置比照 ApkUpdatePrompt，不遮擋主操作鈕）。
 */
export function TimerSetupNudge({
  readinessState,
  suppressed = false,
  onStartSetup,
}: TimerSetupNudgeProps) {
  const { language } = useTranslation();
  const isEn = language === "en";
  const prefersReducedMotion = useReducedMotion();
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!readinessState.isLoaded || readinessState.allReady || suppressed) {
      setVisible(false);
      return;
    }

    let seen = false;
    try {
      seen = window.localStorage.getItem(SETUP_GUIDE_SEEN_KEY) === "1";
    } catch {
      seen = false;
    }
    if (seen) return;

    const timer = window.setTimeout(() => {
      setVisible(true);
    }, 600);
    return () => window.clearTimeout(timer);
  }, [readinessState.isLoaded, readinessState.allReady, suppressed]);

  const markSeenAndClose = () => {
    setVisible(false);
    try {
      window.localStorage.setItem(SETUP_GUIDE_SEEN_KEY, "1");
    } catch {
      /* ignore storage errors */
    }
  };

  return (
    <AnimatePresence>
      {visible && (
        <m.aside
          data-testid="timer-setup-nudge"
          aria-label={isEn ? "Alarm setup reminder" : "鬧鐘與通知設定提醒"}
          initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={prefersReducedMotion ? { opacity: 1, y: 0 } : { opacity: 0, y: 8 }}
          transition={
            prefersReducedMotion
              ? { duration: 0 }
              : { duration: 0.2, ease: [0.22, 1, 0.36, 1] }
          }
          className="fixed inset-x-3 bottom-[calc(6.25rem+env(safe-area-inset-bottom))] z-[60] md:inset-x-auto md:bottom-24 md:right-6 md:w-[396px]"
        >
          <div className="rounded-[28px] border border-foreground/[0.08] bg-[#FAF8F5]/[0.97] p-4 shadow-[0_16px_40px_rgba(0,0,0,0.16)] backdrop-blur-xl dark:border-white/[0.10] dark:bg-[#161B1E]/[0.97] dark:shadow-[0_16px_40px_rgba(0,0,0,0.55)]">
            <div className="flex items-start gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-tonal-primary-soft text-tonal-on-primary-soft">
                <BellRing className="size-5" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-foreground">
                  {isEn ? "Set up alarm & notifications" : "完成鬧鐘與通知設定"}
                </p>
                <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                  {isEn
                    ? `${readinessState.missingEssentialCount} step(s) left so timers notify on start and wake full-screen.`
                    : `尚缺 ${readinessState.missingEssentialCount} 項設定，開啟後開始計時會通知、時間到會跳出全螢幕鬧鐘。`}
                </p>
              </div>
              <button
                type="button"
                aria-label={isEn ? "Later" : "稍後再說"}
                onClick={markSeenAndClose}
                className="-mr-2 -mt-2 inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-transform duration-150 ease-camp-enter motion-safe:active:scale-[0.97] motion-reduce:transition-none hover:bg-surface-container-high hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>
            <div className="mt-3 flex items-center justify-end gap-2">
              <TonalPillButton
                variant="tonal"
                size="sm"
                onClick={markSeenAndClose}
                className="min-h-11 sm:min-h-9"
              >
                {isEn ? "Later" : "稍後再說"}
              </TonalPillButton>
              <TonalPillButton
                variant="primary"
                size="sm"
                onClick={() => {
                  markSeenAndClose();
                  onStartSetup();
                }}
                className="min-h-11 sm:min-h-9"
              >
                {isEn ? "Start Setup" : "開始設定"}
              </TonalPillButton>
            </div>
          </div>
        </m.aside>
      )}
    </AnimatePresence>
  );
}
