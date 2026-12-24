import { REST, teamInCell } from "./rotation-itinerary";
import type { RotationRound, Station, TeamOrder } from "@/types/plan";

export interface PlanStationInput {
  planId: string;
  name: string;
  location: string;
  lead: string;
  assistant: string;
}

export interface SchedulerOptions {
  tableTitle: string;
  day: string;
  teamCount: number; // default 4
  roundCount?: number; // optional override
  matchupMode?: "fixed_pairs" | "rotate_opponents"; // legacy optional
  firstRoundRestStationIds?: string[];
  stations: PlanStationInput[];
}

export interface GeneratedSchedule {
  title: string;
  day: string;
  stations: Station[];
  rounds: RotationRound[];
  teamOrders: TeamOrder[];
}

/** 一輪的對戰：`matches[關卡]` 是 [隊, 隊]（0 起算），沒有對戰的關卡是 null。 */
type RoundMatches = Array<[number, number] | null>;

/**
 * 每一隊都剛好走完每一關一次的對戰表，輪數是理論最少的 max(關卡數, 隊數 / 2)。
 *
 * 為什麼用構造的，不用逐輪貪婪配對：貪婪法只看眼前這一輪，小隊數超過
 * 「關卡數 × 2」時會一直選編號小的隊。8 隊 3 關的結果是第 7、8 小隊整場沒上場。
 *
 * 前提：隊數為偶數。
 */
function buildFullCoverageRounds(teamCount: number, stationCount: number): RoundMatches[] {
  const half = teamCount / 2;
  if (stationCount > teamCount) return buildGroupedRounds(teamCount, stationCount);
  if (stationCount <= half) return buildSplitRounds(half, stationCount);
  // 這種大小用起始組循環移位必定無解（位移總和會矛盾），改用拉丁方
  if (stationCount === half + 1 && half % 2 === 0) return buildLatinRounds(stationCount);
  return buildCyclicRounds(teamCount, stationCount);
}

/**
 * 關卡數 > 隊數：把關卡平均分成幾組，每組各自走完，再讓各組輪流出賽，關主才有得休息。
 * 每組的大小都在 [隊數 / 2, 隊數] 之間，所以每一輪都全員上場，總輪數剛好等於關卡數。
 *
 * 每組直接套用同一張對戰表會一直遇到同樣的對手，所以逐組換隊號，挑重複最少的分法。
 */
function buildGroupedRounds(teamCount: number, stationCount: number): RoundMatches[] {
  const relabels = shuffledTeams(teamCount, 60);
  let best: { cost: number; rounds: RoundMatches[] } | null = null;

  const maxGroups = Math.floor(stationCount / (teamCount / 2));
  for (let groupCount = Math.ceil(stationCount / teamCount); groupCount <= maxGroups; groupCount++) {
    const met = new Map<string, number>();
    const groups: RoundMatches[][] = [];
    let cost = 0;
    let offset = 0;

    for (let group = 0; group < groupCount; group++) {
      const size = Math.floor((stationCount + group) / groupCount);
      const base = buildFullCoverageRounds(teamCount, size);
      let pick: { cost: number; rounds: RoundMatches[] } | null = null;

      for (const relabel of relabels) {
        const rounds = base.map((matches) => matches.map((match): [number, number] | null => {
          if (!match) return null;
          const [a, b] = [relabel[match[0]], relabel[match[1]]];
          return a < b ? [a, b] : [b, a];
        }));
        // 遇過幾次就加幾分；緊接著的上一輪才剛遇過，再多加一分
        const previous = groups[group - 1];
        const relabelCost = rounds.reduce((sum, matches, r) => {
          const justMet = new Set(previous?.[r]?.map(String));
          return matches.reduce((n, match) =>
            match ? n + (met.get(String(match)) ?? 0) + (justMet.has(String(match)) ? 1 : 0) : n, sum);
        }, 0);
        if (!pick || relabelCost < pick.cost) pick = { cost: relabelCost, rounds };
      }

      cost += pick!.cost;
      for (const match of pick!.rounds.flat()) {
        if (match) met.set(String(match), (met.get(String(match)) ?? 0) + 1);
      }
      const start = offset;
      groups.push(pick!.rounds.map((matches) => {
        const row: RoundMatches = Array(stationCount).fill(null);
        matches.forEach((match, i) => { row[start + i] = match; });
        return row;
      }));
      offset += size;
    }

    // 同一組內本來就避不開的重複也要算進去，不同分法才比得出高下
    cost = [...met.values()].reduce((sum, n) => sum + n * n, cost);
    if (!best || cost < best.cost) {
      const longest = Math.max(...groups.map((rounds) => rounds.length));
      const rounds = Array.from({ length: longest }, (_, r) => groups.flatMap((g) => g.slice(r, r + 1))).flat();
      best = { cost, rounds };
    }
  }
  return best!.rounds;
}

/** 固定的幾種隊號排列（第一種是原順序）。用固定種子，同樣的輸入才會得到同樣的對戰表。 */
function shuffledTeams(teamCount: number, count: number): number[][] {
  let seed = 1;
  return Array.from({ length: count }, (_, n) => {
    const teams = Array.from({ length: teamCount }, (_, i) => i);
    for (let i = teamCount - 1; n > 0 && i > 0; i--) {
      seed = (seed * 48271) % 2147483647;
      const j = seed % (i + 1);
      [teams[i], teams[j]] = [teams[j], teams[i]];
    }
    return teams;
  });
}

/** 關卡數 ≤ 隊數 / 2：兩個半區以不同步伐輪轉，所以對手每輪都換。 */
function buildSplitRounds(half: number, stationCount: number): RoundMatches[] {
  // 4 與 8 沒有加法解，改用 XOR 才能完全不重複對手
  const xorStep = ({ 4: [0, 2, 3, 1], 8: [0, 2, 4, 6, 3, 1, 7, 5] } as Record<number, number[]>)[half];
  return Array.from({ length: half }, (_, round) =>
    Array.from({ length: stationCount }, (_, station): [number, number] => {
      if (xorStep) return [round ^ station, half + (round ^ xorStep[station])];
      const step = 2 * station + (half % 2 === 0 && station >= half / 2 ? 1 : 0);
      return [(round + station) % half, half + ((round + step) % half)];
    }),
  );
}

/** 關卡數 = 隊數 / 2 + 1：兩個半區各走一個拉丁方，第 r 輪由第 r 關休息。 */
function buildLatinRounds(stationCount: number): RoundMatches[] {
  const half = stationCount - 1;
  // 離線搜尋出的排列，讓重複對手較少。沒有列到的大小用原順序，仍保證走完全關。
  const relabel = ({
    5: [3, 2, 1, 4, 0],
    7: [3, 5, 4, 2, 0, 1, 6],
    9: [3, 6, 0, 2, 7, 1, 8, 5, 4],
  } as Record<number, number[]>)[stationCount] ?? Array.from({ length: stationCount }, (_, i) => i);

  return Array.from({ length: stationCount }, (_, round) => {
    const matches: RoundMatches = Array(stationCount).fill(null);
    for (let i = 0; i < half; i++) matches[(round + i + 1) % stationCount] = [i, -1];
    for (let i = 0; i < half; i++) {
      matches[relabel[(relabel.indexOf(round) + i + 1) % stationCount]]![1] = half + i;
    }
    return matches;
  });
}

/**
 * 其餘大小（Howell design 的 starter–adder 構造）：找出第一輪的配對與各自的
 * 關卡位移，之後每一輪整組往後移一格。先找完全不重複對手的解，找不到才逐步放寬。
 */
function buildCyclicRounds(teamCount: number, stationCount: number): RoundMatches[] {
  const fixedTeams = teamCount - stationCount; // 不參與移位的隊
  const half = stationCount / 2;

  const search = (repeatBudget: number): Array<[number, number | null, number]> | null => {
    const paired = Array(stationCount).fill(false);
    const shifted = Array(stationCount).fill(false);
    const usedShift = Array(stationCount).fill(false);
    const gapUses = Array(stationCount).fill(0);
    const result: Array<[number, number | null, number]> = [];
    let steps = 0;

    const place = (first: number, second: number | null, next: () => boolean): boolean => {
      for (let shift = 0; shift < stationCount; shift++) {
        const a = (first + shift) % stationCount;
        const b = second === null ? null : (second + shift) % stationCount;
        if (usedShift[shift] || shifted[a] || (b !== null && shifted[b])) continue;
        usedShift[shift] = shifted[a] = true;
        if (b !== null) shifted[b] = true;
        result.push([first, second, shift]);
        if (next()) return true;
        result.pop();
        usedShift[shift] = shifted[a] = false;
        if (b !== null) shifted[b] = false;
      }
      return false;
    };

    const solve = (fixedLeft: number, budget: number): boolean => {
      const first = paired.indexOf(false);
      if (first < 0) return fixedLeft === 0;
      if (++steps > 20_000) return false; // 在瀏覽器主執行緒上跑，搜尋量要有上限
      paired[first] = true;
      for (let second = first + 1; second < stationCount; second++) {
        if (paired[second]) continue;
        // 移位後會再遇到同樣對手的兩種情況。間距重複時每一輪都中，
        // 間距剛好半圈時只有一半的輪次中，所以代價是 2 比 1。
        const gap = Math.min(second - first, stationCount - second + first);
        const cost = (gapUses[gap] > 0 ? 2 : 0) + (gap === half ? 1 : 0);
        if (cost > budget) continue;
        paired[second] = true;
        gapUses[gap]++;
        if (place(first, second, () => solve(fixedLeft, budget - cost))) return true;
        gapUses[gap]--;
        paired[second] = false;
      }
      if (fixedLeft > 0 && place(first, null, () => solve(fixedLeft - 1, budget))) return true;
      paired[first] = false;
      return false;
    };
    return solve(fixedTeams, repeatBudget) ? result : null;
  };

  let starter: ReturnType<typeof search> = null;
  for (let budget = 0; !starter && budget <= teamCount; budget++) starter = search(budget);
  if (!starter) throw new Error(`找不到 ${teamCount} 隊 ${stationCount} 關的完整排程`);

  let nextFixed = stationCount;
  const pairs = starter.map(([a, b, shift]) => ({ a, b: b ?? nextFixed++, shift }));
  return Array.from({ length: stationCount }, (_, round) => {
    const matches: RoundMatches = Array(stationCount).fill(null);
    for (const { a, b, shift } of pairs) {
      matches[(round - shift + stationCount) % stationCount] = [
        (a + round) % stationCount,
        b >= stationCount ? b : (b + round) % stationCount,
      ];
    }
    return matches;
  });
}

/**
 * Hierarchical Automatic Scheduler:
 * Strictly prioritizes in order:
 * 1. 競爭隊伍要不同 (Opponents change each round)
 * 2. 隊伍零重複闖關 (Zero station repeats: each team visits a station at most once)
 * 3. 關主可以隔一關休息 (Station masters rest every other round)
 * 4. 第一輪輪空指定 (Round 1 custom resting stations)
 */
export function generateRotationSchedule(options: SchedulerOptions): GeneratedSchedule {
  const {
    tableTitle,
    day,
    teamCount = 4,
    stations: inputStations,
  } = options;

  const stationCount = inputStations.length;
  if (stationCount === 0) {
    return {
      title: tableTitle,
      day,
      stations: [],
      rounds: [],
      teamOrders: [],
    };
  }

  // Convert inputs to Station objects
  const stations: Station[] = inputStations.map((s, idx) => ({
    id: s.planId || Math.random().toString(36).substr(2, 9),
    name: s.name || `關卡${idx + 1}`,
    location: s.location || "",
    lead: s.lead || "",
    assistant: s.assistant || "",
  }));

  // Create team orders (1-indexed teams: 第 1 小隊 ~ 第 M 小隊)
  const teams: TeamOrder[] = Array.from({ length: teamCount }, (_, i) => ({
    id: Math.random().toString(36).substr(2, 9),
    name: `第 ${i + 1} 小隊`,
    stations: [],
  }));

  const rounds: RotationRound[] = [];

  // ── FIRST ROUND RESTING STATIONS RESOLUTION ──
  const activeMatches = Math.floor(teamCount / 2);
  const maxRestCount = Math.max(0, stationCount - activeMatches);
  const requestedRestIds = new Set(options.firstRoundRestStationIds || []);

  // Filter requested resting station indices in station array order
  let restIndices: number[] = stations
    .map((s, idx) => (requestedRestIds.has(s.id) ? idx : -1))
    .filter((idx) => idx !== -1);

  if (restIndices.length > maxRestCount) {
    restIndices = restIndices.slice(0, maxRestCount);
  }

  // If fewer than maxRestCount selected, fill remainder from the end of stations
  for (let i = stationCount - 1; i >= 0 && restIndices.length < maxRestCount; i--) {
    if (!restIndices.includes(i)) {
      restIndices.push(i);
    }
  }
  const restSet = new Set(restIndices);

  if (teamCount === 4 && stationCount === 4) {
    // ═════════════════════════════════════════════════════════════════════════
    // 4 TEAMS, 4 STATIONS: PERFECT 3-TIER HIERARCHICAL SOLUTION
    // 1. 競爭隊伍要不同: T1 plays 2 -> 3 -> 2 -> 3 (switches every round!)
    // 2. 隊伍零重複闖關: All 4 teams visit all 4 distinct stations!
    // 3. 關主隔一關休息: Active stations and resting stations alternate every round!
    // 4. 第一輪輪空: Exactly respects the selected rest stations!
    // ═════════════════════════════════════════════════════════════════════════
    const act = [0, 1, 2, 3].filter((i) => !restSet.has(i));
    const [aA, aB] = act;
    const [rA, rB] = restIndices;

    const schedule4 = [
      Array(4).fill("—"),
      Array(4).fill("—"),
      Array(4).fill("—"),
      Array(4).fill("—"),
    ];
    schedule4[0][aA] = "1 vs 2";
    schedule4[0][aB] = "3 vs 4";
    schedule4[1][rA] = "1 vs 3";
    schedule4[1][rB] = "2 vs 4";
    schedule4[2][aA] = "3 vs 4";
    schedule4[2][aB] = "1 vs 2";
    schedule4[3][rA] = "2 vs 4";
    schedule4[3][rB] = "1 vs 3";

    const roundsToUse = options.roundCount ? Math.min(options.roundCount, 4) : 4;
    for (let r = 0; r < roundsToUse; r++) {
      rounds.push({ cells: schedule4[r] });
    }
  } else if (teamCount === 4 && stationCount === 3) {
    // ═════════════════════════════════════════════════════════════════════════
    // 4 TEAMS, 3 STATIONS (3 Rounds):
    // 1. 隊伍零重複闖關: 100% 零重複闖關 across all 4 teams!
    // 2. 關主隔關休息: 各關卡均輪休 1 關
    // 3. 第一輪輪空: Exactly respects the selected resting station restIdx!
    // ═════════════════════════════════════════════════════════════════════════
    const restIdx = restIndices[0] !== undefined ? restIndices[0] : 2;
    const schedule3: string[][] = [];
    for (let r = 0; r < 3; r++) {
      const cells = Array(3).fill("—");
      const rest = (restIdx + r) % 3;
      const m1 = (restIdx + 1 + r) % 3;
      const m2 = (restIdx + 2 + r) % 3;
      cells[rest] = "—";
      cells[m1] = "1 vs 2";
      cells[m2] = "3 vs 4";
      schedule3.push(cells);
    }
    const roundsToUse = options.roundCount ? Math.min(options.roundCount, 3) : 3;
    for (let r = 0; r < roundsToUse; r++) {
      rounds.push({ cells: schedule3[r] });
    }
  } else if (teamCount === 6 && stationCount === 3) {
    // ═════════════════════════════════════════════════════════════════════════
    // 6 TEAMS, 3 STATIONS (3 Rounds):
    // 1. 競爭隊伍要不同: 100% 全不同對手 (T1: vs 2, 3, 6; T2: vs 1, 5, 4...)
    // 2. 隊伍零重複闖關: 100% 6隊皆完整且無重複輪轉 S1, S2, S3
    // ═════════════════════════════════════════════════════════════════════════
    const schedule6x3 = [
      ["1 vs 2", "3 vs 4", "5 vs 6"],
      ["4 vs 6", "2 vs 5", "1 vs 3"],
      ["3 vs 5", "1 vs 6", "2 vs 4"],
    ];
    const roundsToUse = options.roundCount ? Math.min(options.roundCount, 3) : 3;
    for (let r = 0; r < roundsToUse; r++) {
      rounds.push({ cells: schedule6x3[r] });
    }
  } else if (teamCount === 4 && stationCount === 2) {
    // ═════════════════════════════════════════════════════════════════════════
    // 4 TEAMS, 2 STATIONS (2 Rounds):
    // 隊伍零重複闖關: T1, T2: S1 -> S2; T3, T4: S2 -> S1 (100% 零重複闖關)
    // ═════════════════════════════════════════════════════════════════════════
    const schedule2 = [
      ["1 vs 2", "3 vs 4"],
      ["3 vs 4", "1 vs 2"],
    ];
    const roundsToUse = options.roundCount ? Math.min(options.roundCount, 2) : 2;
    for (let r = 0; r < roundsToUse; r++) {
      rounds.push({ cells: schedule2[r] });
    }
  } else if (teamCount % 2 === 0) {
    // ═════════════════════════════════════════════════════════════════════════
    // 隊數為偶數：自動加輪，直到每一隊都走完每一關
    // 1. 隊伍零重複闖關，而且沒有任何一隊漏掉任何一關
    // 2. 競爭隊伍盡量不同
    // 3. 第一輪輪空：把第一輪沒有對戰的位置對應到指定休息的關卡
    // ═════════════════════════════════════════════════════════════════════════
    const schedule = buildFullCoverageRounds(teamCount, stationCount);
    const active = stations.map((_, i) => i).filter((i) => !restSet.has(i));
    const resting = [...restIndices];
    const stationAt = schedule[0].map((match) => (match ? active.shift()! : resting.shift()!));

    for (const matches of schedule.slice(0, options.roundCount || schedule.length)) {
      const cells: string[] = Array(stationCount).fill("—");
      matches.forEach((match, i) => {
        if (!match) return;
        const [a, b] = [...match].sort((x, y) => x - y);
        cells[stationAt[i]] = `${a + 1} vs ${b + 1}`;
      });
      rounds.push({ cells });
    }
  } else {
    // ═════════════════════════════════════════════════════════════════════════
    // 隊數為奇數（精靈畫面選不到）: Constraint Satisfaction Solver
    // 每關兩隊對戰時，奇數隊不可能剛好各走一次，所以這裡不保證全關走完。
    // Strictly enforces:
    // 1. 隊伍零重複闖關: No team is assigned to a station it has visited before
    // 2. 競爭隊伍盡量不同: Greedily pairs teams that haven't played against each other
    // 3. 第一輪輪空: Round 0 strictly excludes the rest stations
    // ═════════════════════════════════════════════════════════════════════════
    const visitedStations: Record<number, Set<number>> = {};
    for (let t = 1; t <= teamCount; t++) visitedStations[t] = new Set();
    const opponentHistory: Record<number, Set<number>> = {};
    for (let t = 1; t <= teamCount; t++) opponentHistory[t] = new Set();

    const numRounds = options.roundCount || Math.min(teamCount, stationCount);
    const availableTeams = Array.from({ length: teamCount }, (_, i) => i + 1);

    for (let r = 0; r < numRounds; r++) {
      const roundCells = Array(stationCount).fill("—");
      let stationOrder: number[];

      if (r === 0) {
        stationOrder = Array.from({ length: stationCount }, (_, i) => i).filter(
          (s) => !restSet.has(s)
        );
      } else {
        const priorResting = Array.from({ length: stationCount }, (_, i) => i).filter(
          (s) => restSet.has(s)
        );
        const priorActive = Array.from({ length: stationCount }, (_, i) => i).filter(
          (s) => !restSet.has(s)
        );
        stationOrder = [...priorResting, ...priorActive].map(
          (s, idx) => (s + r) % stationCount
        );
        stationOrder = Array.from(new Set(stationOrder));
      }

      const roundUsedTeams = new Set<number>();

      for (const s of stationOrder) {
        if (roundUsedTeams.size + 2 > teamCount) break;

        // Filter eligible teams that haven't visited station s
        const eligibleTeams = availableTeams.filter(
          (t) => !roundUsedTeams.has(t) && !visitedStations[t].has(s)
        );
        if (eligibleTeams.length < 2) continue;

        // Pick pair that has played least
        let bestPair: [number, number] | null = null;
        let minOppHistory = 999;

        for (let i = 0; i < eligibleTeams.length; i++) {
          for (let j = i + 1; j < eligibleTeams.length; j++) {
            const tA = eligibleTeams[i],
              tB = eligibleTeams[j];
            const played = opponentHistory[tA].has(tB) ? 1 : 0;
            if (played < minOppHistory) {
              minOppHistory = played;
              bestPair = [tA, tB];
              if (played === 0) break;
            }
          }
          if (minOppHistory === 0) break;
        }

        if (bestPair) {
          const [tA, tB] = bestPair;
          roundCells[s] = `${tA} vs ${tB}`;
          roundUsedTeams.add(tA);
          roundUsedTeams.add(tB);
          visitedStations[tA].add(s);
          visitedStations[tB].add(s);
          opponentHistory[tA].add(tB);
          opponentHistory[tB].add(tA);
        }
      }
      rounds.push({ cells: roundCells });
    }
  }

  for (const team of teams) {
    team.stations = rounds.map(round => {
      const column = round.cells.findIndex(cell => teamInCell(cell, team));
      return stations[column]?.id ?? REST;
    });
  }

  return {
    title: tableTitle,
    day,
    stations,
    rounds,
    teamOrders: teams,
  };
}
