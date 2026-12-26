import type { RotationTableData, Station, TeamOrder } from "@/types/plan";

export const REST = "—";

export function teamKey(name: string) {
  const text = name.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
  const numbered = text.match(/^(?:第\s*(\d+)\s*小隊|team\s*(\d+)|(\d+))$/);
  return numbered ? String(Number(numbered[1] || numbered[2] || numbered[3])) : text;
}

const CHINESE_DIGITS: Record<string, number> = {
  一: 1,
  二: 2,
  兩: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
};

function parseChineseNumber(raw: string): number | null {
  if (!raw) return null;
  if (raw === "十") return 10;
  if (raw.length === 1) return CHINESE_DIGITS[raw] ?? null;
  const tenIdx = raw.indexOf("十");
  if (tenIdx === -1) return null;
  const tensPart = raw.slice(0, tenIdx);
  const onesPart = raw.slice(tenIdx + 1);
  const tens = tensPart ? CHINESE_DIGITS[tensPart] : 1;
  const ones = onesPart ? CHINESE_DIGITS[onesPart] : 0;
  if (tens === undefined || ones === undefined) return null;
  return tens * 10 + ones;
}

export function extractTeamNumber(name: string): string | null {
  const text = name.normalize("NFKC").trim();
  const arabic = text.match(/\d+/);
  if (arabic) return String(Number(arabic[0]));
  const zh = text.match(
    /第\s*([一二兩三四五六七八九十]+)\s*(?:小?隊|組)?|^([一二兩三四五六七八九十]+)\s*(?:小?隊|組)$|(?:小?隊|組)\s*([一二兩三四五六七八九十]+)$/,
  );
  if (zh) {
    const num = parseChineseNumber(zh[1] || zh[2] || zh[3]);
    if (num !== null && num > 0) return String(num);
  }
  return null;
}

export function teamNumberLabel(name: string): string {
  return extractTeamNumber(name) ?? name;
}

export function shortTeamLabel(name: string): string {
  const num = extractTeamNumber(name);
  return num ? `${num}隊` : name;
}

function tokens(cell: string) {
  if (!cell || cell === REST) return [];
  return cell.split(/\s+(?:vs\.?)\s+|[、,，]/i).map(part => part.trim()).filter(Boolean);
}

export function teamInCell(cell: string, team: TeamOrder) {
  return tokens(cell).some(token => teamKey(token) === teamKey(team.name));
}

export function stationForValue(stations: Station[], raw: string) {
  const value = raw.trim();
  if (!value) return undefined;
  const idMatch = stations.find(station => station.id === value);
  if (idMatch) return idMatch;
  const exact = stations.filter(station => station.name.trim() === value);
  if (exact.length) return exact.length === 1 ? exact[0] : undefined;
  const name = value.replace(/\s*[(（]vs\.?\s*\d+[)）]$/i, "").trim();
  const matches = stations.filter(station => station.name.trim() === name);
  return matches.length === 1 ? matches[0] : undefined;
}

export function rotationStop(table: RotationTableData, team: TeamOrder, round: number) {
  const raw = team.stations?.[round]?.trim() || "";
  let station = stationForValue(table.stations, raw);
  if (!raw) {
    const matches = table.stations.filter((_, i) => teamInCell(table.rounds[round]?.cells[i] || "", team));
    if (matches.length === 1) station = matches[0];
    if (matches.length > 1) return { station, label: "待確認", detail: "同輪有多個關卡" };
  }
  if (station) {
    const cell = table.rounds[round]?.cells[table.stations.indexOf(station)] || "";
    const opponents = tokens(cell).filter(token => teamKey(token) !== teamKey(team.name));
    const detail = teamInCell(cell, team) && opponents.length
      ? "vs " + opponents.join("、")
      : raw === station.name ? "" : raw.match(/[(（](vs\.?\s*\d+)[)）]$/i)?.[1] || "";
    return { station, label: station.name || "未命名關卡", detail };
  }
  if ([REST, "休息", "輪空"].includes(raw)) return { station, label: "休息", detail: "" };
  return { station, label: raw ? "待確認" : "待安排", detail: raw };
}

export function stopText(stop: ReturnType<typeof rotationStop>) {
  return stop.detail ? `${stop.label}（${stop.detail}）` : stop.label;
}

function replaceSlot(team: TeamOrder, round: number, value: string) {
  const stations = Array.from({ length: Math.max(team.stations?.length || 0, round + 1) },
    (_, index) => index === round ? value : team.stations?.[index] || "");
  return { ...team, stations };
}

function withoutTeam(cell: string, team: TeamOrder) {
  if (!teamInCell(cell, team)) return cell;
  return tokens(cell).filter(token => teamKey(token) !== teamKey(team.name)).join(" vs ");
}

export function assignTeam(table: RotationTableData, team: TeamOrder, round: number, value: string) {
  const cells = table.stations.map((station, index) => {
    const other = withoutTeam(table.rounds[round].cells[index] || "", team);
    if (station.id !== value) return other;
    return [...tokens(other), team.name].join(" vs ");
  });
  return {
    rounds: table.rounds.map((item, i) => i === round ? { cells } : item),
    teamOrders: table.teamOrders.map(item => item.id === team.id ? replaceSlot(item, round, value) : item),
  };
}

export function assignStationCell(table: RotationTableData, round: number, column: number, value: string) {
  const station = table.stations[column];
  const assigned = table.teamOrders.filter(team => teamInCell(value, team));
  const cells = table.stations.map((_, i) => {
    if (i === column) return value;
    const cell = table.rounds[round].cells[i] || "";
    return assigned.reduce((text, team) => withoutTeam(text, team), cell);
  });
  return {
    rounds: table.rounds.map((item, i) => i === round ? { cells } : item),
    teamOrders: table.teamOrders.map(team => {
      if (assigned.includes(team)) return replaceSlot(team, round, station.id);
      if (rotationStop(table, team, round).station?.id === station.id) return replaceSlot(team, round, "");
      return team;
    }),
  };
}

// Preserve a team's position in the station grid when its display name changes.
export function editTeam(table: RotationTableData, team: TeamOrder, name: string | null) {
  return {
    rounds: table.rounds.map(round => ({ cells: round.cells.map(cell => {
      if (!teamInCell(cell, team)) return cell;
      if (name === null) return withoutTeam(cell, team);
      return tokens(cell).map(token => teamKey(token) === teamKey(team.name) ? name : token).join(" vs ");
    }) })),
    teamOrders: name === null ? table.teamOrders.filter(item => item.id !== team.id)
      : table.teamOrders.map(item => item.id === team.id ? { ...item, name } : item),
  };
}

/** Swap two rounds in both the station grid and every team's per-round itinerary. */
export function swapRounds(table: RotationTableData, roundA: number, roundB: number): Partial<RotationTableData> {
  const len = table.rounds.length;
  if (roundA === roundB || roundA < 0 || roundB < 0 || roundA >= len || roundB >= len) return {};
  const rounds = table.rounds.map((r, i) =>
    i === roundA ? table.rounds[roundB] : i === roundB ? table.rounds[roundA] : r,
  );
  const minLen = Math.max(roundA, roundB) + 1;
  const teamOrders = table.teamOrders.map((team) => {
    const stations = Array.from(
      { length: Math.max(team.stations?.length || 0, minLen) },
      (_, i) => team.stations?.[i] || "",
    );
    [stations[roundA], stations[roundB]] = [stations[roundB], stations[roundA]];
    return { ...team, stations };
  });
  return { rounds, teamOrders };
}

/** Swap two matchup cells (same-round or cross-round) while keeping teamOrders in sync. */
export function swapStationCells(
  table: RotationTableData,
  a: { round: number; column: number },
  b: { round: number; column: number },
): Partial<RotationTableData> {
  if (a.round === b.round && a.column === b.column) return {};
  if (
    a.round < 0 || b.round < 0 || a.round >= table.rounds.length || b.round >= table.rounds.length ||
    a.column < 0 || b.column < 0 || a.column >= table.stations.length || b.column >= table.stations.length
  ) {
    return {};
  }

  const valA = table.rounds[a.round]?.cells[a.column] || "";
  const valB = table.rounds[b.round]?.cells[b.column] || "";

  if (a.round === b.round) {
    const round = a.round;
    const stationA = table.stations[a.column];
    const stationB = table.stations[b.column];
    const cells = table.rounds[round].cells.map((cell, col) =>
      col === a.column ? valB : col === b.column ? valA : cell,
    );
    const inA = new Set(table.teamOrders.filter((team) => teamInCell(valB, team)).map((t) => t.id));
    const inB = new Set(table.teamOrders.filter((team) => teamInCell(valA, team)).map((t) => t.id));
    const teamOrders = table.teamOrders.map((team) => {
      if (inA.has(team.id)) return replaceSlot(team, round, stationA.id);
      if (inB.has(team.id)) return replaceSlot(team, round, stationB.id);
      const prevStationId = rotationStop(table, team, round).station?.id;
      if (prevStationId === stationA.id || prevStationId === stationB.id) {
        return replaceSlot(team, round, "");
      }
      return team;
    });
    return {
      rounds: table.rounds.map((item, i) => (i === round ? { cells } : item)),
      teamOrders,
    };
  }

  const step1 = assignStationCell(table, a.round, a.column, valB);
  const intermediate: RotationTableData = {
    ...table,
    rounds: step1.rounds,
    teamOrders: step1.teamOrders,
  };
  const step2 = assignStationCell(intermediate, b.round, b.column, valA);
  return { rounds: step2.rounds, teamOrders: step2.teamOrders };
}
