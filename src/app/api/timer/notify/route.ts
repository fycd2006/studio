import { NextResponse } from "next/server";
import { memberAdmin } from "@/lib/member-admin";
import { isEmulatorEnabled } from "@/firebase/emulator";
import {
  TIMER_FCM_TOPIC,
  buildTimerPushPayload,
  computeTimerPushOptions,
  validateTimerPushInput,
} from "@/lib/timer-push";

const fail = (error: string, status: number) =>
  NextResponse.json({ error }, { status });

export async function POST(request: Request) {
  const token = request.headers
    .get("authorization")
    ?.match(/^Bearer (.+)$/)?.[1];
  if (!token) return fail("請重新登入", 401);

  const body = await request.json().catch(() => null);
  const input = validateTimerPushInput(body);
  if (!input) return fail("計時推播資料格式不正確", 400);

  if (isEmulatorEnabled()) {
    return NextResponse.json({ ok: true, skipped: "emulator" });
  }

  let admin: ReturnType<typeof memberAdmin>;
  try {
    admin = memberAdmin();
  } catch {
    console.error("[timer/notify] Firebase Admin credentials unavailable");
    return fail("伺服器的 Firebase 憑證未就緒", 503);
  }

  const identity = await admin.auth.verifyIdToken(token).catch(() => null);
  if (!identity?.uid) return fail("請重新登入", 401);

  try {
    await admin.checkCredentials();
  } catch {
    console.error("[timer/notify] Firebase Admin credential check failed");
    return fail("伺服器的 Firebase 憑證未就緒", 503);
  }

  try {
    const profile = (await admin.db.collection("users").doc(identity.uid).get()).data();
    if (profile?.status !== "active" || profile?.role !== "admin") {
      return fail("僅管理員可發送計時推播", 403);
    }

    const { priority, ttlMs } = computeTimerPushOptions(input);
    await admin.messaging.send({
      topic: TIMER_FCM_TOPIC,
      data: buildTimerPushPayload(input),
      android: {
        priority,
        ttl: ttlMs,
      },
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[timer/notify] FCM send failed:", err);
    return fail("發送計時推播失敗", 502);
  }
}
