"use client";

import { useEffect, useRef, useState } from "react";
import { doc, getDoc } from "firebase/firestore";
import { useFirestore } from "@/firebase";
import { usePlans } from "@/hooks/use-plans";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/lib/auth-context";
import { isCampAccessible } from "@/lib/camp-access";

export type PlanLinkProblem = "not-found" | "locked" | "offline";

/**
 * 用網址打開教案。
 *
 * plans 只有「目前營隊」的教案，所以在裡面找不到不代表教案不存在：
 * 先向伺服器查它屬於哪個營隊，進得去就切過去，進不去或真的沒有才回報原因。
 */
export function usePlanLink(id: string) {
  const db = useFirestore();
  const { role } = useAuth();
  const { plans, camps, activeCampId, setActiveCampId } = usePlans();
  const { toast } = useToast();
  const [lookup, setLookup] = useState<{ id: string; campId?: string; offline?: boolean } | null>(null);
  const switchedTo = useRef<string | null>(null);

  const plan = plans.find(p => p.id === id);
  const isMissing = !plan;

  useEffect(() => {
    if (!db || !id || !isMissing) return;
    let active = true;
    // 連不上伺服器、這台裝置又沒存過時，getDoc 會失敗，不會回報「不存在」
    getDoc(doc(db, "lessonPlans", id)).then(
      snapshot => { if (active) setLookup({ id, campId: snapshot.data()?.campId }); },
      () => { if (active) setLookup({ id, offline: true }); },
    );
    return () => { active = false; };
  }, [db, id, isMissing]);

  const result = lookup?.id === id ? lookup : null;
  const camp = result?.campId ? camps.find(c => c.id === result.campId) : undefined;
  const canOpen = isCampAccessible(camp, role);

  useEffect(() => {
    if (!isMissing || !canOpen || !camp || camp.id === activeCampId) return;
    switchedTo.current = camp.name;
    setActiveCampId(camp.id);
  }, [isMissing, canOpen, camp, activeCampId, setActiveCampId]);

  // 等教案真的打開才提示，不然網路慢時提示會先消失
  useEffect(() => {
    if (isMissing || !switchedTo.current) return;
    toast({ title: `已切換到「${switchedTo.current}」`, description: "這份教案屬於這個營隊。" });
    switchedTo.current = null;
  }, [isMissing, toast]);

  let problem: PlanLinkProblem | null = null;
  if (isMissing && result && !canOpen) {
    problem = result.offline ? "offline" : camp ? "locked" : "not-found";
  }
  return { plan, problem };
}
