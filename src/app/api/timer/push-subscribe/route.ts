import { NextResponse } from "next/server";
import { memberAdmin } from "@/lib/member-admin";
import { isEmulatorEnabled } from "@/firebase/emulator";
import { TIMER_FCM_TOPIC, validateFcmToken } from "@/lib/timer-push";

const fail = (error: string, status: number) =>
  NextResponse.json({ error }, { status });

export async function POST(request: Request) {
  const token = request.headers
    .get("authorization")
    ?.match(/^Bearer (.+)$/)?.[1];
  if (!token) return fail("請重新登入", 401);

  const body = await request.json().catch(() => null);
  const fcmToken = validateFcmToken(body?.token);
  const action = body?.action === "unsubscribe" ? "unsubscribe" : "subscribe";
  if (!fcmToken) return fail("無效的裝置推播憑證", 400);

  if (isEmulatorEnabled()) {
    return NextResponse.json({ ok: true, skipped: "emulator" });
  }

  let admin: ReturnType<typeof memberAdmin>;
  try {
    admin = memberAdmin();
  } catch {
    console.error("[timer/push-subscribe] Firebase Admin credentials unavailable");
    return fail("伺服器的 Firebase 憑證未就緒", 503);
  }

  const identity = await admin.auth.verifyIdToken(token).catch(() => null);
  if (!identity?.uid) return fail("請重新登入", 401);

  try {
    await admin.checkCredentials();
  } catch {
    console.error("[timer/push-subscribe] Firebase Admin credential check failed");
    return fail("伺服器的 Firebase 憑證未就緒", 503);
  }

  try {
    if (action === "unsubscribe") {
      await admin.messaging.unsubscribeFromTopic([fcmToken], TIMER_FCM_TOPIC);
      return NextResponse.json({ ok: true, action });
    }

    const profile = (await admin.db.collection("users").doc(identity.uid).get()).data();
    if (profile?.status !== "active") {
      return fail("僅啟用中的營隊成員可接收計時通知", 403);
    }

    await admin.messaging.subscribeToTopic([fcmToken], TIMER_FCM_TOPIC);
    return NextResponse.json({ ok: true, action });
  } catch (err) {
    console.error("[timer/push-subscribe] FCM topic update failed:", err);
    return fail("更新推播訂閱失敗", 502);
  }
}
