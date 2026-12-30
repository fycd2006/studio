import type { LessonPlan } from "@/types/plan";
import { buildPlanBaseFileName, deduplicateFileName } from "@/lib/export-filename";

export const MAX_BATCH_PLANS = 100;
/** 與後端 MAX_EXPORT_BODY_BYTES（16 MiB）保留 1 MiB 緩衝，避免帶大圖的批次匯出被誤擋。 */
export const MAX_EXPORT_BATCH_REQUEST_BYTES = 15 * 1024 * 1024;

const utf8Encoder = new TextEncoder();

export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  fn: (item: T, index: number) => R | Promise<R>,
  limit = 3,
): Promise<R[]> {
  if (!Number.isSafeInteger(limit) || limit < 1) {
    throw new RangeError("limit must be a positive integer");
  }

  const results = new Array<R>(items.length);
  let next = 0;
  let failed = false;

  async function worker() {
    while (!failed && next < items.length) {
      const index = next++;
      try {
        results[index] = await fn(items[index], index);
      } catch (error) {
        failed = true;
        throw error;
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

export function splitExportBatches(
  plans: LessonPlan[],
  format: "word" | "pdf",
  maxPlans = MAX_BATCH_PLANS,
  maxBytes = MAX_EXPORT_BATCH_REQUEST_BYTES,
): { plans: LessonPlan[]; serializedPlans: string[] }[] {
  const envelopeOverhead = utf8Encoder.encode(`{"plans":[],"format":"${format}"}`).byteLength;
  const batches: { plans: LessonPlan[]; serializedPlans: string[] }[] = [];
  let currentPlans: LessonPlan[] = [];
  let currentSerialized: string[] = [];
  let currentBytes = envelopeOverhead;

  for (const plan of plans) {
    const serialized = JSON.stringify({ ...plan, canvasData: null });
    const itemBytes = utf8Encoder.encode(serialized).byteLength;

    if (envelopeOverhead + itemBytes > maxBytes) {
      throw new Error(`Export plan ${plan.id} exceeds batch request size limit`);
    }

    const separatorBytes = currentSerialized.length > 0 ? 1 : 0;
    if (
      currentSerialized.length > 0 &&
      (currentSerialized.length >= maxPlans || currentBytes + separatorBytes + itemBytes > maxBytes)
    ) {
      batches.push({ plans: currentPlans, serializedPlans: currentSerialized });
      currentPlans = [];
      currentSerialized = [];
      currentBytes = envelopeOverhead;
    }

    const nextSeparatorBytes = currentSerialized.length > 0 ? 1 : 0;
    currentPlans.push(plan);
    currentSerialized.push(serialized);
    currentBytes += nextSeparatorBytes + itemBytes;
  }

  if (currentSerialized.length > 0) {
    batches.push({ plans: currentPlans, serializedPlans: currentSerialized });
  }

  return batches;
}

// Keep ordinary downloads on the single-response path. Larger selections still
// produce exactly one file, and no partial download if any part fails.
export async function requestPlanArchive(
  plans: LessonPlan[],
  format: "word" | "pdf",
  send: typeof fetch = fetch,
  maxBytes = MAX_EXPORT_BATCH_REQUEST_BYTES,
): Promise<Response> {
  async function request(batch: { plans: LessonPlan[]; serializedPlans: string[] }) {
    const body = `{"plans":[${batch.serializedPlans.join(",")}],"format":"${format}"}`;
    const response = await send("/api/export", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
    });
    if (!response.ok) throw new Error(`Batch export API failed (${response.status})`);
    return response;
  }

  if (!plans.length) throw new Error("No plans to export");
  const batches = splitExportBatches(plans, format, MAX_BATCH_PLANS, maxBytes);
  if (batches.length === 1) return request(batches[0]);

  const { default: JSZip } = await import("jszip");
  const combined = new JSZip();
  const usedNames = new Set<string>();
  const ext = format === "word" ? ".docx" : ".pdf";
  for (const batch of batches) {
    const response = await request(batch);
    const zip = await JSZip.loadAsync(await response.arrayBuffer(), { checkCRC32: true });
    const localNames = new Set<string>();
    // Workers finish in arbitrary order. Compute the names in the same order as the server.
    for (const plan of batch.plans) {
      const base = buildPlanBaseFileName(plan);
      const file = zip.file(deduplicateFileName(base, ext, localNames));
      if (!file) throw new Error("Incomplete batch archive");
      const bytes = await file.async("uint8array");
      if (!bytes.length) throw new Error("Empty batch export");
      combined.file(deduplicateFileName(base, ext, usedNames), bytes);
    }
  }
  const archive = await combined.generateAsync({ type: "blob" });
  return new Response(archive, { headers: { "Content-Type": "application/zip" } });
}
