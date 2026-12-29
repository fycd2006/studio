"use client";

import { useCallback, useLayoutEffect, useMemo, useReducer, useRef } from "react";
import { deleteField, doc, runTransaction, type Firestore } from "firebase/firestore";
import { toast } from "@/hooks/use-toast";
import { tableChange, tableWrite, undoEntry, type TableChange } from "@/lib/table-history";
import { sameValue } from "@/lib/plan-sync";
import { isAssigneeEdit, mergePlanUpdate } from "@/lib/plan-personnel";
import type { LessonPlan, RotationTableData as Table } from "@/types/plan";

export type StationEdit = { original: LessonPlan; updates: Partial<LessonPlan> };
export type AddTable = (dayOrData?: string | Partial<Table>, edits?: StationEdit[]) => Promise<boolean>;

function createTable(campId: string, ownerId: string, input?: string | Partial<Table>): Table {
  const id = () => Math.random().toString(36).slice(2, 11);
  const custom = typeof input === "object" ? input : null;
  return {
    id: id(), campId, ownerId, title: custom?.title || "大地遊戲闖關表",
    day: (typeof input === "string" ? input : custom?.day) || "Day 1",
    ...(custom?.scheduleSlotId ? { scheduleSlotId: custom.scheduleSlotId } : {}),
    stations: custom ? custom.stations ?? [] : Array.from({ length: 4 }, (_, i) => ({
      id: id(), name: `關卡${i + 1}`, location: "", lead: "", assistant: "",
    })),
    rounds: custom ? custom.rounds ?? [] : Array.from({ length: 2 }, () => ({ cells: Array(4).fill("") })),
    teamOrders: custom ? custom.teamOrders ?? [] : Array.from({ length: 4 }, (_, i) => ({
      id: id(), name: `第${i + 1}小隊`, stations: Array(2).fill(""),
    })),
  };
}

export function useTableHistory(db: Firestore, uid: string | undefined, campId: string | null, tables: Table[] | null) {
  const scope = useMemo(() => ({
    uid, campId, past: [] as TableChange[], future: [] as TableChange[], queue: Promise.resolve(), busy: 0,
  }), [uid, campId]);
  const active = useRef<typeof scope | null>(null);
  useLayoutEffect(() => {
    active.current = scope;
    return () => { active.current = null; };
  }, [scope]);
  const [, render] = useReducer(n => n + 1, 0);
  const ready = tables !== null;

  const commit = useCallback((
    action: TableChange | "undo" | "redo",
    edits: StationEdit[] = [],
    entryId?: string,
  ) => {
    const run = async () => {
      const { past, future } = scope;
      const undo = action === "undo";
      const change = undo ? undoEntry(past, entryId) : action === "redo" ? future.at(-1) : action;
      if (!change || !scope.uid || !scope.campId || !ready || scope !== active.current) return false;
      const camp = scope.campId;
      const ref = doc(db, "rotationTables", change.id);
      await runTransaction(db, async tx => {
        const table = await tx.get(ref);
        const current = table.exists() ? { ...table.data(), id: table.id } as Table : null;
        const write = tableWrite(change, camp, current, undo);
        // The wizard's table and all modified plans must succeed or fail together.
        const plans = await Promise.all(edits.map(({ original }) => tx.get(doc(db, "lessonPlans", original.id))));
        if (active.current !== scope) throw new Error("Camp changed");
        plans.forEach((plan, i) => {
          const { original, updates } = edits[i];
          const latest = plan.data() as LessonPlan | undefined;
          if (!latest || latest.campId !== camp || original.campId !== camp ||
              (Object.keys(updates) as (keyof LessonPlan)[]).some(key => !sameValue(original[key], latest[key]))) {
            throw new Error("Plan changed");
          }
          const merged = mergePlanUpdate(latest, updates);
          const personnel = isAssigneeEdit(updates) ? {
            members: merged.members, leadMember: merged.leadMember, assistantMember: merged.assistantMember,
          } : {};
          tx.update(plan.ref, { ...updates, ...personnel, updatedAt: Date.now() });
        });
        if (write.kind === "delete") tx.delete(ref);
        else if (write.kind === "set") tx.set(ref, write.data);
        else tx.update(ref, Object.fromEntries(Object.entries(write.data).map(
          ([key, value]) => [key, value === undefined ? deleteField() : value],
        )));
      });
      if (undo) {
        past.pop();
        future.push(change);
      } else {
        if (action === "redo") future.pop();
        else future.length = 0;
        past.push(change);
        if (past.length > 20) past.shift();
      }
      return true;
    };
    scope.busy++;
    render();
    const result = scope.queue.then(run).catch(() => false).then(ok => {
      scope.busy--;
      if (active.current === scope) {
        render();
        if (!ok) toast({ title: "操作失敗", variant: "destructive" });
      }
      return ok;
    });
    scope.queue = result.then(() => {});
    return result;
  }, [db, scope, ready]);

  const addTable = useCallback<AddTable>((input, edits) => {
    if (!uid || !campId) return Promise.resolve(false);
    return commit(tableChange(null, createTable(campId, uid, input)), edits);
  }, [uid, campId, commit]);
  const commitEntry = useCallback(async (change: TableChange): Promise<string | null> => {
    const ok = await commit(change);
    return ok && active.current === scope ? change.entryId : null;
  }, [commit, scope]);

  const updateTable = useCallback(async (id: string, updates: Partial<Table>) => {
    const current = tables?.find(table => table.id === id);
    if (!current) return null;
    const fields = Object.fromEntries(Object.entries(updates).filter(([, value]) => value !== undefined));
    const next = { ...current, ...fields };
    if (sameValue(current, next)) return null;
    return commitEntry(tableChange(current, next));
  }, [tables, commitEntry]);
  const deleteTable = useCallback(async (id: string) => {
    const current = tables?.find(table => table.id === id);
    if (!current) {
      toast({ title: "操作失敗", variant: "destructive" });
      return null;
    }
    return commitEntry(tableChange(current, null));
  }, [tables, commitEntry]);
  const undoTable = useCallback((entryId?: string) => {
    void commit("undo", [], entryId);
  }, [commit]);
  const redoTable = useCallback(() => { void commit("redo"); }, [commit]);
  return {
    addTable, updateTable, deleteTable, undoTable, redoTable,
    canUndoTable: ready && !scope.busy && scope.past.length > 0,
    canRedoTable: ready && !scope.busy && scope.future.length > 0,
  };
}
