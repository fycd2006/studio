import type { LessonPlan } from "@/types/plan";

/**
 * 已經送出、但訂閱還沒把它送回來的欄位。
 *
 * 為什麼需要：lessonPlans 是整個集合一起訂閱的，**任何人改任何一份教案**，
 * 編輯器都會收到一次新的 plan。那次重繪會讓 PlanEditor 把還在等 debounce 的內容
 * 立刻送出（flushPendingUpdates 的清理函式），而手上這份 plan 仍是舊的；
 * 直接套用會蓋掉剛打的字，要等自己的寫入繞回來才恢復，中間按的鍵就不見了。
 */
export interface SentUpdates {
  planId: string;
  fields: Partial<LessonPlan>;
  sentAt: number;
}

/** 保護期上限。寫入失敗時不會有回覆，不能讓沒存進去的內容一直擋住雲端版本。 */
export const SENT_TTL_MS = 10_000;

export function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  // Firestore 回傳的 map 欄位順序可能和送出時不同，所以不能比 JSON 字串
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  return [...keys].every((key) => sameValue(left[key], right[key]));
}

export function trackSent(
  sent: SentUpdates | null,
  planId: string,
  updates: Partial<LessonPlan>,
  now: number,
): SentUpdates {
  const fields: Partial<LessonPlan> = { ...(sent?.planId === planId ? sent.fields : {}), ...updates };
  // updatedAt 會在寫入時換成新的時間，永遠等不到相同的值
  delete fields.updatedAt;
  return { planId, fields, sentAt: now };
}

/** 收到新的 plan 時，留下還沒被反映的欄位；全部反映或過期就回傳 null。 */
export function settleSent(sent: SentUpdates | null, plan: LessonPlan, now: number): SentUpdates | null {
  if (!sent || sent.planId !== plan.id || now - sent.sentAt > SENT_TTL_MS) return null;
  const fields = Object.fromEntries(
    Object.entries(sent.fields).filter(
      ([key, value]) => value !== undefined && !sameValue(value, plan[key as keyof LessonPlan]),
    ),
  ) as Partial<LessonPlan>;
  return Object.keys(fields).length > 0 ? { ...sent, fields } : null;
}

export type FieldResults = ReadonlyMap<string, { sequence: number; ok: boolean }>;

export function recordWrite(
  previous: FieldResults,
  fields: readonly string[],
  sequence: number,
  ok: boolean,
): FieldResults {
  const next = new Map(previous);
  for (const field of fields) {
    if ((next.get(field)?.sequence ?? -1) < sequence) {
      next.set(field, { sequence, ok });
    }
  }
  return next;
}

export function hasFailedWrite(results: FieldResults): boolean {
  return [...results.values()].some(result => !result.ok);
}

export function canMarkSaved(
  sequence: number,
  current: number,
  writes: number,
  pending: Partial<LessonPlan>,
  dirtyEditors: number,
  results: FieldResults,
): boolean {
  return sequence === current && writes === 0 && Object.keys(pending).length === 0
    && dirtyEditors === 0 && !hasFailedWrite(results);
}
