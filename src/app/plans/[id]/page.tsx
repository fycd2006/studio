"use client"

import { usePlans } from "@/hooks/use-plans";
import { useParams, useRouter } from "next/navigation";
import { PlanEditor } from "@/components/PlanEditor";
import { Button } from "@/components/ui/button";
import { ArrowLeft, FileQuestion } from "lucide-react";
import { useEffect, useState } from "react";
import { LogoLoader } from "@/components/LogoLoader";
import { doc, getDoc, runTransaction } from "firebase/firestore";
import { useFirestore } from "@/firebase";
import { useAuth } from "@/lib/auth-context";
import { readPlanPersonnel, resolveAssigneeWithNickname } from "@/lib/plan-personnel";
import type { LessonPlan } from "@/types/plan";

export default function PlanEditorPage() {
 const { id } = useParams() as { id: string };
 const router = useRouter();
 const db = useFirestore();
 const { memberNicknames, nicknameIndex, memberDirectoryReady } = useAuth();
 
 const { 
 plans, 
 groups,
 updatePlan, 
 setActivePlanId, 
 activePlanVersions,
 savePlanVersion,
 restorePlanVersion,
 updatePlanVersionName,
 deletePlanVersion,
 autoSaveCurrentState,
 getFullVersionState,
 activityTypes
 } = usePlans();

 const plan = plans.find(p => p.id === id);

 // Sync active plan ID when entering this route directly
 useEffect(() => {
 if (id) {
 setActivePlanId(id);
 }
 }, [id, setActivePlanId]);

 const loadedPlanId = plan?.id;
 useEffect(() => {
   if (!db || !loadedPlanId || !memberDirectoryReady) return;
   const ref = doc(db, "lessonPlans", loadedPlanId);
   // Bind legacy names from the latest document without advancing its update time.
   void runTransaction(db, async transaction => {
     const snapshot = await transaction.get(ref);
     if (!snapshot.exists()) return;
     const { lead, assistant } = readPlanPersonnel(snapshot.data() as LessonPlan);
     const updates: Partial<LessonPlan> = {};
     for (const role of ["lead", "assistant"] as const) {
       const entries = role === "lead" ? lead : assistant;
       const matched = entries.map(entry => resolveAssigneeWithNickname(entry, memberNicknames, nicknameIndex));
       if (!matched.some((entry, index) => entry.uid !== entries[index].uid || entry.name !== entries[index].name)) continue;
       updates[role === "lead" ? "leadAssignees" : "assistantAssignees"] = matched;
       updates[role === "lead" ? "leadMember" : "assistantMember"] = matched.map(entry => entry.name).join("、");
     }
     if (Object.keys(updates).length) transaction.update(ref, updates);
   }).catch(error => console.warn("無法配對舊教案的關主人員", error));
 }, [db, loadedPlanId, memberDirectoryReady, memberNicknames, nicknameIndex]);

  // 離線快取的第一批資料可能還沒有這份教案，跟伺服器確認過才算找不到
  const [missingId, setMissingId] = useState<string | null>(null);
  const isMissing = !plan;
  useEffect(() => {
    if (!db || !id || !isMissing) return;
    let active = true;
    const confirm = () => { if (active) setMissingId(id); };
    getDoc(doc(db, "lessonPlans", id)).then(confirm, confirm);
    return () => { active = false; };
  }, [db, id, isMissing]);

  if (!plan && missingId !== id) {
    return <LogoLoader fill />;
  }

  if (!plan) {
    return (
      <div data-testid="editor-plan-not-found" className="min-h-screen flex flex-col items-center justify-center bg-[#FAF8F5] dark:bg-[#0B1012] text-foreground transition-colors p-6">
        <div className="w-16 h-16 rounded-lg bg-white/80 dark:bg-white/[0.04] border border-stone-200/80 dark:border-white/10 flex items-center justify-center mb-6 shadow-xs">
          <FileQuestion className="w-7 h-7 text-orange-500" aria-hidden="true" />
        </div>
        <div className="text-[10px] font-mono tracking-widest text-fg-muted uppercase mb-2">
          // CURRICULUM SPECIFICATION //
        </div>
        <h2 className="text-xl sm:text-2xl font-normal text-foreground tracking-tight mb-2">
          載入中或找不到指定教案
        </h2>
        <p className="text-xs sm:text-sm text-fg-muted max-w-sm text-center mb-6">
          此教案可能已被移除，或正在自雲端資料庫同步中。
        </p>
        <button
          onClick={() => router.push("/plans")}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-md text-xs font-mono font-medium uppercase tracking-wider text-foreground bg-white/80 dark:bg-white/[0.05] hover:bg-white dark:hover:bg-white/10 border border-stone-200/90 dark:border-white/15 transition-all shadow-xs cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>返回教案總覽</span>
        </button>
      </div>
    );
  }

  const handleUpdate = (id: string, updates: Partial<LessonPlan>) => {
    updatePlan(id, updates);
  };

  return (
    <div className="min-h-screen relative flex flex-col bg-[#FAF8F5] dark:bg-[#0B1012] text-foreground transition-colors">
 <div className="flex-1 min-w-0 flex flex-col">
 <PlanEditor 
 plan={plan} 
 groups={groups}
 onUpdate={handleUpdate} 
 isSaving={false} 
 versions={activePlanVersions || []}
 onSaveVersion={savePlanVersion}
 onRestoreVersion={restorePlanVersion}
 onDeleteVersion={deletePlanVersion}
 onUpdateVersionName={updatePlanVersionName}
 onAutoSave={autoSaveCurrentState}
 getFullVersionState={getFullVersionState}
 activityTypes={activityTypes}
 />
 </div>
 </div>
 );
}
