"use client";

import { useEffect, useRef } from "react";
import { doc } from "firebase/firestore";
import { useDoc, useFirestore, useMemoFirebase, useUser } from "@/firebase";
import { usePlans } from "@/hooks/use-plans";
import { useAuth } from "@/lib/auth-context";
import { isCampAccessible } from "@/lib/camp-access";
import type { LessonPlan } from "@/types/plan";

export type PlanLinkProblem = "not-found" | "locked" | "offline";

/**
 * 用網址打開單一教案：直接以 useDoc 訂閱該份文件，避免下載整個營隊的所有教案。
 * 若該教案屬於其他可進入的營隊，自動切換並提示；鎖定、離線或不存在則回報原因。
 */
export function usePlanLink(id: string) {
  const db = useFirestore();
  const { user: identity } = useUser();
  const { role, member } = useAuth();
  const { camps, activeCampId, switchToLinkedCamp } = usePlans();
  const user = member ? identity : null;

  const planRef = useMemoFirebase(() => {
    if (!db || !user || !id) return null;
    return doc(db, "lessonPlans", id);
  }, [db, user, id]);

  const { data: livePlan, isLoading, error, fromCache } = useDoc<LessonPlan>(planRef, true);
  const switchedRef = useRef<string | null>(null);

  const camp = livePlan?.campId ? camps.find((c) => c.id === livePlan.campId) : undefined;
  const canOpen = Boolean(livePlan && isCampAccessible(camp, role));

  useEffect(() => {
    if (!livePlan || !canOpen || !camp || camp.id === activeCampId) return;
    const key = `${camp.id}:${id}`;
    if (switchedRef.current === key) return;
    switchedRef.current = key;
    switchToLinkedCamp(camp.id, id);
  }, [livePlan, canOpen, camp, activeCampId, switchToLinkedCamp, id]);

  if (!id || isLoading) {
    return { plan: null, problem: null as PlanLinkProblem | null };
  }

  if (error) {
    return { plan: null, problem: "offline" as PlanLinkProblem };
  }

  if (!livePlan) {
    return {
      plan: null,
      problem: (fromCache ? "offline" : "not-found") as PlanLinkProblem,
    };
  }

  if (!canOpen) {
    return {
      plan: null,
      problem: (camp ? "locked" : "not-found") as PlanLinkProblem,
    };
  }

  // Wait one render until activeCampId aligns with the linked plan's camp before mounting PlanEditor.
  if (camp && camp.id !== activeCampId) {
    return { plan: null, problem: null as PlanLinkProblem | null };
  }

  return { plan: livePlan, problem: null as PlanLinkProblem | null };
}
