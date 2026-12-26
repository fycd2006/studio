import assert from "node:assert/strict";
import test from "node:test";
import { generateRotationSchedule } from "@/lib/rotation-scheduler";
import {
  extractTeamNumber,
  rotationStop,
  shortTeamLabel,
  swapRounds,
  swapStationCells,
  teamNumberLabel,
} from "@/lib/rotation-itinerary";
import { analyzeRotationHealth, previewRotationSummary } from "@/lib/rotation-health";
import type { RotationTableData } from "@/types/plan";

function buildTable(teamCount: number, stationCount: number): RotationTableData {
  const stations = Array.from({ length: stationCount }, (_, i) => ({
    planId: `st-${i + 1}`,
    name: `關卡${i + 1}`,
    location: `地點${i + 1}`,
    lead: `主${i + 1}`,
    assistant: `副${i + 1}`,
  }));
  return {
    id: "t-test",
    campId: "c-test",
    ownerId: "u-test",
    ...generateRotationSchedule({
      tableTitle: "測試表",
      day: "Day 1",
      teamCount,
      stations,
    }),
  };
}

test("generated even-team schedules have zero repeatStation, solo, or missedStation defects", () => {
  for (const [teams, stations] of [[4, 4], [4, 3], [6, 4], [8, 3], [4, 6]] as const) {
    const table = buildTable(teams, stations);
    const { issues } = analyzeRotationHealth(table);
    const hard = issues.filter((i) => i.type === "repeatStation" || i.type === "solo" || i.type === "missedStation");
    assert.deepEqual(hard, [], `Expected 0 hard issues for ${teams} teams x ${stations} stations`);
  }
});

test("analyzeRotationHealth detects solo, repeatStation, backToBack, and missedStation", () => {
  const base = buildTable(4, 4);
  const broken: RotationTableData = {
    ...base,
    rounds: [
      { cells: ["1 vs 2", "3 vs 4", "", ""] },
      { cells: ["", "", "1 vs 2", "3 vs 4"] }, // backToBack (1v2, 3v4)
      { cells: ["1", "3 vs 4", "", ""] }, // solo (1), repeatStation (1@s1, 3/4@s2), missedStation (2@s2)
      { cells: ["", "", "2 vs 4", "1 vs 3"] },
    ],
  };
  const { issues } = analyzeRotationHealth(broken);
  const types = new Set(issues.map((i) => i.type));
  assert.ok(types.has("solo"));
  assert.ok(types.has("repeatStation"));
  assert.ok(types.has("backToBack"));
  assert.ok(types.has("missedStation"));
});

test("swapRounds keeps rounds and teamOrders synchronized", () => {
  const table = buildTable(4, 4);
  const beforeR0 = table.teamOrders.map((t) => rotationStop(table, t, 0).station?.id ?? null);
  const beforeR2 = table.teamOrders.map((t) => rotationStop(table, t, 2).station?.id ?? null);
  const updates = swapRounds(table, 0, 2);
  const swapped: RotationTableData = { ...table, ...updates };
  const afterR0 = swapped.teamOrders.map((t) => rotationStop(swapped, t, 0).station?.id ?? null);
  const afterR2 = swapped.teamOrders.map((t) => rotationStop(swapped, t, 2).station?.id ?? null);
  assert.deepEqual(afterR0, beforeR2);
  assert.deepEqual(afterR2, beforeR0);
});

test("swapStationCells keeps teamOrders consistent for same-round and cross-round swaps", () => {
  const table = buildTable(4, 4);

  // Same-round swap
  const sameUpdates = swapStationCells(table, { round: 0, column: 0 }, { round: 0, column: 1 });
  const sameTable: RotationTableData = { ...table, ...sameUpdates };
  assert.equal(sameTable.rounds[0].cells[0], table.rounds[0].cells[1]);
  assert.equal(sameTable.rounds[0].cells[1], table.rounds[0].cells[0]);
  for (const team of sameTable.teamOrders) {
    const stop = rotationStop(sameTable, team, 0);
    if (stop.station) {
      const col = sameTable.stations.findIndex((s) => s.id === stop.station!.id);
      assert.ok(col >= 0);
    }
  }

  // Cross-round swap
  const crossUpdates = swapStationCells(table, { round: 0, column: 0 }, { round: 1, column: 2 });
  const crossTable: RotationTableData = { ...table, ...crossUpdates };
  assert.equal(crossTable.rounds[0].cells[0], table.rounds[1].cells[2]);
  assert.equal(crossTable.rounds[1].cells[2], table.rounds[0].cells[0]);
});

test("previewRotationSummary matches generateRotationSchedule round counts", () => {
  for (const [teams, stations] of [[4, 4], [8, 3], [4, 6], [6, 2]] as const) {
    const preview = previewRotationSummary(teams, stations);
    const generated = buildTable(teams, stations);
    assert.ok(preview.openPerRound <= stations);
    assert.equal(preview.totalRounds, generated.rounds.length);
    assert.ok(preview.restRoundsPerTeam >= 0);
    assert.ok(preview.restTeamsPerRound >= 0);
  }
  assert.deepEqual(previewRotationSummary(8, 3), {
    totalRounds: 4,
    openPerRound: 3,
    restStationsR1: 0,
    restRoundsPerTeam: 1,
    restTeamsPerRound: 2,
  });
});

test("extractTeamNumber, teamNumberLabel, and shortTeamLabel handle Arabic and Chinese numerals safely", () => {
  const cases: Array<[string, string | null, string, string]> = [
    ["第 1 小隊", "1", "1", "1隊"],
    ["第1小隊", "1", "1", "1隊"],
    ["Team 3", "3", "3", "3隊"],
    ["第一小隊", "1", "1", "1隊"],
    ["第四小隊", "4", "4", "4隊"],
    ["第十小隊", "10", "10", "10隊"],
    ["第十二小隊", "12", "12", "12隊"],
    ["第二十小隊", "20", "20", "20隊"],
    ["三隊", "3", "3", "3隊"],
    ["小隊二", "2", "2", "2隊"],
    ["紅隊", null, "紅隊", "紅隊"],
    ["一飛沖天", null, "一飛沖天", "一飛沖天"],
  ];
  for (const [input, expectedNum, expectedLabel, expectedShort] of cases) {
    assert.equal(extractTeamNumber(input), expectedNum, `extractTeamNumber(${input})`);
    assert.equal(teamNumberLabel(input), expectedLabel, `teamNumberLabel(${input})`);
    assert.equal(shortTeamLabel(input), expectedShort, `shortTeamLabel(${input})`);
  }
});
