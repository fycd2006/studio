"use client";

import { detectBrowserEnv } from "@/lib/browser-env";
import {
  FEEDBACK_API, FEEDBACK_PATH, FEEDBACK_TRACE_AGE, FEEDBACK_TRACE_LIMIT,
  feedbackActions, feedbackCodePattern, feedbackFramePattern, feedbackIdPattern,
  type FeedbackContext, type FeedbackReport, type FeedbackStep,
} from "@/lib/feedback";

const TRACE_KEY = "camp:feedback-trace";
const QUEUE_PREFIX = "camp:feedback-pending:";
const QUEUE_LIMIT = 8;
const PENDING_MAX_AGE = 24 * 60 * 60 * 1000;
const HOME_CHECKPOINT = "camp:foreground-home";
const HOME_RECOVERY_WINDOW = 90_000;
let checkedRecovery = false;
let checkpointId: string | undefined;
let context: FeedbackContext | undefined;
let previous: FeedbackContext | undefined;
let lastSaved = 0;
let flushTimer: number | undefined;
let sending = false;
const recentErrors = new Map<string, number>();
const inMemoryQueue = new Map<string, FeedbackReport>();

function readLocal(key: string) {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}

function writeLocal(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Keep reporting available when storage is blocked or full.
  }
}

function pageName(path: string): FeedbackStep["page"] {
  if (path === "/") return "home";
  if (path === "/login") return "login";
  if (path === "/plans") return "plans";
  if (path.startsWith("/plans/")) return "plan-editor";
  if (path.startsWith("/admin")) return "admin";
  if (path === "/settings") return "settings";
  if (path === "/history") return "history";
  return "other";
}

function newContext(path: string): FeedbackContext {
  const env = detectBrowserEnv();
  const environment = env.isIOS
    ? env.isStandalonePwa ? "ios-installed" : env.isInAppBrowser ? "ios-webview" : "ios-browser"
    : env.isAndroid ? env.isInAppBrowser ? "android-webview" : "android-browser" : "other";
  return {
    version: process.env.NEXT_PUBLIC_APP_VERSION || "dev",
    build: process.env.NEXT_PUBLIC_BUILD_ID || "dev",
    page: pageName(path),
    environment,
    iosVersion: env.isIOS ? (navigator.userAgent.match(/(?:CPU (?:iPhone )?OS|iPhone OS) (\d+(?:_\d+){0,2})/i)?.[1] || "").replace(/_/g, ".") : "",
    app: env.inAppName || (env.isSafari ? "Safari" : ""),
    trace: [],
  };
}

function currentContext() {
  if (!context) {
    previous = readLocal(TRACE_KEY) ?? undefined;
    context = newContext(location.pathname);
  }
  return context;
}

function recentTrace(value: FeedbackContext | undefined) {
  const cutoff = Date.now() - FEEDBACK_TRACE_AGE;
  return Array.isArray(value?.trace)
    ? value.trace.filter(step => step.at >= cutoff).slice(-FEEDBACK_TRACE_LIMIT)
    : [];
}

export function feedbackContext(preferPrevious: boolean | undefined, includeTrace: boolean): FeedbackContext {
  const current = currentContext();
  const priorTrace = recentTrace(previous);
  const currentTrace = recentTrace(current);
  const usePrior = Boolean(previous && priorTrace.length &&
    (preferPrevious ?? currentTrace.every(step => step.action === "open")));
  const selected = usePrior ? previous! : current;
  return { ...selected, trace: includeTrace ? (usePrior ? priorTrace : currentTrace) : [] };
}

export function hasPreviousFeedbackTrace() {
  currentContext();
  return recentTrace(previous).length > 0;
}

function flushTrace() {
  if (flushTimer !== undefined) window.clearTimeout(flushTimer);
  flushTimer = undefined;
  if (!context?.trace.length || location.pathname === FEEDBACK_PATH) return;
  if (context.trace.every(step => step.action === "open") && recentTrace(previous).some(step => step.action !== "open")) return;
  lastSaved = Date.now();
  writeLocal(TRACE_KEY, context);
  const last = context.trace.at(-1);
  if (location.pathname === "/" && last?.page === "home" && last.action !== "open" && document.visibilityState === "visible") {
    try {
      checkpointId ??= newFeedbackId();
      sessionStorage.setItem(HOME_CHECKPOINT, JSON.stringify({
        id: checkpointId, kind: "home-reload", at: last.at, context: { ...context, trace: recentTrace(context) },
      } satisfies FeedbackReport));
    } catch {
      // Some embedded browsers disable session storage.
    }
  }
}

function clearHomeCheckpoint() {
  checkpointId = undefined;
  try { sessionStorage.removeItem(HOME_CHECKPOINT); } catch { /* Storage unavailable. */ }
}

export function recoverHomeReload() {
  if (checkedRecovery) return;
  checkedRecovery = true;
  try {
    const raw = sessionStorage.getItem(HOME_CHECKPOINT);
    if (!raw) return;
    const navigation = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
    const saved: FeedbackReport = JSON.parse(raw);
    const age = Date.now() - saved.at;
    if (location.pathname === "/" && navigation?.type === "reload" &&
        saved.kind === "home-reload" && feedbackIdPattern.test(saved.id) &&
        saved.context?.page === "home" && recentTrace(saved.context).length && age >= 0 && age <= HOME_RECOVERY_WINDOW) {
      enqueueReport(saved);
    }
  } catch {
    // Storage or navigation timing may be unavailable after a process restart.
  } finally {
    clearHomeCheckpoint();
  }
}

export function recordFeedbackStep(action: FeedbackStep["action"], path = location.pathname) {
  if (action === "open" && path !== "/") clearHomeCheckpoint();
  if (path === FEEDBACK_PATH) return;
  const current = currentContext();
  const at = Date.now();
  const page = pageName(path);
  const trace = current.trace;
  const last = trace.at(-1);
  current.page = page;
  if (last?.page === page && last.action === action && at - last.at < 1250 && action !== "open") {
    last.count = Math.min(999, last.count + 1);
    last.at = at;
  } else {
    trace.push({ at, page, action, count: 1 });
    if (trace.length > FEEDBACK_TRACE_LIMIT) trace.shift();
  }
  if (action === "open" || (last?.action === "open" && page === "home") || at - lastSaved >= 300) flushTrace();
  else flushTimer ??= window.setTimeout(flushTrace, 300);
}

export function feedbackClick(event: MouseEvent) {
  const target = event.target instanceof Element
    ? event.target.closest("a,button,[role='button'],[data-feedback-action]")
    : null;
  if (!target || (target instanceof HTMLAnchorElement && target.origin === location.origin && target.pathname === FEEDBACK_PATH)) return;
  const label = target.getAttribute("data-feedback-action") as FeedbackStep["action"] | null;
  recordFeedbackStep(label && feedbackActions.includes(label) ? label : "tap");
}

export function newFeedbackId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, "0")).join("");
}

export async function sendFeedback(report: FeedbackReport) {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 12_000);
  try {
    const result = await fetch(FEEDBACK_API, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(report),
      credentials: "omit",
      keepalive: true,
      signal: controller.signal,
    });
    const body = await result.json().catch(() => null);
    if (result.ok && body?.id === report.id) return { ok: true as const };
    return {
      ok: false as const,
      retry: result.ok || result.status >= 500 || result.status === 408,
      error: typeof body?.error === "string" ? body.error : "伺服器未確認收到回報，請重試",
    };
  } catch {
    return { ok: false as const, retry: true, error: "連線未完成，請確認網路後重試" };
  } finally {
    window.clearTimeout(timer);
  }
}

function pendingReports() {
  const reports = new Map(inMemoryQueue);
  try {
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(QUEUE_PREFIX)) continue;
      const id = key.slice(QUEUE_PREFIX.length);
      if (!feedbackIdPattern.test(id)) continue;
      const stored = readLocal(key) as FeedbackReport | null;
      if (stored?.id === id) reports.set(id, stored);
    }
  } catch {
    // Fall back to the current document's queue.
  }
  const all = [...reports.values()].sort((a, b) => b.at - a.at);
  const latest = all.filter(report => Date.now() - report.at < PENDING_MAX_AGE).slice(0, QUEUE_LIMIT);
  const kept = new Set(latest.map(report => report.id));
  for (const report of all) {
    if (!kept.has(report.id)) removePending(report.id);
  }
  return latest.reverse();
}

function removePending(id: string) {
  inMemoryQueue.delete(id);
  try {
    localStorage.removeItem(QUEUE_PREFIX + id);
  } catch {
    // The in-memory copy has already been removed.
  }
}

export async function flushFeedbackReports() {
  if (sending || navigator.onLine === false) return;
  sending = true;
  try {
    for (const report of pendingReports()) {
      const result = await sendFeedback(report);
      if (!result.ok && result.retry) break;
      removePending(report.id);
    }
  } finally {
    sending = false;
  }
}

export function flushFeedbackOnHide(event: Event) {
  if (event.type === "pagehide" || document.visibilityState === "hidden") {
    flushTrace();
    clearHomeCheckpoint();
  }
  void flushFeedbackReports();
}

function ownFrame(url: string, line?: number, column?: number) {
  try {
    const parsed = new URL(url, location.origin);
    if (parsed.origin !== location.origin) return "";
    const frame = parsed.pathname + (line && column ? `:${line}:${column}` : "");
    return feedbackFramePattern.test(frame) && frame.length <= 200 ? frame : "";
  } catch {
    return "";
  }
}

export function captureClientFeedback(
  kind: Exclude<FeedbackReport["kind"], "manual">,
  error?: unknown,
  frame?: { url: string; line?: number; column?: number },
) {
  try {
    queueClientFeedback(kind, error, frame);
  } catch {
    // A failure in error collection must not interrupt the original operation.
  }
}

function queueClientFeedback(
  kind: Exclude<FeedbackReport["kind"], "manual">,
  error?: unknown,
  frame?: { url: string; line?: number; column?: number },
) {
  if (typeof window === "undefined" || location.pathname === FEEDBACK_PATH) return;
  const info = error && typeof error === "object" ? error as { name?: unknown; code?: unknown; stack?: unknown } : {};
  const candidate = typeof info.code === "string" ? info.code : info.name;
  const code = typeof candidate === "string" && feedbackCodePattern.test(candidate) ? candidate : undefined;
  const frames = new Set<string>();
  if (frame) {
    const safe = ownFrame(frame.url, frame.line, frame.column);
    if (safe) frames.add(safe);
  }
  if (typeof info.stack === "string") {
    const stack = info.stack.slice(0, 10_000);
    for (const entry of stack.matchAll(/(https?:\/\/[^\s()@]+?\/_next\/static\/[^\s()@]+?\.js):(\d+):(\d+)/g)) {
      if (frames.size >= 5) break;
      const safe = ownFrame(entry[1], Number(entry[2]), Number(entry[3]));
      if (safe) frames.add(safe);
    }
  }
  if (kind === "resource" && frames.size === 0) return;
  const current = currentContext();
  const at = Date.now();
  const key = [kind, current.page, code, ...frames].join("|");
  for (const [signature, seen] of recentErrors) {
    if (at - seen >= 60_000) recentErrors.delete(signature);
  }
  if (recentErrors.has(key) || recentErrors.size >= QUEUE_LIMIT) return;
  recentErrors.set(key, at);
  const report: FeedbackReport = {
    id: newFeedbackId(), at, kind,
    context: { ...current, page: pageName(location.pathname), trace: recentTrace(current).map(step => ({ ...step })) },
    ...(code ? { code } : {}),
    ...(frames.size ? { frames: [...frames] } : {}),
  };
  enqueueReport(report);
}

function enqueueReport(report: FeedbackReport) {
  inMemoryQueue.set(report.id, report);
  writeLocal(QUEUE_PREFIX + report.id, report);
  pendingReports();
  void flushFeedbackReports();
}
