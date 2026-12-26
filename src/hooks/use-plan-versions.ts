"use client";

import { useCallback, useMemo, useRef, useSyncExternalStore } from "react";
import { format } from "date-fns";
import {
  collection, deleteField, doc, endBefore, getDocsFromServer, limit, limitToLast, query,
  runTransaction, setDoc, writeBatch, type Transaction,
} from "firebase/firestore";
import { useFirestore } from "@/firebase";
import { useAuth } from "@/lib/auth-context";
import { toast } from "@/hooks/use-toast";
import { sameValue } from "@/lib/plan-sync";
import { versionFeed, versionsFor } from "@/lib/version-feed";
import { makeVersionContent, reconstruct, requirePlan, versionChain } from "@/lib/version-chain";
import type { LessonPlan, PlanVersion } from "@/types/plan";

const USER_COLORS = [
  "#f97316", "#eab308", "#22c55e", "#06b6d4", "#3b82f6", "#8b5cf6", "#d946ef", "#f43f5e",
];

function getAuthorColor(uid: string) {
  let hash = 0;
  for (let i = 0; i < uid.length; i++) hash = uid.charCodeAt(i) + ((hash << 5) - hash);
  return USER_COLORS[Math.abs(hash) % USER_COLORS.length];
}

export function usePlanVersions(plan: LessonPlan) {
  const db = useFirestore();
  const { member } = useAuth();
  const { id, campId } = plan;
  const uid = member?.uid;
  const openingPlan = useRef(plan);
  // PlanEditor is keyed by account, camp and plan so drafts and listeners reset together.
  const feed = useMemo(() => versionFeed(db, id), [db, id]);
  const view = useSyncExternalStore(feed.subscribe, feed.getSnapshot, feed.getSnapshot);
  const versions = view.rows;
  const getFullVersionState = useMemo(() => {
    const cache = new Map<string, LessonPlan>();
    return async (version: PlanVersion) => {
      if (version.planId !== id) throw new Error("Wrong version");
      const chain = versionChain(versions, id, version.id);
      if (!chain) throw new Error("Missing base snapshot");
      return reconstruct(chain, id, campId, cache);
    };
  }, [versions, id, campId]);

  const onSaveVersion = useCallback(async (name: string, isAuto = false, draft?: LessonPlan) => {
    if (!uid || !member?.nickname || !draft || (!isAuto && !feed.active())) return false;
    requirePlan(draft, id, campId);
    const { rows, loading, failed } = feed.getSnapshot();
    const previous = rows[0];
    const now = Math.max(Date.now(), (previous?.createdAt ?? 0) + 1);
    const ref = doc(collection(db, "planVersions"));
    const versionId = ref.id;
    const metadata = {
      id: versionId, planId: id, name: isAuto ? `Auto Save - ${format(now, "HH:mm")}` : name,
      createdAt: now, authorId: uid, isAuto, authorName: member.nickname, authorColor: getAuthorColor(uid),
    };
    // A manual bookmark always stores a snapshot. Never diff against another plan or a broken chain.
    const snapshot = () => makeVersionContent(draft, [], false)!;
    // First edit has no predecessor. Preserve the original and its change atomically,
    // independent of Strict Mode's extra cleanup or the timing of the first keystroke.
    if (isAuto && !previous && !loading && !failed) {
      requirePlan(openingPlan.current, id, campId);
      const baseRef = doc(collection(db, "planVersions"));
      const base: PlanVersion = {
        ...metadata, id: baseRef.id, createdAt: now - 1, type: "snapshot",
        snapshot: JSON.parse(JSON.stringify(openingPlan.current)),
      };
      const firstChange = makeVersionContent(draft, [base], true);
      if (firstChange) {
        const batch = writeBatch(db);
        batch.set(baseRef, base);
        batch.set(ref, { ...metadata, ...firstChange });
        await batch.commit();
        return true;
      }
    }
    let content;
    try {
      content = makeVersionContent(draft, rows, isAuto);
    } catch {
      content = snapshot();
    }
    if (!content) return false;
    if (content.type === "patch") {
      const delta = content;
      // An exit save may run after unsubscription. Check its predecessor before attaching a patch.
      await runTransaction(db, async tx => {
        const prior = await tx.get(doc(db, "planVersions", previous.id));
        const head = await getDocsFromServer(query(versionsFor(db, id), limit(1)));
        const matches = prior.exists() && head.docs[0]?.id === prior.id &&
          sameValue({ ...prior.data(), id: prior.id }, previous);
        tx.set(ref, { ...metadata, ...(matches ? delta : snapshot()) });
      });
    } else {
      await setDoc(ref, { ...metadata, ...content });
    }
    return true;
  }, [db, id, campId, uid, member?.nickname, feed]);

  const onAutoSave = useCallback((draft: LessonPlan) => {
    void onSaveVersion("Auto Save (Exit)", true, draft).catch(() => {
      toast({ title: "無法儲存自動版本", variant: "destructive" });
    });
  }, [onSaveVersion]);

  const actions = useMemo(() => {
    const planRef = doc(db, "lessonPlans", id);
    const versionRef = (key: string) => doc(db, "planVersions", key);
    function find(key: string) {
      const row = versions.find(v => v.id === key);
      if (!row || row.planId !== id || !feed.active()) throw new Error("Version scope changed");
      return row;
    }
    async function verify(tx: Transaction, rows: PlanVersion[]) {
      const docs = await Promise.all(rows.map(row => tx.get(versionRef(row.id))));
      if (!feed.active() || docs.some((d, i) =>
        !d.exists() || rows[i].planId !== id || !sameValue({ ...d.data(), id: d.id }, rows[i]))) {
        throw new Error("VERSION_CHANGED");
      }
      return docs[0];
    }

    return {
      async onRestoreVersion(key: string) {
        find(key);
        const chain = versionChain(versions, id, key);
        if (!chain) throw new Error("MISSING_BASE_SNAPSHOT");
        const state = reconstruct(chain, id, campId);
        return runTransaction(db, async tx => {
          const current = await tx.get(planRef);
          if (!current.exists()) throw new Error("PLAN_MISSING");
          if (current.data().campId !== campId ||
              !sameValue({ ...current.data(), id: current.id }, plan)) throw new Error("PLAN_CHANGED");
          await verify(tx, chain);
          const restored = { ...state, updatedAt: Date.now() };
          tx.set(planRef, JSON.parse(JSON.stringify(restored)));
          return restored;
        });
      },
      async onUpdateVersionName(key: string, versionName: string) {
        const row = find(key);
        await runTransaction(db, async tx => {
          await verify(tx, [row]);
          tx.update(versionRef(key), { versionName });
        });
      },
      async onDeleteVersion(key: string) {
        const row = find(key);
        const newer = versions[versions.indexOf(row) - 1];
        const chain = newer?.type === "patch" ? versionChain(versions, id, newer.id) : [];
        if (!chain) return false;
        const snapshot = chain.length ? reconstruct(chain, id, campId) : null;
        return runTransaction(db, async tx => {
          const target = await verify(tx, [row, ...chain.filter(v => v !== row)]);
          // The adjacent version can move while the user is confirming deletion.
          const adjacent = await getDocsFromServer(query(versionsFor(db, id), endBefore(target), limitToLast(1)));
          if (!feed.active() || adjacent.docs[0]?.id !== newer?.id) return false;
          if (snapshot) {
            tx.update(versionRef(newer.id), {
              type: "snapshot", snapshot, delta: deleteField(), isAuto: newer.isAuto ?? true,
            });
          }
          tx.delete(target.ref);
          return true;
        });
      },
    };
  }, [db, id, campId, versions, feed, plan]);

  const isUnchangedFromLatest = useCallback((draft: LessonPlan) => {
    if (!versions.length) return false;
    try {
      return makeVersionContent(draft, versions, true) === null;
    } catch {
      return false;
    }
  }, [versions]);

  return {
    ...actions, onSaveVersion, onAutoSave, getFullVersionState, isUnchangedFromLatest, versions,
    loadMoreVersions: view.more && !view.loading ? feed.loadMore : undefined,
    versionsLoading: view.loading, versionsFailed: view.failed,
  };
}
