"use client"

import React, { useState, useEffect, useCallback, useRef, useMemo, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { DEFAULT_GROUPS, LessonPlan, PlanCategory, Camp, RotationTableData, UserSettings, Group, CampItem } from '@/types/plan';
import { 
  useUser, 
  useFirestore, 
  useCollection, 
  useDoc, 
  useMemoFirebase,
  setDocumentNonBlocking,
  updateDocumentNonBlocking,
} from '@/firebase';
import {
  collection, query, doc, orderBy, where, updateDoc, runTransaction, setDoc, deleteDoc, getDocsFromServer,
} from 'firebase/firestore';
import { useTableHistory } from '@/hooks/use-table-history';
import { useAuth } from '@/lib/auth-context';
import { isAssigneeEdit, mergePlanUpdate } from '@/lib/plan-personnel';
import { sameValue } from '@/lib/plan-sync';
import { toast } from '@/hooks/use-toast';
import { isCampAccessible, pickFallbackCamp } from '@/lib/camp-access';
import { applyCampItemEdit, type CampItemEdit } from '@/lib/camp-items';
import {
  applyPropOps,
  PROP_COMMIT_TTL_MS,
  shouldKeepPropBatch,
  type PropBatchStatus,
  type PropPatchOp,
} from '@/lib/plan-props';
import { PlansContext, PlanNavigationContext, type CampUpdate } from '@/hooks/use-plans';
export type { CampUpdate } from '@/hooks/use-plans';
import { getRouteDataScope } from '@/lib/route-data-scope';

const DEFAULT_CAMP_ITEMS: Omit<CampItem, 'id'>[] = [
  { usage: "睡覺用", name: "巧拼" },
  { usage: "糧食", name: "飲料" },
  { usage: "電力", name: "延長線" },
  { usage: "辨識", name: "名牌" },
  { usage: "流程", name: "流程表" },
  { usage: "回顧", name: "卡片" },
  { usage: "3C", name: "筆電" },
  { usage: "3C", name: "喇叭" },
  { usage: "3C", name: "隨身碟" },
  { usage: "運送", name: "推車" },
  { usage: "紅布條", name: "紅布條" },
  { usage: "丟垃圾", name: "垃圾袋" },
  { usage: "裝道具", name: "塑膠袋" },
  { usage: "未分類", name: "地膠" },
  { usage: "未分類", name: "膠帶" },
  { usage: "未分類", name: "名牌套" },
  { usage: "未分類", name: "點數" },
  { usage: "未分類", name: "卡片" },
  { usage: "未分類", name: "文件平板夾" },
  { usage: "未分類", name: "便利貼" },
  { usage: "未分類", name: "slido(總召要用)" },
  { usage: "未分類", name: "衣架" },
  { usage: "未分類", name: "任務單" }
];

const normalizeSlug = (raw: string) =>
  raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '') || 'group';

const DEFAULT_GROUP_TYPES = ['活動組', '教學組'];
const DEFAULT_ACTIVITY_TYPES = ['劇本', '大地遊戲', '科學闖關', '科學實驗', '手作課程', '相見歡', '起床遊戲'];

type OptimisticPropBatch = PropBatchStatus & {
  id: number;
  scope: object;
  ops: readonly PropPatchOp[];
};

export function PlansProvider({ children }: { children: ReactNode }) {
  const { user: identity, isUserLoading } = useUser();
  const db = useFirestore();
  const { role, member, nicknameIndex } = useAuth();
  const nicknameIndexRef = useRef(nicknameIndex);
  nicknameIndexRef.current = nicknameIndex;
  const pathname = usePathname() || '';
  const { needsAllPlans, needsTables } = getRouteDataScope(pathname);
  const user = member ? identity : null;

  const [activeCampId, setActiveCampId] = useState<string | null>(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('activeCampId');
    }
    return null;
  });

  useEffect(() => {
    if (activeCampId) {
      localStorage.setItem('activeCampId', activeCampId);
    } else {
      localStorage.removeItem('activeCampId');
    }
  }, [activeCampId]);

  const campsQuery = useMemoFirebase(() => {
    if (!db || !user) return null;
    return query(collection(db, 'camps'), orderBy('createdAt', 'desc'));
  }, [db, user]);
  const { data: campsData, error: campsError } =
    useCollection<Camp>(campsQuery, true);
  const camps = useMemo(() => campsData ?? [], [campsData]);

  const plansQuery = useMemoFirebase(() => {
    if (!db || !user || !activeCampId || !needsAllPlans) return null;
    return query(collection(db, 'lessonPlans'), where('campId', '==', activeCampId));
  }, [db, user, activeCampId, needsAllPlans]);
  const { data: rawPlansData, isLoading: plansLoading, error: plansError } =
    useCollection<LessonPlan>(plansQuery, true);
  const plansReady = !!plansQuery && rawPlansData !== null && !plansLoading && !plansError;
  const propOpSeqRef = useRef(0);
  const propScope = useMemo(
    () => ({ uid: user?.uid, campId: activeCampId }),
    [user?.uid, activeCampId],
  );
  const [optimisticPropBatches, setOptimisticPropBatches] =
    useState<Record<string, OptimisticPropBatch[]>>({});
  const optimisticPropBatchesRef = useRef(optimisticPropBatches);
  optimisticPropBatchesRef.current = optimisticPropBatches;
  const propScopeRef = useRef(propScope);
  propScopeRef.current = propScope;
  const pendingPlanWrites = useRef(new Map<string, Promise<boolean>>());
  const itemWrites = useRef(new Map<string, Promise<void>>());
  const activeCampPlanWrites = useRef(new Map<string, number>());
  const campWriteVersions = useRef(new Map<string, number>());
  const trackCampWrite = useCallback(<T,>(campId: string | null | undefined, task: Promise<T>): Promise<T> => {
    if (!campId) return task;
    const versions = campWriteVersions.current;
    versions.set(campId, (versions.get(campId) ?? 0) + 1);
    const map = activeCampPlanWrites.current;
    map.set(campId, (map.get(campId) ?? 0) + 1);
    return task.finally(() => {
      const next = (map.get(campId) ?? 1) - 1;
      if (next <= 0) map.delete(campId);
      else map.set(campId, next);
    });
  }, []);

  const updatedById = useMemo(
    () => rawPlansData
      ? new Map(rawPlansData.map((p) => [p.id, p.updatedAt ?? 0]))
      : null,
    [rawPlansData],
  );

  useEffect(() => {
    const entries = Object.entries(optimisticPropBatches);
    if (!entries.length) return;

    const prune = () => {
      const now = Date.now();
      setOptimisticPropBatches((prev) => {
        let changed = false;
        const next: Record<string, OptimisticPropBatch[]> = {};
        for (const [planId, batches] of Object.entries(prev)) {
          const kept = batches.filter((batch) =>
            batch.scope === propScope &&
            shouldKeepPropBatch(
              batch,
              updatedById?.get(planId),
              updatedById !== null,
              now,
            )
          );
          if (kept.length !== batches.length) changed = true;
          if (kept.length) next[planId] = kept;
        }
        return changed ? next : prev;
      });
    };

    prune();

    let nextExpiry = Infinity;
    for (const [, batches] of entries) {
      for (const batch of batches) {
        if (batch.scope === propScope && batch.committedAtMs !== undefined) {
          nextExpiry = Math.min(nextExpiry, batch.committedAtMs + PROP_COMMIT_TTL_MS);
        }
      }
    }

    if (!Number.isFinite(nextExpiry)) return;

    const timer = window.setTimeout(
      prune,
      Math.max(0, nextExpiry - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [optimisticPropBatches, propScope, updatedById]);

  const allPlans = useMemo(() => {
    if (!rawPlansData) return [];
    const sorted = [...rawPlansData].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
    return sorted.map((plan) => {
      const batches = optimisticPropBatches[plan.id];
      if (!batches?.length) return plan;
      const planUpdatedAt = plan.updatedAt ?? 0;
      const activeOps: PropPatchOp[] = [];
      for (const batch of batches) {
        if (batch.scope !== propScope) continue;
        if (batch.committedUpdatedAt === undefined || planUpdatedAt < batch.committedUpdatedAt) {
          activeOps.push(...batch.ops);
        }
      }
      if (!activeOps.length) return plan;
      const baseProps = plan.props ?? [];
      const nextProps = applyPropOps(baseProps, activeOps);
      return nextProps === baseProps ? plan : { ...plan, props: nextProps };
    });
  }, [rawPlansData, optimisticPropBatches, propScope]);

  const tablesQuery = useMemoFirebase(() => {
    if (!db || !user || !activeCampId || !needsTables) return null;
    return query(collection(db, 'rotationTables'), where('campId', '==', activeCampId));
  }, [db, user, activeCampId, needsTables]);
  const { data: allTablesData, isLoading: tablesLoading, error: tablesError } =
    useCollection<RotationTableData>(tablesQuery);
  const tablesReady = !!tablesQuery && allTablesData !== null && !tablesLoading && !tablesError;
  const allTables = useMemo(() => allTablesData ?? [], [allTablesData]);

  const settingsRef = useMemoFirebase(() => {
    if (!db || !user) return null;
    return doc(db, 'userSettings', 'global');
  }, [db, user]);
  const { data: settings } = useDoc<UserSettings>(settingsRef);

  // Timer writes update userSettings/global on every start/stop/reset/finishRound.
  // Keep only the non-timer fields PlansProvider reads so timer ticks don't re-render
  // every usePlans() consumer.
  const stableSettingsRef = useRef<{
    defaultCampId: string | null;
    groups: Group[];
    activityTypes: string[];
    groupTypes: string[];
  }>({
    defaultCampId: null,
    groups: [],
    activityTypes: DEFAULT_ACTIVITY_TYPES,
    groupTypes: [],
  });
  const planSettings = useMemo(() => {
    const next = {
      defaultCampId: settings?.defaultCampId || null,
      groups: settings?.groups || [],
      activityTypes: settings?.activityTypes || DEFAULT_ACTIVITY_TYPES,
      groupTypes: settings?.groupTypes || [],
    };
    if (sameValue(stableSettingsRef.current, next)) {
      return stableSettingsRef.current;
    }
    stableSettingsRef.current = next;
    return next;
  }, [settings]);

  const groups = useMemo(() => {
    const savedGroups = planSettings.groups;
    const bySlug = new Map<string, Group>();

    DEFAULT_GROUPS.forEach(group => bySlug.set(group.slug, group));
    savedGroups.forEach(group => {
      if (!group?.id || !group?.slug) return;
      bySlug.set(group.slug, {
        ...group,
        nameZh: group.nameZh || group.slug,
        nameEn: group.nameEn || group.slug,
      });
    });

    return Array.from(bySlug.values());
  }, [planSettings.groups]);

  const [activePlanId, setActivePlanId] = useState<string | null>(null);
  const switchToLinkedCamp = useCallback((campId: string, _planId: string) => {
    if (!user) return;
    const camp = camps.find(c => c.id === campId);
    setActiveCampId(campId);
    if (camp) {
      toast({ title: `已切換到「${camp.name}」`, description: "這份教案屬於這個營隊。" });
    }
  }, [user, camps]);

  const [viewMode, setViewMode] = useState<'editor' | 'admin'>('editor');

  const { addTable, updateTable, deleteTable, undoTable, redoTable, canUndoTable, canRedoTable } =
    useTableHistory(db, user?.uid, activeCampId, allTablesData);

  const defaultCampId = planSettings.defaultCampId;

  const setDefaultCampId = useCallback((campId: string) => {
    if (!db) return;
    setDocumentNonBlocking(doc(db, 'userSettings', 'global'), {
      defaultCampId: campId,
      updatedAt: Date.now()
    }, { merge: true });
  }, [db]);

  useEffect(() => {
    if (campsData === null) return;

    if (!camps.length) {
      if (activeCampId !== null) setActiveCampId(null);
      return;
    }

    // Check if user just logged in
    const isJustLoggedIn = typeof window !== 'undefined' && sessionStorage.getItem('studio_just_logged_in') === 'true';
    if (isJustLoggedIn) {
      sessionStorage.removeItem('studio_just_logged_in');
      const preferred = pickFallbackCamp(camps, role, planSettings.defaultCampId);
      if (preferred) {
        setActiveCampId(preferred.id);
        return;
      }
    }

    // ⚠️ 「有效」不只是「這筆專案還在」，還要**這個身分真的進得去**。
    //    只檢查存在的話，localStorage 裡那個已經被管理員鎖定的專案會一直
    //    通過檢查、永遠不會被換掉，於是 crew 重整幾次都還在裡面（issue #9）。
    const activeCamp = activeCampId ? camps.find(c => c.id === activeCampId) : null;
    if (isCampAccessible(activeCamp, role)) return;

    // 退路：登入首選專案 →（不可用則）第一個可用的 →（都不可用）null。
    // 這裡刻意**不**退到 camps[0] —— 那一筆同樣可能是鎖定的。
    const fallback = pickFallbackCamp(camps, role, planSettings.defaultCampId);
    setActiveCampId(fallback ? fallback.id : null);
  }, [campsData, camps, activeCampId, planSettings.defaultCampId, role]);

  const addCamp = useCallback((name: string, fields?: Partial<Camp>) => {
    if (!db || !user) return;
    const campId = Math.random().toString(36).substr(2, 9);
    
    const initialCampItems: CampItem[] = DEFAULT_CAMP_ITEMS.map(item => ({
      id: Math.random().toString(36).substr(2, 9),
      usage: item.usage,
      name: item.name,
      isPacked: false,
      isChecked: false
    }));

    const newCamp: Camp = { 
      id: campId, 
      name, 
      ...fields,
      campItems: initialCampItems,
      ownerId: user.uid, 
      createdAt: Date.now() 
    };
    setDocumentNonBlocking(doc(db, 'camps', campId), newCamp, { merge: true });
    setActiveCampId(campId);
  }, [db, user]);

  const updateCamp = useCallback((id: string, updates: CampUpdate) => {
    if (!db) return;
    const filtered = Object.fromEntries(Object.entries(updates).filter(([_, v]) => v !== undefined));
    updateDocumentNonBlocking(doc(db, 'camps', id), filtered);
  }, [db]);

  const deleteCamp = useCallback(async (id: string): Promise<boolean> => {
    const camp = camps.find(c => c.id === id);
    if (!db || !user || !camp || id !== activeCampId || !navigator.onLine ||
        !plansQuery || !tablesQuery || !plansReady || !tablesReady) return false;

    const startWriteVersion = campWriteVersions.current.get(id) ?? 0;
    const hasPendingEdits = () => {
      if (propScopeRef.current !== propScope) return true;
      if ((campWriteVersions.current.get(id) ?? 0) !== startWriteVersion) return true;
      if (itemWrites.current.has(id)) return true;
      if ((activeCampPlanWrites.current.get(id) ?? 0) > 0) return true;
      const batchesByPlan = optimisticPropBatchesRef.current;
      return (rawPlansData ?? []).some((plan) =>
        pendingPlanWrites.current.has(plan.id) ||
        batchesByPlan[plan.id]?.some((batch) =>
          batch.scope === propScope &&
          (batch.committedUpdatedAt === undefined ||
            (plan.updatedAt ?? 0) < batch.committedUpdatedAt)
        )
      );
    };

    if (hasPendingEdits()) return false;

    try {
      // 首次快照可能來自快取。刪除前再次比對備份使用的兩份原始查詢結果。
      const [plans, tables] = await Promise.all([
        getDocsFromServer(plansQuery),
        getDocsFromServer(tablesQuery),
      ]);
      if (hasPendingEdits() ||
          plans.metadata.hasPendingWrites || tables.metadata.hasPendingWrites ||
          !sameValue(rawPlansData, plans.docs.map(d => ({ ...d.data(), id: d.id }))) ||
          !sameValue(allTablesData, tables.docs.map(d => ({ ...d.data(), id: d.id })))) return false;

      const ref = doc(db, 'camps', id);
      return await runTransaction(db, async tx => {
        const snapshot = await tx.get(ref);
        if (hasPendingEdits()) return false;
        if (!snapshot.exists() || !sameValue(camp, { ...snapshot.data(), id })) return false;
        tx.delete(ref);
        return true;
      });
    } catch (error) {
      console.error('Delete camp failed', error);
      return false;
    }
  }, [
    db, user, camps, activeCampId, plansQuery, tablesQuery,
    plansReady, tablesReady, rawPlansData, allTablesData,
    optimisticPropBatches, propScope,
  ]);

  // 新增和刪除都等雲端確認才回報成功。離線時 Firestore 會一直等到連上線，
  // 所以一開始就擋下來，不送出一筆使用者以為失敗、之後卻自己生效的寫入。
  const addPlan = useCallback(async (categoryOrSlug: PlanCategory | string): Promise<boolean> => {
    if (!db || !user || !activeCampId || !navigator.onLine) return false;

    const normalizedInput = String(categoryOrSlug);
    const targetGroup = groups.find(g => g.slug === normalizedInput)
      || (normalizedInput === 'activity' ? groups.find(g => g.slug === 'activity') : undefined)
      || (normalizedInput === 'teaching' ? groups.find(g => g.slug === 'teaching') : undefined)
      || groups[0]
      || DEFAULT_GROUPS[0];

    const category: PlanCategory = targetGroup.slug === 'teaching' ? 'teaching' : 'activity';
    const planRef = doc(collection(db, 'lessonPlans'));
    const planId = planRef.id;
    const newPlan: LessonPlan = {
      id: planId, campId: activeCampId, ownerId: user.uid, category, scheduledName: '', activityName: '新教案',
      groupId: targetGroup.id,
      members: '', time: '', location: '', purpose: '', process: '', content: '', divisionOfLabor: '', props: [],
      openingClosingRemarks: '', remarks: '', googleDocUrl: '', order: 0, updatedAt: Date.now(),
    };
    try {
      await trackCampWrite(activeCampId, setDoc(planRef, newPlan));
    } catch (error) {
      console.error('Create plan failed', error);
      return false;
    }
    setActivePlanId(planId);
    return true;
  }, [db, user, activeCampId, groups, trackCampWrite]);

  const writePlan = useCallback((
    id: string,
    updates: Partial<LessonPlan>,
    propOps?: readonly PropPatchOp[],
  ): Promise<boolean> => {
    const ref = doc(db, 'lessonPlans', id);
    const fields = Object.fromEntries(
      Object.entries(updates).filter(([key, value]) =>
        value !== undefined && !(propOps && key === 'props')
      ),
    );
    const personnel = isAssigneeEdit(updates);
    const transactional = personnel || !!propOps?.length;
    const writes = pendingPlanWrites.current;

    if (!transactional && Object.keys(fields).length === 0) {
      return Promise.resolve(true);
    }

    const batchId = propOps?.length && plansQuery ? ++propOpSeqRef.current : null;
    if (batchId !== null && propOps) {
      setOptimisticPropBatches((prev) => ({
        ...prev,
        [id]: [
          ...(prev[id] ?? []),
          { id: batchId, scope: propScope, ops: propOps },
        ],
      }));
    }

    const removeBatch = () => {
      if (batchId === null) return;
      setOptimisticPropBatches((prev) => {
        const current = prev[id];
        if (!current) return prev;
        const kept = current.filter((b) => b.id !== batchId);
        if (kept.length === current.length) return prev;
        const next = { ...prev };
        if (kept.length > 0) next[id] = kept;
        else delete next[id];
        return next;
      });
    };

    const write = (): Promise<number> => transactional
      ? runTransaction(db, async transaction => {
        const snapshot = await transaction.get(ref);
        if (!snapshot.exists()) throw new Error('教案已移除');

        const current = snapshot.data() as LessonPlan;
        const patch: Record<string, unknown> = { ...fields };

        if (personnel) {
          const merged = mergePlanUpdate(
            current,
            updates,
            nicknameIndexRef.current,
          );
          patch.members = merged.members;
          patch.leadMember = merged.leadMember;
          patch.assistantMember = merged.assistantMember;
        }

        if (propOps?.length) {
          const props = current.props ?? [];
          const next = applyPropOps(props, propOps);
          if (next !== props && !sameValue(next, props)) {
            patch.props = next;
          }
        }

        if (Object.keys(patch).length > 0) {
          const txUpdatedAt = Math.max(Date.now(), (current.updatedAt ?? 0) + 1);
          transaction.update(ref, {
            ...patch,
            updatedAt: txUpdatedAt,
          });
          return txUpdatedAt;
        }
        return 0;
      })
      : updateDoc(ref, {
          ...fields,
          updatedAt: Date.now(),
        }).then(() => 0);

    // 同一分頁的後續寫入不能超過尚未完成的教案交易。
    const pending = writes.get(id);
    const result = (pending ? pending.then(write) : write()).then((committedAt) => {
      if (batchId !== null) {
        if (committedAt === 0) {
          removeBatch();
        } else {
          const committedAtMs = Date.now();
          setOptimisticPropBatches((prev) => {
            const current = prev[id];
            if (!current?.some((b) => b.id === batchId && b.scope === propScope)) {
              return prev;
            }
            const nextList = current.map((b) =>
              b.id === batchId && b.scope === propScope
                ? { ...b, committedUpdatedAt: committedAt, committedAtMs }
                : b
            );
            return { ...prev, [id]: nextList };
          });
        }
      }
      return true;
    }, (error) => {
      removeBatch();
      console.error('Update plan failed', error);
      const code = (error as { code?: string } | undefined)?.code;
      const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
      const description = isOffline
        ? '目前處於離線狀態，請確認網路連線後再繼續編輯以重試儲存。'
        : code === 'permission-denied'
          ? '權限不足，無法儲存變更，請確認帳號權限或重新登入。'
          : code === 'unavailable'
            ? '雲端連線不穩，變更尚未寫入，請稍後再試一次。'
            : error instanceof Error && error.message === '教案已移除'
              ? '這份教案已被移除，無法儲存變更。'
              : '變更尚未儲存至雲端，請確認網路後再試一次。';
      toast({
        title: personnel ? '無法儲存關主人員，請重新編輯' : '儲存失敗',
        description,
        variant: 'destructive',
      });
      return false;
    });
    const tracked = trackCampWrite(propScope.campId, result);
    if (transactional || pending) {
      writes.set(id, tracked);
      void tracked.then(() => { if (writes.get(id) === tracked) writes.delete(id); });
    }
    return tracked;
  }, [db, plansQuery, propScope, trackCampWrite]);

  const updatePlan = useCallback((
    id: string,
    updates: Partial<LessonPlan>,
  ) => writePlan(id, updates), [writePlan]);

  const updatePlanProps = useCallback((
    planId: string,
    ops: readonly PropPatchOp[],
    otherUpdates: Omit<Partial<LessonPlan>, 'props'> = {},
  ): Promise<boolean> => {
    if (!db || !user) return Promise.resolve(false);
    return writePlan(planId, otherUpdates, [...ops]);
  }, [db, user, writePlan]);

  const deletePlan = useCallback(async (id: string): Promise<boolean> => {
    if (!db || !navigator.onLine) return false;
    try {
      await trackCampWrite(propScopeRef.current.campId, deleteDoc(doc(db, 'lessonPlans', id)));
      return true;
    } catch (error) {
      console.error('Delete plan failed', error);
      return false;
    }
  }, [db, trackCampWrite]);

  const reorderPlans = useCallback((category: PlanCategory, startIndex: number, endIndex: number) => {
    if (!db || !activeCampId) return;
    const categoryPlans = allPlans
      .filter(p => p.campId === activeCampId && p.category === category)
      .sort((a, b) => a.order - b.order);
    if (!categoryPlans.length) return;
    const [removed] = categoryPlans.splice(startIndex, 1);
    categoryPlans.splice(endIndex, 0, removed);
    categoryPlans.forEach((p, index) => updateDocumentNonBlocking(doc(db, 'lessonPlans', p.id), { order: index }));
  }, [db, activeCampId, allPlans]);

  const toggleCampLock = useCallback((campId: string) => {
    if (!db) return;
    const camp = camps.find(c => c.id === campId);
    if (!camp) return;
    updateDocumentNonBlocking(doc(db, 'camps', campId), { isLocked: !camp.isLocked });
  }, [db, camps]);

  // Serialize this tab's edits, but reapply each edit to the latest server array on every retry.
  const updateCampItems = useCallback((campId: string, edit: CampItemEdit) => {
    if (campId !== activeCampId || !user) return;
    const queue = itemWrites.current;
    const ref = doc(db, 'camps', campId);
    const result = (queue.get(campId) ?? Promise.resolve())
      .then(() => runTransaction(db, async tx => {
        const snapshot = await tx.get(ref);
        if (!snapshot.exists()) throw new Error('Missing camp');
        const items = (snapshot.data() as Camp).campItems ?? [];
        const next = applyCampItemEdit(items, edit);
        if (next !== items) tx.update(ref, { campItems: next });
      }))
      .catch(() => { toast({ title: '操作失敗', variant: 'destructive' }); });
    const tracked = trackCampWrite(campId, result);
    queue.set(campId, tracked);
    void tracked.then(() => { if (queue.get(campId) === tracked) queue.delete(campId); });
  }, [db, activeCampId, user, trackCampWrite]);

  const campsPending = campsData === null && !campsError;
  const plansPending =
    !!plansQuery && !plansReady && !plansError;
  const tablesPending =
    !!tablesQuery && !tablesReady && !tablesError;

  const value = useMemo(() => ({
    isLoading:
      isUserLoading ||
      campsPending ||
      plansPending ||
      tablesPending,
    campsError,
    plansReady, plansError, tablesReady, tablesError,
    camps, defaultCampId, setDefaultCampId, activeCampId, setActiveCampId, switchToLinkedCamp, addCamp, updateCamp, deleteCamp, updateCampItems, toggleCampLock,
    plans: allPlans, 
    tables: allTables, 
    activePlan: allPlans.find(p => p.id === activePlanId) || null,
    activePlanId, setActivePlanId, updatePlan, updatePlanProps, deletePlan, addPlan, reorderPlans,
    addTable, updateTable, deleteTable,
    undoTable, redoTable, canUndoTable, canRedoTable,
    viewMode, setViewMode,
    isSaving: false,
    activityTypes: planSettings.activityTypes,
    addActivityType: (newType: string) => {
      if (!db) return;
      const clean = newType.trim();
      if (!clean) return;
      const current = planSettings.activityTypes;
      if (!current.includes(clean)) {
        setDocumentNonBlocking(doc(db, 'userSettings', 'global'), { 
          activityTypes: [...current, clean], 
          updatedAt: Date.now() 
        }, { merge: true });
      }
    },
    removeActivityType: (typeToRemove: string) => {
      if (!db) return;
      const current = planSettings.activityTypes;
      setDocumentNonBlocking(doc(db, 'userSettings', 'global'), {
        activityTypes: current.filter(t => t !== typeToRemove),
        updatedAt: Date.now()
      }, { merge: true });
    },
    groups,
    addGroup: (input: { nameZh: string; nameEn?: string; slug?: string }) => {
      if (!db) return;
      const nameZh = input.nameZh.trim();
      const nameEn = (input.nameEn || '').trim() || nameZh;
      if (!nameZh) return;

      const baseSlug = input.slug?.trim()
        ? normalizeSlug(input.slug)
        : normalizeSlug((input.nameEn || '').trim() || nameZh);
      const current = planSettings.groups;
      const existingSlugs = new Set([...DEFAULT_GROUPS, ...current].map(g => g.slug));

      let finalSlug = baseSlug;
      let i = 2;
      while (existingSlugs.has(finalSlug)) {
        finalSlug = `${baseSlug}-${i}`;
        i += 1;
      }

      const newGroup: Group = {
        id: Math.random().toString(36).substr(2, 9),
        slug: finalSlug,
        nameZh,
        nameEn,
        createdAt: Date.now(),
      };

      setDocumentNonBlocking(doc(db, 'userSettings', 'global'), {
        groups: [...current, newGroup],
        updatedAt: Date.now(),
      }, { merge: true });
    },
    updateGroup: (id: string, updates: Partial<Group>) => {
      if (!db) return;
      const current = planSettings.groups;
      const isDefault = DEFAULT_GROUPS.some(g => g.id === id);
      const mergedCurrent = [...current, ...DEFAULT_GROUPS.filter(g => !current.find(c => c.id === g.id))];

      let candidateSlug = updates.slug ? normalizeSlug(updates.slug) : undefined;
      if (!isDefault && candidateSlug) {
        const occupied = new Set(mergedCurrent.filter(g => g.id !== id).map(g => g.slug));
        const base = candidateSlug;
        let i = 2;
        while (occupied.has(candidateSlug)) {
          candidateSlug = `${base}-${i}`;
          i += 1;
        }
      }

      const next = mergedCurrent.map(group => {
        if (group.id !== id) return group;
        const nextSlug = candidateSlug || group.slug;
        return {
          ...group,
          ...updates,
          slug: isDefault ? group.slug : nextSlug,
          nameZh: updates.nameZh?.trim() || group.nameZh,
          nameEn: updates.nameEn?.trim() || group.nameEn,
        };
      });

      const persisted = next.filter(g => !DEFAULT_GROUPS.some(d => d.id === g.id));
      setDocumentNonBlocking(doc(db, 'userSettings', 'global'), {
        groups: persisted,
        updatedAt: Date.now(),
      }, { merge: true });
    },
    deleteGroup: (id: string) => {
      if (!db) return;
      if (DEFAULT_GROUPS.some(g => g.id === id)) return;
      const current = planSettings.groups;
      setDocumentNonBlocking(doc(db, 'userSettings', 'global'), {
        groups: current.filter(g => g.id !== id),
        updatedAt: Date.now(),
      }, { merge: true });
    },
    groupTypes: Array.from(new Set([...planSettings.groupTypes, ...DEFAULT_GROUP_TYPES])),
    addGroupType: (newGroup: string) => {
      if (!db) return;
      const normalized = newGroup.trim();
      if (!normalized) return;
      const current = Array.from(new Set([...planSettings.groupTypes, ...DEFAULT_GROUP_TYPES]));
      if (!current.includes(normalized)) {
        setDocumentNonBlocking(doc(db, 'userSettings', 'global'), {
          groupTypes: [...current, normalized],
          updatedAt: Date.now()
        }, { merge: true });
      }
    },
    removeGroupType: (groupToRemove: string) => {
      if (!db) return;
      if (DEFAULT_GROUP_TYPES.includes(groupToRemove)) return;
      const current = planSettings.groupTypes;
      setDocumentNonBlocking(doc(db, 'userSettings', 'global'), {
        groupTypes: current.filter(g => g !== groupToRemove),
        updatedAt: Date.now()
      }, { merge: true });
    }
  }), [
    isUserLoading, campsPending, plansPending, tablesPending, campsError,
    camps, activeCampId, switchToLinkedCamp, allPlans, allTables,
    plansReady, plansError, tablesReady, tablesError,
    activePlanId, canUndoTable, canRedoTable, viewMode, planSettings,
    db, groups, addCamp, updateCamp, deleteCamp, updateCampItems, toggleCampLock,
    updatePlan, updatePlanProps, deletePlan,
    addPlan, reorderPlans,
    addTable, updateTable, deleteTable, undoTable, redoTable, defaultCampId, setDefaultCampId
  ]);

  // A plan or table edit does not change the shell or the navigation menu.
  // The overview handles its own pending list. A slow plan query must not
  // unmount the navigation, filters or camp picker while changing camps.
  const isLoading = pathname === '/plans' || pathname === '/settings'
    ? isUserLoading || campsPending
    : value.isLoading;

  const navigation = useMemo(() => ({
    isLoading,
    campsError,
    plansError,
    tablesError,
    camps, defaultCampId, activeCampId, setActiveCampId, activePlanId, groups, addPlan,
  }), [
    isLoading, campsError, plansError, tablesError,
    camps, defaultCampId, activeCampId, setActiveCampId, activePlanId, groups, addPlan,
  ]);

  return (
    <PlansContext.Provider value={value}>
      <PlanNavigationContext.Provider value={navigation}>
        {children}
      </PlanNavigationContext.Provider>
    </PlansContext.Provider>
  );
}
