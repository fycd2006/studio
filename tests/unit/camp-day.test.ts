import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { defaultCampDay, localDate, readPickedDay } from "../../src/lib/camp-day";

const camp = { start: "2026-01-30", end: "2026-02-02" };

describe("闖關與計時一打開先看哪一天", () => {
  it("營期中看今天，跨月也算對", () => {
    assert.equal(defaultCampDay({ ...camp, today: "2026-01-30", daysWithTables: [] }), "Day 1");
    assert.equal(defaultCampDay({ ...camp, today: "2026-02-01", daysWithTables: ["Day 1"] }), "Day 3");
  });

  it("營期外看第一個有表的日子，都沒有就 Day 1", () => {
    assert.equal(defaultCampDay({ ...camp, today: "2026-01-29", daysWithTables: ["Day 3", "Day 2"] }), "Day 2");
    assert.equal(defaultCampDay({ ...camp, today: "2026-02-03", daysWithTables: ["Day 4"] }), "Day 4");
    assert.equal(defaultCampDay({ today: "2026-02-03", daysWithTables: [] }), "Day 1");
  });

  it("營期超過五天時，第六天起退回有表的日子", () => {
    assert.equal(
      defaultCampDay({ start: "2026-01-01", end: "2026-01-10", today: "2026-01-07", daysWithTables: ["Day 2"] }),
      "Day 2",
    );
  });

  it("手動選的日期只在當天有效，舊格式與壞資料不採用", () => {
    const raw = JSON.stringify({ day: "Day 2", on: "2026-01-30" });
    assert.equal(readPickedDay(raw, "2026-01-30"), "Day 2");
    assert.equal(readPickedDay(raw, "2026-01-31"), null);
    for (const bad of [null, "Day 3", "{", '{"day":"Day 9","on":"2026-01-30"}']) {
      assert.equal(readPickedDay(bad, "2026-01-30"), null);
    }
  });

  it("日期用當地時間", () => {
    assert.equal(localDate(new Date(2026, 0, 5, 0, 30)), "2026-01-05");
  });
});
