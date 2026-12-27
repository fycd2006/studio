import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  TIMER_FCM_TOPIC,
  buildTimerPushPayload,
  computeTimerPushOptions,
  validateFcmToken,
  validateTimerPushInput,
} from "../../src/lib/timer-push";

describe("計時器 FCM 推播驗證與格式", () => {
  it("validateTimerPushInput 接受合法的 start / extend / stop / reset", () => {
    const start = validateTimerPushInput({
      action: "start",
      roundKey: 1_800_000_000_000,
      targetEndTime: 1_800_000_300_000,
      durationSeconds: 300,
      alarmDurationSeconds: 10,
    });
    assert.deepEqual(start, {
      action: "start",
      roundKey: 1_800_000_000_000,
      targetEndTime: 1_800_000_300_000,
      durationSeconds: 300,
      alarmDurationSeconds: 10,
      trackIndex: 0,
    });

    const withTrack = validateTimerPushInput({
      action: "start",
      roundKey: 1_800_000_000_000,
      targetEndTime: 1_800_000_300_000,
      durationSeconds: 300,
      alarmDurationSeconds: 10,
      trackIndex: 5,
    });
    assert.equal(withTrack?.trackIndex, 5);

    const stop = validateTimerPushInput({ action: "stop" });
    assert.deepEqual(stop, {
      action: "stop",
      roundKey: 0,
      targetEndTime: 0,
      durationSeconds: 0,
      alarmDurationSeconds: 5,
      trackIndex: 0,
    });

    const clamped = validateTimerPushInput({
      action: "extend",
      targetEndTime: 1_800_000_600_000,
      durationSeconds: 600,
      alarmDurationSeconds: 999,
    });
    assert.equal(clamped?.alarmDurationSeconds, 60);
    assert.equal(clamped?.roundKey, 1_800_000_600_000);
  });

  it("validateTimerPushInput 拒絕無效動作、負數或缺少截止時刻", () => {
    assert.equal(validateTimerPushInput(null), null);
    assert.equal(validateTimerPushInput({ action: "boom" }), null);
    assert.equal(validateTimerPushInput({ action: "start", targetEndTime: 0, durationSeconds: 300 }), null);
    assert.equal(validateTimerPushInput({ action: "start", targetEndTime: 1000, durationSeconds: 0 }), null);
    assert.equal(validateTimerPushInput({ action: "extend", targetEndTime: 1000, durationSeconds: -10 }), null);
    assert.equal(validateTimerPushInput({ action: "start", targetEndTime: 1000, durationSeconds: 999999 }), null);
  });

  it("buildTimerPushPayload 僅輸出純字串計時欄位，不含任何多餘個資", () => {
    const payload = buildTimerPushPayload(
      {
        action: "start",
        roundKey: 123,
        targetEndTime: 456,
        durationSeconds: 300,
        alarmDurationSeconds: 5,
        trackIndex: 2,
      },
      789,
    );
    assert.equal(TIMER_FCM_TOPIC, "camp_timer_broadcast");
    assert.deepEqual(payload, {
      action: "start",
      roundKey: "123",
      targetEndTime: "456",
      durationSeconds: "300",
      alarmDurationSeconds: "5",
      trackIndex: "2",
      sentAtMs: "789",
    });
    assert.ok(Object.values(payload).every((v) => typeof v === "string"));
  });

  it("computeTimerPushOptions 僅對 start/extend 用 high 且 TTL 至少 5 分鐘", () => {
    assert.deepEqual(
      computeTimerPushOptions({
        action: "start",
        roundKey: 1,
        targetEndTime: 2,
        durationSeconds: 60,
        alarmDurationSeconds: 5,
        trackIndex: 0,
      }),
      { priority: "high", ttlMs: 300_000 },
    );
    assert.deepEqual(
      computeTimerPushOptions({
        action: "extend",
        roundKey: 1,
        targetEndTime: 2,
        durationSeconds: 2400,
        alarmDurationSeconds: 5,
        trackIndex: 1,
      }),
      { priority: "high", ttlMs: 2_400_000 },
    );
    assert.deepEqual(
      computeTimerPushOptions({
        action: "start",
        roundKey: 1,
        targetEndTime: 2,
        durationSeconds: 7200,
        alarmDurationSeconds: 5,
        trackIndex: 2,
      }),
      { priority: "high", ttlMs: 3_600_000 },
    );
    assert.deepEqual(
      computeTimerPushOptions({
        action: "stop",
        roundKey: 0,
        targetEndTime: 0,
        durationSeconds: 0,
        alarmDurationSeconds: 5,
        trackIndex: 0,
      }),
      { priority: "normal", ttlMs: 300_000 },
    );
    assert.deepEqual(
      computeTimerPushOptions({
        action: "reset",
        roundKey: 0,
        targetEndTime: 0,
        durationSeconds: 0,
        alarmDurationSeconds: 5,
        trackIndex: 0,
      }),
      { priority: "normal", ttlMs: 300_000 },
    );
  });

  it("validateFcmToken 會拒絕空字串、空白與超長 token", () => {
    assert.equal(validateFcmToken("abc123:XYZ_token-1"), "abc123:XYZ_token-1");
    assert.equal(validateFcmToken("  "), null);
    assert.equal(validateFcmToken("has space"), null);
    assert.equal(validateFcmToken("a".repeat(5000)), null);
    assert.equal(validateFcmToken(123), null);
  });
});
