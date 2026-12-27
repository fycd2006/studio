/**
 * 計時器 FCM 背景推播的純函式契約與驗證邏輯（前後端共用，不含任何個資）。
 */

export const TIMER_FCM_TOPIC = "camp_timer_broadcast";

export const TIMER_PUSH_ACTIONS = ["start", "extend", "stop", "reset"] as const;
export type TimerPushAction = (typeof TIMER_PUSH_ACTIONS)[number];

export interface TimerPushInput {
  action: TimerPushAction;
  roundKey: number;
  targetEndTime: number;
  durationSeconds: number;
  alarmDurationSeconds: number;
  trackIndex: number;
}

const MAX_DURATION_SECONDS = 24 * 60 * 60;
const MIN_ALARM_SECONDS = 1;
const MAX_ALARM_SECONDS = 60;
const MAX_FCM_TOKEN_LENGTH = 4096;
const MIN_PUSH_TTL_MS = 300_000; // 5 minutes
const MAX_PUSH_TTL_MS = 3_600_000; // 1 hour

function isFiniteNonNegative(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

/**
 * 驗證 `POST /api/timer/notify` 的請求主體。無效時回傳 `null`。
 */
export function validateTimerPushInput(raw: unknown): TimerPushInput | null {
  if (!raw || typeof raw !== "object") return null;
  const obj = raw as Record<string, unknown>;
  const action = obj.action;
  if (typeof action !== "string" || !TIMER_PUSH_ACTIONS.includes(action as TimerPushAction)) {
    return null;
  }

  const typedAction = action as TimerPushAction;
  const durationSeconds = obj.durationSeconds ?? 0;
  const alarmDurationSeconds = obj.alarmDurationSeconds ?? 5;
  const targetEndTime = obj.targetEndTime ?? 0;
  const roundKey = obj.roundKey ?? targetEndTime;
  const rawTrackIndex = obj.trackIndex;

  if (
    !isFiniteNonNegative(durationSeconds) ||
    durationSeconds > MAX_DURATION_SECONDS ||
    !isFiniteNonNegative(alarmDurationSeconds) ||
    !isFiniteNonNegative(targetEndTime) ||
    !isFiniteNonNegative(roundKey)
  ) {
    return null;
  }

  if (
    rawTrackIndex !== undefined &&
    (typeof rawTrackIndex !== "number" || !Number.isFinite(rawTrackIndex))
  ) {
    return null;
  }
  const normalizedTrackIndex =
    typeof rawTrackIndex === "number" ? Math.max(0, Math.min(99, Math.round(rawTrackIndex))) : 0;

  const clampedAlarm = Math.min(
    MAX_ALARM_SECONDS,
    Math.max(MIN_ALARM_SECONDS, Math.round(alarmDurationSeconds || 5)),
  );

  if (typedAction === "start" || typedAction === "extend") {
    if (targetEndTime <= 0 || durationSeconds <= 0) return null;
  }

  return {
    action: typedAction,
    roundKey: Math.round(roundKey),
    targetEndTime: Math.round(targetEndTime),
    durationSeconds: Math.round(durationSeconds),
    alarmDurationSeconds: clampedAlarm,
    trackIndex: normalizedTrackIndex,
  };
}

/**
 * 決定 FCM Android 推播優先級與 TTL：
 * - 僅 `start` / `extend` 使用 `priority: "high"`（會立即顯示通知），避免 `stop` / `reset`
 *   這類不顯示通知的靜默更新觸發 Google Play Services 自動降權。
 * - `ttlMs` 至少 5 分鐘（最長對齊該回合時長，上限 1 小時），避免 Doze 短暫延遲時被丟棄。
 */
export function computeTimerPushOptions(input: TimerPushInput): {
  priority: "high" | "normal";
  ttlMs: number;
} {
  if (input.action === "start" || input.action === "extend") {
    return {
      priority: "high",
      ttlMs: Math.max(MIN_PUSH_TTL_MS, Math.min(MAX_PUSH_TTL_MS, input.durationSeconds * 1000)),
    };
  }
  return {
    priority: "normal",
    ttlMs: MIN_PUSH_TTL_MS,
  };
}

/**
 * 轉換為 FCM Android data-only payload（所有欄位必須為字串，不含任何成員個資）。
 */
export function buildTimerPushPayload(
  input: TimerPushInput,
  sentAtMs: number = Date.now(),
): Record<string, string> {
  return {
    action: input.action,
    roundKey: String(input.roundKey),
    targetEndTime: String(input.targetEndTime),
    durationSeconds: String(input.durationSeconds),
    alarmDurationSeconds: String(input.alarmDurationSeconds),
    trackIndex: String(input.trackIndex),
    sentAtMs: String(Math.round(sentAtMs)),
  };
}

/**
 * 驗證 FCM 裝置 token 格式。
 */
export function validateFcmToken(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > MAX_FCM_TOKEN_LENGTH || /\s/.test(trimmed)) {
    return null;
  }
  return trimmed;
}
