export const CAMP_DAYS = ["Day 1", "Day 2", "Day 3", "Day 4", "Day 5"];

/** 當地日期 yyyy-MM-dd，格式和營期設定存的一樣，可以直接比大小。 */
export function localDate(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

const dayNumber = (value: string) => {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return match ? Date.UTC(+match[1], +match[2] - 1, +match[3]) / 86_400_000 : null;
};

/**
 * 沒有手動選日期時，要先看哪一天：營期中看今天，其他時候看第一個有闖關表的日子。
 *
 * 營期中就算今天沒有表也停在今天：悄悄換成別天，隊輔會把別天的地點當成今天的。
 */
export function defaultCampDay(options: {
  today: string;
  start?: string;
  end?: string;
  daysWithTables: Iterable<string>;
}): string {
  const today = dayNumber(options.today);
  const start = dayNumber(options.start ?? "");
  const end = dayNumber(options.end || options.start || "");
  if (today !== null && start !== null && end !== null && today >= start && today <= end) {
    const day = CAMP_DAYS[today - start];
    if (day) return day;
  }
  const withTables = new Set(options.daysWithTables);
  return CAMP_DAYS.find((day) => withTables.has(day)) ?? CAMP_DAYS[0];
}

/** 手動選的日期只在當天有效；隔天重開要回到當天，不能停在昨天。 */
export function readPickedDay(raw: string | null, today: string): string | null {
  try {
    const value = JSON.parse(raw ?? "null");
    return value?.on === today && CAMP_DAYS.includes(value.day) ? value.day : null;
  } catch {
    return null;
  }
}
