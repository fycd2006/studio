import { test } from "node:test";
import assert from "node:assert/strict";
import type { RotationTableData, LessonPlan, PlanVersion } from "@/types/plan";
import { tableChange, tableWrite } from "@/lib/table-history";
import { versionChain, reconstruct, makeVersionContent, versionPageSize } from "@/lib/version-chain";

const a = { id: "a", campId: "A", title: "one", day: "1" } as RotationTableData;
const b = { ...a, id: "b", campId: "B" };
const after = { ...a, title: "two" };
test("切換營隊及其他表格不能沿用舊的復原紀錄", () => {
  const insert = tableChange(null, a);
  assert.throws(() => tableWrite(insert, "B", b, true));
  assert.throws(() => tableWrite(insert, "A", { ...a, id: "other" }, true));
  assert.throws(() => tableWrite(insert, "B", null, false));
});
test("僅允許反轉自己的新增或刪除，拒絕覆蓋其他人的修改", () => {
  const insert = tableChange(null, a);
  assert.deepEqual(tableWrite(insert, "A", a, true), { kind: "delete" });
  assert.deepEqual(tableWrite(insert, "A", null, false), { kind: "set", data: a });
  assert.throws(() => tableWrite(insert, "A", after, true));
  const remove = tableChange(a, null);
  assert.throws(() => tableWrite(remove, "A", after, true));
  assert.deepEqual(tableWrite(remove, "A", null, true), { kind: "set", data: a });
});
test("復原和重做只改自己的欄位，保留協作者改動", () => {
  const edit = tableChange(a, after);
  assert.deepEqual(tableWrite(edit, "A", { ...after, day: "3" }, true), { kind: "update", data: { title: "one" } });
  assert.deepEqual(tableWrite(edit, "A", a, false), { kind: "update", data: { title: "two" } });
  assert.throws(() => tableWrite(edit, "A", { ...after, title: "third" }, true));
  assert.throws(() => tableWrite(edit, "A", null, true));
});

const plan = (i: number) => ({ id: "p", campId: "A", content: String(i), updatedAt: i } as LessonPlan);
const version = (i: number, data: Partial<PlanVersion>) =>
  ({ id: String(i), planId: "p", createdAt: i, ...data } as PlanVersion);
const base = version(0, { type: "snapshot", snapshot: plan(0) });
const patch = (i: number) => version(i, { type: "patch", delta: JSON.stringify({ content: [String(i-1), String(i)] }) });
test("拒絕跨教案、跨營隊、缺少基準或被改寫歸屬的差異版本", () => {
  assert.throws(() => versionChain([base], "other", "0"));
  assert.throws(() => versionChain([base], "p", "missing"));
  assert.throws(() => reconstruct([base], "p", "B"));
  assert.throws(() => reconstruct([patch(1)], "p", "A"));
  assert.throws(() => reconstruct([{ ...patch(1), delta: {id:["p","z"]} }, base], "p", "A"));
  assert.throws(() => reconstruct([{ ...patch(1), planId: "q" }, base], "p", "A"));
});
test("跨頁基準、同時間戳、舊格式與新格式可以共用同一份快照", () => {
  const legacy: PlanVersion = { ...patch(1), delta: { content: ["0","1"] } };
  const rows = [{ ...patch(2), createdAt: 1 }, legacy, base];
  assert.equal(versionChain(rows.slice(0,2), "p", "2"), null);
  const cache = new Map<string,LessonPlan>();
  assert.equal(reconstruct(versionChain(rows, "p", "2")!, "p", "A", cache).content, "2");
  assert.equal(cache.get("1")?.content, "1");
  assert.equal(base.snapshot?.content, "0");
});
test("分頁長度不決定快照頻率，手動書籤與斷鏈都能存完整快照", () => {
  assert.equal(versionPageSize,20);
  let rows = [base];
  for(let n=1;n<=500;n++) {
    const data = makeVersionContent(plan(n), rows.slice(0,versionPageSize), true)!;
    assert.equal(data.type, n%10===0 ? "snapshot" : "patch");
    rows = [version(n,data),...rows];
    assert.equal(reconstruct(versionChain(rows,"p",String(n))!, "p","A").content,String(n));
  }
  assert.equal(makeVersionContent(plan(0), [base], true), null);
  assert.equal(makeVersionContent(plan(0), [base], false)?.type, "snapshot");
  assert.equal(makeVersionContent(plan(2), [patch(1)], true)?.type, "snapshot");
});
