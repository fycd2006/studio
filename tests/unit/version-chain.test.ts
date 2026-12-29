import { test } from "node:test";
import assert from "node:assert/strict";
import type { LessonPlan, PlanVersion } from "@/types/plan";
import { makeVersionContent, makeVersionForWrite, reconstruct, versionChain } from "@/lib/version-chain";

const original = { id: "p", campId: "c", purpose: "old", content: "old", updatedAt: 1 } as LessonPlan;
const base = { id: "0", planId: "p", createdAt: 1, type: "snapshot", snapshot: original } as PlanVersion;
const a = { ...original, purpose: "A" };
const b = { ...original, content: "B" };

function row(id: string, data: Partial<PlanVersion>): PlanVersion {
  return { id, planId: "p", name: id, authorId: id, authorName: id, authorColor: "#123456",
    createdAt: 2, type: "snapshot", ...data };
}

test("同一基準的兩份差異會混合，實際寫入的快照在兩種排序下都獨立", () => {
  const unsafe = [
    row("b", makeVersionContent(b, [base], true)!),
    row("a", makeVersionContent(a, [base], true)!),
    base,
  ];
  assert.equal(reconstruct(versionChain(unsafe, "p", "b")!, "p", "c").purpose, "A");

  for (const [first, second] of [[a, b], [b, a]]) {
    const rows = [
      row("b", makeVersionForWrite(first, [base], true)!),
      row("a", makeVersionForWrite(second, [base], true)!),
      base,
    ];
    for (const [index, expected] of [first, second].entries()) {
      const saved = rows[index];
      assert.equal(saved.type, "snapshot");
      assert.equal("delta" in saved, false);
      const chain = versionChain(rows, "p", saved.id)!;
      assert.equal(chain.length, 1);
      assert.deepEqual(reconstruct(chain, "p", "c"), expected);
    }
  }
});

test("首次編輯不依賴相鄰的原稿，無變更略過，手動與斷鏈仍可存", () => {
  const edit = row("z", makeVersionForWrite(a, [base], true)!);
  const other = { ...base, id: "1", snapshot: b };
  assert.deepEqual(reconstruct(versionChain([edit, other, base], "p", "z")!, "p", "c"), a);
  assert.equal(makeVersionForWrite({ ...original, updatedAt: 2 }, [base], true), null);
  assert.deepEqual(makeVersionForWrite(original, [base], false)?.snapshot, original);
  assert.deepEqual(makeVersionForWrite(a, [], true)?.snapshot, a);
  const broken = row("x", { type: "patch", delta: "{" });
  assert.deepEqual(makeVersionForWrite(b, [broken], true)?.snapshot, b);
  assert.deepEqual(makeVersionForWrite(b, [broken, base], true)?.snapshot, b);
});
