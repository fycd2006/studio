import type { RotationTableData as Table } from "@/types/plan";
import { sameValue } from "./plan-sync";

let nextEntryId = 0;

export function tableChange(before: Table | null, after: Table | null) {
  const table = before ?? after;
  if (!table || (before && after && (before.id !== after.id || before.campId !== after.campId))) {
    throw new Error("Invalid table change");
  }
  return { entryId: String(++nextEntryId), id: table.id, campId: table.campId, before, after };
}

export type TableChange = ReturnType<typeof tableChange>;

export function undoEntry(past: readonly TableChange[], entryId?: string | null) {
  const top = past.at(-1);
  return entryId === undefined || top?.entryId === entryId ? top : undefined;
}

// Called against the transaction's current document on every retry.
export function tableWrite(change: TableChange, campId: string, current: Table | null, undo: boolean) {
  const expected = undo ? change.after : change.before;
  const target = undo ? change.before : change.after;
  if (change.campId !== campId || (current && (current.id !== change.id || current.campId !== campId))) {
    throw new Error("Table scope changed");
  }
  if (!expected || !target) {
    if (!sameValue(current, expected)) throw new Error("Table changed");
    return target ? { kind: "set" as const, data: target } : { kind: "delete" as const };
  }
  if (!current) throw new Error("Missing table");
  const data: Partial<Table> = {};
  const keys = new Set([...Object.keys(target), ...Object.keys(expected)] as (keyof Table)[]);
  for (const key of keys) {
    if (sameValue(expected[key], target[key])) continue;
    if (!sameValue(current[key], expected[key])) throw new Error("Table field changed");
    Object.assign(data, { [key]: target[key] });
  }
  return { kind: "update" as const, data };
}
