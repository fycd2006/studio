import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ScheduleDay } from "../../src/types/schedule";
import {
  applyDayDate,
  dateChoices,
  dayDescription,
  dayGridColumns,
  dayShortName,
  formatDayChipDate,
  formatDayDate,
  formatDayOptionLabel,
  inferDayFromDate,
  insertDayInOrder,
  suggestNextDay,
  type CampDateRanges,
} from "../../src/lib/schedule-days";

function makeDay(
  id: string,
  overrides: Partial<ScheduleDay> = {},
): ScheduleDay {
  return {
    id,
    phase: "camp",
    label: id,
    slots: [],
    ...overrides,
  };
}

describe("formatDayDate & formatDayChipDate", () => {
  it("formats valid ISO dates in zh and en without timezone drift", () => {
    // 2026-07-01 is Wednesday
    assert.equal(formatDayDate("2026-07-01", false), "7/1 三");
    assert.equal(formatDayDate("2026-07-01", true), "Wed 7/1");
    assert.equal(formatDayChipDate("2026-07-01", false), "三 7/1");
    assert.equal(formatDayChipDate("2026-07-01", true), "Wed 7/1");

    // 2028-02-29 leap day is Tuesday
    assert.equal(formatDayDate("2028-02-29", false), "2/29 二");
    assert.equal(formatDayDate("2028-02-29", true), "Tue 2/29");

    // Year end 2026-12-31 is Thursday
    assert.equal(formatDayDate("2026-12-31", false), "12/31 四");
    assert.equal(formatDayDate("2027-01-01", false), "1/1 五");
  });

  it("returns empty string for missing or invalid dates including non-leap Feb 29", () => {
    for (const bad of [undefined, null, "", "2026-02-29", "2026-13-01", "2026-04-31", "not-a-date"]) {
      assert.equal(formatDayDate(bad, false), "");
      assert.equal(formatDayDate(bad, true), "");
      assert.equal(formatDayChipDate(bad, false), "");
    }
  });
});

describe("inferDayFromDate", () => {
  const camp: CampDateRanges = {
    trainingStartDate: "2026-01-21",
    trainingEndDate: "2026-01-23",
    siteStartDate: "2026-01-24",
    siteEndDate: "2026-01-24",
    campStartDate: "2026-01-25",
    campEndDate: "2026-01-31",
  };

  it("maps training, stationing, and camp dates including beyond CAMP_DAYS", () => {
    assert.deepEqual(inferDayFromDate(camp, "2026-01-21"), { phase: "training" });
    assert.deepEqual(inferDayFromDate(camp, "2026-01-24"), { phase: "stationing" });
    assert.deepEqual(inferDayFromDate(camp, "2026-01-25"), {
      phase: "camp",
      campDayKey: "Day 1",
    });
    assert.deepEqual(inferDayFromDate(camp, "2026-01-29"), {
      phase: "camp",
      campDayKey: "Day 5",
    });
    // 第 6 天超過 CAMP_DAYS 上限，仍屬 camp 但不給無效 campDayKey
    assert.deepEqual(inferDayFromDate(camp, "2026-01-30"), { phase: "camp" });
    assert.equal(inferDayFromDate(camp, "2026-02-01"), null);
  });

  it("prefers camp over overlapping training/stationing ranges", () => {
    const overlapping: CampDateRanges = {
      trainingStartDate: "2026-07-01",
      trainingEndDate: "2026-07-04",
      siteStartDate: "2026-07-03",
      siteEndDate: "2026-07-04",
      campStartDate: "2026-07-04",
      campEndDate: "2026-07-06",
    };
    assert.deepEqual(inferDayFromDate(overlapping, "2026-07-02"), {
      phase: "training",
    });
    assert.deepEqual(inferDayFromDate(overlapping, "2026-07-03"), {
      phase: "stationing",
    });
    assert.deepEqual(inferDayFromDate(overlapping, "2026-07-04"), {
      phase: "camp",
      campDayKey: "Day 1",
    });
  });

  it("handles month/year boundaries, Feb 29, and camps without dates", () => {
    const crossYear: CampDateRanges = {
      campStartDate: "2026-12-30",
      campEndDate: "2027-01-02",
    };
    assert.deepEqual(inferDayFromDate(crossYear, "2027-01-01"), {
      phase: "camp",
      campDayKey: "Day 3",
    });

    const leapCamp: CampDateRanges = {
      campStartDate: "2028-02-28",
      campEndDate: "2028-03-01",
    };
    assert.deepEqual(inferDayFromDate(leapCamp, "2028-02-29"), {
      phase: "camp",
      campDayKey: "Day 2",
    });
    assert.deepEqual(inferDayFromDate(leapCamp, "2028-03-01"), {
      phase: "camp",
      campDayKey: "Day 3",
    });

    assert.equal(inferDayFromDate({}, "2026-07-01"), null);
    assert.equal(inferDayFromDate(null, "2026-07-01"), null);
  });
});

describe("suggestNextDay", () => {
  it("picks the day after the latest dated day across month, year, and leap boundaries", () => {
    const camp: CampDateRanges = {
      campStartDate: "2028-02-28",
      campEndDate: "2028-03-02",
    };
    const nextLeap = suggestNextDay(
      [makeDay("d1", { date: "2028-02-28", campDayKey: "Day 1", label: "Day 1" })],
      camp,
    );
    assert.deepEqual(nextLeap, {
      phase: "camp",
      date: "2028-02-29",
      campDayKey: "Day 2",
      label: "Day 2",
    });

    const nextNonLeap = suggestNextDay(
      [makeDay("d1", { date: "2026-02-28", label: "Day 1" })],
      null,
    );
    assert.equal(nextNonLeap.date, "2026-03-01");

    const nextYear = suggestNextDay(
      [makeDay("d1", { date: "2026-12-31", label: "Day 1" })],
      null,
    );
    assert.equal(nextYear.date, "2027-01-01");
  });

  it("uses the first unused configured camp date when no existing day has a date", () => {
    const camp: CampDateRanges = {
      trainingStartDate: "2026-07-01",
      trainingEndDate: "2026-07-02",
      campStartDate: "2026-07-03",
      campEndDate: "2026-07-05",
    };
    const suggested = suggestNextDay([], camp);
    assert.deepEqual(suggested, {
      phase: "training",
      date: "2026-07-01",
      label: "集訓 D1",
    });
  });

  it("falls back to camp phase without date when camp has no configured dates", () => {
    const suggested = suggestNextDay(
      [makeDay("d1", { phase: "camp", label: "Day 1", campDayKey: "Day 1" })],
      {},
    );
    assert.deepEqual(suggested, {
      phase: "camp",
      label: "Day 2",
      campDayKey: "Day 2",
    });
    assert.equal(suggested.date, undefined);

    // 超過 5 天後不再產生超界 campDayKey
    const sixDays = Array.from({ length: 5 }, (_, i) =>
      makeDay(`d${i + 1}`, { phase: "camp", label: `Day ${i + 1}`, campDayKey: `Day ${i + 1}` }),
    );
    const sixth = suggestNextDay(sixDays, {});
    assert.deepEqual(sixth, { phase: "camp", label: "Day 6" });
  });
});

describe("dateChoices", () => {
  it("groups configured dates by phase, marks usedByLabel excluding current, deduplicates overlaps, and caps at 21", () => {
    const camp: CampDateRanges = {
      trainingStartDate: "2026-07-01",
      trainingEndDate: "2026-07-03",
      siteStartDate: "2026-07-03",
      siteEndDate: "2026-07-03",
      campStartDate: "2026-07-04",
      campEndDate: "2026-07-05",
    };
    const days = [
      makeDay("d1", { date: "2026-07-01", label: "集訓1", phase: "training" }),
      makeDay("d2", { date: "2026-07-04", label: "Day 1", phase: "camp" }),
    ];

    const choices = dateChoices(camp, days, days[0]);
    assert.deepEqual(choices, [
      { date: "2026-07-01", phase: "training" },
      { date: "2026-07-02", phase: "training" },
      { date: "2026-07-03", phase: "stationing" },
      { date: "2026-07-04", phase: "camp", usedByLabel: "Day 1" },
      { date: "2026-07-05", phase: "camp" },
    ]);

    const hugeCamp: CampDateRanges = {
      trainingStartDate: "2026-07-01",
      trainingEndDate: "2026-07-15",
      campStartDate: "2026-07-16",
      campEndDate: "2026-07-30",
    };
    assert.equal(dateChoices(hugeCamp, []).length, 21);
    assert.deepEqual(dateChoices({}, []), []);
  });
});

describe("applyDayDate", () => {
  const camp: CampDateRanges = {
    trainingStartDate: "2026-07-01",
    trainingEndDate: "2026-07-02",
    campStartDate: "2026-07-03",
    campEndDate: "2026-07-05",
  };

  it("updates phase, campDayKey, and default label when they still follow the old date", () => {
    const day = makeDay("d1", {
      date: "2026-07-01",
      phase: "training",
      label: "集訓 D1",
    });
    const updated = applyDayDate(day, "2026-07-04", camp);
    assert.equal(updated.date, "2026-07-04");
    assert.equal(updated.phase, "camp");
    assert.equal(updated.campDayKey, "Day 2");
    assert.equal(updated.label, "Day 2");
  });

  it("preserves user-chosen phase, campDayKey, and custom label", () => {
    const customPhase = makeDay("d1", {
      date: "2026-07-01",
      phase: "other",
      label: "場勘與採買",
    });
    const updated = applyDayDate(customPhase, "2026-07-04", camp);
    assert.equal(updated.date, "2026-07-04");
    assert.equal(updated.phase, "other");
    assert.equal(updated.label, "場勘與採買");

    const customKey = makeDay("d2", {
      date: "2026-07-03",
      phase: "camp",
      campDayKey: "Day 3",
      label: "開幕典禮",
    });
    const updatedKey = applyDayDate(customKey, "2026-07-04", camp);
    assert.equal(updatedKey.date, "2026-07-04");
    assert.equal(updatedKey.campDayKey, "Day 3");
    assert.equal(updatedKey.label, "開幕典禮");
  });

  it("clears only the date when cleared", () => {
    const day = makeDay("d1", {
      date: "2026-07-03",
      phase: "camp",
      campDayKey: "Day 1",
      label: "Day 1",
    });
    const cleared = applyDayDate(day, "", camp);
    assert.equal(cleared.date, undefined);
    assert.equal(cleared.phase, "camp");
    assert.equal(cleared.campDayKey, "Day 1");
    assert.equal(cleared.label, "Day 1");
  });
});

describe("insertDayInOrder & dayGridColumns", () => {
  it("inserts in date order only when all existing days are dated ascending", () => {
    const ordered = [
      makeDay("d1", { date: "2026-07-01" }),
      makeDay("d3", { date: "2026-07-03" }),
    ];
    const inserted = insertDayInOrder(ordered, makeDay("d2", { date: "2026-07-02" }));
    assert.deepEqual(
      inserted.map((d) => d.id),
      ["d1", "d2", "d3"],
    );

    const hasUndated = [
      makeDay("d1", { date: "2026-07-01" }),
      makeDay("d2"),
    ];
    const appended = insertDayInOrder(hasUndated, makeDay("d0", { date: "2026-06-30" }));
    assert.deepEqual(
      appended.map((d) => d.id),
      ["d1", "d2", "d0"],
    );
  });

  it("computes balanced mobile grid columns for 1 to 10 days", () => {
    assert.deepEqual(
      [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(dayGridColumns),
      [1, 2, 3, 4, 5, 3, 4, 4, 5, 5],
    );
  });
});

describe("dayShortName & dayDescription (imported long banners)", () => {
  const realImportedDays: ScheduleDay[] = [
    makeDay("t1", {
      phase: "training",
      date: "2026-01-21",
      label: "01/21 Day 01 北科四教",
    }),
    makeDay("t2", {
      phase: "training",
      date: "2026-01-22",
      label: "01/22 Day 02 北科四教",
    }),
    makeDay("t3", {
      phase: "training",
      date: "2026-01-23",
      label: "行前集訓 2026/01/23 總彩排與器材裝車",
    }),
    makeDay("s1", {
      phase: "stationing",
      date: "2026-01-24",
      label: "01/24 Day 00 (駐站)",
    }),
    makeDay("c1", {
      phase: "camp",
      campDayKey: "Day 1",
      date: "2026-01-25",
      label: "01/25第一天",
    }),
    makeDay("c3", {
      phase: "camp",
      campDayKey: "Day 3",
      date: "2026-01-27",
      label: "01/27第三天 結業式與撤場",
    }),
  ];

  it("extracts concise unique short names for real imported days in zh and en", () => {
    assert.deepEqual(
      realImportedDays.map((d) => dayShortName(d, realImportedDays, false)),
      ["集訓1", "集訓2", "集訓3", "駐站", "Day 1", "Day 3"],
    );
    assert.deepEqual(
      realImportedDays.map((d) => dayShortName(d, realImportedDays, true)),
      ["Training 1", "Training 2", "Training 3", "Stationing", "Day 1", "Day 3"],
    );
  });

  it("strips dates, day numbers, phase words, and empty brackets from descriptions", () => {
    assert.deepEqual(
      realImportedDays.map((d) => dayDescription(d)),
      ["北科四教", "北科四教", "總彩排與器材裝車", "", "", "結業式與撤場"],
    );
  });

  it("preserves meaningful phrases like 一日營運, 天文課, and 3/4 拍", () => {
    assert.equal(dayDescription(makeDay("a", { label: "一日營運" })), "一日營運");
    assert.equal(dayDescription(makeDay("b", { label: "天文課" })), "天文課");
    assert.equal(dayDescription(makeDay("c", { label: "3/4 拍" })), "3/4 拍");
    assert.equal(
      dayDescription(makeDay("d", { date: "2026-03-04", label: "3/4 拍" })),
      "3/4 拍",
    );
    assert.equal(
      dayDescription(makeDay("e", { date: "2026-01-25", label: "01/25 第一天 3/4 拍練習" })),
      "3/4 拍練習",
    );
  });

  it("handles single phase day without number, other/unkeyed camp fallbacks, and duplicate keys", () => {
    const singleTraining = [
      makeDay("t1", { phase: "training", label: "01/21 行前集訓", date: "2026-01-21" }),
      makeDay("o1", { phase: "other", label: "場勘日" }),
      makeDay("o2", { phase: "other", label: "01/22" }),
      makeDay("c1", { phase: "camp", label: "01/25第一天", date: "2026-01-25" }),
      makeDay("c2", { phase: "camp", label: "結業日", date: "2026-01-26" }),
    ];
    assert.deepEqual(
      singleTraining.map((d) => dayShortName(d, singleTraining, false)),
      ["集訓", "場勘日", "第 3 天", "Day 1", "Day 2"],
    );
    assert.deepEqual(
      singleTraining.map((d) => dayShortName(d, singleTraining, true)),
      ["Training", "場勘日", "Day 3", "Day 1", "Day 2"],
    );

    // 重複 campDayKey：不同日期時靠日期列區分，保留原短名；缺日期或同日期時補上序號確保唯一
    const dupWithDates = [
      makeDay("d1", { phase: "camp", campDayKey: "Day 1", date: "2026-07-01" }),
      makeDay("d2", { phase: "camp", campDayKey: "Day 1", date: "2026-07-02" }),
    ];
    assert.deepEqual(
      dupWithDates.map((d) => dayShortName(d, dupWithDates, false)),
      ["Day 1", "Day 1"],
    );

    const dupNoDates = [
      makeDay("d1", { phase: "camp", campDayKey: "Day 1" }),
      makeDay("d2", { phase: "camp", campDayKey: "Day 1" }),
    ];
    assert.deepEqual(
      dupNoDates.map((d) => dayShortName(d, dupNoDates, false)),
      ["Day 1 (1)", "Day 1 (2)"],
    );
  });

  it("names camp days beyond Day 5 as Day N in both languages using label number or camp position", () => {
    const training = makeDay("t", { phase: "training", label: "集訓", date: "2026-01-21" });
    const day6 = makeDay("d6", { label: "第6天 賦歸", date: "2026-01-30" });
    assert.equal(dayShortName(day6, [training, day6], false), "Day 6");
    assert.equal(dayShortName(day6, [training, day6], true), "Day 6");
    assert.equal(dayDescription(day6), "賦歸");
  });

  it("formats select option labels with short name, date, and description", () => {
    assert.equal(
      formatDayOptionLabel(realImportedDays[0], realImportedDays, false),
      "集訓1 · 1/21 三 — 北科四教",
    );
    assert.equal(
      formatDayOptionLabel(realImportedDays[4], realImportedDays, false),
      "Day 1 · 1/25 日",
    );
  });
});
