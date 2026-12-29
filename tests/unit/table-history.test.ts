import assert from "node:assert/strict";
import { test } from "node:test";
import { tableChange, tableWrite, undoEntry, type TableChange } from "@/lib/table-history";
import type { RotationTableData } from "@/types/plan";

function table(id: string): RotationTableData {
  return {
    id, campId: "camp", ownerId: "owner", title: id, day: "Day 1",
    stations: [], rounds: [], teamOrders: [],
  };
}

function edit(id: string) {
  return tableChange(table(id), { ...table(id), title: "修改" });
}

test("A 修改後 B 刪除失敗，不會復原 A", () => {
  const a = edit("A");
  const past = [a];
  const b = tableChange(table("B"), null);
  assert.throws(() => tableWrite(b, "camp", { ...table("B"), title: "別人已修改" }, false));
  assert.equal(undoEntry(past, b.entryId), undefined);
  assert.equal(undoEntry(past, null), undefined);
  assert.equal(undoEntry(past), a);
});

test("B 刪除後又修改 C，舊的 B Toast 不會撤銷 C", () => {
  const b = tableChange(table("B"), null);
  const c = edit("C");
  const past = [edit("A"), b, c];
  assert.equal(undoEntry(past, b.entryId), undefined);
  assert.equal(undoEntry(past), c);
});

test("B 刪除仍在頂端時，指定復原會寫回完整的 B", () => {
  const original = table("B");
  const b = tableChange(original, null);
  assert.deepEqual(tableWrite(b, "camp", original, false), { kind: "delete" });
  const past: TableChange[] = [edit("A"), b];
  const target = undoEntry(past, b.entryId);
  assert.ok(target);
  assert.deepEqual(tableWrite(target, "camp", null, true), { kind: "set", data: original });
  past.pop();
  assert.equal(undoEntry(past, b.entryId), undefined);
});

test("同一張表再次刪除也不能沿用舊 token", () => {
  const old = tableChange(table("B"), null);
  const latest = tableChange(table("B"), null);
  assert.equal(undoEntry([latest], old.entryId), undefined);
});
