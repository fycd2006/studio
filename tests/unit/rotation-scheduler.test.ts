import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { generateRotationSchedule, type SchedulerOptions } from "../../src/lib/rotation-scheduler";

/**
 * 排程的規則一律用程式數違規，不靠人看表格。
 * 範圍是精靈畫面調得出來的所有隊數（2～16 的偶數）× 1～16 關 × 三種第一輪輪空選法。
 */

const TEAM_COUNTS = [2, 4, 6, 8, 10, 12, 14, 16];
const STATION_COUNTS = Array.from({ length: 16 }, (_, i) => i + 1);

const makeStations = (count: number): SchedulerOptions["stations"] =>
  Array.from({ length: count }, (_, i) => ({
    planId: `s${i}`, name: `關卡${i + 1}`, location: "", lead: "", assistant: "",
  }));

function schedule(teamCount: number, stationCount: number, options: Partial<SchedulerOptions> = {}) {
  return generateRotationSchedule({
    tableTitle: "測試", day: "Day 1", teamCount, stations: makeStations(stationCount), ...options,
  });
}

/** 把排程表攤平成一場一筆。 */
function matchesOf(result: ReturnType<typeof schedule>) {
  return result.rounds.flatMap((round, r) =>
    round.cells.flatMap((cell, station) => {
      if (cell === "—") return [];
      const match = /^(\d+) vs (\d+)$/.exec(cell);
      assert.ok(match, `第 ${r + 1} 輪的格子格式不對：${cell}`);
      return [{ round: r, station, teams: [Number(match[1]), Number(match[2])] }];
    }),
  );
}

function visitsByTeam(result: ReturnType<typeof schedule>, teamCount: number) {
  const visits = Array.from({ length: teamCount }, () => [] as number[]);
  for (const { station, teams } of matchesOf(result)) {
    for (const team of teams) visits[team - 1].push(station);
  }
  return visits;
}

function eachSize(check: (teams: number, stations: number) => void) {
  for (const teams of TEAM_COUNTS) for (const stations of STATION_COUNTS) check(teams, stations);
}

describe("輪站排程：任何大小都不能違反的規則", () => {
  it("同一輪裡，一隊只會出現在一關", () => {
    eachSize((teams, stations) => {
      const seen = new Set<string>();
      for (const match of matchesOf(schedule(teams, stations))) {
        for (const team of match.teams) {
          const key = `${match.round}/${team}`;
          assert.ok(!seen.has(key), `${teams} 隊 ${stations} 關：第 ${match.round + 1} 輪第 ${team} 小隊被排了兩次`);
          seen.add(key);
        }
      }
    });
  });

  it("一隊不會重複闖同一關", () => {
    eachSize((teams, stations) => {
      visitsByTeam(schedule(teams, stations), teams).forEach((visited, i) => {
        assert.equal(new Set(visited).size, visited.length, `${teams} 隊 ${stations} 關：第 ${i + 1} 小隊重複闖關`);
      });
    });
  });

  it("指定第一輪輪空的關卡，第一輪真的沒有對戰", () => {
    eachSize((teams, stations) => {
      const restCount = Math.max(0, stations - teams / 2);
      const ids = Array.from({ length: stations }, (_, i) => i);
      for (const rest of [ids.slice(0, restCount), ids.slice(stations - restCount)]) {
        const result = schedule(teams, stations, { firstRoundRestStationIds: rest.map((i) => `s${i}`) });
        for (const i of rest) {
          assert.equal(result.rounds[0].cells[i], "—", `${teams} 隊 ${stations} 關：關卡 ${i + 1} 第一輪應該輪空`);
        }
      }
    });
  });

  it("小隊行程與關卡表是同一份資料", () => {
    eachSize((teams, stations) => {
      const result = schedule(teams, stations);
      const visits = visitsByTeam(result, teams);
      result.teamOrders.forEach((team, i) => {
        const fromOrder = team.stations.filter((id) => id !== "—");
        assert.deepEqual(fromOrder, visits[i].map((s) => `s${s}`), `${teams} 隊 ${stations} 關：第 ${i + 1} 小隊`);
      });
    });
  });
});

describe("輪站排程：每一隊都要走完全部關卡", () => {
  it("沒有任何一隊漏掉任何一關", () => {
    eachSize((teams, stations) => {
      visitsByTeam(schedule(teams, stations), teams).forEach((visited, i) => {
        assert.equal(visited.length, stations, `${teams} 隊 ${stations} 關：第 ${i + 1} 小隊只走了 ${visited.length} 關`);
      });
    });
  });

  it("輪數只加到剛好夠用，不多排", () => {
    eachSize((teams, stations) => {
      assert.equal(schedule(teams, stations).rounds.length, Math.max(stations, teams / 2), `${teams} 隊 ${stations} 關`);
    });
  });

  it("8 隊 3 關排 4 輪，第 7、8 小隊也有上場（曾經整場 0 次）", () => {
    const result = schedule(8, 3);
    assert.equal(result.rounds.length, 4);
    assert.deepEqual(visitsByTeam(result, 8).map((v) => v.length), Array(8).fill(3));
  });

  it("4 隊 6 關排 6 輪：三個對手各遇到兩次，而且不會連續兩輪都是同一隊", () => {
    const result = schedule(4, 6);
    const pairs = matchesOf(result).map((m) => m.teams.join(" vs "));
    assert.equal(result.rounds.length, 6);
    for (const pair of new Set(pairs)) assert.equal(pairs.filter((p) => p === pair).length, 2, pair);
    result.rounds.slice(1).forEach((round, i) => {
      const previous = result.rounds[i].cells.filter((cell) => cell !== "—");
      assert.ok(!round.cells.some((cell) => previous.includes(cell)), `第 ${i + 1}、${i + 2} 輪對手相同`);
    });
  });

  it("關卡數多於隊數時，不會一直遇到同一隊", () => {
    eachSize((teams, stations) => {
      if (stations <= teams || teams < 4) return;
      const pairs = matchesOf(schedule(teams, stations)).map((m) => m.teams.join(" vs "));
      const most = Math.max(...[...new Set(pairs)].map((pair) => pairs.filter((p) => p === pair).length));
      const least = Math.ceil(stations / (teams - 1)); // 對手平均分配時的理論下限
      assert.ok(most <= least + 2, `${teams} 隊 ${stations} 關：同一組對戰出現 ${most} 次`);
    });
  });

  it("小隊數多於關卡數 × 2 時，也不會重複遇到同樣的對手", () => {
    eachSize((teams, stations) => {
      if (stations * 2 >= teams) return;
      const pairs = matchesOf(schedule(teams, stations)).map((m) => m.teams.join(" vs "));
      assert.equal(new Set(pairs).size, pairs.length, `${teams} 隊 ${stations} 關有重複對戰`);
    });
  });
});

describe("輪站排程：邊界輸入", () => {
  it("沒有關卡時回傳空表", () => {
    assert.deepEqual(schedule(4, 0).rounds, []);
  });

  it("有指定輪數時，以指定的為準", () => {
    assert.equal(schedule(8, 3, { roundCount: 2 }).rounds.length, 2);
  });

  it("同樣的輸入得到同樣的對戰表", () => {
    assert.deepEqual(schedule(10, 7).rounds, schedule(10, 7).rounds);
  });
});
