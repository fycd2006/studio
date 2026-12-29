import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  deriveSnapshot,
  dueMilestones,
  nextTimeupTrackIndex,
  normalizeTimeupTrackIndex,
} from "../../src/lib/timer-state";
import type { UserSettings } from "../../src/types/plan";

const TARGET = 1_800_000_000_000;
const settings = (value: Partial<UserSettings>) => ({ duration: 600, ...value }) as UserSettings;

describe("計時器狀態", () => {
  it("停止或卸載設定後忽略前一輪殘留的 tick", () => {
    const running = settings({ isRunning: true, targetEndTime: TARGET });
    assert.equal(deriveSnapshot(running, 18).remaining, 18);
    const paused = settings({ isRunning: false, timeLeft: 42, targetEndTime: 0 });
    assert.equal(deriveSnapshot(paused, 18).remaining, 42);
    assert.equal(deriveSnapshot(null, 18).phase, "loading");
    assert.equal(deriveSnapshot(null, 18).remaining, 0);
    const extended = settings({ isRunning: true, targetEndTime: TARGET + 30_000 });
    assert.equal(deriveSnapshot(extended, 48).targetEndTime, TARGET + 30_000);
  });

  it("設定還沒載入時是 loading，不會被當成時間到", () => {
    assert.equal(deriveSnapshot(null, 0).phase, "loading");
  });

  it("一輪跑完後，再按開始會用設定時長起算（issue #10）", () => {
    const stopped = deriveSnapshot(settings({ isRunning: false, timeLeft: 0, targetEndTime: TARGET }), 0);
    const stillFlagged = deriveSnapshot(settings({ isRunning: true, timeLeft: 0, targetEndTime: TARGET }), 0);
    for (const snapshot of [stopped, stillFlagged]) {
      assert.equal(snapshot.phase, "finished");
      assert.equal(snapshot.nextSeedSeconds, 600);
    }
  });

  it("暫停後續跑，從剩下的秒數起算", () => {
    const paused = deriveSnapshot(settings({ isRunning: false, timeLeft: 42, targetEndTime: 0 }), 0);
    assert.equal(paused.phase, "idle");
    assert.equal(paused.nextSeedSeconds, 42);
  });
});

describe("響鈴時機", () => {
  const due = (value: Partial<Parameters<typeof dueMilestones>[0]>) =>
    dueMilestones({
      targetEndTime: TARGET, durationSeconds: 600, remaining: 0, now: TARGET, claimed: new Set(), ...value,
    }).map((m) => m.id);

  it("剩餘秒數一讀到 0 就響，即使離截止時刻還有 999 毫秒", () => {
    assert.ok(due({ now: TARGET - 999 }).includes("timeup"));
  });

  it("響過就不再響", () => {
    assert.ok(!due({ claimed: new Set(["timeup"]) }).includes("timeup"));
  });

  it("半小時後才打開網站的人，不會被早就結束的一輪嚇到", () => {
    assert.deepEqual(due({ now: TARGET + 30 * 60_000 }), []);
  });

  it("新的一輪剛開始時，上一輪殘留的 0 秒不會誤觸響鈴", () => {
    assert.deepEqual(due({ remaining: 0, now: TARGET - 30_000 }), []);
  });
});

describe("時間到動態輪播索引", () => {
  it("normalizeTimeupTrackIndex 會依歌單長度安全回繞", () => {
    assert.equal(normalizeTimeupTrackIndex(undefined, 4), 0);
    assert.equal(normalizeTimeupTrackIndex(null, 4), 0);
    assert.equal(normalizeTimeupTrackIndex(0, 4), 0);
    assert.equal(normalizeTimeupTrackIndex(3, 4), 3);
    assert.equal(normalizeTimeupTrackIndex(4, 4), 0);
    assert.equal(normalizeTimeupTrackIndex(-1, 4), 3);
    assert.equal(normalizeTimeupTrackIndex(5, 2), 1);
    assert.equal(normalizeTimeupTrackIndex(3, 0), 0);
  });

  it("nextTimeupTrackIndex 依歌單長度循環切換", () => {
    assert.equal(nextTimeupTrackIndex(undefined, 4), 0);
    assert.equal(nextTimeupTrackIndex(0, 4), 1);
    assert.equal(nextTimeupTrackIndex(1, 4), 2);
    assert.equal(nextTimeupTrackIndex(2, 4), 3);
    assert.equal(nextTimeupTrackIndex(3, 4), 0);
    assert.equal(nextTimeupTrackIndex(0, 2), 1);
    assert.equal(nextTimeupTrackIndex(1, 2), 0);
    assert.equal(nextTimeupTrackIndex(0, 0), 0);
  });
});
