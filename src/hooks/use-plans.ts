"use client";

import { createContext, useContext } from "react";
import type { Camp, LessonPlan, RotationTableData, Group, PlanCategory } from '@/types/plan';
import type { AddTable } from '@/hooks/use-table-history';
import type { CampItemEdit } from '@/lib/camp-items';
import type { PropPatchOp } from '@/lib/plan-props';
export type { Camp, LessonPlan, RotationTableData, UserSettings, PlanVersion, Group } from '@/types/plan';

/**
 * `updateCamp` 能改的欄位。
 *
 * ⚠️ 刻意排除 `campItems` —— 那是**一份文件裡的一個陣列**，`updateDoc` 整個換掉它，
 *    所以「呼叫端自己 read-modify-write」在同一個 tick 裡呼叫兩次就會互相覆蓋
 *    （GitHub issue #11 ③）。唯一合法的寫入路徑是 `updateCampItems`，
 *    而這個型別就是編譯器用來保證「沒有第二個寫入者」的閘門。
 */
export type CampUpdate = Omit<Partial<Camp>, 'campItems'>;

interface PlansContextType {
  isLoading: boolean;
  campsError: Error | null;
  plansReady: boolean;
  plansError: Error | null;
  tablesReady: boolean;
  tablesError: Error | null;
  camps: Camp[];
  defaultCampId: string | null;
  setDefaultCampId: (campId: string) => void;
  activeCampId: string | null;
  setActiveCampId: (id: string | null) => void;
  switchToLinkedCamp: (campId: string, planId: string) => void;
  addCamp: (name: string, fields?: Partial<Camp>) => void;
  updateCamp: (id: string, updates: CampUpdate) => void;
  deleteCamp: (id: string) => Promise<boolean>;
  /** 營期物品的**唯一**寫入路徑。見 `src/lib/camp-items.ts`。 */
  updateCampItems: (campId: string, edit: CampItemEdit) => void;
  toggleCampLock: (campId: string) => void;
  plans: LessonPlan[];
  tables: RotationTableData[];
  activePlan: LessonPlan | null;
  activePlanId: string | null;
  setActivePlanId: (id: string | null) => void;
  updatePlan: (id: string, updates: Partial<LessonPlan>) => Promise<boolean>;
  updatePlanProps: (
    planId: string,
    ops: readonly PropPatchOp[],
    otherUpdates?: Omit<Partial<LessonPlan>, 'props'>,
  ) => Promise<boolean>;
  /** 雲端確認刪除才是 true；離線或失敗是 false。 */
  deletePlan: (id: string) => Promise<boolean>;
  /** 雲端確認建立才是 true；離線或失敗是 false。 */
  addPlan: (categoryOrSlug: PlanCategory | string) => Promise<boolean>;
  reorderPlans: (category: PlanCategory, startIndex: number, endIndex: number) => void;
  addTable: AddTable;
  updateTable: (id: string, u: Partial<RotationTableData>) => Promise<string | null>;
  deleteTable: (id: string) => Promise<string | null>;
  undoTable: (entryId?: string) => void;
  redoTable: () => void;
  canUndoTable: boolean;
  canRedoTable: boolean;
  viewMode: 'editor' | 'admin';
  setViewMode: (mode: 'editor' | 'admin') => void;
  isSaving: boolean;
  activityTypes: string[];
  addActivityType: (newType: string) => void;
  removeActivityType: (typeToRemove: string) => void;
  groups: Group[];
  addGroup: (input: { nameZh: string; nameEn?: string; slug?: string }) => void;
  updateGroup: (id: string, updates: Partial<Group>) => void;
  deleteGroup: (id: string) => void;
  groupTypes: string[];
  addGroupType: (newGroup: string) => void;
  removeGroupType: (groupToRemove: string) => void;
}

export const PlansContext = createContext<PlansContextType | undefined>(undefined);

type PlanNavigation = Pick<PlansContextType,
  'isLoading' | 'campsError' | 'plansError' | 'tablesError' |
  'camps' | 'defaultCampId' | 'activeCampId' | 'setActiveCampId' |
  'activePlanId' | 'groups' | 'addPlan'>;
export const PlanNavigationContext = createContext<PlanNavigation | undefined>(undefined);

export function usePlanNavigation() {
  const context = useContext(PlanNavigationContext);
  if (!context) throw new Error('usePlanNavigation must be used within a PlansProvider');
  return context;
}

export function usePlans() {
  const context = useContext(PlansContext);
  if (context === undefined) {
    throw new Error('usePlans must be used within a PlansProvider');
  }
  return context;
}
