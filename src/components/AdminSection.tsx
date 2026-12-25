"use client"

import { useState, useMemo, useEffect, useRef, useCallback } from "react";
import { RotationTableData, LessonPlan, PropItem, Camp, Group } from "@/types/plan";
import { campItemBlocks, type CampItemEdit } from "@/lib/camp-items";
import type { AddTable, StationEdit } from "@/hooks/use-table-history";
import type { CampUpdate } from "@/lib/plans-context";
import { AdminTimer } from "@/components/AdminTimer";
import { StationRotationView } from "@/components/StationRotationView";
import { stationAssignees } from "@/lib/rotation-personnel";
import { TeamRotationView } from "@/components/TeamRotationView";
import { AdminRotationTable } from "@/components/AdminRotationTable";
import { Button } from "@/components/ui/button";
import { Clock, Table as TableIcon, Plus, Lock, Unlock, Undo2, Redo2, Package2, ZoomIn, ZoomOut, Maximize, MoreHorizontal, FileDown, Zap, Calendar, Users, Flag } from "lucide-react";
import dynamic from "next/dynamic";
import { GeneratedSchedule } from "@/lib/rotation-scheduler";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PropsConfirmList, PropsPurchaseList } from "@/components/PropsBoard";

const SmartRotationWizardModal = dynamic(
  () => import("@/components/SmartRotationWizardModal").then(mod => ({ default: mod.SmartRotationWizardModal })),
  { ssr: false }
);
const PlanPreviewDialog = dynamic(
  () => import("@/components/PlanPreviewDialog").then(mod => ({ default: mod.PlanPreviewDialog })),
  { ssr: false }
);
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn, stripHtml } from "@/lib/utils";
import { useTranslation } from "@/lib/i18n-context";
import { useAuth } from "@/lib/auth-context";
import { useToast } from "@/hooks/use-toast";
import { ActionBar } from "@/components/ActionBar";
import { actionBarTheme } from "@/lib/actionbar-theme";
import { usePathname, useSearchParams } from "next/navigation";
import { motion, AnimatePresence } from "framer-motion";
import { useActionBarStore } from "@/store/action-bar-store";
import { resolveAssigneeWithNickname, splitPersonnel, withPersonnelNames } from "@/lib/plan-personnel";

const rotationViews = [
  { id: "team", label: "小隊行程" },
  { id: "station", label: "關主視圖" },
  { id: "full", label: "完整總表" },
] as const;
type RotationView = (typeof rotationViews)[number]["id"];

interface AdminSectionProps {
  tables: RotationTableData[];
  onAddTable: AddTable;
  onUpdateTable: (id: string, updates: Partial<RotationTableData>) => void;
  onDeleteTable: (id: string) => void;
  onUndoTable?: () => void;
  onRedoTable?: () => void;
  canUndoTable?: boolean;
  canRedoTable?: boolean;
  plans: LessonPlan[];
  groups: Group[];
  onUpdatePlan: (id: string, updates: Partial<LessonPlan>) => void;
  camps: Camp[];
  activeCampId: string | null;
  /** ⚠️ `CampUpdate` 刻意不含 `campItems` —— 營期物品只能走 `onUpdateCampItems`。 */
  onUpdateCamp: (id: string, updates: CampUpdate) => void;
  onUpdateCampItems: (campId: string, edit: CampItemEdit) => void;
}

type MainTab = 'timer' | 'tables' | 'props';

/** 手機上點按鈕不一定會讓輸入框失焦，而道具欄位是失焦才存的。
 *  鎖定、換分頁會把輸入框收掉，收掉前要先呼叫，字才不會不見。 */
const commitActiveField = () => {
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
};

const PROPS_TABS = [
  { id: 'activity', label: '活動道具' },
  { id: 'teaching', label: '教學道具' },
  { id: 'all-props', label: '全營期道具' },
] as const;
type PropsTab = (typeof PROPS_TABS)[number]['id'];

/** 道具頁的分頁列：三個分頁等寬，底線會滑到目前這一頁。 */
function PropsTabs({ value, onChange }: { value: PropsTab; onChange: (tab: PropsTab) => void }) {
  const index = PROPS_TABS.findIndex(({ id }) => id === value);
  return (
    <div className="relative grid h-12 min-w-0 flex-1 grid-cols-3 font-headline md:h-14 md:max-w-sm">
      {PROPS_TABS.map(({ id, label }) => (
        <button
          key={id}
          type="button"
          data-testid={`admin-props-tab-${id}`}
          aria-pressed={id === value}
          onClick={() => onChange(id)}
          className={cn(
            "cursor-pointer whitespace-nowrap text-center text-sm transition-colors focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-ring",
            id === value
              ? "font-bold text-foreground"
              : "font-normal text-stone-600 hover:text-foreground dark:text-stone-400 dark:hover:text-foreground"
          )}
        >
          {label}
        </button>
      ))}
      <span
        aria-hidden
        data-testid="admin-props-tab-underline"
        className="pointer-events-none absolute bottom-0 left-0 w-1/3 px-1.5 transition-transform duration-300 ease-out motion-reduce:transition-none md:px-6"
        style={{ transform: `translateX(${index * 100}%)` }}
      >
        <span className="block h-[3px] bg-foreground" />
      </span>
    </div>
  );
}

export function AdminSection({
  tables, onAddTable, onUpdateTable, onDeleteTable,
  onUndoTable, onRedoTable, canUndoTable, canRedoTable,
  plans,
  groups,
  onUpdatePlan,
  camps,
  activeCampId,
  onUpdateCamp,
  onUpdateCampItems
}: AdminSectionProps) {
  const resolveMainTabFromHash = useCallback((hash: string): MainTab => {
    const normalized = hash.replace('#', '').toLowerCase();
    if (normalized === 'tables' || normalized === 'rotation') return 'tables';
    if (normalized === 'props') return 'props';
    return 'timer';
  }, []);

  const { t } = useTranslation();
  const { role, member, memberNicknames, nicknameIndex, memberDirectoryReady } = useAuth();
  const resolvePersonnel = (plan: LessonPlan) =>
    withPersonnelNames(plan, memberNicknames, nicknameIndex, memberDirectoryReady);
  const { toast } = useToast();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const shouldAutoEnterSaver = searchParams.get('saver') === '1';
  const [isLocked, setIsLocked] = useState(true);
  const [selectedDay, setSelectedDay] = useState<string>("Day 1");
  const [activeMainTab, setActiveMainTab] = useState<MainTab>(() => {
    const tabFromQuery = (searchParams.get('tab') || '').toLowerCase();
    if (tabFromQuery === 'timer' || tabFromQuery === 'tables' || tabFromQuery === 'props') {
      return tabFromQuery;
    }
    if (typeof window !== 'undefined') {
      return resolveMainTabFromHash(window.location.hash);
    }
    return 'timer';
  });
  const teamPreferenceKey = JSON.stringify(["rotation-team", member?.uid, activeCampId]);
  const viewScope = JSON.stringify([teamPreferenceKey, role]);
  const [rotationView, setRotationView] = useState<{ scope: string; view: RotationView } | null>(null);
  const view = rotationView?.scope === viewScope ? rotationView.view : role === "admin" ? "full" : "team";
  const compact = view !== "full";
  const compactTable = activeMainTab === "tables" && compact;
  const tableReadOnly = role !== "admin" || isLocked;
  const [activePropsTab, setActivePropsTab] = useState<PropsTab>('activity');
  const [preview, setPreview] = useState<{ id: string; trigger: HTMLButtonElement } | null>(null);
  /** 正在編輯哪個營隊的營期其他物品。記營隊 id，換營隊就自動離開編輯。 */
  const [editingItemsCampId, setEditingItemsCampId] = useState<string | null>(null);
  const [isWizardOpen, setIsWizardOpen] = useState(false);
  const [selectedTableId, setSelectedTableId] = useState<string | null>(null);

  const handleWizardGenerate = useCallback(async (
    schedule: GeneratedSchedule,
    updatedPlans: Array<{ id: string; location: string; lead: string; assistant: string }>
  ) => {
    const plansById = new Map(plans.map(plan => [plan.id, plan]));
    const table = {
      ...schedule,
      stations: schedule.stations.map(station => {
        const plan = plansById.get(station.id);
        return {
          ...station,
          leadAssignees: stationAssignees(station, "lead", plan, memberNicknames, nicknameIndex),
          assistantAssignees: stationAssignees(station, "assistant", plan, memberNicknames, nicknameIndex),
        };
      }),
    };

    const edits: StationEdit[] = [];
    for (const p of updatedPlans) {
      const original = plansById.get(p.id);
      if (!original) {
        toast({ title: "操作失敗", variant: "destructive" });
        return false;
      }
      const displayed = withPersonnelNames(original, memberNicknames, nicknameIndex);
      const leadMember = stripHtml(p.lead);
      const assistantMember = stripHtml(p.assistant);
      const match = (name: string) => resolveAssigneeWithNickname({ name, uid: null }, memberNicknames, nicknameIndex);
      const lead = splitPersonnel(leadMember).map(match);
      const assistant = splitPersonnel(assistantMember).map(match);
      const updates = {
        ...(p.location !== stripHtml(original.location) ? { location: p.location } : {}),
        ...(leadMember !== displayed.leadMember ? { leadMember: lead.map(entry => entry.name).join("、"), leadAssignees: lead } : {}),
        ...(assistantMember !== displayed.assistantMember
          ? { assistantMember: assistant.map(entry => entry.name).join("、"), assistantAssignees: assistant } : {}),
      };
      if (Object.keys(updates).length) edits.push({ original, updates });
    }
    if (!await onAddTable(table, edits)) return false;

    toast({
      title: "⚡ 智能闖關表已生成",
      description: `已成功生成「${schedule.title}」，主副關主與地點已全域同步至教案庫。`,
    });
    return true;
  }, [onAddTable, toast, plans, memberNicknames, nicknameIndex]);

  // Zoom state for tables and props list
  const [zoom, setZoom] = useState(1);
  const containerRef = useRef<HTMLDivElement>(null);
  const pinchStartDistRef = useRef<number | null>(null);
  const pinchStartZoomRef = useRef<number>(1);

  const handleZoomIn = useCallback(() => {
    setZoom(z => Math.min(z + 0.1, 2));
  }, []);

  const handleZoomOut = useCallback(() => {
    setZoom(z => Math.max(z - 0.1, 0.3));
  }, []);

  const handleFitAll = useCallback(() => {
    setZoom(1);
  }, []);

  const handlePrint = () => window.print();

  const handleExportExcel = useCallback(async () => {
    if (!activeCampId) {
      toast({ title: "無可匯出專案", description: "請先選擇一個營隊專案。", variant: "destructive" });
      return;
    }
    const campName = camps.find((c) => c.id === activeCampId)?.name || "專案";
    try {
      const { exportAdminExcel } = await import("@/lib/export-excel");
      await exportAdminExcel(activeCampId, campName, camps, plans.map(plan => withPersonnelNames(plan, memberNicknames, nicknameIndex)), tables);
      toast({ title: "匯出成功", description: "Excel 檔案已開始下載。" });
    } catch (e) {
      console.error("Export excel failed", e);
      toast({ title: "匯出失敗", description: "無法產生 Excel 檔案。", variant: "destructive" });
    }
  }, [activeCampId, camps, plans, tables, toast, memberNicknames, nicknameIndex]);

  // Pinch-to-zoom gesture handlers
  const handleTouchStart = useCallback((e: React.TouchEvent) => {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchStartDistRef.current = Math.hypot(dx, dy);
      pinchStartZoomRef.current = zoom;
    }
  }, [zoom]);

  const handleTouchMove = useCallback((e: React.TouchEvent) => {
    if (e.touches.length === 2 && pinchStartDistRef.current !== null) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const currentDist = Math.hypot(dx, dy);
      const scale = currentDist / pinchStartDistRef.current;
      const newZoom = Math.min(2, Math.max(0.3, pinchStartZoomRef.current * scale));
      setZoom(newZoom);
    }
  }, []);

  const handleTouchEnd = useCallback(() => {
    pinchStartDistRef.current = null;
  }, []);

  // Ctrl+Wheel zoom
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const handleWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const delta = e.deltaY > 0 ? -0.05 : 0.05;
        setZoom(z => Math.min(2, Math.max(0.3, z + delta)));
      }
    };
    container.addEventListener('wheel', handleWheel, { passive: false });
    return () => container.removeEventListener('wheel', handleWheel);
  }, []);

  // Keep main admin tab synced with URL query/hash and custom event for navbar navigation.
  useEffect(() => {
    const tabFromQuery = (searchParams.get('tab') || '').toLowerCase();
    if (tabFromQuery === 'timer' || tabFromQuery === 'tables' || tabFromQuery === 'props') {
      setActiveMainTab(prev => (prev === tabFromQuery ? prev : tabFromQuery as MainTab));
      return;
    }

    const tabFromHash = resolveMainTabFromHash(window.location.hash);
    setActiveMainTab(prev => (prev === tabFromHash ? prev : tabFromHash));
  }, [searchParams, resolveMainTabFromHash]);

  useEffect(() => {
    const handleTabSync = (e: Event) => {
      const custom = e as CustomEvent<string>;
      if (custom.detail === 'timer' || custom.detail === 'tables' || custom.detail === 'props') {
        setActiveMainTab(custom.detail as MainTab);
      }
    };
    window.addEventListener('admin-tab-change', handleTabSync);
    return () => window.removeEventListener('admin-tab-change', handleTabSync);
  }, []);

  const handleMainTabChange = useCallback((value: string) => {
    if (value !== 'timer' && value !== 'tables' && value !== 'props') return;
    const nextTab = value as MainTab;
    setActiveMainTab(nextTab);

    const params = new URLSearchParams(searchParams.toString());
    params.set('tab', nextTab);
    const nextUrl = `${pathname}?${params.toString()}`;
    window.history.replaceState(null, '', nextUrl);
    window.dispatchEvent(new CustomEvent('admin-tab-change', { detail: nextTab }));
  }, [pathname, searchParams]);

  // Toggle fullscreen mode for props spreadsheet
  const setIsFullscreen = useActionBarStore((s) => s.setIsFullscreen);
  useEffect(() => {
    setIsFullscreen(activeMainTab === 'props');
    return () => setIsFullscreen(false);
  }, [activeMainTab, setIsFullscreen]);

  // Unlock feature removed as everything is open by default

  const filteredTables = useMemo(() => {
    return tables.filter(t => (t.day || "Day 1") === selectedDay);
  }, [tables, selectedDay]);

  const dayOptions = ["Day 1", "Day 2", "Day 3", "Day 4", "Day 5"];

  const normalizeKey = (value?: string | null) => (value || "").trim().toLowerCase();

  const mapCategoryToSlug = (value?: string | null) => {
    const key = normalizeKey(value);
    if (key === 'teaching' || key === '教學' || key === '教學組' || key === 'teachinggroup' || key === 'teaching-group') return 'teaching';
    if (key === 'activity' || key === '活動' || key === '活動組' || key === 'activitygroup' || key === 'activity-group') return 'activity';
    return key;
  };

  const findPlanGroup = useCallback((plan: LessonPlan) => plan.groupId
    ? groups.find(g => g.id === plan.groupId || normalizeKey(g.slug) === normalizeKey(plan.groupId))
    : undefined, [groups]);

  const resolvePlanMainType = useCallback((plan: LessonPlan): 'activity' | 'teaching' => {
    const byGroupIdOrSlug = findPlanGroup(plan);
    const categoryKey = mapCategoryToSlug(plan.category);
    const groupSlugKey = mapCategoryToSlug(byGroupIdOrSlug?.slug);
    const groupNameZhKey = mapCategoryToSlug(byGroupIdOrSlug?.nameZh);
    const groupNameEnKey = mapCategoryToSlug(byGroupIdOrSlug?.nameEn);
    const groupIdKey = mapCategoryToSlug(plan.groupId);

    const teachingHint = [categoryKey, groupSlugKey, groupNameZhKey, groupNameEnKey, groupIdKey]
      .some(v => v.includes('teaching') || v.includes('教學'));

    if (teachingHint) return 'teaching';
    return 'activity';
  }, [findPlanGroup]);

  const { teachingPlans, activityPlans } = useMemo(() => {
    const teaching: LessonPlan[] = [];
    const activity: LessonPlan[] = [];
    for (const p of plans) {
      if (resolvePlanMainType(p) === 'teaching') teaching.push(p);
      else activity.push(p);
    }
    teaching.sort((a, b) => a.order - b.order);
    activity.sort((a, b) => a.order - b.order);
    return { teachingPlans: teaching, activityPlans: activity };
  }, [plans, resolvePlanMainType]);
  const previewPlan = preview && activeMainTab === 'props'
    ? plans.find(plan => plan.id === preview.id)
    : undefined;

  /** 唯讀的教案名稱，按了開預覽。 */
  const renderPlanName = (plan: LessonPlan) => {
    const name = stripHtml(plan.activityName);
    return (
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={name || t('SUBJECT')}
        onClick={event => setPreview({ id: plan.id, trigger: event.currentTarget })}
        className="max-w-full cursor-pointer whitespace-pre-wrap break-words rounded-sm text-left underline-offset-4 hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        {name || '—'}
      </button>
    );
  };

  const { activityGroups, teachingGroups } = useMemo(() => {
    if (activeMainTab !== 'props') {
      return { activityGroups: {} as Record<string, LessonPlan[]>, teachingGroups: {} as Record<string, LessonPlan[]> };
    }
    const groupByCategory = (lessonPlans: LessonPlan[]) =>
      lessonPlans.reduce((acc, plan) => {
        const cat = plan.scheduledName || '未分類 / Uncategorized';
        if (!acc[cat]) { acc[cat] = []; }
        acc[cat].push(plan);
        return acc;
      }, {} as Record<string, LessonPlan[]>);
    return {
      activityGroups: groupByCategory(activityPlans),
      teachingGroups: groupByCategory(teachingPlans),
    };
  }, [activeMainTab, activityPlans, teachingPlans]);

  /**
   * 道具是一份教案裡的一個陣列，每次都整包寫回去。打完名稱馬上勾選時，兩次寫入
   * 之間 `plans` 還沒更新；第二次要接著第一次的結果改，才不會把名稱蓋回舊的。
   */
  const pendingProps = useRef(new Map<string, PropItem[]>());
  useEffect(() => { pendingProps.current.clear(); }, [plans]);
  const editProps = (planId: string, edit: (current: PropItem[]) => PropItem[]) => {
    if (isLocked) return;
    const plan = plans.find(p => p.id === planId);
    if (!plan) return;
    const next = edit(pendingProps.current.get(planId) ?? plan.props ?? []);
    pendingProps.current.set(planId, next);
    onUpdatePlan(planId, { props: next });
  };

  const handleUpdatePropItem = (planId: string, propId: string, updates: Partial<PropItem>) => {
    editProps(planId, (current) => current.map(p => p.id === propId ? { ...p, ...updates } : p));
  };

  const handleAddPropToPlan = (planId: string) => {
    const newProp: PropItem = {
      id: Math.random().toString(36).substr(2, 9),
      name: '新道具',
      quantity: '1',
      unit: '個',
      remarks: '',
      isFromClub: false,
      isToPurchase: false
    };

    editProps(planId, (current) => [...current, newProp]);
  };

  const handleDeletePropFromPlan = (planId: string, propId: string) => {
    editProps(planId, (current) => current.filter(p => p.id !== propId));
  };

  const activeCamp = camps.find(c => c.id === activeCampId);
  const activeTable = filteredTables.find(t => t.id === selectedTableId) ?? filteredTables[0] ?? null;
  const activeTables = activeTable ? [activeTable] : [];
  const initialRoundIndex = activeCamp?.activeRoundIndex ?? 0;
  const campItems = activeCamp?.campItems || [];

  /**
   * 營期物品的所有改動都走這一支，而且一次編輯只寫一次。
   *
   * 舊的寫法是三個各自 read-modify-write 的 handler（`handleUpdateCampItem` /
   * `handleAddCampItem` / `handleDeleteCampItem`）—— `campItems` 是一份文件裡的
   * 一個陣列，所以「同一個 tick 裡對群組的每一筆各呼叫一次」會互相覆蓋，
   * 最後一次贏（GitHub issue #11 ③）。改分類現在吃整個 block，那種寫法
   * 在型別上已經不存在。
   */
  const editCampItems = (edit: CampItemEdit) => {
    if (isLocked || !activeCampId) return;
    onUpdateCampItems(activeCampId, edit);
  };

  const resolveMembers = (plan: LessonPlan) => resolvePersonnel(plan).members || '';

  const renderPurchaseList = (group: "activity" | "teaching", planGroups: Record<string, LessonPlan[]>) => (
    <PropsPurchaseList
      group={group}
      groups={planGroups}
      locked={isLocked}
      resolveMembers={resolveMembers}
      renderPlanName={renderPlanName}
      onUpdatePlan={onUpdatePlan}
      onUpdateProp={handleUpdatePropItem}
      onAddProp={handleAddPropToPlan}
      onDeleteProp={handleDeletePropFromPlan}
    />
  );

  /**
   * 全營期道具是出發前拿來核對的總表：解鎖後只能勾選，版面跟鎖定時一樣。
   * 教案的道具要改就到「活動道具」「教學道具」。營期其他物品只有這裡能改，
   * 所以另外放一顆編輯鈕，按了才出現輸入框、新增和刪除。
   */
  const renderConfirmList = () => {
    const editingItems = !isLocked && editingItemsCampId !== null && editingItemsCampId === activeCampId;
    return (
      <PropsConfirmList
        activityGroups={activityGroups}
        teachingGroups={teachingGroups}
        // 具名群組在前，還沒分類的每一筆自己一塊、一律排在最後（issue #11 ①，規則在 camp-items.ts）
        blocks={campItemBlocks(campItems)}
        locked={isLocked}
        editingItems={editingItems}
        onToggleEditingItems={() => {
          commitActiveField();
          setEditingItemsCampId(editingItems ? null : activeCampId);
        }}
        resolveMembers={resolveMembers}
        renderPlanName={renderPlanName}
        onUpdatePlan={onUpdatePlan}
        onEditItems={editCampItems}
        // id 在這裡產生，camp-items.ts 才能保持是純函式
        onAddItem={() => editCampItems({ kind: 'add', id: Math.random().toString(36).slice(2, 11) })}
      />
    );
  };

  return (
    <div className="flex flex-col bg-[#FAF8F5] dark:bg-[#0B1012] text-foreground relative transition-colors font-sans min-h-screen">
      <main className="flex-1 min-w-0 w-full relative flex flex-col">
        <div className={cn("w-full pt-14 sm:pt-16 pb-8 md:pb-12 transition-all duration-300 flex-1 flex flex-col", activeMainTab === 'props' ? "px-0 pt-14 sm:pt-16 pb-0" : "px-4 sm:px-6 md:px-8 lg:px-10")}>
          <Tabs value={activeMainTab} onValueChange={handleMainTabChange} className={cn("w-full flex flex-col items-stretch flex-1", activeMainTab === 'props' ? "space-y-0" : "space-y-4 sm:space-y-6")}>

            {activeMainTab !== 'tables' && (
            <ActionBar position="top" title={activeMainTab === 'props' ? undefined : "操作列"} tone={activeMainTab === 'props' ? "plain" : "warm"} className="scrollbar-hide">
                <div data-testid="admin-action-bar" className="flex w-full items-center justify-between gap-1.5 sm:gap-3 flex-nowrap min-w-0">
                  
                  {/* Left Cluster: Lock & Contextual Controls */}
                  <div className={cn("flex items-center gap-1.5 sm:gap-2.5", activeMainTab === 'props' ? "min-w-0 flex-1" : "shrink-0")}>
                    {(role === 'admin' || activeMainTab !== 'timer') && (
                    <Button
                      data-testid="admin-lock-toggle"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        if (isLocked) {
                          if (role === 'admin') setIsLocked(false);
                          else toast({ title: "權限不足", description: "僅管理員能解鎖", variant: "destructive" });
                        } else {
                          commitActiveField();
                          setIsLocked(true);
                          setEditingItemsCampId(null);
                        }
                      }}
                      className={cn(
                        "h-8 sm:h-9 px-2 sm:px-3 rounded-md font-mono text-xs gap-1.5 transition-all cursor-pointer",
                        isLocked
                          ? "bg-rose-500/10 text-rose-600 dark:text-rose-400 hover:bg-rose-500/20 border border-rose-500/20"
                          : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/20 border border-emerald-500/20",
                        activeMainTab === 'props' && cn(
                          "size-9 shrink-0 rounded-[10px] bg-transparent px-0 font-headline sm:h-9 sm:w-auto sm:px-3.5 sm:text-[0.8125rem]",
                          isLocked
                            ? "border-stone-300 text-stone-700 hover:bg-stone-200/60 dark:border-white/15 dark:text-stone-300 dark:hover:bg-white/10"
                            : "border-orange-600 text-orange-800 hover:bg-orange-500/10 dark:border-orange-400 dark:text-orange-400"
                        )
                      )}
                      title={isLocked ? "點擊解鎖編輯" : "點擊鎖定"}
                    >
                      {activeMainTab !== 'props' && <span className={cn("w-1.5 h-1.5 rounded-full shrink-0", isLocked ? "bg-rose-500" : "bg-emerald-500 animate-pulse")} />}
                      {isLocked ? <Lock className="h-3.5 w-3.5 shrink-0" /> : <Unlock className="h-3.5 w-3.5 shrink-0" />}
                      <span className="hidden sm:inline font-medium">{isLocked ? "已鎖定" : "可編輯"}</span>
                    </Button>
                    )}

                    {activeMainTab === 'props' && (
                      <PropsTabs
                        value={activePropsTab}
                        onChange={(tab) => {
                          commitActiveField();
                          setActivePropsTab(tab);
                          setEditingItemsCampId(null);
                        }}
                      />
                    )}
                  </div>

                  {/* Right Cluster: Tools & Export */}
                  <div className="flex items-center gap-1 sm:gap-2 shrink-0 ml-auto">
                    {/* Export Dropdown —— 匯出的內容是輪替表與道具（handleExportExcel），
                        計時頁沒有可匯出的東西 */}
                    {activeMainTab !== 'timer' && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          size="sm"
                          className={cn(
                            "h-8 px-2.5 sm:px-3.5 rounded-md font-mono text-xs tracking-wider uppercase bg-stone-200/80 dark:bg-white/15 hover:bg-stone-300 dark:hover:bg-white/20 gap-1.5 text-foreground cursor-pointer",
                            activeMainTab === 'props' && "h-9 rounded-[10px] bg-transparent font-headline tracking-normal hover:bg-stone-200/60 dark:bg-transparent dark:hover:bg-white/10 sm:border sm:border-stone-300 sm:text-[0.8125rem] dark:sm:border-white/15"
                          )}
                          aria-label="匯出"
                          title="匯出"
                          data-testid="admin-export-trigger"
                        >
                          <FileDown className="h-3.5 w-3.5" />
                          <span className="hidden sm:inline">匯出</span>
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" sideOffset={6} className="w-44 bg-white dark:bg-[#14191C] border border-stone-200/80 dark:border-white/10 shadow-2xl rounded-lg p-1.5 font-sans">
                        <DropdownMenuItem onSelect={handleExportExcel} className="cursor-pointer font-medium text-xs py-2 px-3 rounded-md hover:bg-stone-100 dark:hover:bg-white/5 transition-colors">
                          匯出 Excel (.xlsx)
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={handlePrint} className="cursor-pointer font-medium text-xs py-2 px-3 rounded-md hover:bg-stone-100 dark:hover:bg-white/5 transition-colors">
                          列印 / Print
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                    )}
                  </div>

                </div>
            </ActionBar>
            )}

            <div className="w-full flex-1 relative">
              <TabsContent value="timer" className="m-0 h-full w-full route-enter">
                <AdminTimer
                  isLocked={tableReadOnly}
                  autoEnterSaverMode={shouldAutoEnterSaver}
                  tables={tables}
                  plans={plans}
                  selectedDay={selectedDay}
                  camps={camps}
                  activeCampId={activeCampId}
                  onUpdateCamp={onUpdateCamp}
                />
              </TabsContent>

              <TabsContent value="tables" className="m-0 data-[state=active]:flex flex-col space-y-3.5 pb-28 route-enter">
                {/* Site-Native v4 Single-Row Page Header */}
                <div data-testid="admin-action-bar" className="mx-auto w-full max-w-[960px] pt-2 sm:pt-3">
                  {/* Desktop */}
                  <div className="hidden md:flex items-center justify-between gap-4">
                    <div className="flex items-center gap-2.5 min-w-[200px]">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button
                            type="button"
                            aria-label="闖關日期"
                            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md bg-stone-900/[0.05] dark:bg-white/[0.06] px-2.5 font-mono text-xs font-medium text-foreground hover:bg-stone-900/[0.08] dark:hover:bg-white/10 transition-colors cursor-pointer"
                          >
                            <Calendar className="size-3.5 text-orange-500" aria-hidden="true" />
                            <span>{selectedDay}</span>
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="start" sideOffset={6} className="w-48 rounded-lg border-none bg-white dark:bg-[#14191C] shadow-2xl p-1.5">
                          <div className="px-2.5 py-1 text-[11px] font-mono tracking-widest uppercase text-muted-foreground flex items-center gap-1.5 mb-0.5">
                            <span className="inline-block size-1.5 rotate-45 bg-orange-500" aria-hidden="true" />
                            <span>切換日期 DAY</span>
                          </div>
                          {dayOptions.map(d => {
                            const count = tables.filter(t => (t.day || "Day 1") === d).length;
                            const active = selectedDay === d;
                            return (
                              <DropdownMenuItem
                                key={d}
                                onSelect={() => {
                                  setSelectedDay(d);
                                  setSelectedTableId(null);
                                }}
                                className={cn(
                                  "flex items-center justify-between rounded-md px-2.5 py-2 text-xs cursor-pointer font-mono",
                                  active && "bg-orange-500 text-white focus:bg-orange-500 focus:text-white",
                                )}
                              >
                                <span>{d}</span>
                                <span className={cn("text-[11px]", active ? "text-white/85" : "text-muted-foreground")}>
                                  {count > 0 ? `${count} 張` : "尚無"}
                                </span>
                              </DropdownMenuItem>
                            );
                          })}
                        </DropdownMenuContent>
                      </DropdownMenu>
                      <span data-testid="rotation-active-title" className="truncate text-sm text-muted-foreground">
                        {activeTable?.title || "尚未排程"}
                      </span>
                    </div>

                    {/* Signature Underline Tabs */}
                    <div role="group" aria-label="闖關表視圖" className="inline-flex items-center gap-6 shrink-0">
                      {rotationViews.map(option => {
                        const active = view === option.id;
                        return (
                          <button
                            key={option.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() => setRotationView({ scope: viewScope, view: option.id })}
                            className={cn(
                              "relative py-1.5 text-sm whitespace-nowrap transition-colors cursor-pointer",
                              active ? "font-bold text-foreground" : "font-medium text-muted-foreground hover:text-foreground",
                            )}
                          >
                            <span>{option.label}</span>
                            {active && (
                              <span
                                aria-hidden="true"
                                className="absolute bottom-0 inset-x-0 h-[3px] rounded-sm bg-orange-500 shadow-[0_1px_6px_rgba(249,115,22,0.45)]"
                              />
                            )}
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex items-center justify-end gap-1.5 min-w-[200px]">
                      {(!compactTable || role === 'admin') && (
                        <Button
                          data-testid="admin-lock-toggle"
                          variant="ghost"
                          size="sm"
                          onClick={() => {
                            if (isLocked) {
                              if (role === 'admin') setIsLocked(false);
                              else toast({ title: "權限不足", description: "僅管理員能解鎖", variant: "destructive" });
                            } else {
                              setIsLocked(true);
                            }
                          }}
                          className={cn(
                            "h-8 px-2.5 rounded-md font-mono text-xs gap-1.5 transition-all cursor-pointer",
                            isLocked
                              ? "bg-rose-500/10 text-rose-600 dark:text-rose-400 hover:bg-rose-500/20"
                              : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/20",
                          )}
                          title={isLocked ? "點擊解鎖編輯" : "點擊鎖定"}
                        >
                          <span className={cn("size-1.5 rounded-full shrink-0", isLocked ? "bg-rose-500" : "bg-emerald-500 animate-pulse")} />
                          {isLocked ? <Lock className="size-3.5 shrink-0" /> : <Unlock className="size-3.5 shrink-0" />}
                          <span>{isLocked ? "已鎖定" : "可編輯"}</span>
                        </Button>
                      )}

                      {role === 'admin' && !tableReadOnly && (
                        <Button
                          data-testid="rotation-open-wizard"
                          onClick={() => setIsWizardOpen(true)}
                          size="sm"
                          className="h-8 rounded-md px-3 font-mono text-xs uppercase tracking-wider gap-1 bg-gradient-to-r from-orange-500 to-orange-600 hover:from-orange-600 hover:to-orange-700 text-white shadow-[0_4px_14px_rgba(249,115,22,0.28)] cursor-pointer"
                        >
                          <Zap className="size-3.5 fill-white shrink-0" />
                          <span>智能排關</span>
                        </Button>
                      )}

                      {(!compactTable || role === 'admin') && (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="size-8 rounded-md bg-stone-900/[0.05] dark:bg-white/[0.06] hover:bg-stone-900/10 dark:hover:bg-white/10 text-foreground cursor-pointer"
                              title="更多與匯出"
                              aria-label="更多與匯出"
                              data-testid="admin-export-trigger"
                            >
                              <MoreHorizontal className="size-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" sideOffset={6} className="w-48 rounded-lg border-none bg-white dark:bg-[#14191C] shadow-2xl p-1.5">
                            <div className="px-2.5 py-1 text-[11px] font-mono tracking-widest uppercase text-muted-foreground flex items-center gap-1.5 mb-0.5">
                              <span className="inline-block size-1.5 rotate-45 bg-orange-500" aria-hidden="true" />
                              <span>表格操作 ACTIONS</span>
                            </div>
                            {role === 'admin' && !tableReadOnly && (
                              <>
                                <DropdownMenuItem onSelect={() => onAddTable(selectedDay)} className="cursor-pointer gap-2 rounded-md px-2.5 py-2 text-xs">
                                  <Plus className="size-3.5" /> 新增空白表
                                </DropdownMenuItem>
                                <DropdownMenuItem data-testid="rotation-undo" onSelect={onUndoTable} disabled={!canUndoTable} className="cursor-pointer gap-2 rounded-md px-2.5 py-2 text-xs">
                                  <Undo2 className="size-3.5" /> 復原 (Undo)
                                </DropdownMenuItem>
                                <DropdownMenuItem data-testid="rotation-redo" onSelect={onRedoTable} disabled={!canRedoTable} className="cursor-pointer gap-2 rounded-md px-2.5 py-2 text-xs">
                                  <Redo2 className="size-3.5" /> 重做 (Redo)
                                </DropdownMenuItem>
                                <div className="my-1 mx-2 h-px bg-stone-200/70 dark:bg-white/10" />
                              </>
                            )}
                            <DropdownMenuItem onSelect={handleExportExcel} className="cursor-pointer gap-2 rounded-md px-2.5 py-2 text-xs">
                              <FileDown className="size-3.5" /> 匯出 Excel (.xlsx)
                            </DropdownMenuItem>
                            <DropdownMenuItem onSelect={handlePrint} className="cursor-pointer gap-2 rounded-md px-2.5 py-2 text-xs">
                              <TableIcon className="size-3.5" /> 列印 / Print
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}
                    </div>
                  </div>

                  {/* Mobile */}
                  <div className="md:hidden space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button
                              type="button"
                              aria-label="闖關日期"
                              className="inline-flex h-8 shrink-0 items-center gap-1 rounded-md bg-stone-900/[0.05] dark:bg-white/[0.06] px-2.5 font-mono text-xs font-medium text-foreground cursor-pointer"
                            >
                              <Calendar className="size-3.5 text-orange-500" aria-hidden="true" />
                              <span>{selectedDay}</span>
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="start" sideOffset={6} className="w-44 rounded-lg border-none bg-white dark:bg-[#14191C] shadow-2xl p-1.5">
                            <div className="px-2.5 py-1 text-[11px] font-mono tracking-widest uppercase text-muted-foreground flex items-center gap-1.5 mb-0.5">
                              <span className="inline-block size-1.5 rotate-45 bg-orange-500" aria-hidden="true" />
                              <span>切換日期</span>
                            </div>
                            {dayOptions.map(d => {
                              const count = tables.filter(t => (t.day || "Day 1") === d).length;
                              const active = selectedDay === d;
                              return (
                                <DropdownMenuItem
                                  key={d}
                                  onSelect={() => {
                                    setSelectedDay(d);
                                    setSelectedTableId(null);
                                  }}
                                  className={cn(
                                    "flex items-center justify-between rounded-md px-2.5 py-2 text-xs cursor-pointer font-mono",
                                    active && "bg-orange-500 text-white focus:bg-orange-500 focus:text-white",
                                  )}
                                >
                                  <span>{d}</span>
                                  <span className={cn("text-[11px]", active ? "text-white/85" : "text-muted-foreground")}>
                                    {count > 0 ? `${count} 張` : "尚無"}
                                  </span>
                                </DropdownMenuItem>
                              );
                            })}
                          </DropdownMenuContent>
                        </DropdownMenu>
                        <span className="truncate text-xs text-muted-foreground">
                          {activeTable?.title || "尚未排程"}
                        </span>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {(!compactTable || role === 'admin') && (
                          <Button
                            data-testid="admin-lock-toggle-mobile"
                            variant="ghost"
                            size="icon"
                            onClick={() => {
                              if (isLocked) {
                                if (role === 'admin') setIsLocked(false);
                                else toast({ title: "權限不足", description: "僅管理員能解鎖", variant: "destructive" });
                              } else {
                                setIsLocked(true);
                              }
                            }}
                            className={cn(
                              "size-8 rounded-md cursor-pointer",
                              isLocked
                                ? "bg-rose-500/10 text-rose-600 dark:text-rose-400"
                                : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
                            )}
                            aria-label={isLocked ? "點擊解鎖編輯" : "點擊鎖定"}
                          >
                            {isLocked ? <Lock className="size-3.5" /> : <Unlock className="size-3.5" />}
                          </Button>
                        )}
                        {role === 'admin' && !tableReadOnly && (
                          <Button
                            onClick={() => setIsWizardOpen(true)}
                            size="sm"
                            className="h-8 rounded-md px-2.5 font-mono text-xs gap-1 bg-gradient-to-r from-orange-500 to-orange-600 text-white shadow-[0_4px_14px_rgba(249,115,22,0.28)] cursor-pointer"
                          >
                            <Zap className="size-3.5 fill-white" />
                            <span>排關</span>
                          </Button>
                        )}
                        {(!compactTable || role === 'admin') && (
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="size-8 rounded-md bg-stone-900/[0.05] dark:bg-white/[0.06] text-foreground cursor-pointer"
                                aria-label="更多與匯出"
                              >
                                <MoreHorizontal className="size-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" sideOffset={6} className="w-44 rounded-lg border-none bg-white dark:bg-[#14191C] shadow-2xl p-1.5">
                              {role === 'admin' && !tableReadOnly && (
                                <>
                                  <DropdownMenuItem onSelect={() => onAddTable(selectedDay)} className="cursor-pointer gap-2 rounded-md px-2.5 py-2 text-xs">
                                    <Plus className="size-3.5" /> 新增空白表
                                  </DropdownMenuItem>
                                  <DropdownMenuItem onSelect={onUndoTable} disabled={!canUndoTable} className="cursor-pointer gap-2 rounded-md px-2.5 py-2 text-xs">
                                    <Undo2 className="size-3.5" /> 復原 (Undo)
                                  </DropdownMenuItem>
                                  <DropdownMenuItem onSelect={onRedoTable} disabled={!canRedoTable} className="cursor-pointer gap-2 rounded-md px-2.5 py-2 text-xs">
                                    <Redo2 className="size-3.5" /> 重做 (Redo)
                                  </DropdownMenuItem>
                                  <div className="my-1 mx-2 h-px bg-stone-200/70 dark:bg-white/10" />
                                </>
                              )}
                              <DropdownMenuItem onSelect={handleExportExcel} className="cursor-pointer gap-2 rounded-md px-2.5 py-2 text-xs">
                                <FileDown className="size-3.5" /> 匯出 Excel (.xlsx)
                              </DropdownMenuItem>
                              <DropdownMenuItem onSelect={handlePrint} className="cursor-pointer gap-2 rounded-md px-2.5 py-2 text-xs">
                                <TableIcon className="size-3.5" /> 列印 / Print
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        )}
                      </div>
                    </div>

                    <div role="group" aria-label="闖關表視圖" className="grid grid-cols-3 border-b border-stone-200/70 dark:border-white/10">
                      {rotationViews.map(option => {
                        const active = view === option.id;
                        return (
                          <button
                            key={option.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() => setRotationView({ scope: viewScope, view: option.id })}
                            className={cn(
                              "relative py-2 text-center text-sm whitespace-nowrap transition-colors cursor-pointer",
                              active ? "font-bold text-foreground" : "font-medium text-muted-foreground",
                            )}
                          >
                            <span>{option.label}</span>
                            {active && (
                              <span
                                aria-hidden="true"
                                className="absolute bottom-0 inset-x-5 h-[3px] rounded-sm bg-orange-500 shadow-[0_1px_6px_rgba(249,115,22,0.45)]"
                              />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Multi-Table Switcher Strip (only shown when day has > 1 table) */}
                {filteredTables.length > 1 && (
                  <div className="mx-auto flex w-full max-w-[960px] items-center gap-1.5 overflow-x-auto no-scrollbar px-0.5">
                    {filteredTables.map(item => {
                      const active = activeTable?.id === item.id;
                      return (
                        <button
                          key={item.id}
                          data-testid={`rotation-tab-${item.id}`}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setSelectedTableId(item.id)}
                          className={cn(
                            "h-7 shrink-0 rounded-md px-3 text-xs font-medium transition-colors cursor-pointer",
                            active
                              ? "bg-stone-900 text-[#FAF8F5] dark:bg-[#F8FAFC] dark:text-[#0B1012]"
                              : "bg-stone-900/[0.05] dark:bg-white/[0.06] text-muted-foreground hover:text-foreground",
                          )}
                        >
                          {item.title || "闖關表"}
                        </button>
                      );
                    })}
                  </div>
                )}

                {view === "station" ? (
                  <StationRotationView
                    key={teamPreferenceKey}
                    tables={activeTables}
                    plans={plans}
                    initialRoundIndex={initialRoundIndex}
                  />
                ) : view === "team" ? (
                  <TeamRotationView
                    key={teamPreferenceKey}
                    tables={activeTables}
                    storageKey={teamPreferenceKey}
                    initialRoundIndex={initialRoundIndex}
                  />
                ) : activeTable ? (
                  <AdminRotationTable
                    key={activeTable.id}
                    table={activeTable}
                    isReadOnly={tableReadOnly}
                    initialRoundIndex={initialRoundIndex}
                    onUpdate={(updates) => onUpdateTable(activeTable.id, updates)}
                    onDelete={() => onDeleteTable(activeTable.id)}
                  />
                ) : (
                  <div className="mx-auto w-full max-w-md rounded-xl border-none bg-white dark:bg-[#14191C] shadow-sm px-6 py-14 text-center space-y-4">
                    <div className="inline-flex items-center gap-1.5 font-mono text-[11px] tracking-widest uppercase text-muted-foreground">
                      <span className="inline-block size-1.5 rotate-45 bg-orange-500" aria-hidden="true" />
                      <span>NO SCHEDULE</span>
                    </div>
                    <h2 className="text-lg font-medium text-foreground">{selectedDay} 尚未建立闖關表</h2>
                    <p className="text-xs text-muted-foreground">
                      {!tableReadOnly
                        ? "使用智能排關一鍵產生無衝突賽程，或建立空白表手動調整。"
                        : "目前尚無輪替表資料。"}
                    </p>
                    {!tableReadOnly && (
                      <div className="flex items-center justify-center gap-2 pt-1">
                        <Button
                          onClick={() => setIsWizardOpen(true)}
                          size="sm"
                          className="h-9 rounded-md px-4 font-mono text-xs gap-1.5 bg-gradient-to-r from-orange-500 to-orange-600 text-white shadow-[0_4px_14px_rgba(249,115,22,0.28)] cursor-pointer"
                        >
                          <Zap className="size-3.5 fill-white" />
                          <span>智能排關</span>
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => onAddTable(selectedDay)}
                          className="h-9 rounded-md px-4 font-mono text-xs cursor-pointer"
                        >
                          <Plus className="size-3.5" />
                          <span>空白表</span>
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </TabsContent>

              <TabsContent value="props" className="m-0 data-[state=active]:flex flex-col flex-1 min-h-0 pb-[calc(5.5rem+env(safe-area-inset-bottom))] route-enter">
                <div
                  className="w-full flex-1 flex flex-col"
                  style={{ touchAction: 'pan-x pan-y' }}
                  onTouchStart={handleTouchStart}
                  onTouchMove={handleTouchMove}
                  onTouchEnd={handleTouchEnd}
                >
                  <div
                    className="w-full flex-1 flex flex-col origin-top-left"
                    style={{ zoom }}
                  >
                    <div className="flex-1 flex flex-col">
                      {activePropsTab === 'activity' && renderPurchaseList("activity", activityGroups)}
                      {activePropsTab === 'teaching' && renderPurchaseList("teaching", teachingGroups)}
                      {activePropsTab === 'all-props' && renderConfirmList()}
                    </div>
                  </div>
                </div>
              </TabsContent>
            </div>
          </Tabs>
        </div>
      </main>

      {previewPlan && preview && (
        <PlanPreviewDialog
          key={previewPlan.id}
          plan={previewPlan}
          group={findPlanGroup(previewPlan) ?? groups.find(group => group.slug === resolvePlanMainType(previewPlan))}
          trigger={preview.trigger}
          onClose={() => setPreview(null)}
        />
      )}

      {/* Smart Rotation Wizard Modal */}
      {isWizardOpen && (
        <SmartRotationWizardModal
          isOpen={isWizardOpen}
          onClose={() => setIsWizardOpen(false)}
          plans={plans}
          defaultDay={selectedDay}
          onGenerate={handleWizardGenerate}
        />
      )}
    </div>
  );
}
