import { createHash, randomUUID } from "node:crypto";
import { isIP } from "node:net";
import { FieldPath } from "firebase-admin/firestore";
import { z } from "zod";
import {
  FEEDBACK_DESCRIPTION_LIMIT, FEEDBACK_TRACE_LIMIT, feedbackActions, feedbackCategories,
  feedbackCodePattern, feedbackFramePattern, feedbackIdPattern, feedbackKinds, feedbackPages,
  type FeedbackReport,
} from "@/lib/feedback";
import { memberAdmin } from "@/lib/member-admin";

const MAX_BODY_BYTES = 12 * 1024;
const PAGE_SIZE = 25;
const timestamp = z.number().int().positive().max(8_640_000_000_000_000);
const response = (body: object, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

const reportSchema = z.object({
  id: z.string().regex(feedbackIdPattern),
  at: timestamp,
  kind: z.enum(feedbackKinds),
  context: z.object({
    version: z.string().regex(/^[\w.+-]{1,32}$/),
    build: z.string().regex(/^[\w.+-]{1,64}$/),
    page: z.enum(feedbackPages),
    environment: z.enum(["ios-webview", "ios-browser", "ios-installed", "android-webview", "android-browser", "other"]),
    iosVersion: z.string().regex(/^(?:\d{1,3}(?:\.\d{1,3}){0,2})?$/),
    app: z.string().max(32).regex(/^[\p{L}\p{N} .()-]*$/u),
    trace: z.array(z.object({
      at: timestamp,
      page: z.enum(feedbackPages),
      action: z.enum(feedbackActions),
      count: z.number().int().min(1).max(999),
    }).strict()).max(FEEDBACK_TRACE_LIMIT),
  }).strict(),
  category: z.enum(feedbackCategories).optional(),
  description: z.string().trim().min(1).max(FEEDBACK_DESCRIPTION_LIMIT).optional(),
  code: z.string().regex(feedbackCodePattern).optional(),
  frames: z.array(z.string().max(200).regex(feedbackFramePattern)).max(5).optional(),
}).strict().refine(report => report.kind === "manual"
  ? Boolean(report.category && report.description && report.code === undefined && report.frames === undefined)
  : report.category === undefined && report.description === undefined);

async function readReport(request: Request) {
  const reader = request.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder();
  let bytes = 0;
  let data = "";
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > MAX_BODY_BYTES) {
      await reader.cancel().catch(() => {});
      return null;
    }
    data += decoder.decode(value, { stream: true });
  }
  return reportSchema.safeParse(JSON.parse(data + decoder.decode()));
}

const collectionName = process.env.VERCEL_ENV === "preview" ? "feedbackReportsPreview" : "feedbackReports";
type Quota = { day: number; salt: string; total: number; sources: Record<string, number> };

export async function POST(request: Request) {
  if (request.headers.get("origin") !== new URL(request.url).origin ||
      request.headers.get("sec-fetch-site") === "cross-site") {
    return response({ error: "請從本站送出回報" }, 403);
  }
  if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") {
    return response({ error: "回報格式不正確" }, 415);
  }
  const parsed = await readReport(request).catch(() => null);
  if (!parsed?.success) return response({ error: "回報格式不正確或超出長度" }, 400);

  try {
    const { db } = memberAdmin();
    const report: FeedbackReport = parsed.data;
    const ref = db.collection(collectionName).doc(report.id);
    const manual = report.kind === "manual";
    const quotaRef = db.collection("feedbackQuota").doc(collectionName + (manual ? "-manual" : "-auto"));
    const receivedAt = Date.now();
    const day = Math.floor(receivedAt / 86_400_000);
    const forwarded = process.env.VERCEL === "1" ? request.headers.get("x-vercel-forwarded-for") : null;
    const address = forwarded && isIP(forwarded) ? forwarded : "shared";
    const saved = await db.runTransaction(async tx => {
      const existing = await tx.get(ref);
      if (existing.exists) return true;

      const previous = (await tx.get(quotaRef)).data() as Quota | undefined;
      const quota: Quota = previous?.day === day
        ? previous
        : { day, salt: randomUUID(), total: 0, sources: {} };
      const source = createHash("sha256").update(quota.salt + address).digest("hex");
      const count = quota.sources[source] ?? 0;
      if (quota.total >= (manual ? 150 : 400) || count >= (manual ? 20 : 30)) return false;

      quota.total++;
      quota.sources[source] = count + 1;
      tx.set(quotaRef, quota);
      tx.create(ref, { ...report, receivedAt });
      return true;
    });
    return saved
      ? response({ id: report.id }, 201)
      : response({ error: "已達今日回報上限，請稍後再試" }, 429);
  } catch {
    console.error("[feedback] Could not store report");
    return response({ error: "回報暫時無法儲存，請稍後重試" }, 503);
  }
}

export async function GET(request: Request) {
  const token = request.headers.get("authorization")?.match(/^Bearer (.+)$/)?.[1];
  if (!token) return response({ error: "請重新登入" }, 401);
  const before = new URL(request.url).searchParams.get("before");
  if (before && !feedbackIdPattern.test(before)) return response({ error: "無效的分頁位置" }, 400);

  try {
    const { auth, db } = memberAdmin();
    const identity = await auth.verifyIdToken(token, true).catch(() => null);
    if (!identity) return response({ error: "請重新登入" }, 401);
    const member = (await db.collection("users").doc(identity.uid).get()).data();
    if (member?.status !== "active" || member.role !== "admin") {
      return response({ error: "僅開放營隊管理員查看" }, 403);
    }
    const reports = db.collection(collectionName);
    let query = reports.orderBy("receivedAt", "desc").orderBy(FieldPath.documentId(), "desc");
    if (before) {
      const cursor = await reports.doc(before).get();
      if (!cursor.exists) return response({ error: "找不到分頁位置" }, 400);
      query = query.startAfter(cursor);
    }
    const page = await query.limit(PAGE_SIZE + 1).get();
    const records = page.docs.slice(0, PAGE_SIZE).map(doc => doc.data());
    return response({ records, next: page.size > PAGE_SIZE ? records.at(-1)?.id : null });
  } catch {
    console.error("[feedback] Could not read reports");
    return response({ error: "暫時無法讀取回報紀錄" }, 503);
  }
}
