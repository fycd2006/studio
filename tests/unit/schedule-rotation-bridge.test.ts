import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LessonPlan, RotationTableData } from "../../src/types/plan";
import type { CampSchedule, ScheduleDay, ScheduleSlot } from "../../src/types/schedule";
import {
  ROTATION_LEAD_MINUTES,
  detectRotationSlot,
  extractTransitionCue,
  findActiveRotationWindow,
  getRotationWindowForTable,
  getSuggestedTimerFromSchedule,
  matchRotationTable,
  resolveLiveRotationRole,
} from "../../src/lib/schedule-rotation-bridge";

function makeSlot(overrides: Partial<ScheduleSlot> & { id: string }): ScheduleSlot {
  return {
    startMinutes: 540,
    durationMinutes: 60,
    title: overrides.id,
    assignee: "",
    location: "",
    remarks: "",
    color: "none",
    ...overrides,
  };
}

function makeTable(overrides: Partial<RotationTableData> & { id: string; title: string; day: string }): RotationTableData {
  return {
    campId: "c1",
    ownerId: "o1",
    stations: [],
    rounds: [],
    teamOrders: [],
    ...overrides,
  };
}

function makePlan(overrides: Partial<LessonPlan> & { id: string }): LessonPlan {
  return {
    campId: "c1",
    ownerId: "o1",
    category: "activity",
    scheduledName: "",
    activityName: overrides.id,
    members: "",
    time: "",
    location: "",
    purpose: "",
    process: "",
    content: "",
    divisionOfLabor: "",
    props: [],
    remarks: "",
    openingClosingRemarks: "",
    googleDocUrl: "",
    order: 0,
    updatedAt: 0,
    ...overrides,
  };
}

describe("schedule-rotation-bridge", () => {
  it("detectRotationSlot respects explicit rotation flags and title keywords", () => {
    assert.equal(ROTATION_LEAD_MINUTES, 10);
    assert.equal(detectRotationSlot({ title: "開幕式" }), false);
    assert.equal(detectRotationSlot({ title: "科學闖關" }), true);
    assert.equal(detectRotationSlot({ title: "科學闖關*4關" }), true);
    assert.equal(detectRotationSlot({ title: "跑關" }), true);
    assert.equal(detectRotationSlot({ title: "輪站活動" }), true);
    assert.equal(detectRotationSlot({ title: "大地品格遊戲" }), true);
    assert.equal(detectRotationSlot({ title: "大地遊戲" }), true);
    assert.equal(detectRotationSlot({ title: "科學實驗" }), false);
    assert.equal(detectRotationSlot({ title: "戲劇" }), false);
    assert.equal(detectRotationSlot({ title: "休息時間" }), false);
    assert.equal(detectRotationSlot({ title: "準備 跑關" }), false);
    assert.equal(detectRotationSlot({ title: "準備：輪站說明" }), false);
    assert.equal(detectRotationSlot({ title: "集合(跑關說明)" }), false);
    assert.equal(detectRotationSlot({ title: "集合／輪站說明" }), false);
    assert.equal(detectRotationSlot({ title: "特別活動", rotation: { isRotation: true } }), true);
    assert.equal(detectRotationSlot({ title: "科學闖關", rotation: { isRotation: false } }), false);
  });

  it("matchRotationTable resolves linkedTableId > scheduleSlotId > day+title match", () => {
    const day: ScheduleDay = { id: "d1", phase: "camp", campDayKey: "Day 1", label: "Day 1", slots: [] };
    const tLinked = makeTable({ id: "t-linked", title: "表A", day: "Day 2" });
    const tSlotId = makeTable({ id: "t-slot", title: "表B", day: "Day 2", scheduleSlotId: "slot-1" });
    const tTitle = makeTable({ id: "t-title", title: "Day1 科學闖關", day: "Day 1" });
    const tOtherDay = makeTable({ id: "t-other", title: "Day1 科學闖關", day: "Day 2" });
    const tables = [tOtherDay, tTitle, tSlotId, tLinked];

    assert.equal(
      matchRotationTable(
        makeSlot({ id: "slot-1", title: "科學闖關", rotation: { isRotation: true, linkedTableId: "t-linked" } }),
        day,
        tables,
      )?.id,
      "t-linked",
    );
    assert.equal(
      matchRotationTable(makeSlot({ id: "slot-1", title: "科學闖關" }), day, tables)?.id,
      "t-slot",
    );
    assert.equal(
      matchRotationTable(makeSlot({ id: "slot-2", title: "科學闖關" }), day, tables)?.id,
      "t-title",
    );
    assert.equal(
      matchRotationTable(makeSlot({ id: "slot-3", title: "午休時間" }), day, tables),
      null,
    );
    assert.equal(
      matchRotationTable(makeSlot({ id: "slot-2", title: "科學闖關" }), { ...day, campDayKey: undefined }, [tTitle]),
      null,
    );
  });

  it("extractTransitionCue combines Walk subItem and next slot title", () => {
    const withWalkAndNext = makeSlot({
      id: "s1",
      subItems: [{ id: "sub1", title: "Walk", assignee: "隊輔", location: "教室", remarks: "隊輔帶隊前往教室洗手吃飯" }],
    });
    const next = makeSlot({ id: "s2", title: "4Q 課程" });
    assert.equal(
      extractTransitionCue(withWalkAndNext, next),
      "結束後 Walk：隊輔帶隊前往教室洗手吃飯（下一場：4Q 課程）",
    );
    assert.equal(extractTransitionCue(withWalkAndNext, null), "結束後 Walk：隊輔帶隊前往教室洗手吃飯");
    assert.equal(extractTransitionCue(makeSlot({ id: "s1" }), next), "結束後下一場：4Q 課程");
    assert.equal(extractTransitionCue(makeSlot({ id: "s1" }), null), null);
  });

  it("findActiveRotationWindow detects lead window and active window", () => {
    const table = makeTable({ id: "t1", title: "大地遊戲", day: "Day 1" });
    const schedule: CampSchedule = {
      campId: "c1",
      ownerId: "o1",
      campNotes: "",
      updatedAt: 0,
      days: [
        {
          id: "d1",
          phase: "camp",
          campDayKey: "Day 1",
          date: "2026-01-30",
          label: "Day 1",
          slots: [
            makeSlot({
              id: "rot",
              startMinutes: 600,
              durationMinutes: 90,
              title: "大地遊戲",
              rotation: { isRotation: true, whistleRule: "一長兩短", roundMinutes: 15 },
              subItems: [{ id: "w", title: "Walk", assignee: "", location: "", remarks: "帶回集合場" }],
            }),
            makeSlot({ id: "next", startMinutes: 690, durationMinutes: 30, title: "午餐" }),
          ],
        },
      ],
    };

    assert.equal(
      findActiveRotationWindow({ schedule, tables: [table], today: "2026-01-30", nowMinutes: 589 }),
      null,
    );

    const lead = findActiveRotationWindow({ schedule, tables: [table], today: "2026-01-30", nowMinutes: 590 });
    assert.ok(lead);
    assert.equal(lead.isLeadWindow, true);
    assert.equal(lead.table.id, "t1");
    assert.equal(lead.whistleRule, "一長兩短");
    assert.equal(lead.transitionCue, "結束後 Walk：帶回集合場（下一場：午餐）");

    const active = findActiveRotationWindow({ schedule, tables: [table], today: "2026-01-30", nowMinutes: 630 });
    assert.ok(active);
    assert.equal(active.isLeadWindow, false);

    assert.equal(
      findActiveRotationWindow({ schedule, tables: [table], today: "2026-01-30", nowMinutes: 690 }),
      null,
    );
    assert.equal(
      findActiveRotationWindow({ schedule, tables: [table], today: "2026-02-05", nowMinutes: 630 }),
      null,
    );

    const otherCampTable = makeTable({ id: "t-other-camp", campId: "other-camp", title: "大地遊戲", day: "Day 1" });
    assert.equal(
      findActiveRotationWindow({ schedule, tables: [otherCampTable], today: "2026-01-30", nowMinutes: 630 }),
      null,
    );

    // 單堂「科學實驗」不可模糊比對到同日的「科學闖關」輪替表
    const sciTable = makeTable({ id: "t-sci", title: "科學闖關", day: "Day 1" });
    const sciSchedule: CampSchedule = {
      ...schedule,
      days: [
        {
          ...schedule.days[0],
          slots: [makeSlot({ id: "sci-exp", startMinutes: 700, durationMinutes: 40, title: "科學實驗" })],
        },
      ],
    };
    assert.equal(
      findActiveRotationWindow({ schedule: sciSchedule, tables: [sciTable], today: "2026-01-30", nowMinutes: 710 }),
      null,
    );
    assert.equal(getRotationWindowForTable(sciSchedule, sciTable), null);

    // 明確綁定給另一時段 B 的輪替表，不可被同日另一時段 A 模糊搶占
    const tableLinkedToB = makeTable({
      id: "t-b",
      title: "下午跑關",
      day: "Day 1",
      scheduleSlotId: "slot-b",
    });
    assert.equal(
      matchRotationTable(makeSlot({ id: "slot-a", title: "上午跑關" }), schedule.days[0], [tableLinkedToB]),
      null,
    );
    assert.equal(
      matchRotationTable(makeSlot({ id: "slot-b", title: "科學實驗" }), schedule.days[0], [tableLinkedToB])?.id,
      "t-b",
    );
    // 即使時段 A 殘留 linkedTableId 指向已明確屬於時段 B 的輪替表，仍不可回傳或誤刪 B 的表
    assert.equal(
      matchRotationTable(
        makeSlot({ id: "slot-a", title: "上午跑關", rotation: { isRotation: true, linkedTableId: "t-b" } }),
        schedule.days[0],
        [tableLinkedToB],
      ),
      null,
    );
    // 反向反查也不得跨越明確綁定或誤抓到其他已綁定時段
    const reverseSchedule: CampSchedule = {
      ...schedule,
      days: [
        {
          ...schedule.days[0],
          slots: [
            makeSlot({ id: "slot-a", startMinutes: 540, durationMinutes: 60, title: "上午跑關" }),
            makeSlot({ id: "slot-other", startMinutes: 720, durationMinutes: 60, title: "下午跑關", rotation: { isRotation: true, linkedTableId: "t-other" } }),
          ],
        },
      ],
    };
    assert.equal(getRotationWindowForTable(reverseSchedule, tableLinkedToB), null);
    assert.equal(
      getRotationWindowForTable(
        reverseSchedule,
        makeTable({ id: "t-unlinked", title: "下午跑關", day: "Day 1" }),
      )?.slot.id,
      "slot-a",
    );
  });

  it("resolveLiveRotationRole identifies station leads/assistants via direct uid, plan link, or nicknameIndex", () => {
    const table = makeTable({
      id: "t1",
      title: "科學闖關",
      day: "Day 1",
      stations: [
        {
          id: "plan-1",
          name: "空氣砲",
          location: "操場",
          lead: "小明",
          assistant: "小華",
          leadAssignees: [{ name: "小明", uid: "u-lead" }],
        },
      ],
    });
    const plans = [
      makePlan({
        id: "plan-1",
        leadMember: "小明",
        assistantMember: "小華",
        leadAssignees: [{ name: "小明", uid: "u-lead" }],
        assistantAssignees: [{ name: "小華", uid: "u-asst" }],
      }),
    ];
    const nicknames = new Map([
      ["u-lead", "小明"],
      ["u-asst", "小華"],
    ]);

    assert.equal(resolveLiveRotationRole(table, plans, "u-lead", nicknames), "station");
    assert.equal(resolveLiveRotationRole(table, plans, "u-asst", nicknames), "station");
    assert.equal(resolveLiveRotationRole(table, plans, "u-team", nicknames), "team");
    assert.equal(resolveLiveRotationRole(table, plans, null, nicknames), "team");
  });

  it("getRotationWindowForTable and getSuggestedTimerFromSchedule resolve schedule metadata", () => {
    const table = makeTable({ id: "t2", title: "科學闖關", day: "Day 2", scheduleSlotId: "s-rot" });
    const schedule: CampSchedule = {
      campId: "c1",
      ownerId: "o1",
      campNotes: "",
      updatedAt: 0,
      days: [
        {
          id: "d2",
          phase: "camp",
          campDayKey: "Day 2",
          date: "2026-01-31",
          label: "Day 2",
          slots: [
            makeSlot({
              id: "s-rot",
              startMinutes: 840,
              durationMinutes: 80,
              title: "下午闖關",
              rotation: { isRotation: true, roundMinutes: 12, whistleRule: "短音三聲換關" },
            }),
            makeSlot({ id: "s-after", startMinutes: 920, durationMinutes: 60, title: "4Q 課程" }),
          ],
        },
      ],
    };

    const windowInfo = getRotationWindowForTable(schedule, table);
    assert.ok(windowInfo);
    assert.equal(windowInfo.slot.id, "s-rot");
    assert.equal(windowInfo.roundMinutes, 12);
    assert.equal(windowInfo.whistleRule, "短音三聲換關");
    assert.equal(windowInfo.transitionCue, "結束後下一場：4Q 課程");

    assert.deepEqual(
      getSuggestedTimerFromSchedule({ schedule, today: "2026-01-31", nowMinutes: 800 }),
      { slotTitle: "下午闖關", roundMinutes: 12, whistleRule: "短音三聲換關", isActiveOrUpcoming: true },
    );
    assert.deepEqual(
      getSuggestedTimerFromSchedule({ schedule, today: "2026-01-31", selectedDayKey: "Day 2", nowMinutes: 1000 }),
      { slotTitle: "下午闖關", roundMinutes: 12, whistleRule: "短音三聲換關", isActiveOrUpcoming: false },
    );
    assert.equal(
      getSuggestedTimerFromSchedule({ schedule, today: "2026-01-31", selectedDayKey: "Day 3", nowMinutes: 800 }),
      null,
    );
  });
});
