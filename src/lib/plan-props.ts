import type { PropItem } from "@/types/plan";

type Changes = Partial<Omit<PropItem, "id">>;

export const PROP_COMMIT_TTL_MS = 10_000;

export type PropBatchStatus = {
  committedUpdatedAt?: number;
  committedAtMs?: number;
};

export function shouldKeepPropBatch(
  batch: PropBatchStatus,
  snapshotUpdatedAt: number | undefined,
  hasSnapshot: boolean,
  now: number,
): boolean {
  if (batch.committedUpdatedAt === undefined) return true;

  if (
    batch.committedAtMs !== undefined &&
    now - batch.committedAtMs >= PROP_COMMIT_TTL_MS
  ) {
    return false;
  }

  if (!hasSnapshot) return true;
  if (snapshotUpdatedAt === undefined) return false;

  return snapshotUpdatedAt < batch.committedUpdatedAt;
}

export type PropPatchOp =
  | { type: "add"; item: PropItem; beforeId?: string }
  | { type: "update"; propId: string; changes: Changes }
  | { type: "remove"; propId: string };

export function applyPropOps(
  current: PropItem[],
  ops: readonly PropPatchOp[],
): PropItem[] {
  let rows = current;

  for (const op of ops) {
    const id = op.type === "add" ? op.item.id : op.propId;
    const i = rows.findIndex(row => row.id === id);

    if (op.type === "add") {
      if (i >= 0) continue;

      const at = rows.findIndex(row => row.id === op.beforeId);
      rows = rows.slice();
      rows.splice(at < 0 ? rows.length : at, 0, { ...op.item });
    } else if (i >= 0 && op.type === "remove") {
      rows = rows.filter(row => row.id !== id);
    } else if (i >= 0 && op.type === "update") {
      const row = rows[i];
      const changes = Object.fromEntries(
        Object.entries(op.changes).filter(
          ([key, v]) =>
            key !== "id" &&
            v !== undefined &&
            row[key as keyof PropItem] !== v,
        ),
      );

      if (!Object.keys(changes).length) continue;

      rows = rows.slice();
      rows[i] = { ...row, ...changes };
    }
  }

  return rows;
}

export function diffProps(
  before: PropItem[],
  after: PropItem[],
): PropPatchOp[] {
  const old = new Map(before.map(row => [row.id, row]));
  const ids = new Set(after.map(row => row.id));
  const ops: PropPatchOp[] = [];

  for (const row of before) {
    if (!ids.has(row.id)) {
      ops.push({ type: "remove", propId: row.id });
    }
  }

  for (let i = after.length - 1; i >= 0; i--) {
    const item = after[i];
    const prev = old.get(item.id);

    if (!prev) {
      ops.push({
        type: "add",
        item,
        beforeId: after[i + 1]?.id,
      });
      continue;
    }

    const changes: Changes = {};

    for (const key of ["name", "quantity", "unit", "remarks"] as const) {
      if ((prev[key] ?? "") !== (item[key] ?? "")) {
        changes[key] = item[key] ?? "";
      }
    }

    for (const key of ["isFromClub", "isToPurchase"] as const) {
      if (!!prev[key] !== !!item[key]) {
        changes[key] = !!item[key];
      }
    }

    if (Object.keys(changes).length) {
      ops.push({ type: "update", propId: item.id, changes });
    }
  }

  return ops;
}
