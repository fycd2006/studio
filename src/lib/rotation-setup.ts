import type { RotationTableData } from "@/types/plan";
import { CAMP_DAYS } from "./camp-day";
import { REST } from "./rotation-itinerary";

export const MIN_TEAMS = 2;
export const MAX_TEAMS = 16;
export const DEFAULT_TEAMS = 4;

export interface RotationSetup {
  teamCount: number;
  stationIds: string[];
  firstRoundRestIds: string[];
}

/** 排關只支援偶數隊；舊表是奇數隊時多補一隊當輪空隊。 */
export function evenTeamCount(count: number): number {
  return Math.min(MAX_TEAMS, Math.max(MIN_TEAMS, count + (count % 2)));
}

// 表格沒有存建立時間，用天數最後面的那張當作「上一次」
function latestTable(tables: RotationTableData[]): RotationTableData | undefined {
  return tables.reduce<RotationTableData | undefined>(
    (latest, table) => (!latest || (table.day || "Day 1") >= (latest.day || "Day 1") ? table : latest),
    undefined,
  );
}

/** 用過這些教案的闖關表。關卡 id 就是教案 id；手動建的空白表對不到，不會算進來。 */
export function tablesUsingPlans(tables: RotationTableData[], planIds: Iterable<string>): RotationTableData[] {
  const ids = new Set(planIds);
  return tables.filter((table) => table.stations.some((station) => ids.has(station.id)));
}

/** 這個活動上次怎麼排：隊數、參加的關卡、第一輪休息的關卡。沒排過就回傳 null。 */
export function lastRotationSetup(tables: RotationTableData[], planIds: string[]): RotationSetup | null {
  const table = latestTable(tablesUsingPlans(tables, planIds));
  if (!table) return null;
  const ids = new Set(planIds);
  const firstRound = table.rounds[0]?.cells;
  const stations = table.stations.map((station, i) => ({ id: station.id, cell: firstRound?.[i]?.trim() }));
  const kept = stations.filter((station) => ids.has(station.id));
  return {
    teamCount: evenTeamCount(table.teamOrders.length || DEFAULT_TEAMS),
    stationIds: kept.map((station) => station.id),
    firstRoundRestIds: firstRound
      ? kept.filter((station) => !station.cell || station.cell === REST).map((station) => station.id)
      : [],
  };
}

/** 沒排過的活動，隊數沿用同營隊最後一張表。 */
export function defaultTeamCount(tables: RotationTableData[]): number {
  return evenTeamCount(latestTable(tables)?.teamOrders.length || DEFAULT_TEAMS);
}

export interface ScheduledStationUsage {
  days: string[];
  tableTitles: string[];
}

const DAY_ORDER = new Map<string, number>(CAMP_DAYS.map((day, index) => [day, index]));

export function sortCampDays(days: Iterable<string>): string[] {
  return Array.from(new Set(days)).sort((a, b) => {
    const orderA = DAY_ORDER.get(a);
    const orderB = DAY_ORDER.get(b);
    if (orderA !== undefined && orderB !== undefined) return orderA - orderB;
    if (orderA !== undefined) return -1;
    if (orderB !== undefined) return 1;
    return a.localeCompare(b, "zh-Hant");
  });
}

/** 掃描全營隊所有闖關表，彙整每個關卡（教案 id）已排過的天數與表名。 */
export function scheduledStationUsageMap(tables: RotationTableData[]): Map<string, ScheduledStationUsage> {
  const raw = new Map<string, { days: Set<string>; titles: Set<string> }>();
  for (const table of tables) {
    const day = table.day || "Day 1";
    const title = table.title?.trim() || "闖關表";
    for (const station of table.stations) {
      if (!station.id) continue;
      let entry = raw.get(station.id);
      if (!entry) {
        entry = { days: new Set(), titles: new Set() };
        raw.set(station.id, entry);
      }
      entry.days.add(day);
      entry.titles.add(title);
    }
  }
  const result = new Map<string, ScheduledStationUsage>();
  for (const [id, entry] of raw) {
    result.set(id, {
      days: sortCampDays(entry.days),
      tableTitles: Array.from(entry.titles),
    });
  }
  return result;
}

/** 預設只勾選「尚未在任何闖關表排過」的關卡，避免重複排關。 */
export function defaultUnscheduledStationIds(
  planIds: string[],
  usageMap: Map<string, ScheduledStationUsage>,
): string[] {
  return planIds.filter((id) => !usageMap.has(id));
}
