import assert from "node:assert/strict";
import { test } from "node:test";
import JSZip from "jszip";
import { mapWithConcurrency, MAX_BATCH_PLANS, requestPlanArchive } from "@/lib/export-batch";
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

test("限制同時執行數，完成順序不同仍依輸入排序", async () => {
  for (const limit of [undefined, 2]) {
    let active = 0;
    let peak = 0;
    const finished: number[] = [];
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const pending = mapWithConcurrency([10, 20, 30, 40, 50], async (value, index) => {
      peak = Math.max(peak, ++active);
      if (index === 0) await gate;
      else await Promise.resolve();
      finished.push(index);
      active--;
      return value + index;
    }, limit);

    await Promise.resolve();
    release();
    assert.deepEqual(await pending, [10, 21, 32, 43, 54]);
    assert.equal(peak, limit ?? 3);
    assert.notEqual(finished[0], 0);
    assert.equal(active, 0);
  }
});

test("傳遞原始錯誤，失敗後停止派發新工作", async () => {
  const failure = new Error("render failed");
  const started: number[] = [];
  await assert.rejects(
    mapWithConcurrency([0, 1, 2, 3], async (value) => {
      started.push(value);
      if (value === 0) throw failure;
      await Promise.resolve();
      return value;
    }, 2),
    (error: unknown) => error === failure,
  );
  assert.deepEqual(started, [0, 1]);
});

test("空陣列不執行工作，無效並行數會拒絕", async () => {
  assert.deepEqual(await mapWithConcurrency([], () => assert.fail()), []);
  for (const limit of [0, -1, 1.5, NaN, Infinity]) {
    await assert.rejects(mapWithConcurrency([1], (n) => n, limit), RangeError);
  }
});

test("依 UTF-8 位元組上限切批（含多位元組中文字元），且每一批都經由 send 傳送", async () => {
  const heavyPlans = [0, 1, 2].map((index) => ({
    id: `h-${index}`,
    activityName: "北科崇德營".repeat(40),
    scheduledName: "大地",
    canvasData: "draft",
  } as LessonPlan));

  const perPlanBytes = new TextEncoder().encode(
    JSON.stringify({ ...heavyPlans[0], canvasData: null }),
  ).byteLength;
  const envelopeBytes = new TextEncoder().encode('{"plans":[],"format":"pdf"}').byteLength;
  const budget = envelopeBytes + perPlanBytes * 2 + 1; // 可放 2 份但放不下 3 份

  const seenSizes: number[] = [];
  const seenByteLengths: number[] = [];
  const response = await requestPlanArchive(heavyPlans, "pdf", async (_, init) => {
    const raw = String(init?.body);
    const bodyBytes = new TextEncoder().encode(raw).byteLength;
    seenByteLengths.push(bodyBytes);
    assert.ok(bodyBytes <= budget);
    const batch: LessonPlan[] = JSON.parse(raw).plans;
    seenSizes.push(batch.length);
    const names = new Set<string>();
    const zip = new JSZip();
    for (const p of batch) {
      zip.file(deduplicateFileName(buildPlanBaseFileName(p), ".pdf", names), p.id);
    }
    return new Response(await zip.generateAsync({ type: "blob" }));
  }, budget);

  assert.deepEqual(seenSizes, [2, 1]);
  assert.equal(seenByteLengths.length, 2);
  const zip = await JSZip.loadAsync(await response.arrayBuffer(), { checkCRC32: true });
  assert.equal(Object.keys(zip.files).length, 3);

  await assert.rejects(
    requestPlanArchive([heavyPlans[0]], "pdf", async () => new Response(), perPlanBytes),
    /exceeds batch request size limit/,
  );
});
