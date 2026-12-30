import assert from "node:assert/strict";
import test from "node:test";
import { generateRotationSchedule } from "@/lib/rotation-scheduler";
import {
  defaultTeamCount,
  defaultUnscheduledStationIds,
  evenTeamCount,
  lastRotationSetup,
  scheduledStationUsageMap,
  tablesUsingPlans,
} from "@/lib/rotation-setup";
import type { RotationTableData } from "@/types/plan";

function table(day: string, teamCount: number, planIds: string[], rest: string[] = []): RotationTableData {
  return {
    id: `${day}-${teamCount}`,
    campId: "camp",
    ownerId: "owner",
    ...generateRotationSchedule({
      tableTitle: "表",
      day,
      teamCount,
      firstRoundRestStationIds: rest,
      stations: planIds.map((planId) => ({ planId, name: planId, location: "", lead: "", assistant: "" })),
    }),
  };
}

test("帶入上次的隊數、關卡和第一輪休息的關卡", () => {
  const setup = lastRotationSetup([table("Day 1", 4, ["a", "b", "c"], ["b"])], ["a", "b", "c", "new"]);
  assert.deepEqual(setup, { teamCount: 4, stationIds: ["a", "b", "c"], firstRoundRestIds: ["b"] });
});

test("用帶入的設定重排，第一輪休息的關卡和上次一樣", () => {
  for (const teams of [4, 6, 8]) for (const count of [2, 3, 4, 5, 6]) {
    const ids = Array.from({ length: count }, (_, i) => `p${i}`);
    const before = table("Day 1", teams, ids, [ids[0]]);
    const setup = lastRotationSetup([before], ids)!;
    const after = table("Day 1", setup.teamCount, setup.stationIds, setup.firstRoundRestIds);
    const resting = (t: RotationTableData) => t.rounds[0].cells.map((cell) => cell === "—");
    assert.deepEqual(resting(after), resting(before), `${teams} 隊 ${count} 關`);
  }
});

test("同一個活動排過好幾次時，用天數最後面的那張", () => {
  const tables = [table("Day 3", 8, ["a", "b"]), table("Day 1", 4, ["a"])];
  assert.equal(lastRotationSetup(tables, ["a", "b"])?.teamCount, 8);
});

test("教案刪掉的關卡不帶入，別的活動和手動建的表不算", () => {
  const tables = [table("Day 1", 6, ["a", "gone"]), table("Day 2", 8, ["other"])];
  assert.deepEqual(lastRotationSetup(tables, ["a"])?.stationIds, ["a"]);
  assert.equal(lastRotationSetup(tables, ["never"]), null);
  assert.equal(tablesUsingPlans(tables, ["a"]).length, 1);
});

test("壞掉或空的表不會讓引導打不開", () => {
  const empty = { ...table("Day 1", 4, ["a"]), rounds: [], teamOrders: [] };
  assert.deepEqual(lastRotationSetup([empty], ["a"]), { teamCount: 4, stationIds: ["a"], firstRoundRestIds: [] });
});

test("隊數一定是 2 到 16 的偶數", () => {
  assert.deepEqual([0, 1, 3, 4, 7, 15, 20].map(evenTeamCount), [2, 2, 4, 4, 8, 16, 16]);
  assert.equal(defaultTeamCount([]), 4);
  assert.equal(defaultTeamCount([table("Day 1", 6, ["x"])]), 6);
});

test("scheduledStationUsageMap 跨天彙整已排關卡並依營隊日期排序去重", () => {
  const t1 = { ...table("Day 3", 4, ["a", "b"]), title: "第三天表" };
  const t2 = { ...table("Day 1", 4, ["a", "c"]), title: "第一天表" };
  const t3 = { ...table("Day 1", 6, ["a"]), title: "第一天表" };
  const empty = { ...table("Day 2", 4, ["x"]), stations: [{ id: "", name: "空白", location: "", lead: "", assistant: "" }] };

  const usage = scheduledStationUsageMap([t1, t2, t3, empty]);
  assert.deepEqual(usage.get("a"), {
    days: ["Day 1", "Day 3"],
    tableTitles: ["第三天表", "第一天表"],
  });
  assert.deepEqual(usage.get("b"), { days: ["Day 3"], tableTitles: ["第三天表"] });
  assert.deepEqual(usage.get("c"), { days: ["Day 1"], tableTitles: ["第一天表"] });
  assert.equal(usage.has(""), false);
  assert.equal(usage.has("d"), false);
});

test("defaultUnscheduledStationIds 預設只勾選尚未排過的關卡", () => {
  const usage = scheduledStationUsageMap([table("Day 1", 4, ["a", "c"])]);
  assert.deepEqual(defaultUnscheduledStationIds(["a", "b", "c", "d"], new Map()), ["a", "b", "c", "d"]);
  assert.deepEqual(defaultUnscheduledStationIds(["a", "b", "c", "d"], usage), ["b", "d"]);
  assert.deepEqual(defaultUnscheduledStationIds(["a", "c"], usage), []);
});
