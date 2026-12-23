"use client"

import { usePlans } from "@/hooks/use-plans";
import { useAuth } from "@/lib/auth-context";
import { LogoLoader } from "@/components/LogoLoader";
import { useToast } from "@/hooks/use-toast";
import dynamic from "next/dynamic";

const AdminSection = dynamic(() => import("@/components/AdminSection").then(mod => ({ default: mod.AdminSection })), {
  loading: () => (
    <LogoLoader fill label="載入行政中樞中..." />
  ),
  ssr: false,
});

export default function AdminPage() {
  const { role } = useAuth();
  const { toast } = useToast();
  const {
    plans, tables, camps, groups, activeCampId,
    addTable, updateTable, deleteTable,
    undoTable, redoTable, canUndoTable, canRedoTable,
    updatePlan, updateCamp, updateCampItems,
  } = usePlans();

  const isAdmin = role === 'admin';

  /* Crew sees read-only admin section with lock overlay */
  return (
    <div className="min-h-screen relative bg-[#FAF8F5] dark:bg-[#0B1012] text-foreground transition-colors font-sans selection:bg-orange-500/20">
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
    </div>
  );
}
