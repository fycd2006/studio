import type { LessonPlan } from "@/types/plan";
import { buildPlanBaseFileName, deduplicateFileName } from "@/lib/export-filename";

export const MAX_BATCH_PLANS = 100;

// Keep ordinary downloads on the single-response path. Larger selections still
// produce exactly one file, and no partial download if any part fails.
export async function requestPlanArchive(
  plans: LessonPlan[],
  format: "word" | "pdf",
  send: typeof fetch = fetch,
): Promise<Response> {
  async function request(batch: LessonPlan[]) {
    const response = await send("/api/export", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ plans: batch.map(item => ({ ...item, canvasData: null })), format }),
    });
    if (!response.ok) throw new Error(`Batch export API failed (${response.status})`);
    return response;
  }

  if (!plans.length) throw new Error("No plans to export");
  if (plans.length <= MAX_BATCH_PLANS) return request(plans);

  const { default: JSZip } = await import("jszip");
  const combined = new JSZip();
  const usedNames = new Set<string>();
  const ext = format === "word" ? ".docx" : ".pdf";
  for (let start = 0; start < plans.length; start += MAX_BATCH_PLANS) {
    const chunk = plans.slice(start, start + MAX_BATCH_PLANS);
    const response = await request(chunk);
    const zip = await JSZip.loadAsync(await response.arrayBuffer(), { checkCRC32: true });
    const localNames = new Set<string>();
    // Workers finish in arbitrary order. Compute the names in the same order as the server.
    for (const plan of chunk) {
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
