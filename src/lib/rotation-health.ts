import type { RotationTableData } from "@/types/plan";
import { REST, shortTeamLabel, teamInCell } from "./rotation-itinerary";

export interface RotationIssue {
  type: "repeatStation" | "solo" | "backToBack" | "missedStation";
  tag: "重關" | "落單" | "連遇" | "漏關";
  severity: "error" | "warning";
  roundIdx: number;
  stationIdx: number | null;
  label: string;
}

export interface RotationHealthReport {
  issues: RotationIssue[];
  teamStationVisits: Map<string, Map<number, number[]>>;
  roundPairs: Set<string>[];
}

function isRestCell(raw: string) {
  const trimmed = raw.trim();
  return !trimmed || trimmed === REST || trimmed === "休" || trimmed === "休息" || trimmed === "輪空";
}

export function pairKey(idA: string, idB: string) {
  return idA < idB ? `${idA}|${idB}` : `${idB}|${idA}`;
}

/**
 * Quiet-intelligence validator: flags only genuine schedule defects.
 * Does NOT flag mathematically required opponent repeats across non-adjacent rounds
 * or normal team rest rounds when teamCount/2 > stationCount.
 */
export function analyzeRotationHealth(table: RotationTableData): RotationHealthReport {
  const issues: RotationIssue[] = [];
  const teamStationVisits = new Map<string, Map<number, number[]>>();
  const roundPairs: Set<string>[] = table.rounds.map(() => new Set());
  const activeStations = new Set<number>();

  table.rounds.forEach((round, rIdx) => {
    table.stations.forEach((station, sIdx) => {
      const raw = round.cells[sIdx] || "";
      if (isRestCell(raw)) return;

      const assigned = table.teamOrders.filter((team) => teamInCell(raw, team));
      if (!assigned.length) return;
      activeStations.add(sIdx);

      if (assigned.length === 1) {
        issues.push({
          type: "solo",
          tag: "落單",
          severity: "warning",
          roundIdx: rIdx,
          stationIdx: sIdx,
          label: `R${rIdx + 1} ${station.name || "未命名關卡"} · ${shortTeamLabel(assigned[0].name)}`,
        });
      }

      for (const team of assigned) {
        let visitsByStation = teamStationVisits.get(team.id);
        if (!visitsByStation) {
          visitsByStation = new Map();
          teamStationVisits.set(team.id, visitsByStation);
        }
        const rounds = visitsByStation.get(sIdx) ?? [];
        rounds.push(rIdx);
        visitsByStation.set(sIdx, rounds);
      }

      for (let i = 0; i < assigned.length; i++) {
        for (let j = i + 1; j < assigned.length; j++) {
          const key = pairKey(assigned[i].id, assigned[j].id);
          roundPairs[rIdx].add(key);
          if (rIdx > 0 && roundPairs[rIdx - 1].has(key)) {
            issues.push({
              type: "backToBack",
              tag: "連遇",
              severity: "warning",
              roundIdx: rIdx,
              stationIdx: sIdx,
              label: `R${rIdx}/R${rIdx + 1} ${shortTeamLabel(assigned[i].name)} vs ${shortTeamLabel(assigned[j].name)}`,
            });
          }
        }
      }
    });
  });

  for (const team of table.teamOrders) {
    const visitsByStation = teamStationVisits.get(team.id);
    table.stations.forEach((station, sIdx) => {
      const rounds = visitsByStation?.get(sIdx) ?? [];
      if (rounds.length > 1) {
        issues.push({
          type: "repeatStation",
          tag: "重關",
          severity: "error",
          roundIdx: rounds[rounds.length - 1],
          stationIdx: sIdx,
          label: `${shortTeamLabel(team.name)} · ${station.name || "未命名關卡"}（R${rounds.map((r) => r + 1).join("/R")}）`,
        });
      }
    });
  }

  if (table.rounds.length >= table.stations.length && table.rounds.length > 0) {
    for (const team of table.teamOrders) {
      const visitsByStation = teamStationVisits.get(team.id);
      for (const sIdx of activeStations) {
        const rounds = visitsByStation?.get(sIdx) ?? [];
        if (rounds.length === 0) {
          issues.push({
            type: "missedStation",
            tag: "漏關",
            severity: "warning",
            roundIdx: 0,
            stationIdx: sIdx,
            label: `${shortTeamLabel(team.name)} 漏「${table.stations[sIdx]?.name || "未命名關卡"}」`,
          });
        }
      }
    }
  }

  return { issues, teamStationVisits, roundPairs };
}

export function previewRotationSummary(teamCount: number, stationCount: number) {
  const safeTeams = Math.max(0, teamCount);
  const safeStations = Math.max(0, stationCount);
  const halfTeams = Math.floor(safeTeams / 2);
  const openPerRound = Math.min(safeStations, halfTeams);
  const totalRounds = safeStations > 0 && halfTeams > 0 ? Math.max(safeStations, halfTeams) : 0;
  const restStationsR1 = Math.max(0, safeStations - openPerRound);
  const restRoundsPerTeam = Math.max(0, totalRounds - safeStations);
  const restTeamsPerRound = Math.max(0, safeTeams - openPerRound * 2);
  return { totalRounds, openPerRound, restStationsR1, restRoundsPerTeam, restTeamsPerRound };
}
