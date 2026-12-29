import * as jsondiffpatch from "jsondiffpatch";
import type { LessonPlan, PlanVersion } from "@/types/plan";

export const versionPageSize = 20;
const snapshotInterval = 10;
const jdp = jsondiffpatch.create({
  propertyFilter: name => name !== "updatedAt",
  objectHash: obj => ("id" in obj && typeof obj.id === "string" && obj.id) || JSON.stringify(obj),
});

export function requirePlan(plan: LessonPlan | undefined, id: string, campId: string): asserts plan is LessonPlan {
  if (!plan || plan.id !== id || plan.campId !== campId) throw new Error("Plan scope changed");
}

// Descending query order, including the document ID tie-break. Null means fetch an older page.
export function versionChain(rows: PlanVersion[], planId: string, id: string) {
  const start = rows.findIndex(row => row.id === id);
  if (start < 0) throw new Error("Missing version");
  for (let i = start; i < rows.length; i++) {
    const row = rows[i];
    if (row.planId !== planId) throw new Error("Version scope changed");
    if (row.type === "snapshot") return rows.slice(start, i + 1);
    if (row.type !== "patch" || !row.delta) throw new Error("Invalid version");
  }
  return null;
}

export function reconstruct(chain: PlanVersion[], id: string, campId: string, cache?: Map<string, LessonPlan>) {
  const base = chain.at(-1);
  if (base?.type !== "snapshot" || chain.some(row => row.planId !== id)) throw new Error("Broken version chain");
  requirePlan(base.snapshot, id, campId);
  let state = base.snapshot;
  for (let i = chain.length - 2; i >= 0; i--) {
    const row = chain[i];
    const cached = cache?.get(row.id);
    if (cached) {
      state = cached;
    } else {
      const delta = typeof row.delta === "string" ? JSON.parse(row.delta) : row.delta;
      if (!delta || typeof delta !== "object") throw new Error("Missing delta");
      // Patching mutates its input. Never mutate the listener's snapshot or a cached predecessor.
      state = jdp.patch(structuredClone(state), structuredClone(delta)) as LessonPlan;
      requirePlan(state, id, campId);
      cache?.set(row.id, state);
    }
  }
  requirePlan(state, id, campId);
  return state;
}

function makeSnapshot(plan: LessonPlan) {
  return { type: "snapshot" as const, snapshot: JSON.parse(JSON.stringify(plan)) as LessonPlan };
}

// Query order cannot prove which predecessor a concurrent writer used.
export function makeVersionForWrite(plan: LessonPlan, rows: PlanVersion[], auto: boolean) {
  if (auto && rows.length) {
    try {
      if (makeVersionContent(plan, rows, true) === null) return null;
    } catch {
      // A broken chain cannot establish equality. Save the draft independently.
    }
  }
  return makeSnapshot(plan);
}

export function makeVersionContent(plan: LessonPlan, rows: PlanVersion[], auto: boolean) {
  const snapshot = () => makeSnapshot(plan);
  if (!auto || !rows.length) return snapshot();
  const chain = versionChain(rows, plan.id, rows[0].id);
  // A legacy chain longer than a page or a missing base must never receive another dependent patch.
  if (!chain) return snapshot();
  const previous = reconstruct(chain, plan.id, plan.campId);
  const delta = jdp.diff(previous, plan);
  if (!delta) return null;
  if (chain.length >= snapshotInterval) return snapshot();
  return { type: "patch" as const, delta: JSON.stringify(delta) };
}
