import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CampSchedule, ScheduleDay, ScheduleSlot } from "../../src/types/schedule";
import {
  currentMinutesOfDay,
  formatMinutes,
  formatMinutesUntil,
  formatSlotTimeRange,
  getLiveSlotStatus,
  parseTimeRange,
  readPickedScheduleDay,
  recalculateDayTimes,
  resolveDefaultScheduleDay,
  shiftDateString,
  shiftScheduleDatesForCamp,
} from "../../src/lib/schedule-time";

function makeSlot(overrides: Partial<ScheduleSlot> & { id: string }): ScheduleSlot {
  return {
    startMinutes: 540,
    durationMinutes: 30,
    title: overrides.id,
    assignee: "",
    location: "",
    remarks: "",
    color: "none",
    ...overrides,
  };
}

function makeDay(overrides: Partial<ScheduleDay> & { id: string }): ScheduleDay {
  return {
    phase: "camp",
    label: overrides.id,
    slots: [],
    ...overrides,
  };
}

describe("schedule-time", () => {
  describe("formatMinutes & formatSlotTimeRange", () => {
    it("formats minutes and wraps modulo 1440 safely", () => {
      assert.equal(formatMinutes(0), "00:00");
      assert.equal(formatMinutes(540), "09:00");
      assert.equal(formatMinutes(1439), "23:59");
      assert.equal(formatMinutes(1440), "00:00");
      assert.equal(formatMinutes(1505), "01:05");
      assert.equal(formatMinutes(-30), "23:30");
    });

    it("formats ranges with en-dash and handles open-ended null duration", () => {
      assert.equal(formatSlotTimeRange({ startMinutes: 540, durationMinutes: 10 }), "09:00–09:10");
      assert.equal(formatSlotTimeRange({ startMinutes: 1410, durationMinutes: 60 }), "23:30–00:30");
      assert.equal(formatSlotTimeRange({ startMinutes: 1290, durationMinutes: null }), "21:30–");
    });

    it("formats minutes until next slot in zh and en", () => {
      assert.equal(formatMinutesUntil(45, false), "45 分後");
      assert.equal(formatMinutesUntil(45, true), "in 45m");
      assert.equal(formatMinutesUntil(60, false), "1 小時後");
      assert.equal(formatMinutesUntil(60, true), "in 1h");
      assert.equal(formatMinutesUntil(120, false), "2 小時後");
      assert.equal(formatMinutesUntil(120, true), "in 2h");
      assert.equal(formatMinutesUntil(123, false), "2 小時 3 分後");
      assert.equal(formatMinutesUntil(123, true), "in 2h 3m");
      assert.equal(formatMinutesUntil(-5, false), "0 分後");
      assert.equal(formatMinutesUntil(-5, true), "in 0m");
    });
  });

  describe("parseTimeRange", () => {
    it("parses standard and full-width ranges with optional durations", () => {
      assert.deepEqual(parseTimeRange("09:00-09:10(10)"), {
        startMinutes: 540,
        durationMinutes: 10,
        parsedDurationFromText: 10,
        durationMismatch: false,
      });
      assert.deepEqual(parseTimeRange("13:40~14:00(20)"), {
        startMinutes: 820,
        durationMinutes: 20,
        parsedDurationFromText: 20,
        durationMismatch: false,
      });
      assert.deepEqual(parseTimeRange("13：40～14：00（20）"), {
        startMinutes: 820,
        durationMinutes: 20,
        parsedDurationFromText: 20,
        durationMismatch: false,
      });
    });

    it("handles open-ended ranges, embedded newlines in duration, and mismatch flags", () => {
      assert.deepEqual(parseTimeRange("21:30~"), {
        startMinutes: 1290,
        durationMinutes: null,
      });
      assert.deepEqual(parseTimeRange("15:30-"), {
        startMinutes: 930,
        durationMinutes: null,
      });
      assert.deepEqual(parseTimeRange("13:40~14:00(2\n0)"), {
        startMinutes: 820,
        durationMinutes: 20,
        parsedDurationFromText: 20,
        durationMismatch: false,
      });
      assert.deepEqual(parseTimeRange("09:00-09:30(20)"), {
        startMinutes: 540,
        durationMinutes: 30,
        parsedDurationFromText: 20,
        durationMismatch: true,
      });
    });

    it("handles midnight crossing and 24:00 end time, rejects invalid input", () => {
      assert.deepEqual(parseTimeRange("23:30-00:30(60)"), {
        startMinutes: 1410,
        durationMinutes: 60,
        parsedDurationFromText: 60,
        durationMismatch: false,
      });
      assert.deepEqual(parseTimeRange("23:00-24:00"), {
        startMinutes: 1380,
        durationMinutes: 60,
      });
      assert.equal(parseTimeRange(""), null);
      assert.equal(parseTimeRange("25:00-26:00"), null);
      assert.equal(parseTimeRange("09:60-10:00"), null);
      assert.equal(parseTimeRange("not a time"), null);
    });
  });

  describe("currentMinutesOfDay", () => {
    it("returns local hours*60 + minutes", () => {
      assert.equal(currentMinutesOfDay(new Date(2026, 0, 5, 9, 45)), 585);
      assert.equal(currentMinutesOfDay(new Date(2026, 0, 5, 0, 0)), 0);
    });
  });

  describe("recalculateDayTimes", () => {
    it("propagates startMinutes sequentially without mutating input", () => {
      const input = [
        makeSlot({ id: "s1", startMinutes: 540, durationMinutes: 20 }),
        makeSlot({ id: "s2", startMinutes: 999, durationMinutes: 30 }),
        makeSlot({ id: "s3", startMinutes: 1000, durationMinutes: 15 }),
      ];
      const result = recalculateDayTimes(input);
      assert.deepEqual(
        result.slots.map((s) => s.startMinutes),
        [540, 560, 590],
      );
      assert.equal(result.conflicts.length, 0);
      assert.equal(input[1].startMinutes, 999);
    });

    it("does not overwrite isPinned and reports pinned_collision with preceding flexibleSlotIds", () => {
      const input = [
        makeSlot({ id: "anchor", startMinutes: 510, durationMinutes: 30, isPinned: true }),
        makeSlot({ id: "old-flex", startMinutes: 480, durationMinutes: 10, isFlexible: true }),
        makeSlot({ id: "s1", startMinutes: 540, durationMinutes: 30, title: "破冰", isFlexible: true }),
        makeSlot({ id: "s2", startMinutes: 570, durationMinutes: 45, title: "課程" }),
        makeSlot({ id: "lunch", startMinutes: 600, durationMinutes: 60, title: "午餐", isPinned: true }),
        makeSlot({ id: "after", startMinutes: 900, durationMinutes: 20 }),
      ];
      // Put old-flex before anchor so anchor stops backward flexible scan.
      const ordered = [input[1], input[0], input[2], input[3], input[4], input[5]];
      const result = recalculateDayTimes(ordered, 1);

      const lunch = result.slots.find((s) => s.id === "lunch")!;
      const after = result.slots.find((s) => s.id === "after")!;
      assert.equal(lunch.startMinutes, 600);
      assert.equal(after.startMinutes, 660);

      const collision = result.conflicts.find((c) => c.kind === "pinned_collision");
      assert.ok(collision);
      assert.equal(collision.slotId, "lunch");
      assert.equal(collision.minutes, 15);
      assert.deepEqual(collision.flexibleSlotIds, ["s1"]);
      assert.match(collision.message, /午餐/);
      assert.match(collision.message, /破冰/);
      assert.match(collision.message, /15/);
    });

    it("does not auto-shift past durationMinutes === null", () => {
      const input = [
        makeSlot({ id: "s1", startMinutes: 1290, durationMinutes: null }),
        makeSlot({ id: "s2", startMinutes: 1350, durationMinutes: 30 }),
        makeSlot({ id: "s3", startMinutes: 1400, durationMinutes: 15 }),
      ];
      const result = recalculateDayTimes(input);
      assert.deepEqual(
        result.slots.map((s) => s.startMinutes),
        [1290, 1350, 1380],
      );
      assert.equal(result.conflicts.length, 0);
    });

    it("detects overlap and gap before changedIndex", () => {
      const overlapInput = [
        makeSlot({ id: "s1", startMinutes: 540, durationMinutes: 60, title: "A" }),
        makeSlot({ id: "s2", startMinutes: 580, durationMinutes: 30, title: "B" }),
        makeSlot({ id: "s3", startMinutes: 610, durationMinutes: 20, title: "C" }),
      ];
      const overlapResult = recalculateDayTimes(overlapInput, 1);
      assert.equal(overlapResult.slots[1].startMinutes, 580);
      assert.equal(overlapResult.conflicts[0].kind, "overlap");
      assert.equal(overlapResult.conflicts[0].slotId, "s2");
      assert.equal(overlapResult.conflicts[0].minutes, 20);

      const gapInput = [
        makeSlot({ id: "s1", startMinutes: 540, durationMinutes: 30, title: "A" }),
        makeSlot({ id: "s2", startMinutes: 590, durationMinutes: 30, title: "B" }),
      ];
      const gapResult = recalculateDayTimes(gapInput, 1);
      assert.equal(gapResult.conflicts[0].kind, "gap");
      assert.equal(gapResult.conflicts[0].slotId, "s2");
      assert.equal(gapResult.conflicts[0].minutes, 20);
    });

    it("detects gap before a pinned slot", () => {
      const input = [
        makeSlot({ id: "s1", startMinutes: 540, durationMinutes: 30 }),
        makeSlot({ id: "p1", startMinutes: 600, durationMinutes: 30, isPinned: true }),
      ];
      const result = recalculateDayTimes(input);
      assert.equal(result.conflicts.length, 1);
      assert.equal(result.conflicts[0].kind, "gap");
      assert.equal(result.conflicts[0].minutes, 30);
    });
  });

  describe("resolveDefaultScheduleDay", () => {
    const days: ScheduleDay[] = [
      makeDay({ id: "tr1", phase: "training", date: "2026-01-20", slots: [] }),
      makeDay({ id: "st1", phase: "stationing", date: "2026-01-28", slots: [] }),
      makeDay({
        id: "d1",
        phase: "camp",
        campDayKey: "Day 1",
        date: "2026-01-30",
        slots: [makeSlot({ id: "s1" })],
      }),
      makeDay({ id: "d2", phase: "camp", campDayKey: "Day 2", slots: [] }),
    ];
    const camp = {
      trainingStartDate: "2026-01-21",
      siteStartDate: "2026-01-29",
      campStartDate: "2026-01-30",
      campEndDate: "2026-02-01",
    };

    it("honors pickedDayId only when pickedOn === today and day exists", () => {
      assert.equal(
        resolveDefaultScheduleDay({ days, today: "2026-01-30", camp, pickedDayId: "d2", pickedOn: "2026-01-30" })?.id,
        "d2",
      );
      assert.equal(
        resolveDefaultScheduleDay({ days, today: "2026-01-30", camp, pickedDayId: "d2", pickedOn: "2026-01-29" })?.id,
        "d1",
      );
      assert.equal(
        resolveDefaultScheduleDay({ days, today: "2026-01-30", camp, pickedDayId: "missing", pickedOn: "2026-01-30" })?.id,
        "d1",
      );
    });

    it("matches exact day.date, then camp date ranges, then first day with slots, else days[0]", () => {
      assert.equal(resolveDefaultScheduleDay({ days, today: "2026-01-28", camp })?.id, "st1");
      assert.equal(resolveDefaultScheduleDay({ days, today: "2026-01-31", camp })?.id, "d2");
      assert.equal(resolveDefaultScheduleDay({ days, today: "2026-01-21", camp })?.id, "tr1");
      assert.equal(resolveDefaultScheduleDay({ days, today: "2026-01-29", camp })?.id, "st1");
      assert.equal(resolveDefaultScheduleDay({ days, today: "2026-03-01", camp })?.id, "d1");
      assert.equal(resolveDefaultScheduleDay({ days: [makeDay({ id: "empty" })], today: "2026-03-01" })?.id, "empty");
      assert.equal(resolveDefaultScheduleDay({ days: [], today: "2026-03-01" }), null);
    });
  });

  describe("getLiveSlotStatus", () => {
    const day = makeDay({
      id: "d1",
      slots: [
        makeSlot({ id: "s2", startMinutes: 600, durationMinutes: 30 }),
        makeSlot({ id: "s1", startMinutes: 540, durationMinutes: 30 }),
        makeSlot({ id: "s3", startMinutes: 1290, durationMinutes: null }),
      ],
    });

    it("returns active slot, next slot, and minutesToNext", () => {
      const before = getLiveSlotStatus(day, 500);
      assert.equal(before.activeSlot, null);
      assert.equal(before.nextSlot?.id, "s1");
      assert.equal(before.minutesToNext, 40);

      const during = getLiveSlotStatus(day, 555);
      assert.equal(during.activeSlot?.id, "s1");
      assert.equal(during.nextSlot?.id, "s2");
      assert.equal(during.minutesToNext, 45);

      const gap = getLiveSlotStatus(day, 580);
      assert.equal(gap.activeSlot, null);
      assert.equal(gap.nextSlot?.id, "s2");
      assert.equal(gap.minutesToNext, 20);

      const openEnded = getLiveSlotStatus(day, 1300);
      assert.equal(openEnded.activeSlot?.id, "s3");
      assert.equal(openEnded.nextSlot, null);
      assert.equal(openEnded.minutesToNext, null);

      assert.deepEqual(getLiveSlotStatus(null, 540), {
        activeSlot: null,
        nextSlot: null,
        minutesToNext: null,
      });
    });
  });

  describe("shiftDateString & shiftScheduleDatesForCamp", () => {
    it("shifts YYYY-MM-DD across months and leaves invalid dates unchanged", () => {
      assert.equal(shiftDateString("2026-01-30", 3), "2026-02-02");
      assert.equal(shiftDateString("2026-02-01", -2), "2026-01-30");
      assert.equal(shiftDateString("invalid", 5), "invalid");
    });

    it("shifts training, stationing, and camp dates independently and replaces leading MM/DD", () => {
      const source: CampSchedule = {
        campId: "old-camp",
        ownerId: "old-owner",
        campNotes: "notes",
        updatedAt: 100,
        days: [
          makeDay({ id: "t1", phase: "training", date: "2026-01-10", label: "01/10 集訓" }),
          makeDay({ id: "s1", phase: "stationing", date: "2026-01-20", label: "1/20 駐站" }),
          makeDay({ id: "c1", phase: "camp", campDayKey: "Day 1", date: "2026-01-30", label: "01/30 Day 1" }),
          makeDay({ id: "c2", phase: "camp", campDayKey: "Day 2", date: "2026-01-31", label: "01/31 Day 2" }),
          makeDay({ id: "o1", phase: "other", date: "2026-01-05", label: "01/05 行前" }),
        ],
      };

      const shifted = shiftScheduleDatesForCamp(source, {
        id: "new-camp",
        ownerId: "new-owner",
        trainingStartDate: "2026-07-01",
        siteStartDate: "2026-07-08",
        campStartDate: "2026-07-10",
      });

      assert.equal(shifted.campId, "new-camp");
      assert.equal(shifted.ownerId, "new-owner");
      assert.ok(shifted.updatedAt > 100);
      assert.equal(shifted.days[0].date, "2026-07-01");
      assert.equal(shifted.days[0].label, "07/01 集訓");
      assert.equal(shifted.days[1].date, "2026-07-08");
      assert.equal(shifted.days[1].label, "07/08 駐站");
      assert.equal(shifted.days[2].date, "2026-07-10");
      assert.equal(shifted.days[2].label, "07/10 Day 1");
      assert.equal(shifted.days[3].date, "2026-07-11");
      assert.equal(shifted.days[3].label, "07/11 Day 2");
      assert.equal(shifted.days[4].date, "2026-01-05");
      assert.equal(shifted.days[4].label, "01/05 行前");
      // Original must remain unchanged.
      assert.equal(source.days[0].date, "2026-01-10");
    });
  });

  describe("readPickedScheduleDay", () => {
    it("accepts only valid same-day picks", () => {
      const raw = JSON.stringify({ dayId: "day-2", on: "2026-01-30" });
      assert.deepEqual(readPickedScheduleDay(raw, "2026-01-30"), { dayId: "day-2", on: "2026-01-30" });
      assert.equal(readPickedScheduleDay(raw, "2026-01-31"), null);
      for (const bad of [null, "", "{", '{"dayId":"","on":"2026-01-30"}', '{"day":"Day 1","on":"2026-01-30"}']) {
        assert.equal(readPickedScheduleDay(bad, "2026-01-30"), null);
      }
    });
  });
});
