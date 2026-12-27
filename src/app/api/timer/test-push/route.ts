import { NextResponse } from "next/server";
import { memberAdmin } from "@/lib/member-admin";
import { isEmulatorEnabled } from "@/firebase/emulator";
import { validateFcmToken } from "@/lib/timer-push";

const fail = (error: string, status: number) =>
  NextResponse.json({ error }, { status });

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function POST(request: Request) {
  const token = request.headers
    .get("authorization")
    ?.match(/^Bearer (.+)$/)?.[1];
  if (!token) return fail("請重新登入", 401);

  const body = await request.json().catch(() => null);
  const fcmToken = validateFcmToken(body?.token);
  if (!fcmToken) return fail("尚未取得裝置推播憑證（FCM Token），請重新開啟 App 後重試。", 400);

  const rawDelay = typeof body?.delaySeconds === "number" && Number.isFinite(body.delaySeconds)
    ? body.delaySeconds
    : 5;
  const delaySeconds = Math.max(0, Math.min(8, Math.round(rawDelay)));

  if (isEmulatorEnabled()) {
    return NextResponse.json({ ok: true, skipped: "emulator" });
  }

  let admin: ReturnType<typeof memberAdmin>;
  try {
    admin = memberAdmin();
  } catch {
    console.error("[timer/test-push] Firebase Admin credentials unavailable");
    return fail("伺服器的 Firebase 憑證未就緒，請聯絡管理員。", 503);
  }

  const identity = await admin.auth.verifyIdToken(token).catch(() => null);
  if (!identity?.uid) return fail("請重新登入", 401);

  try {
    await admin.checkCredentials();
  } catch {
    console.error("[timer/test-push] Firebase Admin credential check failed");
    return fail("伺服器的 Firebase 憑證未就緒，請聯絡管理員。", 503);
  }

  try {
    const profile = (await admin.db.collection("users").doc(identity.uid).get()).data();
    if (profile?.status !== "active") {
      return fail("僅啟用中的營隊成員可測試推播", 403);
    }

    if (delaySeconds > 0) {
      await sleep(delaySeconds * 1000);
    }

    await admin.messaging.send({
      token: fcmToken,
      data: {
        action: "test",
        sentAtMs: String(Date.now()),
        title: "背景推播測試成功！",
        body: "即使關掉 App 一段時間，手機也能準時喚醒通知與鬧鐘。",
      },
      android: {
        priority: "high",
        ttl: 300_000,
      },
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error("[timer/test-push] FCM test send failed:", err);
    return fail("推播發送失敗，請確認 Firebase Cloud Messaging 已啟用與網路連線。", 502);
  }
}
