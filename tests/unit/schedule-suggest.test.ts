import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ScheduleDay, ScheduleSlot } from "../../src/types/schedule";
import {
  applyTitleSuggestion,
  buildSlotsFromLines,
  describeSlotImpact,
  guessColor,
  parseQuickEntry,
  parseSlotLine,
  suggestTitles,
  suggestValues,
} from "../../src/lib/schedule-suggest";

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

function makeDay(id: string, slots: ScheduleSlot[]): ScheduleDay {
  return {
    id,
    phase: "camp",
    label: id,
    slots,
  };
}

describe("suggestTitles", () => {
  const days: ScheduleDay[] = [
    makeDay("d1", [
      makeSlot("d1-s1", 510, 30, {
        title: "報到",
        location: "穿堂",
        assignee: "生活組",
        color: "ceremony",
      }),
      makeSlot("d1-s2", 540, 30, {
        title: "點心時間",
        location: "教室",
        assignee: "點心組",
        color: "activity",
      }),
      makeSlot("d1-s3", 600, 60, {
        title: "大地破冰",
        location: "操場",
        assignee: "活動長",
        color: "activity",
      }),
      makeSlot("d1-s4", 660, 45, {
        title: "破冰遊戲",
        location: "禮堂",
        assignee: "隊輔",
        color: "activity",
      }),
    ]),
    makeDay("d2", [
      makeSlot("d2-s1", 545, 25, {
        title: "點心時間",
        location: "中庭",
        assignee: "",
        color: "none",
      }),
      makeSlot("d2-s2", 600, 60, {
        title: "大地破冰",
        location: "操場",
        assignee: "活動長",
        color: "activity",
      }),
      makeSlot("d2-s3", 720, 60, {
        title: "午餐",
        location: "餐廳",
        assignee: "生活組",
      }),
    ]),
    makeDay("d3", [
      makeSlot("d3-s1", 540, 30, { title: "報到" }),
      makeSlot("d3-edit", 570, 30, { title: "" }),
    ]),
  ];

  it("ranks prefix matches before infix matches, then frequency, and excludes exact match & self", () => {
    const res = suggestTitles(days, {
      query: "破冰",
      day: days[2],
      slot: days[2].slots[1],
    });
    // 「破冰遊戲」為前綴匹配，排在次數較多但非前綴的「大地破冰」之前
    assert.deepEqual(
      res.map((r) => r.title),
      ["破冰遊戲", "大地破冰"],
    );

    // 完全相同文字不出現在建議中
    const exact = suggestTitles(days, {
      query: "大地破冰",
      day: days[2],
      slot: days[2].slots[1],
    });
    assert.deepEqual(exact, []);

    // 不分大小寫且不建議正在編輯的自己
    const enDays = [
      makeDay("d1", [
        makeSlot("s1", 540, 30, { title: "Morning Walk" }),
        makeSlot("s2", 570, 30, { title: "Walk" }),
        makeSlot("self", 600, 30, { title: "Walk Back" }),
      ]),
    ];
    const enRes = suggestTitles(enDays, {
      query: "walk",
      day: enDays[0],
      slot: enDays[0].slots[2],
    });
    assert.deepEqual(
      enRes.map((r) => r.title),
      ["Morning Walk"],
    );
  });

  it("takes each field from the closest earlier occurrence that has that field filled", () => {
    const res = suggestTitles(days, {
      query: "點心",
      day: days[2],
      slot: days[2].slots[1],
    });
    assert.equal(res.length, 1);
    // d2-s1 是較近的前一筆（25 分、中庭），但 assignee 與 color 為空，退回 d1-s2 補上
    assert.deepEqual(res[0], {
      title: "點心時間",
      durationMinutes: 25,
      location: "中庭",
      assignee: "點心組",
      color: "activity",
    });
  });

  it("with an empty query suggests only routine items from other days within 45 min and not yet on this day", () => {
    // d3-edit startMinutes = 570 (09:30)：
    // - 報到 (510) 已在 d3 出現 -> 排除
    // - 點心時間 (d1:540, d2:545) 差距 <= 45 -> 納入
    // - 大地破冰 (d1:600, d2:600) 差距 30 <= 45 -> 納入
    // - 破冰遊戲 (660) 差距 90 > 45 -> 排除
    // - 午餐 (720) 差距 150 > 45 -> 排除
    const res = suggestTitles(days, {
      query: "",
      day: days[2],
      slot: days[2].slots[1],
    });
    assert.deepEqual(
      res.map((r) => r.title).sort(),
      ["大地破冰", "點心時間"],
    );
  });
});

describe("applyTitleSuggestion", () => {
  const suggestion = {
    title: "點心時間",
    durationMinutes: 25,
    location: "中庭",
    assignee: "點心組",
    color: "activity" as const,
  };

  it("fills empty location/assignee and untouched duration/color without touching remarks/rotation/subItems", () => {
    const base = makeSlot("s1", 540, 30, {
      title: "點",
      remarks: "保留備註",
      rotation: { isRotation: true, roundMinutes: 10 },
      subItems: [{ id: "sub1", title: "Walk", assignee: "", location: "", remarks: "" }],
    });
    const snap = JSON.stringify(base);

    const applied = applyTitleSuggestion(base, suggestion, new Set());
    assert.equal(applied.title, "點心時間");
    assert.equal(applied.durationMinutes, 25);
    assert.equal(applied.location, "中庭");
    assert.equal(applied.assignee, "點心組");
    assert.equal(applied.color, "activity");
    assert.equal(applied.remarks, "保留備註");
    assert.deepEqual(applied.rotation, base.rotation);
    assert.deepEqual(applied.subItems, base.subItems);
    assert.equal(JSON.stringify(base), snap);
  });

  it("never overwrites user-filled location/assignee or touched duration/color", () => {
    const base = makeSlot("s1", 540, 45, {
      title: "點",
      location: "一樓教室",
      assignee: "小美",
      color: "course",
    });
    const applied = applyTitleSuggestion(
      base,
      suggestion,
      new Set(["durationMinutes", "color"]),
    );
    assert.equal(applied.title, "點心時間");
    assert.equal(applied.durationMinutes, 45);
    assert.equal(applied.location, "一樓教室");
    assert.equal(applied.assignee, "小美");
    assert.equal(applied.color, "course");
  });
});

describe("suggestValues", () => {
  const days: ScheduleDay[] = [
    makeDay("d1", [
      makeSlot("s1", 540, 30, {
        title: "闖關",
        location: "操場",
        assignee: "關主",
        subItems: [
          { id: "sub1", title: "Walk", location: "走廊", assignee: "隊輔", remarks: "" },
        ],
      }),
      makeSlot("s2", 600, 30, { title: "點心", location: "中庭", assignee: "生活組" }),
      makeSlot("s3", 660, 30, { title: "晚餐", location: "中庭", assignee: "生活組" }),
    ]),
    makeDay("d2", [
      makeSlot("s4", 540, 30, { title: "晨操", location: "大禮堂", assignee: "教學長" }),
      makeSlot("s5", 600, 30, { title: "闖關", location: "", assignee: "" }),
    ]),
  ];

  it("ranks same-title first, then same-day, then frequency, and includes sub-items", () => {
    const locs = suggestValues(days, "location", {
      query: "",
      title: "闖關",
      dayId: "d2",
      slotId: "s5",
    });
    // 操場與走廊皆與「闖關」同標題（含細項），其次同一天 d2 的「大禮堂」，再來高頻「中庭」
    assert.deepEqual(locs.slice(0, 2).sort(), ["操場", "走廊"].sort());
    assert.equal(locs[2], "大禮堂");
    assert.equal(locs[3], "中庭");
  });

  it("filters by query and excludes the exact current value", () => {
    const assignees = suggestValues(days, "assignee", {
      query: "生活",
      dayId: "d2",
      slotId: "s5",
    });
    assert.deepEqual(assignees, ["生活組"]);

    const exactExcluded = suggestValues(days, "assignee", {
      query: "生活組",
      dayId: "d2",
      slotId: "s5",
    });
    assert.deepEqual(exactExcluded, []);
  });
});

describe("guessColor", () => {
  const days: ScheduleDay[] = [
    makeDay("d1", [
      makeSlot("s1", 540, 30, { title: "破冰", color: "teaching" }),
      makeSlot("s2", 570, 30, { title: "破冰", color: "course" }),
    ]),
  ];

  it("prefers last used colour for the same title over keywords", () => {
    assert.equal(guessColor("破冰", days), "course");
  });

  it("falls back to keyword rules and none", () => {
    assert.equal(guessColor("始業典禮", []), "ceremony");
    assert.equal(guessColor("營火晚會", []), "activity");
    assert.equal(guessColor("生命教育工作坊", []), "course");
    assert.equal(guessColor("科學實驗", []), "teaching");
    assert.equal(guessColor("休息", []), "none");
  });
});

describe("parseQuickEntry", () => {
  it("parses leading time, time range, 9點半, and trailing duration", () => {
    assert.deepEqual(parseQuickEntry("10:30 破冰"), {
      title: "破冰",
      startMinutes: 630,
    });
    assert.deepEqual(parseQuickEntry("1030 破冰"), {
      title: "破冰",
      startMinutes: 630,
    });
    assert.deepEqual(parseQuickEntry("930 報到"), {
      title: "報到",
      startMinutes: 570,
    });
    assert.deepEqual(parseQuickEntry("10:30-11:30 大地闖關"), {
      title: "大地闖關",
      startMinutes: 630,
      durationMinutes: 60,
    });
    assert.deepEqual(parseQuickEntry("1030-1130 大地闖關"), {
      title: "大地闖關",
      startMinutes: 630,
      durationMinutes: 60,
    });
    assert.deepEqual(parseQuickEntry("9點半 晨操"), {
      title: "晨操",
      startMinutes: 570,
    });
    assert.deepEqual(parseQuickEntry("科學實驗 60分"), {
      title: "科學實驗",
      durationMinutes: 60,
    });
    assert.deepEqual(parseQuickEntry("科學實驗 60分鐘"), {
      title: "科學實驗",
      durationMinutes: 60,
    });
    assert.deepEqual(parseQuickEntry("科學實驗 60min"), {
      title: "科學實驗",
      durationMinutes: 60,
    });
    assert.deepEqual(parseQuickEntry("10:30 科學實驗 45分"), {
      title: "科學實驗",
      startMinutes: 630,
      durationMinutes: 45,
    });
  });

  it("returns null for titles containing numbers that are not quick-entry times", () => {
    for (const raw of [
      "3對3籃球",
      "100人合照",
      "2人三腳",
      "60分鐘大作戰",
      "3 隊集合",
      "100 人合照",
      "10:30",
      "60分",
      "",
    ]) {
      assert.equal(parseQuickEntry(raw), null, `expected null for "${raw}"`);
    }
  });
});

describe("describeSlotImpact", () => {
  const slots = [
    makeSlot("s1", 540, 30, { title: "報到" }),
    makeSlot("s2", 570, 60, { title: "始業式" }),
    makeSlot("s3", 630, 60, { title: "破冰" }),
    makeSlot("s4", 690, 30, { title: "點心" }),
  ];

  it("reports positive and negative shifts for existing slot edits", () => {
    const longer = { ...slots[0], durationMinutes: 40 };
    assert.deepEqual(describeSlotImpact(slots, slots[0], longer, false), {
      count: 3,
      minutes: 10,
    });

    const shorter = { ...slots[0], durationMinutes: 20 };
    assert.deepEqual(describeSlotImpact(slots, slots[0], shorter, false), {
      count: 3,
      minutes: -10,
    });

    const titleOnly = { ...slots[0], title: "新生報到" };
    assert.equal(describeSlotImpact(slots, slots[0], titleOnly, false), null);
  });

  it("reports impact for new slots only when they push later slots", () => {
    const noOverlap = makeSlot("new", 720, 30, { title: "午餐" });
    assert.equal(describeSlotImpact(slots, null, noOverlap, true), null);

    const overlapping = makeSlot("new", 615, 30, { title: "插播" });
    assert.deepEqual(describeSlotImpact(slots, null, overlapping, true), {
      count: 2,
      minutes: 15,
    });
  });

  it("returns null when a pinned slot blocks shifting", () => {
    const pinnedSlots = [
      slots[0],
      { ...slots[1], isPinned: true },
      slots[2],
    ];
    const longer = { ...slots[0], durationMinutes: 45 };
    assert.equal(describeSlotImpact(pinnedSlots, slots[0], longer, false), null);
  });
});

describe("parseSlotLine", () => {
  it("parses time/range, duration, @location, and #assignee tokens (including full-width)", () => {
    assert.deepEqual(parseSlotLine("1030 破冰活動 60分 @操場 #活動長"), {
      title: "破冰活動",
      startMinutes: 630,
      durationMinutes: 60,
      location: "操場",
      assignee: "活動長",
    });
    assert.deepEqual(parseSlotLine("10:30-11:30 科學闖關 ＠大禮堂 ＃教學組"), {
      title: "科學闖關",
      startMinutes: 630,
      durationMinutes: 60,
      location: "大禮堂",
      assignee: "教學組",
    });
    assert.deepEqual(parseSlotLine("破冰 45min @中庭"), {
      title: "破冰",
      durationMinutes: 45,
      location: "中庭",
    });
  });

  it("preserves non-token titles and returns null when no title remains", () => {
    assert.deepEqual(parseSlotLine("3對3籃球"), { title: "3對3籃球" });
    assert.deepEqual(parseSlotLine("C# 教學"), { title: "C# 教學" });
    for (const raw of ["", "   ", "10:30 @操場", "@操場 #小明", "1030 60分"]) {
      assert.equal(parseSlotLine(raw), null, `expected null for "${raw}"`);
    }
  });
});

describe("buildSlotsFromLines", () => {
  const historyDays: ScheduleDay[] = [
    makeDay("d1", [
      makeSlot("h1", 540, 25, {
        title: "點心時間",
        location: "中庭",
        assignee: "生活組",
        color: "course",
      }),
    ]),
  ];

  it("ignores blank lines, chains untimed lines after last slot, and fills only untyped defaults", () => {
    const base = [makeSlot("s1", 540, 30, { title: "報到" })];
    const res = buildSlotsFromLines(
      [
        "",
        "點心時間",
        "   ",
        "點心時間 40分 @教室 #點心長",
        "營火晚會 60分",
      ],
      base,
      historyDays,
      (i) => `new-${i}`,
    );

    assert.equal(res.added.length, 3);
    // 第一筆未打時間、時長、地點、負責人 -> 接在 09:30 後並自動補同標題紀錄
    assert.deepEqual(
      [
        res.added[0].startMinutes,
        res.added[0].durationMinutes,
        res.added[0].location,
        res.added[0].assignee,
        res.added[0].color,
      ],
      [570, 25, "中庭", "生活組", "course"],
    );
    // 第二筆有打時長、地點、負責人 -> 保留使用者輸入
    assert.deepEqual(
      [
        res.added[1].startMinutes,
        res.added[1].durationMinutes,
        res.added[1].location,
        res.added[1].assignee,
      ],
      [595, 40, "教室", "點心長"],
    );
    // 第三筆依 guessColor 猜為 activity
    assert.equal(res.added[2].startMinutes, 635);
    assert.equal(res.added[2].color, "activity");
  });

  it("handles crossing midnight, start-time ordering, overlaps, and pinned slots staying put", () => {
    // 跨午夜
    const overnight = buildSlotsFromLines(
      ["23:30 檢討會 60分", "00:30 就寢 30分"],
      [],
      [],
      (i) => `night-${i}`,
    );
    assert.deepEqual(
      overnight.slots.map((s) => [s.title, s.startMinutes, s.durationMinutes]),
      [
        ["檢討會", 1410, 60],
        ["就寢", 1470, 30],
      ],
    );

    // 插入較早時段：依時間排序、重疊往後推、固定時段不動
    const daySlots = [
      makeSlot("a", 540, 30, { title: "報到" }),
      makeSlot("b", 600, 30, { title: "破冰" }),
      makeSlot("p", 660, 60, { title: "午餐", isPinned: true }),
    ];
    const inserted = buildSlotsFromLines(
      ["09:45 暖身 30分"],
      daySlots,
      [],
      (i) => `ins-${i}`,
    );
    assert.deepEqual(
      inserted.slots.map((s) => [s.id, s.startMinutes]),
      [
        ["a", 540],
        ["ins-0", 585],
        ["b", 615],
        ["p", 660],
      ],
    );
  });
});
