import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFAULT_ALARM_DURATION_SECONDS,
  REMINDER_BEEP_OFFSETS_MS,
  buildAlarmSchedule,
  computeNativeAlarmTimestamps,
  normalizeAlarmDuration,
} from "../../src/lib/timer-state";

describe("鬧鐘響鈴排程與秒數正規化", () => {
  it("normalizeAlarmDuration 會將無效值退回預設 5 秒，並夾在 1..60 秒", () => {
    assert.equal(normalizeAlarmDuration(undefined), DEFAULT_ALARM_DURATION_SECONDS);
    assert.equal(normalizeAlarmDuration(null), DEFAULT_ALARM_DURATION_SECONDS);
    assert.equal(normalizeAlarmDuration(Number.NaN), DEFAULT_ALARM_DURATION_SECONDS);
    assert.equal(normalizeAlarmDuration(0), 1);
    assert.equal(normalizeAlarmDuration(-5), 1);
    assert.equal(normalizeAlarmDuration(120), 60);
    assert.equal(normalizeAlarmDuration(4.6), 5);
    assert.equal(normalizeAlarmDuration(10), 10);
  });

  it("剩 3 分鐘提醒為兩短聲 × 兩輪（[0, 300, 1000, 1300]）", () => {
    assert.deepEqual(buildAlarmSchedule("reminder"), [...REMINDER_BEEP_OFFSETS_MS]);
    assert.deepEqual(buildAlarmSchedule("reminder", 30), [0, 300, 1000, 1300]);
  });

  it("時間到急促鬧鐘會依秒數重複四連響且不超出上限", () => {
    for (const sec of [3, 5, 10, 15, 30]) {
      const schedule = buildAlarmSchedule("timeup", sec);
      assert.ok(schedule.length >= 4);
      assert.equal(schedule[0], 0);
      assert.equal(schedule[1], 165);
      assert.equal(schedule[2], 330);
      assert.equal(schedule[3], 495);
      assert.ok(schedule.every((ms) => ms < sec * 1000), `${sec}s schedule exceeded limit`);
      for (let i = 1; i < schedule.length; i++) {
        assert.ok(schedule[i] > schedule[i - 1], "schedule must be strictly increasing");
      }
    }

    // 1 秒至少保留第一組四連響
    assert.deepEqual(buildAlarmSchedule("timeup", 1), [0, 165, 330, 495]);
  });

  it("computeNativeAlarmTimestamps 會扣回伺服器時間差並跳過已過期／短回合提醒", () => {
    const now = 1_000_000;
    const offset = 2_500; // server - local

    // 長回合（10 分鐘）：同時排程剩 3 分鐘與時間到
    const longEnd = now + offset + 600_000;
    assert.deepEqual(
      computeNativeAlarmTimestamps({
        targetEndTime: longEnd,
        durationSeconds: 600,
        serverTimeOffsetMs: offset,
        nowMs: now,
      }),
      {
        reminderAtMs: now + 420_000,
        timeupAtMs: now + 600_000,
      },
    );

    // 短回合（3 分鐘以下）：不排剩 3 分鐘提醒
    const shortEnd = now + offset + 120_000;
    assert.deepEqual(
      computeNativeAlarmTimestamps({
        targetEndTime: shortEnd,
        durationSeconds: 180,
        serverTimeOffsetMs: offset,
        nowMs: now,
      }),
      {
        reminderAtMs: null,
        timeupAtMs: now + 120_000,
      },
    );

    // 已經剩不到 3 分鐘：只排時間到
    const underThreeMin = now + offset + 90_000;
    assert.deepEqual(
      computeNativeAlarmTimestamps({
        targetEndTime: underThreeMin,
        durationSeconds: 600,
        serverTimeOffsetMs: offset,
        nowMs: now,
      }),
      {
        reminderAtMs: null,
        timeupAtMs: now + 90_000,
      },
    );

    // 已過期：皆回傳 null
    assert.deepEqual(
      computeNativeAlarmTimestamps({
        targetEndTime: now + offset + 200,
        durationSeconds: 600,
        serverTimeOffsetMs: offset,
        nowMs: now,
      }),
      {
        reminderAtMs: null,
        timeupAtMs: null,
      },
    );
  });
});
