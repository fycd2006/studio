"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, m, useReducedMotion } from "framer-motion";
import {
  Play,
  Pause,
  Square,
  RotateCcw,
  Volume2,
  VolumeX,
  BellOff,
  BellRing,
  CheckCircle2,
  Mic,
  Moon,
  Sun,
  Plus,
  X,
  Delete,
  ChevronLeft,
  ChevronRight,
  Calendar,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  PageHeader,
  TonalCard,
  TonalPillButton,
  BottomSheet,
  ResponsiveSheetDialog,
} from "@/components/ui/studio-primitives";
import { useToast } from "@/hooks/use-toast";
import { M3_SPRING_DEFAULT_SPATIAL, triggerHaptic } from "@/lib/m3-motion";
import { setNativeKeepAwake } from "@/lib/capacitor-bridge";
import { cn } from "@/lib/utils";
import { useServerTime } from "@/hooks/use-server-time";
import { useTimerAlertReadiness } from "@/hooks/use-timer-alert-readiness";
import { TimerSetupGuideDialog, TimerSetupNudge } from "@/components/TimerSetupGuideDialog";
import { ReminderSoundDialog } from "@/components/ReminderSoundDialog";
import { useTranslation } from "@/lib/i18n-context";
import { useTimer } from "@/lib/timer-context";
import { useAlarmAudio, ringAlarm, openAlarmAlert } from "@/lib/alarm-audio";
import { ALARM_DURATION_OPTIONS } from "@/lib/timer-state";
import { pushThemeChromeOverride, popThemeChromeOverride } from "@/lib/theme-color";
import { rotationStop } from "@/lib/rotation-itinerary";
import { localDate } from "@/lib/camp-day";
import { currentMinutesOfDay } from "@/lib/schedule-time";
import { getSuggestedTimerFromSchedule } from "@/lib/schedule-rotation-bridge";
import type { RotationTableData, LessonPlan, Camp } from "@/types/plan";
import type { CampSchedule } from "@/types/schedule";

interface AdminTimerProps {
  isLocked: boolean;
  canToggleLock?: boolean;
  onToggleLock?: () => void;
  autoEnterSaverMode?: boolean;
  tables?: RotationTableData[];
  plans?: LessonPlan[];
  selectedDay?: string;
  dayOptions?: readonly string[];
  onSelectDay?: (day: string) => void;
  camps?: Camp[];
  activeCampId?: string | null;
  onUpdateCamp?: (id: string, updates: Partial<Camp>) => void;
  schedule?: CampSchedule | null;
}

type TimerSuggestion = ReturnType<typeof getSuggestedTimerFromSchedule>;

const QUICK_PRESETS = [
  { label: "1 分", seconds: 60 },
  { label: "5 分", seconds: 300 },
  { label: "10 分", seconds: 600 },
  { label: "15 分", seconds: 900 },
  { label: "40 分", seconds: 2400 },
] as const;

const KEYPAD_KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "00", "0"] as const;

function formatTime(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(safe / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  if (hours > 0) {
    return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  }
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function TimerDigits({ seconds }: { seconds: number }) {
  const prefersReducedMotion = useReducedMotion();
  const value = formatTime(seconds);

  if (prefersReducedMotion) return <>{value}</>;

  return (
    <span className="inline-flex items-baseline whitespace-nowrap tabular-nums">
      {Array.from(value).map((char, index) => {
        const place = value.length - index;

        if (char === ":") {
          return <span key={`separator-${place}`}>:</span>;
        }

        return (
          <span
            key={place}
            className="inline-block overflow-hidden align-baseline"
          >
            <m.span
              key={char}
              initial={{ y: "12%", opacity: 0.72 }}
              animate={{ y: "0%", opacity: 1 }}
              transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
              className="inline-block"
            >
              {char}
            </m.span>
          </span>
        );
      })}
    </span>
  );
}

function formatDurationLabel(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) return m > 0 ? `${h} 小時 ${m} 分鐘` : `${h} 小時`;
  if (m > 0 && s === 0) return `${m} 分鐘計時`;
  return formatTime(safe);
}

function secondsToKeypad(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const h = Math.min(99, Math.floor(safe / 3600));
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  return `${String(h).padStart(2, "0")}${String(m).padStart(2, "0")}${String(s).padStart(2, "0")}`;
}

function keypadToSeconds(digits: string): number {
  const padded = digits.padStart(6, "0").slice(-6);
  const h = Number(padded.slice(0, 2));
  const m = Number(padded.slice(2, 4));
  const s = Number(padded.slice(4, 6));
  return h * 3600 + m * 60 + s;
}

const TIMER_SAVER_CHROME_ID = "admin-timer-saver";

function applySaverChrome(theme: "oled" | "daylight") {
  pushThemeChromeOverride(
    TIMER_SAVER_CHROME_ID,
    theme === "daylight" ? "#FFFFFF" : "#000000",
    theme === "daylight" ? "light" : "dark",
  );
}

function restoreThemeColor() {
  popThemeChromeOverride(TIMER_SAVER_CHROME_ID);
}

interface KeypadBodyProps {
  keypadDigits: string;
  compact?: boolean;
  activeTable?: RotationTableData;
  currentRoundIndex: number;
  suggestedTimer?: TimerSuggestion;
  onDigit: (digit: string) => void;
  onBackspace: () => void;
  onClear: () => void;
  onPreset: (seconds: number) => void;
  onApplyOnly: () => void;
  onApplyAndStart: () => void;
  onUpdateRound: (nextIndex: number) => void;
}

function KeypadBody({
  keypadDigits,
  compact = false,
  activeTable,
  currentRoundIndex,
  suggestedTimer,
  onDigit,
  onBackspace,
  onClear,
  onPreset,
  onApplyOnly,
  onApplyAndStart,
  onUpdateRound,
}: KeypadBodyProps) {
  const padded = keypadDigits.padStart(6, "0").slice(-6);
  const hh = padded.slice(0, 2);
  const mm = padded.slice(2, 4);
  const ss = padded.slice(4, 6);
  const totalSeconds = keypadToSeconds(padded);
  const needsNormalize = Number(mm) > 59 || Number(ss) > 59;
  const hasValue = totalSeconds > 0;
  const hActive = Number(hh) > 0;
  const mActive = hActive || Number(mm) > 0;
  const sActive = hasValue;
  const totalRounds = activeTable?.rounds.length ?? 0;

  return (
    <div className="flex flex-col gap-3.5">
      {/* Three-column giant readout matching Google Clock 9.x */}
      <div className="grid grid-cols-3 text-center tabular-nums select-none pt-1">
        <div>
          <div
            className={cn(
              "font-normal leading-none tracking-[-0.02em]",
              compact ? "text-[46px]" : "text-[52px]",
              hActive ? "text-foreground" : "text-muted-foreground",
            )}
          >
            {hh}
          </div>
          <div className="text-[13px] mt-1.5 text-muted-foreground">時</div>
        </div>
        <div>
          <div
            className={cn(
              "font-normal leading-none tracking-[-0.02em]",
              compact ? "text-[46px]" : "text-[52px]",
              mActive ? "text-foreground" : "text-muted-foreground",
            )}
          >
            {mm}
          </div>
          <div className="text-[13px] mt-1.5 text-muted-foreground">分</div>
        </div>
        <div>
          <div
            className={cn(
              "font-normal leading-none tracking-[-0.02em]",
              compact ? "text-[46px]" : "text-[52px]",
              sActive ? "text-foreground" : "text-muted-foreground",
            )}
          >
            {ss}
          </div>
          <div className="text-[13px] mt-1.5 text-muted-foreground">秒</div>
        </div>
      </div>

      {/* Normalization warning when mm/ss > 59 */}
      {needsNormalize && (
        <p className="text-center text-xs font-medium text-amber-700 dark:text-amber-300 tabular-nums -my-1.5">
          分／秒超過 59，套用時將自動換算為 {formatTime(totalSeconds)}
        </p>
      )}

      {/* Five equal-width preset pills */}
      <div className="grid grid-cols-5 gap-1.5">
        {QUICK_PRESETS.map((preset) => {
          const active = totalSeconds === preset.seconds;
          return (
            <TonalPillButton
              key={preset.seconds}
              variant={active ? "soft" : "tonal"}
              size="md"
              aria-pressed={active}
              onClick={() => onPreset(preset.seconds)}
              className={cn(
                "w-full px-1 tabular-nums",
                compact ? "h-9 text-[13px]" : "h-10 text-sm",
              )}
            >
              {preset.label}
            </TonalPillButton>
          );
        })}
      </div>

      {/* Schedule suggested round duration pill */}
      {suggestedTimer && suggestedTimer.roundMinutes > 0 && (
        <div className="flex flex-wrap items-center justify-center gap-2 -mt-1">
          <TonalPillButton
            variant={totalSeconds === suggestedTimer.roundMinutes * 60 ? "soft" : "tonal"}
            size="sm"
            onClick={() => onPreset(suggestedTimer.roundMinutes * 60)}
            className="h-8 px-3 text-xs tabular-nums"
          >
            流程建議：{suggestedTimer.roundMinutes} 分
          </TonalPillButton>
          {suggestedTimer.whistleRule?.trim() && (
            <span className="text-xs text-muted-foreground break-words">
              {suggestedTimer.whistleRule.trim()}
            </span>
          )}
        </div>
      )}

      {/* Full-width Start pill placed ABOVE the floating keypad */}
      <TonalPillButton
        data-testid="timer-keypad-start"
        variant={hasValue ? "primary" : "tonal"}
        size="lg"
        disabled={!hasValue}
        onClick={onApplyAndStart}
        className={cn(
          "w-full",
          compact ? "h-[50px]" : "h-[56px]",
          !hasValue && "text-muted-foreground disabled:opacity-100",
        )}
      >
        開始
      </TonalPillButton>

      {/* Quiet secondary actions shown when a duration is entered */}
      <div className="flex items-center justify-between px-1 -my-1 min-h-9">
        <button
          type="button"
          data-testid="timer-keypad-apply"
          disabled={!hasValue}
          onClick={onApplyOnly}
          className="min-h-11 px-3 text-xs font-medium text-muted-foreground hover:text-foreground rounded-full transition-transform duration-150 ease-camp-enter motion-safe:enabled:active:scale-[0.97] motion-reduce:transition-none cursor-pointer disabled:opacity-0 disabled:pointer-events-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
        >
          僅套用時間
        </button>
        <button
          type="button"
          data-testid="timer-keypad-clear"
          disabled={!hasValue}
          onClick={onClear}
          className="min-h-11 px-3 text-xs font-medium text-muted-foreground hover:text-foreground rounded-full transition-transform duration-150 ease-camp-enter motion-safe:enabled:active:scale-[0.97] motion-reduce:transition-none cursor-pointer disabled:opacity-0 disabled:pointer-events-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
        >
          清空
        </button>
      </div>

      {/* Bare floating 3x4 digit keypad */}
      <div className="grid grid-cols-3 gap-x-2 gap-y-0.5 items-center justify-items-center">
        {KEYPAD_KEYS.map((key) => (
          <button
            key={key}
            type="button"
            data-testid={`timer-keypad-key-${key}`}
            onClick={() => onDigit(key)}
            className={cn(
              "w-full rounded-full flex items-center justify-center tabular-nums font-normal text-foreground bg-transparent select-none cursor-pointer",
              "hover:bg-foreground/[0.06] active:bg-foreground/[0.12] active:scale-[0.93]",
              "transition-[background-color,transform] duration-150 ease-out motion-reduce:transition-none motion-reduce:active:scale-100",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary",
              compact ? "h-11 text-[22px]" : "h-12 text-[25px]",
            )}
          >
            {key}
          </button>
        ))}
        <button
          type="button"
          data-testid="timer-keypad-backspace"
          aria-label="退格刪除"
          onClick={onBackspace}
          className={cn(
            "w-full rounded-full flex items-center justify-center text-foreground bg-transparent select-none cursor-pointer",
            "hover:bg-foreground/[0.06] active:bg-foreground/[0.12] active:scale-[0.93]",
            "transition-[background-color,transform] duration-150 ease-out motion-reduce:transition-none motion-reduce:active:scale-100",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary",
            compact ? "h-11" : "h-12",
          )}
        >
          <Delete className="h-6 w-6" strokeWidth={1.75} aria-hidden="true" />
        </button>
      </div>

      {/* Round selector pill directly below keypad */}
      {totalRounds > 0 && (
        <div
          className={cn(
            "flex items-center justify-between rounded-full bg-surface-container dark:bg-surface-container-high px-1.5 mt-0.5",
            compact ? "h-11" : "h-12",
          )}
          aria-label="選擇當前輪次"
        >
          <button
            type="button"
            data-testid="timer-keypad-prev-round"
            aria-label="上一輪"
            disabled={currentRoundIndex <= 0}
            onClick={() => onUpdateRound(currentRoundIndex - 1)}
            className={cn(
              "rounded-full bg-white shadow-sm dark:bg-surface-container dark:shadow-none text-foreground inline-flex items-center justify-center cursor-pointer",
              "hover:bg-surface-container-hover active:scale-[0.92]",
              "transition-[background-color,transform,opacity] duration-150 motion-reduce:transition-none",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary",
              "disabled:opacity-30 disabled:cursor-not-allowed",
              compact ? "w-8 h-8" : "w-9 h-9",
            )}
          >
            <ChevronLeft className="h-5 w-5" aria-hidden="true" />
          </button>

          <span className="text-[13px] font-medium tabular-nums select-none px-2 whitespace-nowrap text-foreground">
            第 {currentRoundIndex + 1} 輪
            <span className="text-muted-foreground"> · 共 {totalRounds} 輪</span>
          </span>

          <button
            type="button"
            data-testid="timer-keypad-next-round"
            aria-label="下一輪"
            disabled={currentRoundIndex >= totalRounds - 1}
            onClick={() => onUpdateRound(currentRoundIndex + 1)}
            className={cn(
              "rounded-full bg-white shadow-sm dark:bg-surface-container dark:shadow-none text-foreground inline-flex items-center justify-center cursor-pointer",
              "hover:bg-surface-container-hover active:scale-[0.92]",
              "transition-[background-color,transform,opacity] duration-150 motion-reduce:transition-none",
              "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary",
              "disabled:opacity-30 disabled:cursor-not-allowed",
              compact ? "w-8 h-8" : "w-9 h-9",
            )}
          >
            <ChevronRight className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}

export function AdminTimer({
  isLocked,
  canToggleLock = false,
  onToggleLock,
  autoEnterSaverMode = false,
  tables = [],
  selectedDay = "Day 1",
  dayOptions = ["Day 1", "Day 2", "Day 3", "Day 4", "Day 5"],
  onSelectDay,
  camps = [],
  activeCampId = null,
  onUpdateCamp,
  schedule = null,
}: AdminTimerProps) {
  const { t, language } = useTranslation();
  const { toast } = useToast();
  const prefersReducedMotion = useReducedMotion();
  const timer = useTimer();
  const { offsetMs, lastSyncedAt, syncError } = useServerTime();

  const [now, setNow] = useState<Date | null>(null);
  const [selectedTableId, setSelectedTableId] = useState("");
  const [isKeypadOpen, setIsKeypadOpen] = useState(false);
  const [isConfirmOpen, setIsConfirmOpen] = useState(false);
  const [keypadDigits, setKeypadDigits] = useState("000000");
  const [isSaverMode, setIsSaverMode] = useState(false);
  const [saverTheme, setSaverTheme] = useState<"oled" | "daylight">("oled");
  const [wakeLockFailed, setWakeLockFailed] = useState(false);
  const [isSetupGuideOpen, setIsSetupGuideOpen] = useState(false);
  const [isReminderSoundOpen, setIsReminderSoundOpen] = useState(false);
  const [isTimeupSoundOpen, setIsTimeupSoundOpen] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
  const [portalMounted, setPortalMounted] = useState(false);
  const [addMinuteFeedbackId, setAddMinuteFeedbackId] = useState<number | null>(null);

  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const autoEnterHandledRef = useRef(false);
  const addMinuteSeqRef = useRef(0);
  const addMinuteFeedbackTimerRef = useRef<number | null>(null);
  const previewTrackRef = useRef<number | null>(null);

  const { readiness, isRinging, enable, disable, stop: stopAlarm } = useAlarmAudio();
  const audioUnlocked = readiness === "ready";
  const alertReadiness = useTimerAlertReadiness();

  const handleSetAlarmDuration = async (seconds: number) => {
    if (isLocked) return;
    triggerHaptic(6);
    const ok = await timer.setAlarmDuration(seconds);
    if (ok) {
      toast({ title: `已更新全體響鈴長度：${seconds} 秒` });
    } else {
      toast({
        title: "設定響鈴長度失敗",
        description: "無法寫入計時器設定，請確認網路或權限後重試。",
        variant: "destructive",
      });
    }
  };

  const handlePreviewAlarm = async () => {
    triggerHaptic(8);
    if (isRinging) {
      stopAlarm();
      return;
    }
    if (!audioUnlocked) {
      const ok = await enable();
      void alertReadiness.refresh();
      if (!ok) {
        toast({
          title: t("AUDIO_UNLOCK_FAILED_TITLE"),
          description: t("AUDIO_UNLOCK_FAILED_DESC"),
          variant: "destructive",
        });
        return;
      }
    }
    const trackCount = timer.timeupSoundIds.length;
    const trackIdx =
      trackCount > 0
        ? (previewTrackRef.current === null
            ? timer.timeupTrackIndex
            : previewTrackRef.current) % trackCount
        : 0;
    if (trackCount > 0) {
      previewTrackRef.current = (trackIdx + 1) % trackCount;
    } else {
      previewTrackRef.current = null;
    }
    const trackLabel = trackCount > 0 ? timer.timeupSoundNames[trackIdx] ?? `音效 ${trackIdx + 1}` : null;
    openAlarmAlert({
      title: language === "en" ? "Full-Screen Alarm Test" : "全螢幕鬧鐘測試",
      body: trackLabel
        ? language === "en"
          ? `Track ${trackIdx + 1}/${trackCount} · ${trackLabel} · ${timer.alarmDurationSeconds}s`
          : `試聽第 ${trackIdx + 1}/${trackCount} 首 · ${trackLabel} · ${timer.alarmDurationSeconds} 秒`
        : language === "en"
          ? `Playing ${timer.alarmDurationSeconds}s alarm preview`
          : `試聽全體響鈴 ${timer.alarmDurationSeconds} 秒`,
      isPreview: true,
    });
    ringAlarm("timeup", {
      durationSeconds: timer.alarmDurationSeconds,
      trackIndex: trackIdx,
    });
  };

  const handlePreviewReminderSound = async () => {
    triggerHaptic(8);
    if (isRinging) {
      stopAlarm();
      return;
    }
    if (!audioUnlocked) {
      const ok = await enable();
      void alertReadiness.refresh();
      if (!ok) {
        toast({
          title: t("AUDIO_UNLOCK_FAILED_TITLE"),
          description: t("AUDIO_UNLOCK_FAILED_DESC"),
          variant: "destructive",
        });
        return;
      }
    }
    ringAlarm("reminder");
  };

  const activeCamp = camps.find((c) => c.id === activeCampId);
  const dayTables = tables.filter((table) => (table.day || "Day 1") === selectedDay);
  const activeTable = dayTables.find((table) => table.id === selectedTableId) || dayTables[0];
  const totalRounds = activeTable?.rounds.length ?? 0;
  const currentRoundIndex = Math.max(
    0,
    Math.min(activeCamp?.activeRoundIndex ?? 0, Math.max(0, totalRounds - 1)),
  );
  const suggestedTimer: TimerSuggestion =
    now && schedule
      ? getSuggestedTimerFromSchedule({
          schedule,
          today: localDate(now),
          selectedDayKey: selectedDay,
          nowMinutes: currentMinutesOfDay(now),
        })
      : null;

  const handleApplySuggestedDuration = async () => {
    if (!suggestedTimer || isLocked || suggestedTimer.roundMinutes <= 0) return;
    const targetSeconds = suggestedTimer.roundMinutes * 60;
    setKeypadDigits(secondsToKeypad(targetSeconds));
    const ok = await timer.setDuration(targetSeconds);
    if (ok) {
      toast({ title: `已套用流程建議：${suggestedTimer.roundMinutes} 分` });
    } else {
      toast({
        title: "設定時間失敗",
        description: "無法寫入計時器，請確認網路或權限後重試。",
        variant: "destructive",
      });
    }
  };
  const prevRoundRef = useRef(currentRoundIndex);
  const roundDirectionRef = useRef<1 | -1>(1);
  if (currentRoundIndex !== prevRoundRef.current) {
    roundDirectionRef.current = currentRoundIndex > prevRoundRef.current ? 1 : -1;
    prevRoundRef.current = currentRoundIndex;
  }
  const roundDirection = roundDirectionRef.current;

  useEffect(() => {
    setPortalMounted(true);
    return () => {
      if (addMinuteFeedbackTimerRef.current !== null) {
        window.clearTimeout(addMinuteFeedbackTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (isLocked) {
      setIsKeypadOpen(false);
    }
  }, [isLocked]);

  useEffect(() => {
    setIsOnline(navigator.onLine);
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  const requestWakeLock = useCallback(async () => {
    if (setNativeKeepAwake(true)) {
      setWakeLockFailed(false);
      return;
    }
    if (!("wakeLock" in navigator)) {
      setWakeLockFailed(true);
      return;
    }
    if (!wakeLockRef.current) {
      try {
        const sentinel = await navigator.wakeLock.request("screen");
        wakeLockRef.current = sentinel;
        sentinel.addEventListener("release", () => {
          wakeLockRef.current = null;
        });
        setWakeLockFailed(false);
      } catch (err) {
        console.warn("Wake Lock failed:", err);
        setWakeLockFailed(true);
      }
    }
  }, []);

  const releaseWakeLock = useCallback(() => {
    setNativeKeepAwake(false);
    if (wakeLockRef.current) {
      wakeLockRef.current.release().catch(() => {});
      wakeLockRef.current = null;
    }
  }, []);

  useEffect(() => {
    requestWakeLock();
    const handleVisibility = () => {
      if (document.visibilityState === "visible") requestWakeLock();
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      releaseWakeLock();
    };
  }, [requestWakeLock, releaseWakeLock]);

  useEffect(() => {
    setNow(new Date());
    const interval = setInterval(() => {
      setNow(new Date());
    }, 1000);

    const handleVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        setNow(new Date());
      }
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, []);

  const toggleSaverMode = useCallback(async (enter: boolean) => {
    setIsSaverMode(enter);

    if (enter) {
      applySaverChrome(saverTheme);
    } else {
      restoreThemeColor();
    }

    try {
      const docEl = document.documentElement as HTMLElement & {
        webkitRequestFullscreen?: () => Promise<void>;
      };
      const doc = document as Document & {
        webkitExitFullscreen?: () => Promise<void>;
      };
      if (enter) {
        if (docEl.requestFullscreen) {
          await docEl.requestFullscreen();
        } else if (docEl.webkitRequestFullscreen) {
          await docEl.webkitRequestFullscreen();
        }
      } else if (document.fullscreenElement) {
        if (doc.exitFullscreen) {
          await doc.exitFullscreen();
        } else if (doc.webkitExitFullscreen) {
          await doc.webkitExitFullscreen();
        }
      }
    } catch (e) {
      console.warn("Fullscreen request failed:", e);
    }
  }, [saverTheme]);

  useEffect(() => {
    if (!isSaverMode) return;
    applySaverChrome(saverTheme);
  }, [isSaverMode, saverTheme]);

  useEffect(() => {
    if (!isSaverMode) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isSaverMode]);

  useEffect(() => {
    return () => {
      restoreThemeColor();
    };
  }, []);

  useEffect(() => {
    if (!autoEnterSaverMode || autoEnterHandledRef.current) return;
    autoEnterHandledRef.current = true;
    if (isSaverMode) return;
    toggleSaverMode(true);
  }, [autoEnterSaverMode, isSaverMode, toggleSaverMode]);

  const handleUpdateRound = (index: number) => {
    if (!activeCampId || !onUpdateCamp || !activeTable || !activeTable.rounds.length) return;
    const nextIndex = Math.max(0, Math.min(index, activeTable.rounds.length - 1));
    onUpdateCamp(activeCampId, { activeRoundIndex: nextIndex });
  };

  const testAudio = async () => {
    if (audioUnlocked) {
      disable();
      toast({ title: t("AUDIO_DISABLED_TITLE"), description: t("ALERT_DISABLED_DESC") });
      return;
    }

    const ok = await enable();
    if (ok) {
      toast({ title: t("AUDIO_UNLOCKED_TITLE"), description: t("AUDIO_UNLOCKED_DESC") });
    } else {
      toast({
        title: t("PLAYBACK_FAILED"),
        description: t("ENSURE_RINGER_ON"),
        variant: "destructive",
      });
    }
  };

  const toggleTimer = async () => {
    triggerHaptic(10);
    const ok = await (timer.isRunning ? timer.stop() : timer.start());
    if (!ok) {
      toast({
        title: "操作失敗",
        description: "無法更新計時器狀態，請確認網路或權限後重試。",
        variant: "destructive",
      });
    }
  };

  const resetTimer = async () => {
    const ok = await timer.reset();
    if (ok) {
      toast({ description: t("SUCCESS") });
    } else {
      toast({
        title: "重設失敗",
        description: "無法重設計時器，請確認網路或權限後重試。",
        variant: "destructive",
      });
    }
  };

  const confirmReset = () => {
    setIsConfirmOpen(false);
    if (isLocked) return;
    void resetTimer();
  };

  const handleAddMinute = async () => {
    triggerHaptic(8);
    const nextId = ++addMinuteSeqRef.current;
    setAddMinuteFeedbackId(nextId);
    if (addMinuteFeedbackTimerRef.current !== null) {
      window.clearTimeout(addMinuteFeedbackTimerRef.current);
    }
    addMinuteFeedbackTimerRef.current = window.setTimeout(() => {
      setAddMinuteFeedbackId((current) => (current === nextId ? null : current));
      addMinuteFeedbackTimerRef.current = null;
    }, 420);
    const ok = await timer.addSeconds(60);
    if (ok) {
      toast({ title: "已延長 1 分鐘" });
    } else {
      toast({
        title: "延長失敗",
        description: "無法延長時間，請確認網路或權限後重試。",
        variant: "destructive",
      });
    }
  };

  const pushDigit = useCallback((digit: string) => {
    setKeypadDigits((prev) => {
      const trimmed = (prev + digit).replace(/^0+/, "");
      return (trimmed || "0").slice(-6).padStart(6, "0");
    });
  }, []);

  const popDigit = useCallback(() => {
    setKeypadDigits((prev) => ("0" + prev.slice(0, -1)).slice(-6));
  }, []);

  const applyKeypad = useCallback(
    async (andStart: boolean) => {
      const totalSeconds = keypadToSeconds(keypadDigits);
      if (totalSeconds <= 0) {
        toast({ title: "請輸入大於 0 秒的時間", variant: "destructive" });
        return;
      }
      setKeypadDigits(secondsToKeypad(totalSeconds));
      const ok = await (andStart
        ? timer.startWithDuration(totalSeconds)
        : timer.setDuration(totalSeconds));
      if (!ok) {
        toast({
          title: "設定時間失敗",
          description: "無法寫入計時器，請確認網路或權限後重試。",
          variant: "destructive",
        });
        return;
      }
      if (andStart) {
        toast({ title: `已設為 ${formatTime(totalSeconds)} 並開始倒數` });
      } else {
        toast({ title: `時長已設為 ${formatTime(totalSeconds)}` });
      }
      setIsKeypadOpen(false);
    },
    [keypadDigits, timer, toast],
  );

  // Physical keyboard support: Esc closes saver mode or keypad; digits/Backspace/Enter drive open keypad.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      // 確認視窗開著時，按鍵都歸它；否則 Enter 會同時套用後面的數字鍵盤
      if (isConfirmOpen) return;
      if (event.key === "Escape") {
        if (isSaverMode) {
          toggleSaverMode(false);
          return;
        }
        if (isKeypadOpen) {
          setIsKeypadOpen(false);
          return;
        }
      }

      if (isLocked || !isKeypadOpen || isSaverMode) return;
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName || "";
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

      if (/^[0-9]$/.test(event.key)) {
        event.preventDefault();
        pushDigit(event.key);
      } else if (event.key === "Backspace") {
        event.preventDefault();
        popDigit();
      } else if (event.key === "Enter") {
        event.preventDefault();
        applyKeypad(true);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isConfirmOpen, isSaverMode, isKeypadOpen, isLocked, toggleSaverMode, pushDigit, popDigit, applyKeypad]);

  const isCritical = timer.remaining <= 180 && timer.remaining > 0;
  const isFinished = timer.phase === "finished";
  const progress = isFinished ? 0 : Math.max(0, Math.min(1, timer.remaining / (timer.duration || 1)));
  const clockLabel = now ? now.toLocaleTimeString("zh-TW", { hour12: false }) : "--:--:--";
  const driftSeconds = Math.round(offsetMs / 1000);
  const hasClockDrift = lastSyncedAt !== null && Math.abs(offsetMs) >= 2000;
  const syncStatusBadge = !isOnline ? (
    <span className="inline-flex items-center rounded-full bg-tonal-alert-soft px-2 py-0.5 text-xs font-medium text-tonal-on-alert-soft">
      離線
    </span>
  ) : syncError ? (
    <span
      title={syncError}
      className="inline-flex items-center rounded-full bg-amber-500/15 px-2 py-0.5 text-xs font-medium text-amber-800 dark:text-amber-300"
    >
      時間未同步
    </span>
  ) : hasClockDrift ? (
    <span
      title="裝置與伺服器時鐘差距"
      className="inline-flex items-center rounded-full bg-surface-container-high px-2 py-0.5 text-xs font-medium tabular-nums text-muted-foreground"
    >
      時差 {driftSeconds > 0 ? `+${driftSeconds}` : driftSeconds}s
    </span>
  ) : null;

  const statusLabel = isFinished
    ? t("TIME_UP")
    : isCritical
      ? "最後倒數"
      : timer.isRunning
        ? t("RUNNING")
        : t("STANDBY");

  const audioStatusLabel =
    readiness === "ready"
      ? t("AUDIO_UNLOCKED")
      : readiness === "needs-gesture"
        ? t("AUDIO_NEEDS_GESTURE")
        : t("AUDIO_LOCKED");

  const mainDialRadius = 122;
  const mainDialCircumference = 2 * Math.PI * mainDialRadius;
  const mainDialOffset = mainDialCircumference * (1 - progress);

  const saverRadius = 146;
  const saverCircumference = 2 * Math.PI * saverRadius;
  const saverOffset = saverCircumference * (1 - progress);

  const renderRoundCard = () => (
    <TonalCard className="p-5 sm:p-6 flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-[15px] font-medium text-foreground">
            {isLocked ? "本輪小隊動向" : "闖關輪次"}
          </h3>
          {activeTable ? (
            <p className="text-xs text-muted-foreground tabular-nums mt-0.5 truncate">
              {activeTable.title || `${selectedDay} 輪替表`}
              {totalRounds > 0 ? ` · 第 ${currentRoundIndex + 1} / ${totalRounds} 輪` : ""}
            </p>
          ) : (
            <p className="text-xs text-muted-foreground mt-0.5">尚無當日輪替表</p>
          )}
        </div>

        {!isLocked && activeTable && totalRounds > 0 && (
          <div className="flex items-center gap-1.5 shrink-0">
            <TonalPillButton
              size="icon"
              variant="tonal"
              aria-label="上一輪"
              disabled={currentRoundIndex <= 0}
              onClick={() => handleUpdateRound(currentRoundIndex - 1)}
              className="h-10 w-10"
            >
              <ChevronLeft className="h-5 w-5" aria-hidden="true" />
            </TonalPillButton>
            <TonalPillButton
              size="icon"
              variant="tonal"
              aria-label="下一輪"
              disabled={currentRoundIndex >= totalRounds - 1}
              onClick={() => handleUpdateRound(currentRoundIndex + 1)}
              className="h-10 w-10"
            >
              <ChevronRight className="h-5 w-5" aria-hidden="true" />
            </TonalPillButton>
          </div>
        )}
      </div>

      {!isLocked && dayTables.length > 1 && activeTable && (
        <select
          aria-label="計時闖關表"
          value={activeTable.id}
          onChange={(e) => setSelectedTableId(e.target.value)}
          className="h-11 md:h-10 w-full rounded-full bg-surface-container-high px-4 text-base md:text-sm text-foreground tabular-nums focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
        >
          {dayTables.map((table) => (
            <option key={table.id} value={table.id}>
              {table.title || "闖關表"}
            </option>
          ))}
        </select>
      )}

      {activeTable && activeTable.rounds[currentRoundIndex] ? (
        <div className="overflow-hidden">
          <AnimatePresence mode="wait" initial={false} custom={roundDirection}>
            <m.div
              key={`${activeTable.id}-${currentRoundIndex}`}
              custom={roundDirection}
              variants={{
                enter: (dir: number) => ({
                  x: prefersReducedMotion ? 0 : dir * 14,
                  opacity: 0,
                }),
                center: {
                  x: 0,
                  opacity: 1,
                },
                exit: (dir: number) => ({
                  x: prefersReducedMotion ? 0 : dir * -14,
                  opacity: 0,
                }),
              }}
              initial="enter"
              animate="center"
              exit="exit"
              transition={{ duration: prefersReducedMotion ? 0 : 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="grid grid-cols-1 lg:grid-cols-2 lg:gap-x-8 divide-y lg:divide-y-0 divide-foreground/[0.08]"
            >
              {activeTable.teamOrders.map((team, idx) => {
                const stop = rotationStop(activeTable, team, currentRoundIndex);
                const isRest = !stop.station;
                const stopText = `${stop.label}${!stop.station && stop.detail ? `（${stop.detail}）` : ""}`;
                return (
                  <div
                    key={team.id}
                    className={cn(
                      "flex items-center justify-between gap-3 py-2.5 text-[13px]",
                      idx >= 2 && "lg:border-t lg:border-foreground/[0.08]",
                    )}
                  >
                    <span className="shrink-0 whitespace-nowrap text-foreground">{team.name}</span>
                    <span
                      title={stopText}
                      className={cn(
                        "min-w-0 font-medium tabular-nums truncate text-right",
                        isRest ? "text-muted-foreground" : "text-tonal-primary",
                      )}
                    >
                      {stopText}
                    </span>
                  </div>
                );
              })}
            </m.div>
          </AnimatePresence>
        </div>
      ) : (
        <p className="text-[13px] text-muted-foreground py-2">
          請先於「闖關」分頁建立當日輪替表，即可同步切換輪次。
        </p>
      )}
    </TonalCard>
  );

  const openKeypad = () => {
    setKeypadDigits(secondsToKeypad(timer.duration));
    setIsKeypadOpen(true);
  };

  return (
    <div className="w-full max-w-[1040px] mx-auto pt-2 pb-[calc(10rem+env(safe-area-inset-bottom))] md:pb-10 space-y-4">
      {/* Unified single-row PageHeader (replaces orphan ActionBar on timer tab; no export button) */}
      <PageHeader
        data-testid="admin-action-bar"
        title={t("NAV_TIMER")}
        subtitle={clockLabel}
        actions={
          <>
            <div data-testid="timer-audio-status" className="shrink-0">
              <TonalPillButton
                data-testid="timer-audio-toggle"
                variant={audioUnlocked ? "ok" : "tonal"}
                size="sm"
                onClick={testAudio}
                aria-label={audioStatusLabel}
                className={cn(
                  // 還要點一下才會響：開場前一定要被看到
                  !audioUnlocked &&
                    (readiness === "needs-gesture"
                      ? "bg-amber-500/15 font-semibold text-amber-800 ring-1 ring-amber-500/60 hover:bg-amber-500/25 dark:text-amber-300"
                      : "bg-amber-500/10 text-amber-800 ring-1 ring-amber-500/35 hover:bg-amber-500/20 dark:text-amber-300"),
                )}
              >
                {audioUnlocked ? (
                  <Volume2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                ) : (
                  <VolumeX className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                )}
                <span>{audioStatusLabel}</span>
              </TonalPillButton>
            </div>

            <TonalPillButton
              variant="tonal"
              size="icon"
              onClick={() => toggleSaverMode(true)}
              aria-label={t("SAVER_MODE")}
              title={t("SAVER_MODE")}
              className="bg-surface-container hover:bg-surface-container-high"
            >
              <Moon className="h-4 w-4" aria-hidden="true" />
            </TonalPillButton>
          </>
        }
      />

      {/* Compact day selector & clock sync status (visible on both mobile and desktop) */}
      <div className="flex flex-wrap items-center justify-between gap-2 -mt-1">
        {onSelectDay ? (
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label="計時日期"
                data-testid="timer-day-selector"
                className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-surface-container px-3 text-xs font-medium text-foreground hover:bg-surface-container-high transition-transform duration-150 ease-camp-enter motion-safe:active:scale-[0.97] motion-reduce:transition-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current focus-visible:ring-offset-2 tabular-nums"
              >
                <Calendar className="size-3.5 text-tonal-primary" aria-hidden="true" />
                <span>{selectedDay}</span>
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" sideOffset={6} className="w-44 rounded-2xl border border-foreground/10 bg-surface-container shadow-xl p-1.5">
              <div className="px-3 py-1 text-xs font-medium text-muted-foreground mb-0.5">
                {language === "en" ? "Switch Day" : "切換日期"}
              </div>
              {dayOptions.map((d) => {
                const count = tables.filter((table) => (table.day || "Day 1") === d).length;
                const active = selectedDay === d;
                return (
                  <DropdownMenuItem
                    key={d}
                    onSelect={() => onSelectDay(d)}
                    className={cn(
                      "flex min-h-[36px] items-center justify-between rounded-xl px-3 py-1.5 text-xs cursor-pointer tabular-nums",
                      active && "bg-tonal-primary-soft text-tonal-on-primary-soft font-semibold focus:bg-tonal-primary-soft focus:text-tonal-on-primary-soft",
                    )}
                  >
                    <span>{d}</span>
                    <span className={cn("text-xs", active ? "text-tonal-on-primary-soft/80" : "text-muted-foreground")}>
                      {count > 0 ? (language === "en" ? `${count}` : `${count} 張`) : (language === "en" ? "None" : "尚無")}
                    </span>
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <span className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full bg-surface-container px-3 text-xs font-medium text-muted-foreground tabular-nums">
            <Calendar className="size-3.5 text-tonal-primary" aria-hidden="true" />
            <span>{selectedDay}</span>
          </span>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2">
          <span className="sm:hidden text-xs text-muted-foreground tabular-nums">{clockLabel}</span>
          <button
            type="button"
            data-testid="timer-setup-guide-trigger"
            onClick={() => {
              triggerHaptic(6);
              void alertReadiness.refresh();
              setIsSetupGuideOpen(true);
            }}
            className={cn(
              "inline-flex min-h-11 sm:min-h-8 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-transform duration-150 motion-safe:active:scale-[0.97] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary",
              alertReadiness.allReady
                ? "bg-tonal-ok-soft text-tonal-on-ok-soft hover:brightness-95"
                : "bg-amber-500/15 text-amber-800 ring-1 ring-amber-500/40 hover:bg-amber-500/20 dark:text-amber-300",
            )}
          >
            {alertReadiness.allReady ? (
              <>
                <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
                <span>{language === "en" ? "Alerts ready" : "通知與鬧鐘已就緒"}</span>
              </>
            ) : (
              <>
                <BellRing className="size-3.5 shrink-0" aria-hidden="true" />
                <span>
                  {language === "en"
                    ? `Setup alerts (${alertReadiness.missingEssentialCount} left)`
                    : `鬧鐘與通知設定 · 尚缺 ${alertReadiness.missingEssentialCount} 項`}
                </span>
              </>
            )}
          </button>
          {wakeLockFailed && (
            <span
              title="瀏覽器未支援或拒絕螢幕恆亮，建議手動延長螢幕逾時"
              className="inline-flex items-center rounded-full bg-surface-container-high px-2 py-0.5 text-xs font-medium text-muted-foreground"
            >
              螢幕可能自動休眠
            </span>
          )}
          {syncStatusBadge}
        </div>
      </div>

      {/* Primary Two-Column Desktop / Single-Column Mobile Workspace (center single card when right pane is empty) */}
      <div
        className={cn(
          "grid grid-cols-1 gap-5 items-stretch",
          !isLocked || (activeTable && activeTable.rounds[currentRoundIndex])
            ? "md:grid-cols-2"
            : "mx-auto max-w-[500px]",
        )}
      >
        {/* Google Clock 8.1/9.x Single Active Timer Card */}
        <TonalCard
          tone={isFinished ? "alert" : "default"}
          className="px-6 pt-5 pb-6 sm:px-7 flex flex-col justify-between"
        >
          <div className="flex items-center justify-between gap-2">
            <span
              className={cn(
                "text-[13px] font-medium tabular-nums truncate",
                isFinished ? "text-tonal-on-alert-soft" : "text-muted-foreground",
              )}
            >
              {formatDurationLabel(timer.duration)}
              {totalRounds > 0 ? (language === "en" ? ` · Round ${currentRoundIndex + 1}` : ` · 第 ${currentRoundIndex + 1} 輪`) : ""}
            </span>

            {!isLocked ? (
              <button
                type="button"
                data-testid="timer-keypad-toggle"
                aria-label={isKeypadOpen ? "收合數字鍵盤" : "設定新時間"}
                title={isKeypadOpen ? "收合數字鍵盤" : "設定新時間"}
                onClick={() => (isKeypadOpen ? setIsKeypadOpen(false) : openKeypad())}
                className={cn(
                  "h-11 w-11 md:h-9 md:w-9 rounded-full inline-flex items-center justify-center cursor-pointer transition-transform duration-150 ease-camp-enter motion-safe:active:scale-[0.94] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary",
                  isFinished
                    ? "bg-black/10 text-tonal-on-alert-soft hover:bg-black/15"
                    : "bg-surface-container-high text-foreground hover:bg-surface-container-hover",
                )}
              >
                {isKeypadOpen ? (
                  <X className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <Plus className="h-4 w-4" aria-hidden="true" />
                )}
              </button>
            ) : (
              <span
                className={cn(
                  "text-xs font-medium",
                  isFinished
                    ? "text-tonal-on-alert-soft"
                    : isCritical
                      ? "text-tonal-alert"
                      : "text-muted-foreground",
                )}
              >
                {statusLabel}
              </span>
            )}
          </div>

          {suggestedTimer && suggestedTimer.roundMinutes > 0 && (
            <div
              data-testid="timer-schedule-suggestion"
              className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs"
            >
              {!isLocked ? (
                <button
                  type="button"
                  onClick={handleApplySuggestedDuration}
                  className={cn(
                    "inline-flex h-7 items-center rounded-full px-3 text-xs font-medium tabular-nums cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary",
                    isFinished
                      ? "bg-black/10 text-tonal-on-alert-soft hover:bg-black/15"
                      : "bg-tonal-primary-soft text-tonal-on-primary-soft hover:brightness-95 dark:hover:brightness-110",
                  )}
                >
                  流程建議：{suggestedTimer.roundMinutes} 分
                </button>
              ) : (
                <span
                  className={cn(
                    "inline-flex h-7 items-center rounded-full px-3 text-xs font-medium tabular-nums",
                    isFinished
                      ? "bg-black/10 text-tonal-on-alert-soft"
                      : "bg-surface-container-high text-muted-foreground",
                  )}
                >
                  流程建議：{suggestedTimer.roundMinutes} 分
                </span>
              )}
              {suggestedTimer.whistleRule?.trim() && (
                <span
                  className={cn(
                    "truncate max-w-full",
                    isFinished ? "text-tonal-on-alert-soft/90" : "text-muted-foreground",
                  )}
                >
                  {suggestedTimer.whistleRule.trim()}
                </span>
              )}
            </div>
          )}

          {/* Solid circular SVG ring with bare Reset icon inside */}
          <div className="relative flex items-center justify-center mx-auto my-5 sm:my-6 w-[256px] h-[256px] sm:w-[272px] sm:h-[272px]">
            <svg viewBox="0 0 264 264" className="w-full h-full -rotate-90" aria-hidden="true">
              <circle
                cx="132"
                cy="132"
                r={mainDialRadius}
                fill="none"
                strokeWidth="9"
                className={isFinished ? "stroke-current opacity-15" : "stroke-surface-container-high"}
              />
              <circle
                cx="132"
                cy="132"
                r={mainDialRadius}
                fill="none"
                strokeWidth="9"
                strokeLinecap="round"
                strokeDasharray={mainDialCircumference}
                strokeDashoffset={mainDialOffset}
                className={cn(
                  "transition-none",
                  isFinished
                    ? "stroke-current timer-finished-alert"
                    : isCritical
                      ? "stroke-tonal-alert"
                      : "stroke-tonal-primary",
                )}
              />
            </svg>

            <AnimatePresence>
              {addMinuteFeedbackId !== null && (
                <m.span
                  key={addMinuteFeedbackId}
                  aria-hidden="true"
                  initial={prefersReducedMotion ? { opacity: 1, y: 0 } : { opacity: 1, y: 0, scale: 0.92 }}
                  animate={prefersReducedMotion ? { opacity: 0, y: 0 } : { opacity: 0, y: -14, scale: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: prefersReducedMotion ? 0.15 : 0.42, ease: [0.22, 1, 0.36, 1] }}
                  className="pointer-events-none select-none absolute top-9 z-10 rounded-full bg-tonal-primary px-2.5 py-0.5 text-xs font-semibold tabular-nums text-tonal-on-primary shadow-sm"
                >
                  +1:00
                </m.span>
              )}
            </AnimatePresence>

            <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-6">
              <div
                data-testid="timer-remaining"
                className={cn(
                  "tabular-nums font-medium leading-none tracking-[-0.025em] text-[52px] sm:text-[60px]",
                  isFinished
                    ? "text-tonal-on-alert-soft timer-finished-alert"
                    : isCritical
                      ? "text-tonal-alert"
                      : "text-foreground",
                )}
              >
                <TimerDigits seconds={timer.remaining} />
              </div>

              {!isLocked && (
                <button
                  type="button"
                  data-testid="timer-reset"
                  aria-label="重設時間"
                  title="重設時間"
                  onClick={() => setIsConfirmOpen(true)}
                  className={cn(
                    "mt-4 h-11 w-11 rounded-full inline-flex items-center justify-center cursor-pointer transition-transform duration-150 ease-camp-enter motion-safe:active:scale-[0.94] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary",
                    isFinished
                      ? "text-tonal-on-alert-soft hover:bg-black/10"
                      : "text-foreground hover:bg-surface-container-high",
                  )}
                >
                  <RotateCcw className="h-5 w-5" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>

          {isRinging && (
            <button
              type="button"
              data-testid="timer-stop-alarm"
              onClick={() => {
                triggerHaptic(10);
                stopAlarm();
              }}
              className={cn(
                "mb-3 flex min-h-12 w-full items-center justify-center gap-2 rounded-full px-5 text-sm font-semibold cursor-pointer",
                "transition-[transform,opacity] duration-150 active:scale-[0.97] hover:opacity-90 motion-reduce:transition-none",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary",
                isFinished
                  ? "bg-tonal-on-alert-soft text-tonal-alert-soft"
                  : "bg-tonal-alert text-white dark:text-background",
              )}
            >
              <BellOff className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>關閉鬧鐘</span>
            </button>
          )}

          {!isLocked ? (
            <div data-testid="timer-console" className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  data-testid="timer-add-minute"
                  onClick={handleAddMinute}
                  className={cn(
                    "h-[60px] rounded-full text-base font-medium tabular-nums cursor-pointer",
                    "transition-[background-color,transform] duration-150 active:scale-[0.96] motion-reduce:transition-none",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary",
                    isFinished
                      ? "bg-black/10 text-tonal-on-alert-soft hover:bg-black/15"
                      : "bg-surface-container-high text-foreground hover:bg-surface-container-hover",
                  )}
                >
                  +1:00
                </button>

                <button
                  type="button"
                  data-testid="timer-start"
                  aria-label={timer.isRunning ? "暫停倒數" : "開始倒數"}
                  onClick={toggleTimer}
                  className={cn(
                    "h-[60px] inline-flex items-center justify-center cursor-pointer",
                    "transition-[opacity,transform,background-color,filter] duration-150 ease-out active:scale-[0.96] active:brightness-95 hover:opacity-90 motion-reduce:transition-none motion-reduce:active:scale-100",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary focus-visible:ring-offset-2 focus-visible:ring-offset-surface-container",
                    timer.isRunning ? "rounded-[20px]" : "rounded-full",
                    isFinished
                      ? "bg-tonal-on-alert-soft text-tonal-alert-soft"
                      : "bg-tonal-primary text-tonal-on-primary",
                  )}
                >
                  {timer.isRunning ? (
                    <Pause className="h-6 w-6 fill-current" aria-hidden="true" />
                  ) : isFinished ? (
                    <Square className="h-5 w-5 fill-current" aria-hidden="true" />
                  ) : (
                    <Play className="h-6 w-6 fill-current" aria-hidden="true" />
                  )}
                </button>
              </div>

              <div
                data-testid="timer-alarm-duration-group"
                className={cn(
                  "rounded-2xl px-3.5 py-3 space-y-2.5",
                  isFinished ? "bg-black/10" : "bg-surface-container-high/70",
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <span
                      className={cn(
                        "block text-xs font-medium",
                        isFinished ? "text-tonal-on-alert-soft" : "text-muted-foreground",
                      )}
                    >
                      時間到響鈴（全體同步）
                    </span>
                    <span
                      className={cn(
                        "block text-xs tabular-nums truncate mt-0.5",
                        isFinished ? "text-tonal-on-alert-soft/80" : "text-muted-foreground",
                      )}
                    >
                      {timer.timeupSoundIds.length > 0
                        ? `${timer.timeupSoundIds.length} 首輪播 · 本輪第 ${timer.timeupTrackIndex + 1} 首（${timer.timeupSoundNames[timer.timeupTrackIndex] ?? ""}）`
                        : "系統預設警報聲（可上傳多首輪播）"}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      data-testid="timer-timeup-sound-manage"
                      onClick={() => {
                        triggerHaptic(6);
                        setIsTimeupSoundOpen(true);
                      }}
                      className={cn(
                        "inline-flex min-h-8 items-center gap-1 rounded-full px-2.5 text-xs font-semibold cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary",
                        isFinished
                          ? "bg-tonal-on-alert-soft/15 text-tonal-on-alert-soft hover:bg-tonal-on-alert-soft/25"
                          : "bg-surface-container text-foreground hover:bg-surface-container-hover",
                      )}
                    >
                      <Mic className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{t("TIMEUP_SOUND_MANAGE")}</span>
                    </button>
                    <button
                      type="button"
                      data-testid="timer-alarm-preview"
                      onClick={handlePreviewAlarm}
                      className={cn(
                        "inline-flex min-h-8 items-center gap-1 rounded-full px-3 text-xs font-semibold cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary",
                        isRinging
                          ? "bg-tonal-alert text-white dark:text-background hover:opacity-90"
                          : isFinished
                            ? "bg-tonal-on-alert-soft/15 text-tonal-on-alert-soft hover:bg-tonal-on-alert-soft/25"
                            : "bg-surface-container text-foreground hover:bg-surface-container-hover",
                      )}
                    >
                      {isRinging ? (
                        <>
                          <BellOff className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>停止</span>
                        </>
                      ) : (
                        <>
                          <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>試聽</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                <div
                  role="group"
                  aria-label="時間到響鈴秒數"
                  className="grid grid-cols-5 gap-1.5"
                >
                  {ALARM_DURATION_OPTIONS.map((sec) => {
                    const selected = timer.alarmDurationSeconds === sec;
                    return (
                      <button
                        key={sec}
                        type="button"
                        aria-pressed={selected}
                        data-testid={`timer-alarm-duration-${sec}`}
                        onClick={() => handleSetAlarmDuration(sec)}
                        className={cn(
                          "min-h-11 md:min-h-9 rounded-full text-xs font-semibold tabular-nums cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary",
                          selected
                            ? isFinished
                              ? "bg-tonal-on-alert-soft text-tonal-alert-soft"
                              : "bg-tonal-primary-soft text-tonal-on-primary-soft"
                            : isFinished
                              ? "bg-black/10 text-tonal-on-alert-soft hover:bg-black/15"
                              : "bg-surface-container text-foreground hover:bg-surface-container-hover",
                        )}
                      >
                        {sec}秒
                      </button>
                    );
                  })}
                </div>
              </div>

              <div
                data-testid="timer-reminder-sound-group"
                className={cn(
                  "rounded-2xl px-3.5 py-3 flex items-center justify-between gap-2.5",
                  isFinished ? "bg-black/10" : "bg-surface-container-high/70",
                )}
              >
                <div className="min-w-0">
                  <div
                    className={cn(
                      "text-xs font-medium",
                      isFinished ? "text-tonal-on-alert-soft" : "text-muted-foreground",
                    )}
                  >
                    {t("REMINDER_SOUND_LABEL")}
                  </div>
                  <div
                    className={cn(
                      "text-sm font-semibold truncate mt-0.5",
                      isFinished ? "text-tonal-on-alert-soft" : "text-foreground",
                    )}
                  >
                    {timer.reminderSoundName || t("REMINDER_SOUND_DEFAULT")}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    data-testid="timer-reminder-preview"
                    onClick={handlePreviewReminderSound}
                    aria-label={isRinging ? "停止試聽" : "試聽剩 3 分鐘音效"}
                    className={cn(
                      "inline-flex min-h-11 min-w-11 sm:min-h-8 sm:min-w-8 items-center justify-center rounded-full cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary",
                      isRinging
                        ? "bg-tonal-alert text-white dark:text-background hover:opacity-90"
                        : isFinished
                          ? "bg-tonal-on-alert-soft/15 text-tonal-on-alert-soft hover:bg-tonal-on-alert-soft/25"
                          : "bg-surface-container text-foreground hover:bg-surface-container-hover",
                    )}
                  >
                    {isRinging ? (
                      <BellOff className="h-3.5 w-3.5" aria-hidden="true" />
                    ) : (
                      <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                  </button>
                  <button
                    type="button"
                    data-testid="timer-reminder-sound-manage"
                    onClick={() => {
                      triggerHaptic(6);
                      setIsReminderSoundOpen(true);
                    }}
                    className={cn(
                      "inline-flex min-h-11 sm:min-h-8 items-center gap-1.5 rounded-full px-3 text-xs font-semibold cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary",
                      isFinished
                        ? "bg-tonal-on-alert-soft/15 text-tonal-on-alert-soft hover:bg-tonal-on-alert-soft/25"
                        : "bg-surface-container text-foreground hover:bg-surface-container-hover",
                    )}
                  >
                    <Mic className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{t("REMINDER_SOUND_MANAGE")}</span>
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <p
              className={cn(
                "text-center text-[13px] py-1",
                isFinished ? "text-tonal-on-alert-soft" : "text-muted-foreground",
              )}
            >
              {isFinished ? "本輪已結束，準備換關" : "唯讀同步顯示"}
            </p>
          )}
        </TonalCard>

        {/* Desktop Right Pane: Keypad Panel (when open) or Round Card */}
        <div className="min-w-0 flex flex-col gap-5">
          {!isLocked && isKeypadOpen && (
            <m.div
              initial={prefersReducedMotion ? false : { opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={prefersReducedMotion ? { duration: 0 } : M3_SPRING_DEFAULT_SPATIAL}
              className="hidden md:block"
            >
              <TonalCard className="px-6 pt-3.5 pb-4">
                <div className="flex items-center justify-between mb-3">
                  <span className="text-[13px] font-medium text-muted-foreground">設定新計時</span>
                  <TonalPillButton
                    variant="tonal"
                    size="sm"
                    onClick={() => setIsKeypadOpen(false)}
                  >
                    收合鍵盤
                  </TonalPillButton>
                </div>
                <KeypadBody
                  keypadDigits={keypadDigits}
                  compact
                  activeTable={activeTable}
                  currentRoundIndex={currentRoundIndex}
                  suggestedTimer={suggestedTimer}
                  onDigit={pushDigit}
                  onBackspace={popDigit}
                  onClear={() => setKeypadDigits("000000")}
                  onPreset={(sec) => setKeypadDigits(secondsToKeypad(sec))}
                  onApplyOnly={() => applyKeypad(false)}
                  onApplyAndStart={() => applyKeypad(true)}
                  onUpdateRound={handleUpdateRound}
                />
              </TonalCard>
            </m.div>
          )}

          {/* Locked / Crew read-only round view */}
          {isLocked && activeTable && activeTable.rounds[currentRoundIndex] && renderRoundCard()}

          {/* Admin unlocked controls when keypad is closed on desktop (and always rendered on mobile) */}
          {!isLocked && !isKeypadOpen && (
            <div data-testid="timer-round-console">{renderRoundCard()}</div>
          )}

          {/* Keep mobile round card visible even if keypad sheet is open */}
          {!isLocked && isKeypadOpen && (
            <div className="md:hidden">{renderRoundCard()}</div>
          )}
        </div>
      </div>

      {/* Mobile Persistent BottomSheet with slide-down drag & animation */}
      {!isLocked && (
        <BottomSheet
          open={isKeypadOpen}
          onClose={() => setIsKeypadOpen(false)}
          ariaLabel="設定新計時"
        >
          <KeypadBody
            keypadDigits={keypadDigits}
            activeTable={activeTable}
            currentRoundIndex={currentRoundIndex}
            suggestedTimer={suggestedTimer}
            onDigit={pushDigit}
            onBackspace={popDigit}
            onClear={() => setKeypadDigits("000000")}
            onPreset={(sec) => setKeypadDigits(secondsToKeypad(sec))}
            onApplyOnly={() => applyKeypad(false)}
            onApplyAndStart={() => applyKeypad(true)}
            onUpdateRound={handleUpdateRound}
          />
        </BottomSheet>
      )}

      <ResponsiveSheetDialog
        open={isConfirmOpen && !isLocked}
        onOpenChange={setIsConfirmOpen}
        title="重設計時器？"
      >
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            目前剩餘 {formatTime(timer.remaining)}。重設後會回到 {formatTime(timer.duration)}，所有人的畫面會一起更新。
          </p>
          <div className="grid grid-cols-2 gap-2">
            <TonalPillButton
              variant="tonal"
              className="h-11"
              onClick={() => setIsConfirmOpen(false)}
            >
              取消
            </TonalPillButton>
            <TonalPillButton
              variant="primary"
              className="h-11"
              data-testid="timer-reset-confirm"
              onClick={confirmReset}
            >
              確認重設
            </TonalPillButton>
          </div>
        </div>
      </ResponsiveSheetDialog>

      <TimerSetupGuideDialog
        open={isSetupGuideOpen}
        onOpenChange={setIsSetupGuideOpen}
        readinessState={alertReadiness}
      />

      {!isLocked && (
        <>
          <ReminderSoundDialog
            slot="reminder"
            open={isReminderSoundOpen}
            onOpenChange={setIsReminderSoundOpen}
          />
          <ReminderSoundDialog
            slot="timeup"
            open={isTimeupSoundOpen}
            onOpenChange={setIsTimeupSoundOpen}
          />
        </>
      )}

      <TimerSetupNudge
        readinessState={alertReadiness}
        suppressed={isSaverMode || isSetupGuideOpen || isReminderSoundOpen || isTimeupSoundOpen}
        onStartSetup={() => setIsSetupGuideOpen(true)}
      />

      {/* OLED Night / Daylight High-Contrast Saver Overlay */}
      {portalMounted &&
        isSaverMode &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t("SAVER_MODE")}
            className={cn(
              "fixed inset-0 z-[9999] flex flex-col items-center justify-between px-6 py-8 select-none",
              saverTheme === "daylight"
                ? "bg-white text-slate-950"
                : "bg-black text-slate-200",
            )}
            style={{
              paddingTop: "max(1.5rem, env(safe-area-inset-top))",
              paddingBottom: "max(1.5rem, env(safe-area-inset-bottom))",
            }}
          >
            <div className="w-full max-w-5xl flex items-center justify-between gap-2">
              <span
                className={cn(
                  "text-sm font-medium tabular-nums truncate",
                  saverTheme === "daylight" ? "text-slate-700" : "text-slate-400",
                )}
              >
                {activeTable && totalRounds > 0
                  ? `第 ${currentRoundIndex + 1} 輪 · ${activeTable.title || selectedDay}`
                  : t("SAVER_MODE")}
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  aria-pressed={saverTheme === "daylight"}
                  onClick={() =>
                    setSaverTheme((prev) => (prev === "oled" ? "daylight" : "oled"))
                  }
                  className={cn(
                    "inline-flex items-center gap-1.5 h-11 px-3.5 rounded-full text-sm font-medium transition-transform duration-150 ease-camp-enter motion-safe:active:scale-[0.97] motion-reduce:transition-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current focus-visible:ring-offset-2",
                    saverTheme === "daylight"
                      ? "bg-slate-900 text-white hover:bg-slate-800"
                      : "bg-white/10 text-slate-100 hover:bg-white/15",
                  )}
                >
                  {saverTheme === "daylight" ? (
                    <>
                      <Moon className="h-4 w-4" aria-hidden="true" />
                      <span>夜間</span>
                    </>
                  ) : (
                    <>
                      <Sun className="h-4 w-4" aria-hidden="true" />
                      <span>日照</span>
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => toggleSaverMode(false)}
                  className={cn(
                    "inline-flex items-center gap-2 h-11 px-4 rounded-full text-sm font-medium transition-transform duration-150 ease-camp-enter motion-safe:active:scale-[0.97] motion-reduce:transition-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current focus-visible:ring-offset-2",
                    saverTheme === "daylight"
                      ? "bg-slate-200 text-slate-950 hover:bg-slate-300"
                      : "bg-white/10 text-slate-100 hover:bg-white/15",
                  )}
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                  <span>關閉（Esc）</span>
                </button>
              </div>
            </div>

            <div
              className="relative flex items-center justify-center my-auto"
              style={{ width: "min(82vw, 360px)", height: "min(82vw, 360px)" }}
            >
              <svg viewBox="0 0 320 320" className="w-full h-full -rotate-90" aria-hidden="true">
                <circle
                  cx="160"
                  cy="160"
                  r={saverRadius}
                  fill="none"
                  stroke={saverTheme === "daylight" ? "rgba(15,23,42,0.14)" : "rgba(255,255,255,0.12)"}
                  strokeWidth={saverTheme === "daylight" ? "10" : "7"}
                />
                <circle
                  cx="160"
                  cy="160"
                  r={saverRadius}
                  fill="none"
                  stroke={
                    saverTheme === "daylight"
                      ? isCritical || isFinished
                        ? "#B91C1C"
                        : "#C2410C"
                      : isCritical || isFinished
                        ? "#FFB4AB"
                        : "#FFB58A"
                  }
                  strokeWidth={saverTheme === "daylight" ? "10" : "7"}
                  strokeLinecap="round"
                  strokeDasharray={saverCircumference}
                  strokeDashoffset={saverOffset}
                  className={cn(
                    "transition-none",
                    isFinished && "timer-finished-alert",
                  )}
                />
              </svg>

              <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-6">
                <span
                  className={cn(
                    "text-sm font-medium mb-2",
                    isCritical || isFinished
                      ? saverTheme === "daylight"
                        ? "text-red-700 font-semibold"
                        : "text-[#FFB4AB]"
                      : saverTheme === "daylight"
                        ? "text-slate-700"
                        : "text-slate-400",
                  )}
                >
                  {statusLabel}
                </span>
                <div
                  data-testid="timer-saver-remaining"
                  className={cn(
                    "tabular-nums font-medium leading-none tracking-[-0.03em]",
                    isFinished && "timer-finished-alert",
                    isCritical || isFinished
                      ? saverTheme === "daylight"
                        ? "text-red-700 font-bold"
                        : "text-[#FFB4AB]"
                      : saverTheme === "daylight"
                        ? "text-slate-950 font-bold"
                        : "text-slate-200",
                  )}
                  style={{ fontSize: "clamp(3.25rem, 14vw, 5.25rem)" }}
                >
                  <TimerDigits seconds={timer.remaining} />
                </div>
                <span
                  className={cn(
                    "mt-4 text-[13px] tabular-nums",
                    saverTheme === "daylight" ? "text-slate-700" : "text-slate-400",
                  )}
                >
                  {audioUnlocked ? t("AUDIO_UNLOCKED") : t("AUDIO_LOCKED")} · {clockLabel}
                </span>
              </div>
            </div>

            <div className="flex flex-col items-center gap-3">
              {isRinging && (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(10);
                    stopAlarm();
                  }}
                  className={cn(
                    "inline-flex min-h-12 items-center gap-2 rounded-full px-6 text-sm font-semibold cursor-pointer transition-[transform,opacity] duration-150 hover:opacity-90 motion-safe:active:scale-[0.97] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current focus-visible:ring-offset-2",
                    saverTheme === "daylight"
                      ? "bg-red-700 text-white"
                      : "bg-[#FFB4AB] text-[#690005]",
                  )}
                >
                  <BellOff className="h-4 w-4" aria-hidden="true" />
                  <span>關閉鬧鐘</span>
                </button>
              )}
              <div
                className={cn(
                  "text-center text-[13px]",
                  saverTheme === "daylight" ? "text-slate-700" : "text-slate-400",
                )}
              >
                請按右上角「關閉」或 Esc 離開（已停用雙擊避免誤觸）
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
}
