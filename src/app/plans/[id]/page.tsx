"use client"

import { usePlans } from "@/hooks/use-plans";
import { useParams, useRouter } from "next/navigation";
import { PlanEditor } from "@/components/PlanEditor";
import { Button } from "@/components/ui/button";
import { ArrowLeft, FileQuestion, Lock, RotateCw, WifiOff } from "lucide-react";
import { useEffect } from "react";
import { LogoLoader } from "@/components/LogoLoader";
import { doc, runTransaction } from "firebase/firestore";
import { useFirestore } from "@/firebase";
import { useAuth } from "@/lib/auth-context";
import { usePlanLink, type PlanLinkProblem } from "@/hooks/use-plan-link";
import { mergePlanUpdate, readPlanPersonnel, resolveAssigneeWithNickname } from "@/lib/plan-personnel";
import { useMascotStore } from "@/store/mascot-store";
import { getUnifiedGroupBadgeParams } from "@/lib/utils";
import type { LessonPlan } from "@/types/plan";

const PROBLEMS: Record<PlanLinkProblem, { icon: typeof Lock; title: string; description: string }> = {
  "not-found": { icon: FileQuestion, title: "找不到這份教案", description: "教案可能已經被刪除，或連結不完整。" },
  locked: { icon: Lock, title: "這個營隊已鎖定", description: "這份教案所屬的營隊目前不開放查看，需要的話請聯絡管理員。" },
  offline: { icon: WifiOff, title: "目前連不上網路", description: "這台裝置還沒存過這份教案，連上網路後就能打開。" },
};

const ACTION_CLASS = "inline-flex items-center gap-2 min-h-11 px-5 py-2.5 rounded-full text-sm font-medium text-foreground bg-surface-container hover:bg-surface-container-high transition-colors cursor-pointer";

export default function PlanEditorPage() {
 const { id } = useParams() as { id: string };
 const router = useRouter();
 const db = useFirestore();
 const { member, memberNicknames, nicknameIndex, memberDirectoryReady } = useAuth();
 
 const { 
 groups,
 updatePlan, 
 setActivePlanId, 
 activityTypes
 } = usePlans();

 const { plan, problem } = usePlanLink(id);

 // Sync active plan ID when entering this route directly
 useEffect(() => {
   if (!id) return;
   setActivePlanId(id);
   return () => {
     setActivePlanId(null);
   };
 }, [id, setActivePlanId]);

 const loadedPlanId = plan?.id;
 const setAccentHex = useMascotStore((s) => s.setAccentHex);
 useEffect(() => {
   if (!plan) return;
   const matched = groups.find((g) => g.id === plan.groupId || g.slug === plan.category);
   const color = getUnifiedGroupBadgeParams(matched?.slug || plan.category, matched?.nameZh || "").uiBg;
   setAccentHex(color);
   return () => {
     setAccentHex("#F97316");
   };
 }, [plan, groups, setAccentHex]);
 useEffect(() => {
   if (!db || !loadedPlanId || !plan || !memberDirectoryReady) return;
   const local = readPlanPersonnel(plan);
   const needsBind = (["lead", "assistant"] as const).some(role => {
     const entries = role === "lead" ? local.lead : local.assistant;
     const matched = entries.map(entry => resolveAssigneeWithNickname(entry, memberNicknames, nicknameIndex));
     return matched.some((entry, index) => entry.uid !== entries[index].uid || entry.name !== entries[index].name);
   });
   if (!needsBind) return;
   const ref = doc(db, "lessonPlans", loadedPlanId);
   // Bind legacy names from the latest document without advancing its update time.
   void runTransaction(db, async transaction => {
     const snapshot = await transaction.get(ref);
     if (!snapshot.exists()) return;
     const current = snapshot.data() as LessonPlan;
     const { lead, assistant } = readPlanPersonnel(current, nicknameIndex);
     const updates: Partial<LessonPlan> = {};
     for (const role of ["lead", "assistant"] as const) {
       const entries = role === "lead" ? lead : assistant;
       const matched = entries.map(entry => resolveAssigneeWithNickname(entry, memberNicknames, nicknameIndex));
       if (!matched.some((entry, index) => entry.uid !== entries[index].uid || entry.name !== entries[index].name)) continue;
       updates[role === "lead" ? "leadAssignees" : "assistantAssignees"] = matched;
       updates[role === "lead" ? "leadMember" : "assistantMember"] = matched.map(entry => entry.name).join("、");
     }
     if (Object.keys(updates).length) {
       const merged = mergePlanUpdate(current, updates, nicknameIndex);
       transaction.update(ref, { ...updates, members: merged.members });
     }
   }).catch(error => console.warn("無法配對舊教案的關主人員", error));
 }, [db, loadedPlanId, plan, memberDirectoryReady, memberNicknames, nicknameIndex]);

  if (!plan) {
    if (!problem) return <LogoLoader fill />;
    const { icon: Icon, title, description } = PROBLEMS[problem];
    return (
      <div data-testid={`editor-plan-${problem}`} className="min-h-screen flex flex-col items-center justify-center bg-background text-foreground transition-colors p-6">
        <div className="w-16 h-16 rounded-lg bg-white/80 dark:bg-white/[0.04] border border-stone-200/80 dark:border-white/10 flex items-center justify-center mb-6 shadow-xs">
          <Icon className="w-7 h-7 text-orange-500" aria-hidden="true" />
        </div>
        <h2 className="text-xl sm:text-2xl font-normal text-foreground tracking-tight mb-2">{title}</h2>
        <p className="text-sm text-fg-muted max-w-sm text-center text-balance mb-6">{description}</p>
        <div className="flex flex-wrap justify-center gap-3">
          {problem === "offline" && (
            <button data-testid="editor-plan-retry" onClick={() => window.location.reload()} className={ACTION_CLASS}>
              <RotateCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>重試</span>
            </button>
          )}
          <button data-testid="editor-plan-back" onClick={() => router.push("/plans")} className={ACTION_CLASS}>
            <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
            <span>返回教案總覽</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen relative flex flex-col bg-background text-foreground transition-colors">
 <div className="flex-1 min-w-0 flex flex-col">
 <PlanEditor
 key={JSON.stringify([member?.uid, plan.campId, plan.id])}
 plan={plan} 
 groups={groups}
 onUpdate={updatePlan}
 isSaving={false} 
 activityTypes={activityTypes}
 />
 </div>
 </div>
 );
}
