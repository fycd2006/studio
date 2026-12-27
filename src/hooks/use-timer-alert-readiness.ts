"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { detectBrowserEnv } from "@/lib/browser-env";
import {
  getNativeNotificationPermissionStatus,
  isCapacitorNative,
  openNativeAlarmSettings,
  requestNativeNotificationPermission,
  type NativeNotificationPermissionStatus,
} from "@/lib/capacitor-bridge";
import { OPEN_ANDROID_INSTALL_PROMPT_EVENT } from "@/lib/apk-download";
import { hasExplicitlyDisabledAlarm, useAlarmAudio } from "@/lib/alarm-audio";
import { requestNativePushRetry, useNativePushStatus } from "@/lib/timer-push-status";
import { useTranslation } from "@/lib/i18n-context";
import { useToast } from "@/hooks/use-toast";

export type AlertPlatformKind =
  | "android-native"
  | "ios-browser"
  | "ios-pwa"
  | "android-web"
  | "desktop-web";

export type AlertCheckStatus = "ready" | "action-needed" | "info";

export interface AlertReadinessItem {
  id: string;
  title: string;
  description: string;
  status: AlertCheckStatus;
  essential: boolean;
  actionLabel?: string;
  onAction?: () => void | Promise<void>;
}

export interface TimerAlertReadiness {
  platform: AlertPlatformKind;
  platformLabel: string;
  isLoaded: boolean;
  items: AlertReadinessItem[];
  missingEssentialCount: number;
  allReady: boolean;
  refresh: () => Promise<void>;
}

function readWebNotificationPermission(): NotificationPermission | "unsupported" {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return "unsupported";
  }
  return Notification.permission;
}

export function useTimerAlertReadiness(): TimerAlertReadiness {
  const { language, t } = useTranslation();
  const isEn = language === "en";
  const { toast } = useToast();
  const { readiness, enable } = useAlarmAudio();
  const audioUnlocked = readiness === "ready";
  const nativePush = useNativePushStatus();

  const [isLoaded, setIsLoaded] = useState(false);
  const [platform, setPlatform] = useState<AlertPlatformKind>("desktop-web");
  const [nativeStatus, setNativeStatus] = useState<NativeNotificationPermissionStatus | null>(null);
  const [webPermission, setWebPermission] = useState<NotificationPermission | "unsupported">("default");

  const refresh = useCallback(async () => {
    if (typeof window === "undefined") return;
    if (isCapacitorNative()) {
      setPlatform("android-native");
      const status = await getNativeNotificationPermissionStatus();
      setNativeStatus(status);
      setIsLoaded(true);
      return;
    }

    const env = detectBrowserEnv();
    if (env.isIOS) {
      setPlatform(env.isStandalonePwa ? "ios-pwa" : "ios-browser");
    } else if (env.isAndroid) {
      setPlatform("android-web");
    } else {
      setPlatform("desktop-web");
    }
    setWebPermission(readWebNotificationPermission());
    setIsLoaded(true);
  }, []);

  useEffect(() => {
    void refresh();
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        void refresh();
      }
    };
    const onFocus = () => {
      void refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onFocus);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onFocus);
    };
  }, [refresh]);

  const handleEnableAudio = useCallback(async () => {
    const ok = await enable();
    void refresh();
    if (ok) {
      toast({ title: t("AUDIO_UNLOCKED_TITLE"), description: t("AUDIO_UNLOCKED_DESC") });
    } else {
      toast({
        title: t("AUDIO_UNLOCK_FAILED_TITLE"),
        description: t("AUDIO_UNLOCK_FAILED_DESC"),
        variant: "destructive",
      });
    }
  }, [enable, refresh, toast, t]);

  const handleRequestWebNotification = useCallback(async () => {
    if (typeof window === "undefined" || !("Notification" in window)) {
      toast({
        title: isEn ? "Notifications unavailable" : "此瀏覽器不支援通知",
        description: isEn
          ? "Add the app to your Home Screen or use Chrome/Safari."
          : "請將本網站加入主畫面，或改用最新版瀏覽器。",
        variant: "destructive",
      });
      return;
    }
    if (Notification.permission === "denied") {
      toast({
        title: isEn ? "Notifications blocked" : "通知已被封鎖",
        description: isEn
          ? "Allow notifications in your browser or system settings, then return here."
          : "請至瀏覽器網址列左側或手機系統設定開啟「通知」，再回到本頁即可自動更新。",
        variant: "destructive",
      });
      return;
    }
    try {
      const result = await Notification.requestPermission();
      setWebPermission(result);
      if (result === "granted") {
        toast({
          title: isEn ? "Notifications enabled" : "已開啟通知",
          description: isEn
            ? "You will be alerted when a timer starts and ends."
            : "開始計時與時間到時會立即通知您。",
        });
      } else {
        toast({
          title: isEn ? "Notifications not allowed" : "尚未開啟通知",
          description: isEn
            ? "Enable notifications in browser settings to receive timer alerts."
            : "若要接收開始計時橫幅與時間到提醒，請在瀏覽器設定允許通知。",
          variant: "destructive",
        });
      }
    } catch {
      toast({
        title: isEn ? "Permission request failed" : "通知授權失敗",
        variant: "destructive",
      });
    }
  }, [isEn, toast]);

  const handleRequestNativeNotifications = useCallback(async () => {
    const status = await requestNativeNotificationPermission();
    if (!status) {
      openNativeAlarmSettings("notifications");
      return;
    }
    setNativeStatus(status);
    if (!status.granted) {
      openNativeAlarmSettings("notifications");
    }
  }, []);

  const platformLabel = useMemo(() => {
    switch (platform) {
      case "android-native":
        return isEn ? "Android App" : "Android 原生 App";
      case "ios-browser":
        return isEn ? "iPhone / iPad Safari" : "iPhone / iPad 瀏覽器";
      case "ios-pwa":
        return isEn ? "iPhone / iPad Web App" : "iPhone / iPad 主畫面 App";
      case "android-web":
        return isEn ? "Android Browser" : "Android 瀏覽器";
      default:
        return isEn ? "Desktop Browser" : "桌面瀏覽器";
    }
  }, [platform, isEn]);

  const items = useMemo<AlertReadinessItem[]>(() => {
    const audioItem: AlertReadinessItem = {
      id: "audio",
      title: isEn ? "Alarm sound unlocked" : "啟用鬧鐘音效",
      description: audioUnlocked
        ? isEn
          ? "Sound is ready and plays the full configured duration."
          : "音效已解鎖，時間到會完整播放設定秒數。"
        : readiness === "needs-gesture"
          ? isEn
            ? "Tap once to re-enable audio after refreshing."
            : "重新整理後需點一下確認，才能確保時間到有聲音。"
          : platform === "ios-browser" || platform === "ios-pwa"
            ? isEn
              ? "Tap to unlock and turn off the hardware silent switch."
              : "點選啟用，並確認 iPhone 側邊靜音撥片未開啟靜音。"
            : isEn
              ? "Tap to unlock alarm playback on this device."
              : "點選啟用，解鎖這台裝置的鬧鐘播放權限。",
      status: audioUnlocked ? "ready" : "action-needed",
      essential: true,
      actionLabel: audioUnlocked
        ? undefined
        : isEn
          ? "Enable Sound"
          : "點此啟用",
      onAction: audioUnlocked ? undefined : handleEnableAudio,
    };

    if (platform === "android-native") {
      const nativeAudioEnabled = !hasExplicitlyDisabledAlarm();
      const notifyGranted = nativeStatus?.granted ?? false;
      const fullScreenGranted = nativeStatus?.fullScreenGranted ?? true;
      const exactGranted = nativeStatus?.exactAlarmGranted ?? true;
      const batteryIgnored = nativeStatus?.batteryOptimizationIgnored ?? false;
      const pushReady = nativePush.status === "ready";
      const pushError = nativePush.status === "error";

      return [
        {
          id: "audio",
          title: isEn ? "Alarm sound enabled" : "鬧鐘鈴聲已啟用",
          description: nativeAudioEnabled
            ? isEn
              ? "Android alarm stream (USAGE_ALARM) is on by default, even when media is muted."
              : "原生 App 預設走系統鬧鐘音軌（媒體靜音仍會響），無需每次手動解鎖。"
            : isEn
              ? "You turned off alarm sound. Tap to re-enable."
              : "目前已手動關閉音效，點選可重新啟用鬧鐘響鈴。",
          status: nativeAudioEnabled ? "ready" : "action-needed",
          essential: true,
          actionLabel: nativeAudioEnabled ? undefined : isEn ? "Enable Sound" : "重新啟用",
          onAction: nativeAudioEnabled ? undefined : handleEnableAudio,
        },
        {
          id: "native-fcm-push",
          title: isEn ? "Background push connection" : "關 App 背景推播連線",
          description: pushReady
            ? isEn
              ? "Connected to FCM. Start alerts arrive even when the app is closed."
              : "已連線 FCM 廣播，滑掉 App 或鎖屏也能即時收到開始通知並排程鬧鐘。"
            : pushError
              ? nativePush.error ||
                (isEn ? "Push connection failed. Tap retry." : "背景推播連線失敗，請點擊重試。")
              : isEn
                ? "Connecting to background push service…"
                : "正在建立背景推播訂閱…",
          status: pushReady ? "ready" : "action-needed",
          essential: true,
          actionLabel: pushReady ? undefined : isEn ? "Retry" : "重新連線",
          onAction: pushReady ? undefined : () => requestNativePushRetry(),
        },
        {
          id: "native-notify",
          title: isEn ? "System notifications" : "允許系統通知",
          description: notifyGranted
            ? isEn
              ? "Timer start banners and ongoing countdown are enabled."
              : "開始計時橫幅、短震動與通知列即時倒數已就緒。"
            : isEn
              ? "Required for start banners, countdown bar, and alarm alerts."
              : "開啟後才能在開始計時跳出橫幅、即時倒數列與時間到通知。",
          status: notifyGranted ? "ready" : "action-needed",
          essential: true,
          actionLabel: notifyGranted
            ? undefined
            : isEn
              ? "Allow Notifications"
              : "允許通知",
          onAction: notifyGranted ? undefined : handleRequestNativeNotifications,
        },
        {
          id: "native-fullscreen",
          title: isEn ? "Lock-screen full-screen alarm" : "鎖屏全螢幕鬧鐘",
          description: fullScreenGranted
            ? isEn
              ? "Alarm can wake the screen like a real clock."
              : "螢幕鎖定時也能直接跳出全螢幕鬧鐘頁，免解鎖關閉。"
            : isEn
              ? "Allow full-screen intents so alarms pop up on the lock screen."
              : "Android 14+ 需允許「全螢幕通知」，鎖屏時才能像鬧鐘一樣跳滿版畫面。",
          status: fullScreenGranted ? "ready" : "action-needed",
          essential: true,
          actionLabel: fullScreenGranted
            ? undefined
            : isEn
              ? "Open Settings"
              : "前往開啟",
          onAction: fullScreenGranted ? undefined : () => openNativeAlarmSettings("fullscreen"),
        },
        {
          id: "native-battery",
          title: isEn ? "Unrestricted battery (no sleep)" : "電池不受限制（背景不休眠）",
          description: batteryIgnored
            ? isEn
              ? "App is excluded from battery optimization."
              : "已排除電池最佳化，關 App 一段時間後仍不易被系統凍結。"
            : isEn
              ? "Required so Android does not freeze the app after several minutes in background."
              : "必填！若未設為「不受限制」，關 App 約 5–15 分鐘後容易被系統凍結而收不到推播與鈴聲。",
          status: batteryIgnored ? "ready" : "action-needed",
          essential: true,
          actionLabel: batteryIgnored
            ? undefined
            : isEn
              ? "Allow Unrestricted"
              : "取消省電限制",
          onAction: batteryIgnored ? undefined : () => openNativeAlarmSettings("battery"),
        },
        {
          id: "native-exact",
          title: isEn ? "Exact alarms" : "精準鬧鐘權限",
          description: exactGranted
            ? isEn
              ? "Alarms fire precisely on time."
              : "已允許精準鬧鐘排程，倒數結束準時喚醒。"
            : isEn
              ? "Allow exact alarms so countdowns ring precisely on time."
              : "請開啟「鬧鐘與提醒（精準鬧鐘）」避免倒數延遲。",
          status: exactGranted ? "ready" : "action-needed",
          essential: true,
          actionLabel: exactGranted
            ? undefined
            : isEn
              ? "Allow Exact Alarm"
              : "開啟精準鬧鐘",
          onAction: exactGranted ? undefined : () => openNativeAlarmSettings("exact"),
        },
      ];
    }

    if (platform === "ios-browser") {
      return [
        {
          id: "ios-pwa-guide",
          title: isEn ? "Add to Home Screen (recommended)" : "加入主畫面以接收通知",
          description: isEn
            ? "In Safari: tap Share → Add to Home Screen → open from the icon to enable notifications."
            : "iOS 瀏覽器限制通知權限。請在 Safari 點選下方「分享」→「加入主畫面」→ 從主畫面圖示開啟即可啟用通知。",
          status: "action-needed",
          essential: true,
        },
        audioItem,
        {
          id: "ios-saver-tip",
          title: isEn ? "Keep screen awake during rounds" : "建議搭配省電模式",
          description: isEn
            ? "Use the moon button in the header during field rounds so iOS keeps the alarm ready."
            : "跑關時建議點右上角月亮進入「省電模式」，防止螢幕自動鎖定中斷音效。",
          status: "info",
          essential: false,
        },
      ];
    }

    const webNotifyGranted = webPermission === "granted";
    const webNotifyItem: AlertReadinessItem = {
      id: "web-notify",
      title: isEn ? "Browser notifications" : "允許通知提醒",
      description: webNotifyGranted
        ? isEn
          ? "Start alerts and time-up notifications are enabled."
          : "開始計時與時間到時會跳出通知橫幅與震動。"
        : webPermission === "denied"
          ? isEn
            ? "Notifications are blocked. Enable them in browser site settings."
            : "通知已被封鎖，請至瀏覽器網址列左側網站設定改為「允許」。"
          : webPermission === "unsupported"
            ? isEn
              ? "This browser does not support Web Notifications."
              : "目前瀏覽器環境不支援網頁通知功能。"
            : isEn
              ? "Allow notifications to get alerted when a timer starts or ends."
              : "允許後，偵測到開始計時與時間到時會在通知欄提醒您。",
      status: webNotifyGranted
        ? "ready"
        : webPermission === "unsupported"
          ? "info"
          : "action-needed",
      essential: webPermission !== "unsupported",
      actionLabel:
        webNotifyGranted || webPermission === "unsupported"
          ? undefined
          : webPermission === "denied"
            ? isEn
              ? "How to Enable"
              : "查看開啟方式"
            : isEn
              ? "Allow Notifications"
              : "允許通知",
      onAction:
        webNotifyGranted || webPermission === "unsupported"
          ? undefined
          : handleRequestWebNotification,
    };

    if (platform === "android-web") {
      return [
        audioItem,
        webNotifyItem,
        {
          id: "android-apk-tip",
          title: isEn ? "Upgrade to Android App (optional)" : "鎖屏全螢幕鬧鐘（推薦安裝 App）",
          description: isEn
            ? "The official CD CAMP Android App adds lock-screen full-screen alarms, ongoing countdown bar, and exact Doze wake-up."
            : "瀏覽器無法在鎖屏跳出滿版鬧鐘。安裝社團官方 Android App 可獲得常駐倒數列、鎖屏全螢幕鬧鐘與省電模式準時喚醒。",
          status: "info",
          essential: false,
          actionLabel: isEn ? "Install App" : "查看 App 下載",
          onAction: () => {
            window.dispatchEvent(new Event(OPEN_ANDROID_INSTALL_PROMPT_EVENT));
          },
        },
      ];
    }

    return [audioItem, webNotifyItem];
  }, [
    platform,
    isEn,
    audioUnlocked,
    readiness,
    nativeStatus,
    nativePush,
    webPermission,
    handleEnableAudio,
    handleRequestWebNotification,
    handleRequestNativeNotifications,
  ]);

  const missingEssentialCount = items.filter(
    (item) => item.essential && item.status === "action-needed",
  ).length;
  const allReady = isLoaded && missingEssentialCount === 0;

  return {
    platform,
    platformLabel,
    isLoaded,
    items,
    missingEssentialCount,
    allReady,
    refresh,
  };
}
