"use client"

import { Suspense } from "react";
import { usePlans } from "@/hooks/use-plans";
import { LogoLoader } from "@/components/LogoLoader";
import { AdminSection } from "@/components/AdminSection";

export default function AdminPage() {
  const {
    plans, tables, camps, groups, activeCampId,
    addTable, updateTable, deleteTable,
    undoTable, redoTable, canUndoTable, canRedoTable,
    updatePlan, updateCamp, updateCampItems,
  } = usePlans();

  /* AdminSection manages a single shared role-based lock state across tabs (read-only when locked) */
  return (
    <div className="min-h-screen relative bg-[#FAF8F5] dark:bg-[#0B1012] text-foreground transition-colors font-sans selection:bg-orange-500/20">
      <Suspense fallback={<LogoLoader fill label="載入行政中樞中..." />}>
        <AdminSection
          tables={tables}
          onAddTable={addTable}
          onUpdateTable={updateTable}
          onDeleteTable={deleteTable}
          onUndoTable={undoTable}
          onRedoTable={redoTable}
          canUndoTable={canUndoTable}
          canRedoTable={canRedoTable}
          plans={plans}
          groups={groups}
          onUpdatePlan={updatePlan}
          camps={camps}
          activeCampId={activeCampId}
          onUpdateCamp={updateCamp}
          onUpdateCampItems={updateCampItems}
        />
      </Suspense>
    </div>
  );
}
