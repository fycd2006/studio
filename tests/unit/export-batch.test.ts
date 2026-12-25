import assert from "node:assert/strict";
import { test } from "node:test";
import JSZip from "jszip";
import { MAX_BATCH_PLANS, requestPlanArchive } from "@/lib/export-batch";
import { buildPlanBaseFileName, deduplicateFileName } from "@/lib/export-filename";
import type { LessonPlan } from "@/types/plan";

const plans = Array.from({ length: MAX_BATCH_PLANS + 2 }, (_, index) => ({
  id: String(index), activityName: "闖關", scheduledName: "大地", canvasData: "draft",
} as LessonPlan));

test("匯出上限內保留原始 ZIP 回應，不傳冗餘的畫布資料", async () => {
  const response = new Response("original");
  const result = await requestPlanArchive(plans.slice(0, MAX_BATCH_PLANS), "pdf", async (_, init) => {
    const body = JSON.parse(String(init?.body));
    assert.equal(body.plans.length, MAX_BATCH_PLANS);
    assert.equal(body.plans[0].canvasData, null);
    return response;
  });
  assert.equal(result, response);
  assert.equal(plans[0].canvasData, "draft");
});

test("超過上限分批下載，跨批同名與不同完成順序仍保留每一份檔案", async () => {
  const sizes: number[] = [];
  const response = await requestPlanArchive(plans, "word", async (_, init) => {
    const batch: LessonPlan[] = JSON.parse(String(init?.body)).plans;
    sizes.push(batch.length);
    const names = new Set<string>();
    const zip = new JSZip();
    const entries = batch.map(p => ({
      name: deduplicateFileName(buildPlanBaseFileName(p), ".docx", names), value: p.id,
    }));
    for (const entry of entries.reverse()) zip.file(entry.name, entry.value);
    return new Response(await zip.generateAsync({ type: "blob" }));
  });
  assert.deepEqual(sizes, [MAX_BATCH_PLANS, 2]);
  const zip = await JSZip.loadAsync(await response.arrayBuffer(), { checkCRC32: true });
  assert.equal(Object.keys(zip.files).length, plans.length);
  for (const [index, plan] of plans.entries()) {
    const name = "大地_闖關" + (index ? " (" + (index + 1) + ")" : "") + ".docx";
    assert.equal(await zip.file(name)?.async("text"), plan.id);
  }
});

test("分批出錯或缺件時不產生部分成功的下載", async () => {
  const empty = await new JSZip().generateAsync({ type: "blob" });
  await assert.rejects(requestPlanArchive(plans, "pdf", async () => new Response(empty)), /Incomplete/);
  await assert.rejects(requestPlanArchive(plans, "pdf", async () => new Response(null, { status: 413 })), /413/);
});
