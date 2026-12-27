import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ScheduleSlot } from "../../src/types/schedule";
import { detectDayConflicts } from "../../src/lib/schedule-time";
import {
  findDoubleBooked,
  shortenFlexibleForCollision,
} from "../../src/lib/schedule-day-check";

function makeSlot(
  id: string,
  startMinutes: number,
  durationMinutes: number | null,
  overrides: Partial<ScheduleSlot> = {},
): ScheduleSlot {
  return {
    id,
    startMinutes,
    durationMinutes,
    title: id,
    assignee: "",
    location: "",
    remarks: "",
    color: "none",
    ...overrides,
  };
}

describe("findDoubleBooked", () => {
  it("detects overlapping slots sharing an assignee across separators, not touching slots", () => {
    const slots = [
      makeSlot("s1", 540, 60, { title: "報到", assignee: "接待組、小明/小華" }),
      makeSlot("s2", 570, 30, { title: "場佈", assignee: "器材組 & 接待組" }),
      makeSlot("s3", 600, 30, { title: "始業式", assignee: "接待組" }),
    ];

    const conflicts = findDoubleBooked(slots);
    assert.deepEqual(conflicts, [
      { slotId: "s1", otherSlotId: "s2", otherTitle: "場佈", assignee: "接待組" },
      { slotId: "s2", otherSlotId: "s1", otherTitle: "報到", assignee: "接待組" },
    ]);
  });

  it("splits unambiguous 和 separators without splitting personal names containing 和", () => {
    const unambiguous = [
      makeSlot("a", 540, 60, { title: "甲", assignee: "小明和小美" }),
      makeSlot("b", 540, 60, { title: "乙", assignee: "小美" }),
    ];
    assert.equal(findDoubleBooked(unambiguous).length, 2);

    const personalNames = [
      makeSlot("a", 540, 60, { title: "甲", assignee: "林和哲" }),
      makeSlot("b", 540, 60, { title: "乙", assignee: "陳佳和" }),
      makeSlot("c", 540, 60, { title: "丙", assignee: "和哲" }),
    ];
    assert.deepEqual(findDoubleBooked(personalNames), []);
  });

  it("ignores everyone/group words and never matches substrings", () => {
    const slots = [
      makeSlot("a", 540, 60, {
        title: "甲",
        assignee: "全體、全員、所有人、大家、Everyone、All、Staff、工作人員、小美",
      }),
      makeSlot("b", 540, 60, {
        title: "乙",
        assignee: "全體 / staff / 小美老師",
      }),
    ];
    assert.deepEqual(findDoubleBooked(slots), []);
  });

  it("checks sub-item assignees against parallel slots but never against its own parent slot", () => {
    const slots = [
      makeSlot("s1", 540, 60, {
        title: "闖關",
        assignee: "隊輔",
        subItems: [
          { id: "sub1", title: "Walk", assignee: "隊輔、機動組", location: "", remarks: "" },
        ],
      }),
      makeSlot("s2", 540, 60, {
        title: "音控彩排",
        assignee: "機動組",
      }),
    ];

    const conflicts = findDoubleBooked(slots);
    assert.deepEqual(conflicts, [
      { slotId: "s1", otherSlotId: "s2", otherTitle: "音控彩排", assignee: "機動組" },
      { slotId: "s2", otherSlotId: "s1", otherTitle: "闖關", assignee: "機動組" },
    ]);
  });
});

describe("shortenFlexibleForCollision", () => {
  it("shortens flexible slots starting from the last one, keeping at least 5 minutes each", () => {
    const slots = [
      makeSlot("f1", 540, 30, { title: "暖身", isFlexible: true }),
      makeSlot("m1", 570, 20, { title: "說明" }),
      makeSlot("f2", 590, 20, { title: "自由交流", isFlexible: true }),
      makeSlot("m2", 610, 30, { title: "闖關" }),
      makeSlot("lunch", 620, 60, { title: "午餐", isPinned: true }),
    ];
    const snap = JSON.stringify(slots);

    const conflicts = detectDayConflicts(slots);
    const collision = conflicts.find((c) => c.kind === "pinned_collision");
    assert.ok(collision);
    assert.equal(collision.minutes, 20);

    const fixed = shortenFlexibleForCollision(slots, collision);
    assert.ok(fixed);
    // f2 先從 20 縮到 5（吸收 15 分），剩餘 5 分從 f1（30 -> 25）吸收
    assert.deepEqual(
      fixed.map((s) => [s.id, s.startMinutes, s.durationMinutes]),
      [
        ["f1", 540, 25],
        ["m1", 565, 20],
        ["f2", 585, 5],
        ["m2", 590, 30],
        ["lunch", 620, 60],
      ],
    );
    assert.deepEqual(detectDayConflicts(fixed), []);
    assert.equal(JSON.stringify(slots), snap);
  });

  it("returns null when flexible slots cannot absorb the entire overlap", () => {
    const slots = [
      makeSlot("f1", 540, 10, { title: "彈性", isFlexible: true }),
      makeSlot("m1", 550, 30, { title: "課程" }),
      makeSlot("lunch", 565, 60, { title: "午餐", isPinned: true }),
    ];
    const collision = detectDayConflicts(slots).find((c) => c.kind === "pinned_collision");
    assert.ok(collision);
    assert.equal(collision.minutes, 15);
    // f1 最多只能縮 5 分，不夠吸收 15 分
    assert.equal(shortenFlexibleForCollision(slots, collision), null);
  });
});
