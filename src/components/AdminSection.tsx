"use client"

import { useState, useMemo, useEffect, useRef, useCallback } from "react";
import { RotationTableData, LessonPlan, PropItem, Camp, Group } from "@/types/plan";
import { campItemBlocks, UNASSIGNED_USAGE_LABEL, type CampItemEdit } from "@/lib/camp-items";
import type { CampUpdate } from "@/lib/plans-context";
import { AdminTimer } from "@/components/AdminTimer";
import { StationRotationView } from "@/components/StationRotationView";
import { stationAssignees } from "@/lib/rotation-personnel";
import { TeamRotationView } from "@/components/TeamRotationView";
import { AdminRotationTable } from "@/components/AdminRotationTable";
import { Button } from "@/components/ui/button";
import { Clock, Table as TableIcon, Plus, Lock, Unlock, Undo2, Redo2, Package2, ZoomIn, ZoomOut, Maximize, MoreHorizontal, FileDown, Zap, Calendar, Pencil, Trash2, Users, Flag } from "lucide-react";
import { SmartRotationWizardModal } from "@/components/SmartRotationWizardModal";
import { GeneratedSchedule } from "@/lib/rotation-scheduler";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AdminDialog } from "@/components/AdminDialog";
import { PlanPreviewDialog } from "@/components/PlanPreviewDialog";
import { Checkbox } from "@/components/ui/checkbox";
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
import { exportAdminExcel } from "@/lib/export-excel";

const rotationViews = [
  { id: "team", label: "小隊行程" },
  { id: "station", label: "關主視圖" },
  { id: "full", label: "完整總表" },
] as const;
type RotationView = (typeof rotationViews)[number]["id"];

interface AdminSectionProps {
  tables: RotationTableData[];
  onAddTable: (dayOrData?: string | Partial<RotationTableData>) => void;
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

/** 手機解鎖後，操作欄固定在右側，橫向捲動時新增與刪除都還在畫面上。
 *  用陰影畫左框線：border-collapse 的框線不會跟著 sticky 的格子移動。 */
const MOBILE_ACTION_COL = "max-md:sticky max-md:right-0 max-md:w-12 max-md:min-w-12 max-md:px-1 max-md:bg-[#FAF8F5] dark:max-md:bg-[#12171A] max-md:shadow-[-1px_0_0_rgba(120,113,108,0.3)]";
const MOBILE_ACTION_CELL = `${MOBILE_ACTION_COL} max-md:z-[5]`;
/** 手機只留圖示，文字給螢幕報讀器。 */
const MOBILE_ICON_BUTTON = "max-md:size-9 max-md:p-0";

// Debounced Prop Input Component (hoisted to module scope to prevent remounting on parent re-renders)
const PropInput = ({
  value,
  onChange,
  disabled,
  placeholder,
  className,
  testId,
  onEditingEnd,
}: {
  value: string;
  onChange: (val: string) => void;
  disabled: boolean;
  placeholder?: string;
  className?: string;
  /** 掛在實際承載值的那個元素上 —— 解鎖時是 textarea（值在 .value），
   *  鎖定時是 div（值在文字內容）。兩種狀態同一個 testid。 */
  testId?: string;
  onEditingEnd?: () => void;
}) => {
  const [localValue, setLocalValue] = useState(value);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    setLocalValue(value);
  }, [value]);

  const resize = useCallback(() => {
    const el = textareaRef.current;
    if (el) {
      el.style.height = "auto";
      el.style.height = `${el.scrollHeight}px`;
    }
  }, []);

  useEffect(() => {
    if (!disabled) {
      resize();
    }
  }, [localValue, disabled, resize]);

  if (disabled) {
    return (
      <div data-testid={testId} className={cn("min-h-8 md:min-h-10 px-2 py-2 text-xs sm:text-sm text-slate-800 dark:text-slate-200 bg-transparent text-center font-fira-sans font-medium leading-normal flex items-center justify-center w-full", className)}>
        <span className="w-full break-all whitespace-pre-wrap block text-center">
          {value || ""}
        </span>
      </div>
    );
  }

  return (
    <textarea
      ref={textareaRef}
      data-testid={testId}
      value={localValue}
      placeholder={placeholder}
      autoFocus={Boolean(onEditingEnd)}
      aria-label={onEditingEnd ? placeholder : undefined}
      onChange={(e) => setLocalValue(e.target.value)}
      onBlur={() => {
        if (localValue !== value) {
          onChange(localValue);
        }
        onEditingEnd?.();
      }}
      onInput={resize}
      rows={1}
      className={cn(
        "w-full min-h-8 md:min-h-10 resize-none bg-transparent px-2 py-2 text-center text-xs sm:text-sm text-slate-800 dark:text-slate-200 placeholder:text-stone-400 dark:placeholder:text-stone-600 font-fira-sans font-medium rounded-none focus:outline-none focus:bg-blue-50/60 dark:focus:bg-blue-500/5 transition-all overflow-y-hidden leading-normal border-none whitespace-pre-wrap break-all",
        className
      )}
    />
  );
};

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
  const [activeMainTab, setActiveMainTab] = useState<MainTab>('timer');
  const teamPreferenceKey = JSON.stringify(["rotation-team", member?.uid, activeCampId]);
  const viewScope = JSON.stringify([teamPreferenceKey, role]);
  const [rotationView, setRotationView] = useState<{ scope: string; view: RotationView } | null>(null);
  const view = rotationView?.scope === viewScope ? rotationView.view : role === "admin" ? "full" : "team";
  const compact = view !== "full";
  const compactTable = activeMainTab === "tables" && compact;
  const tableReadOnly = role !== "admin" || isLocked;
  const [activePropsTab, setActivePropsTab] = useState<'activity' | 'teaching' | 'all-props'>('activity');
  const [preview, setPreview] = useState<{ id: string; trigger: HTMLButtonElement } | null>(null);
  const [renamingPlanId, setRenamingPlanId] = useState<string | null>(null);
  const [isWizardOpen, setIsWizardOpen] = useState(false);

  const handleWizardGenerate = useCallback(async (
    schedule: GeneratedSchedule,
    updatedPlans: Array<{ id: string; location: string; lead: string; assistant: string }>
  ) => {
    const plansById = new Map(plans.map(plan => [plan.id, plan]));
    onAddTable({
      ...schedule,
      stations: schedule.stations.map(station => {
        const plan = plansById.get(station.id);
        return {
          ...station,
          leadAssignees: stationAssignees(station, "lead", plan, memberNicknames, nicknameIndex),
          assistantAssignees: stationAssignees(station, "assistant", plan, memberNicknames, nicknameIndex),
        };
      }),
    });

    updatedPlans.forEach((p) => {
      const original = plans.find(plan => plan.id === p.id);
      if (!original) return;
      const displayed = withPersonnelNames(original, memberNicknames, nicknameIndex);
      const leadMember = stripHtml(p.lead);
      const assistantMember = stripHtml(p.assistant);
      const match = (name: string) => resolveAssigneeWithNickname({ name, uid: null }, memberNicknames, nicknameIndex);
      const lead = splitPersonnel(leadMember).map(match);
      const assistant = splitPersonnel(assistantMember).map(match);
      onUpdatePlan(p.id, {
        ...(p.location !== stripHtml(original.location) ? { location: p.location } : {}),
        ...(leadMember !== displayed.leadMember ? { leadMember: lead.map(entry => entry.name).join("、"), leadAssignees: lead } : {}),
        ...(assistantMember !== displayed.assistantMember
          ? { assistantMember: assistant.map(entry => entry.name).join("、"), assistantAssignees: assistant } : {}),
      });
    });

    toast({
      title: "⚡ 智能闖關表已生成",
      description: `已成功生成「${schedule.title}」，主副關主與地點已全域同步至教案庫。`,
    });
  }, [onAddTable, onUpdatePlan, toast, plans, memberNicknames, nicknameIndex]);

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

  const handleExportExcel = useCallback(() => {
    if (!activeCampId) {
      toast({ title: "無可匯出專案", description: "請先選擇一個營隊專案。", variant: "destructive" });
      return;
    }
    const campName = camps.find((c) => c.id === activeCampId)?.name || "專案";
    try {
      exportAdminExcel(activeCampId, campName, camps, plans.map(plan => withPersonnelNames(plan, memberNicknames, nicknameIndex)), tables);
      toast({ title: "匯出成功", description: "Excel 檔案已開始下載。" });
    } catch (e) {
      console.error("Export excel failed", e);
      toast({ title: "匯出失敗", description: "無法產生 Excel 檔案。", variant: "destructive" });
    }
  }, [activeCampId, camps, plans, tables, toast]);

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
      if (tabFromQuery !== activeMainTab) setActiveMainTab(tabFromQuery as MainTab);
      return;
    }

    const tabFromHash = resolveMainTabFromHash(window.location.hash);
    if (tabFromHash !== activeMainTab) setActiveMainTab(tabFromHash);
  }, [searchParams, resolveMainTabFromHash, activeMainTab]);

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

  const findPlanGroup = (plan: LessonPlan) => plan.groupId
    ? groups.find(g => g.id === plan.groupId || normalizeKey(g.slug) === normalizeKey(plan.groupId))
    : undefined;

  const resolvePlanMainType = (plan: LessonPlan): 'activity' | 'teaching' => {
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
  };

  const teachingPlans = plans.filter(p => resolvePlanMainType(p) === 'teaching').sort((a, b) => a.order - b.order);
  const activityPlans = plans.filter(p => resolvePlanMainType(p) === 'activity').sort((a, b) => a.order - b.order);
  const previewPlan = preview && activeMainTab === 'props'
    ? plans.find(plan => plan.id === preview.id)
    : undefined;

  const renderPlanName = (plan: LessonPlan) => {
    const name = stripHtml(plan.activityName);
    if (!isLocked && renamingPlanId === plan.id) {
      return (
        <PropInput
          value={name}
          placeholder={t('SUBJECT')}
          onChange={(activityName) => onUpdatePlan(plan.id, { activityName })}
          onEditingEnd={() => setRenamingPlanId(null)}
          disabled={false}
          className="font-normal"
        />
      );
    }

    return (
      <button
        type="button"
        aria-haspopup="dialog"
        aria-label={name || t('SUBJECT')}
        onClick={event => setPreview({ id: plan.id, trigger: event.currentTarget })}
        className={cn(
          "max-w-full cursor-pointer whitespace-pre-wrap break-words rounded-sm underline-offset-4 hover:text-primary hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
          !isLocked && "px-2 py-2",
        )}
      >
        {name || '—'}
      </button>
    );
  };

  const renderRenamePlan = (plan: LessonPlan) => (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      onClick={() => setRenamingPlanId(plan.id)}
      className="size-7 max-md:size-9 shrink-0 rounded-md text-fg-muted"
      aria-label={t('EDIT_NAME')}
      title={t('EDIT_NAME')}
    >
      <Pencil aria-hidden className="size-3.5" />
    </Button>
  );

  const groupByCategory = (lessonPlans: LessonPlan[]) => {
    return lessonPlans.reduce((acc, plan) => {
      const cat = plan.scheduledName || '未分類 / Uncategorized';
      if (!acc[cat]) { acc[cat] = []; }
      acc[cat].push(plan);
      return acc;
    }, {} as Record<string, LessonPlan[]>);
  };

  const activityGroups = groupByCategory(activityPlans);
  const teachingGroups = groupByCategory(teachingPlans);

  // Create flattened prop list for Activity and Teaching tables
  type PropTableRow = { plan: LessonPlan; prop: PropItem | null };

  const toPropRows = (targetPlans: LessonPlan[]): PropTableRow[] =>
    targetPlans.flatMap((plan): PropTableRow[] => {
      const props = plan.props || [];
      if (props.length === 0) {
        return [{ plan, prop: null }];
      }
      return props.map((prop) => ({ plan, prop }));
    });

  const activityPropsFlattened = toPropRows(activityPlans);
  const teachingPropsFlattened = toPropRows(teachingPlans);

  const handleUpdatePropItem = (planId: string, propId: string | null, updates: Partial<PropItem>) => {
    if (isLocked) return;
    const plan = plans.find(p => p.id === planId);
    if (!plan) return;

    const currentProps = plan.props || [];
    if (!propId) {
      const newProp: PropItem = {
        id: Math.random().toString(36).substr(2, 9),
        name: '',
        quantity: '1',
        unit: '個',
        remarks: '',
        isFromClub: false,
        isToPurchase: false,
        ...updates
      };
      onUpdatePlan(planId, { props: [...currentProps, newProp] });
      return;
    }

    const updatedProps = currentProps.map(p =>
      p.id === propId ? { ...p, ...updates } : p
    );

    onUpdatePlan(planId, { props: updatedProps });
  };

  const handleAddPropToPlan = (planId: string) => {
    if (isLocked) return;
    const plan = plans.find(p => p.id === planId);
    if (!plan) return;

    const newProp: PropItem = {
      id: Math.random().toString(36).substr(2, 9),
      name: '新道具',
      quantity: '1',
      unit: '個',
      remarks: '',
      isFromClub: false,
      isToPurchase: false
    };

    onUpdatePlan(planId, { props: [...(plan.props || []), newProp] });
  };

  const handleDeletePropFromPlan = (planId: string, propId: string) => {
    if (isLocked) return;
    const plan = plans.find(p => p.id === planId);
    if (!plan) return;

    onUpdatePlan(planId, {
      props: (plan.props || []).filter(p => p.id !== propId)
    });
  };

  const activeCamp = camps.find(c => c.id === activeCampId);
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

  const renderPropTable = (title: string, propItems: PropTableRow[], targetPlans: LessonPlan[]) => {
    // Group props by schedule category
    const propGroups = propItems.reduce((acc, item) => {
      const cat = item.plan.scheduledName || '未分類 / Uncategorized';
      if (!acc[cat]) { acc[cat] = []; }
      acc[cat].push(item);
      return acc;
    }, {} as Record<string, PropTableRow[]>);

    const colCount = isLocked ? 9 : 10;

    return (
      <div className="w-full bg-white/80 dark:bg-white/[0.02] backdrop-blur-md border border-stone-200/80 dark:border-white/10 rounded-xl overflow-hidden flex-1 flex flex-col shadow-xs my-2">
        <div className={cn("w-full overflow-auto flex-1 min-h-0 sm:pr-0", isLocked && "pr-12")}>
          <table className={cn("w-full md:min-w-[1000px] text-sm text-left border-collapse", isLocked ? "min-w-[760px]" : "min-w-[900px]")}>
            <thead className="text-fg-muted text-[11px] font-mono uppercase tracking-[0.2em] sticky top-0 bg-[#FAF8F5]/90 dark:bg-[#12171A]/90 backdrop-blur-xl z-10 border-b border-stone-200/80 dark:border-white/10 text-center">
              <tr>
                <th className="w-[12%] px-4 py-3 border-r border-stone-200/80 dark:border-white/10">{t('CATEGORY')}</th>
                <th className="w-[14%] px-4 py-3 border-r border-stone-200/80 dark:border-white/10">{t('SUBJECT')}</th>
                <th className="w-[12%] px-4 py-3 border-r border-stone-200/80 dark:border-white/10">{t('ASSIGNED_PERSONNEL')}</th>
                <th className="w-[16%] px-4 py-3 min-w-[100px] border-r border-stone-200/80 dark:border-white/10">{t('PROP_NAME')}</th>
                <th className="w-[8%] px-4 py-3 whitespace-nowrap border-r border-stone-200/80 dark:border-white/10 font-mono">Qty</th>
                <th className="w-[8%] px-4 py-3 whitespace-nowrap border-r border-stone-200/80 dark:border-white/10 font-mono">Unit</th>
                <th className="w-[16%] px-4 py-3 min-w-[100px] border-r border-stone-200/80 dark:border-white/10">{t('OP_REMARKS')}</th>
                <th className="w-[7%] px-4 py-3 whitespace-nowrap border-r border-stone-200/80 dark:border-white/10">{t('PACKED')}</th>
                <th className={cn("w-[7%] px-4 py-3 whitespace-nowrap", !isLocked && "border-r border-stone-200/80 dark:border-white/10")}>{t('CHECKED')}</th>
                {!isLocked && <th className={cn("w-[10%] px-4 py-3 whitespace-nowrap text-center", MOBILE_ACTION_COL)}>操作</th>}
              </tr>
            </thead>
            <tbody>
              {Object.keys(propGroups).length === 0 ? (
                <tr><td colSpan={colCount} className="text-center py-12 text-fg-muted font-mono text-xs tracking-wider border-b border-stone-200/80 dark:border-white/10">目前沒有任何道具資料</td></tr>
              ) : null}

              {Object.entries(propGroups).map(([categoryName, items]) => {
                // To merge rows correctly within a category, group by plan ID
                const plansInGroup = items.reduce((acc, item) => {
                  if (!acc[item.plan.id]) { acc[item.plan.id] = []; }
                  acc[item.plan.id].push(item);
                  return acc;
                }, {} as Record<string, PropTableRow[]>);

                return Object.entries(plansInGroup).map(([planId, planItems], pIndex) => (
                  planItems.map((item, iIndex) => {
                    const isFirstInGroup = pIndex === 0 && iIndex === 0;
                    const isFirstInPlan = iIndex === 0;

                    return (
                      <tr key={`${item.plan.id}-${item.prop?.id ?? 'no-prop'}`} className={cn(
                        "group hover:bg-stone-500/[0.03] dark:hover:bg-white/[0.02] transition-colors duration-200 border-b border-stone-200/60 dark:border-white/10 last:border-0",
                        item.prop?.isFromClub && item.prop?.isToPurchase ? "bg-emerald-500/[0.06] dark:bg-emerald-500/10" : "bg-transparent"
                      )}>
                        {isFirstInGroup && (
                          <td className={cn("font-mono text-xs text-foreground align-top border-r border-stone-200/80 dark:border-white/10 font-normal", isLocked ? "px-4 py-3" : "p-0")} rowSpan={items.length}>
                            {isLocked ? (
                              categoryName
                            ) : (
                              <PropInput
                                value={item.plan.scheduledName || ''}
                                placeholder="未分類"
                                onChange={(v) => {
                                  Object.keys(plansInGroup).forEach(pid => onUpdatePlan(pid, { scheduledName: v }));
                                }}
                                disabled={isLocked}
                                className="font-mono text-xs font-normal text-foreground text-center"
                              />
                            )}
                          </td>
                        )}
                        {isFirstInPlan && (
                          <td className={cn("text-xs sm:text-sm text-foreground align-top border-r border-stone-200/80 dark:border-white/10 whitespace-pre-wrap break-all font-normal", isLocked ? "px-4 py-3" : "p-0")} rowSpan={planItems.length}>
                            {renderPlanName(item.plan)}
                          </td>
                        )}
                        {isFirstInPlan && (
                          <td className={cn("text-xs sm:text-sm text-fg-muted align-top border-r border-stone-200/80 dark:border-white/10 whitespace-pre-wrap break-all", isLocked ? "px-4 py-3" : "p-0")} rowSpan={planItems.length}>
                            {isLocked ? (
                              resolvePersonnel(item.plan).members || '-'
                            ) : (
                              <PropInput
                                value={stripHtml(item.plan.members)}
                                placeholder="負責人"
                                onChange={(v) => onUpdatePlan(item.plan.id, { members: v })}
                                disabled={isLocked}
                                className="text-fg-muted text-center"
                              />
                            )}
                          </td>
                        )}
                        <td className={cn("align-middle border-r border-stone-200/80 dark:border-white/10", (item.prop || !isLocked) ? "p-0" : "px-2 py-2")}>
                          {item.prop || !isLocked ? (
                            <PropInput
                              value={item.prop?.name || ''}
                              placeholder="輸入道具名稱..."
                              onChange={(v) => {
                                if (!item.prop && !v.trim()) return;
                                handleUpdatePropItem(item.plan.id, item.prop?.id ?? null, { name: v });
                              }}
                              disabled={isLocked}
                              className="font-normal text-foreground text-center"
                            />
                          ) : (
                            <div className="h-8 md:h-10 px-2 flex items-center justify-center text-xs text-fg-muted italic">無所需物品</div>
                          )}
                        </td>
                        <td className={cn("align-middle border-r border-stone-200/80 dark:border-white/10", (item.prop || !isLocked) ? "p-0" : "px-2 py-2")}>
                          {item.prop || !isLocked ? (
                            <PropInput
                              value={item.prop?.quantity || ''}
                              placeholder="1"
                              onChange={(v) => {
                                if (!item.prop && !v.trim()) return;
                                handleUpdatePropItem(item.plan.id, item.prop?.id ?? null, { quantity: v });
                              }}
                              disabled={isLocked}
                              className="text-center font-mono text-foreground"
                            />
                          ) : (
                            <div className="h-8 md:h-10 px-2 flex items-center justify-center text-fg-muted">-</div>
                          )}
                        </td>
                        <td className={cn("align-middle border-r border-stone-200/80 dark:border-white/10", (item.prop || !isLocked) ? "p-0" : "px-2 py-2")}>
                          {item.prop || !isLocked ? (
                            <PropInput
                              value={item.prop ? (item.prop.unit === 'custom' ? '' : item.prop.unit) : ''}
                              placeholder="個"
                              onChange={(v) => {
                                if (!item.prop && !v.trim()) return;
                                handleUpdatePropItem(item.plan.id, item.prop?.id ?? null, { unit: v });
                              }}
                              disabled={isLocked}
                              className="text-center text-fg-muted font-mono text-xs"
                            />
                          ) : (
                            <div className="h-8 md:h-10 px-2 flex items-center justify-center text-fg-muted">-</div>
                          )}
                        </td>
                        <td className={cn("align-middle border-r border-stone-200/80 dark:border-white/10", (item.prop || !isLocked) ? "p-0" : "px-2 py-2")}>
                          {item.prop || !isLocked ? (
                            <PropInput
                              value={item.prop?.remarks || ''}
                              placeholder="備註"
                              onChange={(v) => {
                                if (!item.prop && !v.trim()) return;
                                handleUpdatePropItem(item.plan.id, item.prop?.id ?? null, { remarks: v });
                              }}
                              disabled={isLocked}
                              className="text-fg-muted text-center"
                            />
                          ) : (
                            <div className="h-8 md:h-10 px-2 flex items-center justify-center text-fg-muted">-</div>
                          )}
                        </td>
                        <td className="px-4 py-3 text-center align-middle border-r border-stone-200/80 dark:border-white/10">
                          <div className="flex justify-center items-center h-full">
                            <Checkbox
                              checked={item.prop?.isFromClub || false}
                              disabled={isLocked}
                              onCheckedChange={(c) => {
                                handleUpdatePropItem(item.plan.id, item.prop?.id ?? null, { isFromClub: c === true });
                              }}
                              className="h-5 w-5 rounded-md"
                            />
                          </div>
                        </td>
                        <td className={cn("px-4 py-3 text-center align-middle", !isLocked && "border-r border-stone-200/80 dark:border-white/10")}>
                          <div className="flex justify-center items-center h-full">
                            <Checkbox
                              checked={item.prop?.isToPurchase || false}
                              disabled={isLocked}
                              onCheckedChange={(c) => {
                                handleUpdatePropItem(item.plan.id, item.prop?.id ?? null, { isToPurchase: c === true });
                              }}
                              className="h-5 w-5 rounded-md"
                            />
                          </div>
                        </td>
                        {!isLocked && (
                          <td className={cn("px-2 py-2 text-center align-middle whitespace-nowrap", MOBILE_ACTION_CELL)}>
                            <div className="flex items-center justify-center gap-1 max-md:flex-col">
                              {isFirstInPlan && renderRenamePlan(item.plan)}
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => handleAddPropToPlan(item.plan.id)}
                                className={cn("h-7 px-2 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10 font-mono text-xs", MOBILE_ICON_BUTTON)}
                                title="在此教案新增一項道具"
                              >
                                <Plus aria-hidden className="h-3.5 w-3.5 md:mr-0.5" /> <span className="max-md:sr-only">新增</span>
                              </Button>
                              {item.prop && (
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => handleDeletePropFromPlan(item.plan.id, item.prop!.id)}
                                  className={cn("h-7 px-2 text-rose-500 hover:text-rose-600 hover:bg-rose-500/10 font-mono text-xs", MOBILE_ICON_BUTTON)}
                                  title="刪除此道具"
                                >
                                  <Trash2 aria-hidden className="size-3.5 md:hidden" />
                                  <span className="max-md:sr-only">刪除</span>
                                </Button>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })
                ));
              })}

              {/* Empty placeholder rows */}
              {Array.from({ length: 25 }).map((_, i) => (
                <tr key={`empty-${i}`} className="h-[46px] border-b border-stone-200/40 dark:border-white/[0.04] bg-transparent hover:bg-stone-500/[0.02] dark:hover:bg-white/[0.02]">
                  <td className="border-r border-stone-200/40 dark:border-white/[0.04] h-[46px] min-h-[46px] p-0 m-0 leading-none text-transparent select-none">&nbsp;</td>
                  <td className="border-r border-stone-200/40 dark:border-white/[0.04] h-[46px] min-h-[46px] p-0 m-0 leading-none text-transparent select-none">&nbsp;</td>
                  <td className="border-r border-stone-200/40 dark:border-white/[0.04] h-[46px] min-h-[46px] p-0 m-0 leading-none text-transparent select-none">&nbsp;</td>
                  <td className="border-r border-stone-200/40 dark:border-white/[0.04] h-[46px] min-h-[46px] p-0 m-0 leading-none text-transparent select-none">&nbsp;</td>
                  <td className="border-r border-stone-200/40 dark:border-white/[0.04] h-[46px] min-h-[46px] p-0 m-0 leading-none text-transparent select-none">&nbsp;</td>
                  <td className="border-r border-stone-200/40 dark:border-white/[0.04] h-[46px] min-h-[46px] p-0 m-0 leading-none text-transparent select-none">&nbsp;</td>
                  <td className="border-r border-stone-200/40 dark:border-white/[0.04] h-[46px] min-h-[46px] p-0 m-0 leading-none text-transparent select-none">&nbsp;</td>
                  <td className="border-r border-stone-200/40 dark:border-white/[0.04] h-[46px] min-h-[46px] p-0 m-0 leading-none text-transparent select-none">&nbsp;</td>
                  <td className={cn("h-[46px] min-h-[46px] p-0 m-0 leading-none text-transparent select-none", !isLocked && "border-r border-stone-200/40 dark:border-white/[0.04]")}>&nbsp;</td>
                  {!isLocked && <td className="h-[46px] min-h-[46px] p-0 m-0 leading-none text-transparent select-none">&nbsp;</td>}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={colCount} className="px-4 py-3 bg-stone-500/[0.02] dark:bg-white/[0.01] border-t border-stone-200/80 dark:border-white/10">
                  {!isLocked && (
                    <Button
                      onClick={() => {
                        if (targetPlans.length > 0) {
                          handleAddPropToPlan(targetPlans[targetPlans.length - 1].id);
                        } else {
                          toast({
                            title: "尚無教案資料",
                            description: `目前「${title}」尚無教案，請先於教案庫新增教案後再建立道具。`,
                            variant: "destructive"
                          });
                        }
                      }}
                      size="sm"
                      variant="ghost"
                      className="w-full h-10 text-fg-muted hover:text-foreground hover:bg-stone-500/10 dark:hover:bg-white/5 transition-all gap-2 font-mono text-xs uppercase tracking-widest border-none"
                    >
                      <Plus className="h-4 w-4" /> 新增道具
                    </Button>
                  )}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    );
  };

  const renderCombinedTable = () => {
    // 畫面上共用一個分類格的那幾塊。具名群組在前（照每個分類第一筆出現的順序），
    // 還沒分類的**每一筆自己一塊**、一律排在最後 —— 所以「新增的物品落在表格最
    // 下面、而且有自己的分類格」是從資料推導出來的，不是某個 handler 記得要做的
    // 事（issue #11 ①）。規則在 src/lib/camp-items.ts。
    const blocks = campItemBlocks(campItems);
    const colCount = isLocked ? 6 : 7;

    const renderCombinedPlanRows = (
      groupPlans: Record<string, LessonPlan[]>,
      rowKeyPrefix: string,
      accentClass: string
    ) =>
      Object.entries(groupPlans).map(([categoryName, catePlans]) =>
        catePlans.map((plan, pIndex) => (
          <tr
            key={`${rowKeyPrefix}-${plan.id}`}
            className={cn(
              "group hover:bg-stone-500/[0.03] dark:hover:bg-white/[0.02] transition-colors duration-200 border-b border-stone-200/60 dark:border-white/10 last:border-0",
              plan.isPreDepartureChecked && plan.isPropsPacked ? "bg-emerald-500/[0.06] dark:bg-emerald-500/10" : "bg-transparent"
            )}
          >
            {pIndex === 0 && (
              <td
                className={cn(
                  "font-mono text-xs text-foreground align-top border-r border-stone-200/80 dark:border-white/10 break-all font-normal",
                  isLocked ? "px-4 py-3" : "p-0"
                )}
                rowSpan={catePlans.length}
              >
                {isLocked ? (
                  categoryName
                ) : (
                  <PropInput
                    value={plan.scheduledName || ''}
                    placeholder="未分類"
                    onChange={(v) => {
                      catePlans.forEach(p => onUpdatePlan(p.id, { scheduledName: v }));
                    }}
                    disabled={isLocked}
                    className="font-mono text-xs font-normal text-foreground text-center"
                  />
                )}
              </td>
            )}
            <td
              className={cn(
                "text-xs sm:text-sm text-foreground align-top border-r border-stone-200/80 dark:border-white/10 text-center whitespace-pre-wrap break-all font-normal",
                isLocked ? "px-4 py-3" : "p-0"
              )}
            >
              {renderPlanName(plan)}
            </td>
            <td
              className={cn(
                "text-xs sm:text-sm text-fg-muted align-top border-r border-stone-200/80 dark:border-white/10 text-center whitespace-pre-wrap break-all",
                isLocked ? "px-4 py-3" : "p-0"
              )}
            >
              {isLocked ? (
                resolvePersonnel(plan).members || '-'
              ) : (
                <PropInput
                  value={stripHtml(plan.members)}
                  placeholder="負責人"
                  onChange={(v) => onUpdatePlan(plan.id, { members: v })}
                  disabled={isLocked}
                  className="text-fg-muted text-center"
                />
              )}
            </td>
            <td className="px-3 py-2 text-foreground text-xs sm:text-sm border-r border-stone-200/80 dark:border-white/10 break-all align-middle">
              {isLocked ? (
                plan.props.length > 0 ? (
                  <ul className="space-y-1.5 list-none">
                    {plan.props.map(prop => (
                      <li key={prop.id} className="flex items-center gap-1.5 flex-wrap">
                        <span className="w-1.5 h-1.5 rounded-full bg-stone-300 dark:bg-stone-600 shrink-0" />
                        <span className="font-normal text-foreground break-all">{prop.name}</span>
                        <span className={cn("font-mono px-1 text-[11px] shrink-0 font-medium", accentClass)}>
                          × {prop.quantity} {prop.unit === 'custom' ? '' : prop.unit}
                        </span>
                        {prop.remarks && <span className="text-fg-muted ml-1 text-[11px] break-all">({prop.remarks})</span>}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <span className="text-fg-muted italic text-xs">無所需物品</span>
                )
              ) : (
                <div className="space-y-1.5">
                  {plan.props.length === 0 && (
                    <div className="text-fg-muted italic text-xs py-1">無所需物品（點擊右側「+ 新增」建立道具）</div>
                  )}
                  {plan.props.map(prop => (
                    <div
                      key={prop.id}
                      className="grid grid-cols-[1fr_44px_44px] md:grid-cols-[1fr_56px_52px_1fr_auto] items-center gap-1 bg-stone-500/[0.03] dark:bg-white/[0.03] rounded-lg px-1.5 py-0.5 border border-stone-200/60 dark:border-white/10"
                    >
                      <PropInput
                        value={prop.name}
                        placeholder="道具名稱"
                        onChange={(v) => handleUpdatePropItem(plan.id, prop.id, { name: v })}
                        disabled={isLocked}
                        className="text-left font-normal text-foreground min-h-7 md:min-h-8 py-1 px-1.5"
                      />
                      <PropInput
                        value={prop.quantity}
                        placeholder="數量"
                        onChange={(v) => handleUpdatePropItem(plan.id, prop.id, { quantity: v })}
                        disabled={isLocked}
                        className="text-center font-mono text-foreground min-h-7 md:min-h-8 py-1 px-1"
                      />
                      <PropInput
                        value={prop.unit === 'custom' ? '' : prop.unit}
                        placeholder="單位"
                        onChange={(v) => handleUpdatePropItem(plan.id, prop.id, { unit: v })}
                        disabled={isLocked}
                        className="text-center font-mono text-xs text-fg-muted min-h-7 md:min-h-8 py-1 px-1"
                      />
                      <PropInput
                        value={prop.remarks || ''}
                        placeholder="備註"
                        onChange={(v) => handleUpdatePropItem(plan.id, prop.id, { remarks: v })}
                        disabled={isLocked}
                        className="max-md:col-span-2 text-left text-fg-muted min-h-7 md:min-h-8 py-1 px-1.5"
                      />
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleDeletePropFromPlan(plan.id, prop.id)}
                        className={cn("h-6 px-1.5 text-rose-500 hover:text-rose-600 hover:bg-rose-500/10 font-mono text-[11px]", MOBILE_ICON_BUTTON)}
                        title="刪除此道具"
                      >
                        <Trash2 aria-hidden className="size-3.5 md:hidden" />
                        <span className="max-md:sr-only">刪除</span>
                      </Button>
                    </div>
                  ))}
                </div>
              )}
            </td>
            <td className="px-4 py-3 text-center align-middle border-r border-stone-200/80 dark:border-white/10">
              <div className="flex justify-center items-center h-full">
                <Checkbox checked={plan.isPropsPacked || false} disabled={isLocked} onCheckedChange={(c) => onUpdatePlan(plan.id, { isPropsPacked: c === true })} className="h-5 w-5 rounded-md" />
              </div>
            </td>
            <td className="px-4 py-3 text-center align-middle border-r border-stone-200/80 dark:border-white/10">
              <div className="flex justify-center flex-col items-center h-full">
                <Checkbox checked={plan.isPreDepartureChecked || false} disabled={isLocked} onCheckedChange={(c) => onUpdatePlan(plan.id, { isPreDepartureChecked: c === true })} className="h-5 w-5 rounded-md" />
              </div>
            </td>
            {!isLocked && (
              <td className={cn("px-2 py-2 text-center align-middle whitespace-nowrap", MOBILE_ACTION_CELL)}>
                <div className="flex items-center justify-center gap-1 max-md:flex-col">
                  {renderRenamePlan(plan)}
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => handleAddPropToPlan(plan.id)}
                    className={cn("h-7 px-2 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10 font-mono text-xs", MOBILE_ICON_BUTTON)}
                    title="在此教案新增道具"
                  >
                    <Plus aria-hidden className="h-3.5 w-3.5 md:mr-0.5" /> <span className="max-md:sr-only">新增</span>
                  </Button>
                </div>
              </td>
            )}
          </tr>
        ))
      );

    return (
      <div className="w-full bg-white/80 dark:bg-white/[0.02] backdrop-blur-md border border-stone-200/80 dark:border-white/10 rounded-xl overflow-hidden flex-1 flex flex-col shadow-xs my-2">
        <div className={cn("w-full overflow-auto flex-1 min-h-0 sm:pr-0", isLocked && "pr-12")}>
          <table className={cn("w-full md:min-w-[1000px] text-sm text-left border-collapse", isLocked ? "min-w-[760px]" : "min-w-[960px]")}>
            <thead className="text-fg-muted text-[11px] font-mono uppercase tracking-[0.2em] sticky top-0 z-10 bg-[#FAF8F5]/90 dark:bg-[#12171A]/90 backdrop-blur-xl border-b border-stone-200/80 dark:border-white/10 text-center">
              <tr>
                <th className="w-[16%] px-4 py-3 border-r border-stone-200/80 dark:border-white/10">{t('PROP_USAGE')}</th>
                <th className="w-[16%] px-4 py-3 min-w-[100px] border-r border-stone-200/80 dark:border-white/10">{t('PROP_NAME')}</th>
                <th className="w-[16%] px-4 py-3 border-r border-stone-200/80 dark:border-white/10">{t('ASSIGNED_PERSONNEL')}</th>
                <th className="w-[28%] px-4 py-3 border-r border-stone-200/80 dark:border-white/10">{t('MATERIALS')}</th>
                <th className="w-[12%] px-4 py-3 whitespace-nowrap border-r border-stone-200/80 dark:border-white/10">{t('PACKED')}</th>
                <th className="w-[12%] px-4 py-3 whitespace-nowrap border-r border-stone-200/80 dark:border-white/10">{t('CHECKED')}</th>
                {!isLocked && <th className={cn("w-[10%] px-4 py-3 text-center", MOBILE_ACTION_COL)}>操作</th>}
              </tr>
            </thead>

            {/* 1. 活動組 */}
            <tbody>
              <tr>
                <td colSpan={colCount} className="px-4 py-3 font-mono text-xs uppercase tracking-widest text-orange-600 dark:text-orange-400 bg-orange-500/5 dark:bg-orange-500/10 border-b border-stone-200/80 dark:border-white/10 font-medium">
                  // 01. 活動組 // 教案道具確認
                </td>
              </tr>
              {Object.keys(activityGroups).length === 0 ? (
                <tr><td colSpan={colCount} className="text-center py-6 text-fg-muted font-mono text-xs border-b border-stone-200/80 dark:border-white/10">目前沒有活動組資料</td></tr>
              ) : renderCombinedPlanRows(activityGroups, 'act', 'text-orange-600 dark:text-orange-400')}
            </tbody>

            {/* 2. 教學組 */}
            <tbody>
              <tr>
                <td colSpan={colCount} className="px-4 py-3 font-mono text-xs uppercase tracking-widest text-blue-600 dark:text-blue-400 bg-blue-500/5 dark:bg-blue-500/10 border-b border-stone-200/80 dark:border-white/10 font-medium">
                  // 02. 教學組 // 教案道具確認
                </td>
              </tr>
              {Object.keys(teachingGroups).length === 0 ? (
                <tr><td colSpan={colCount} className="text-center py-6 text-fg-muted font-mono text-xs border-b border-stone-200/80 dark:border-white/10">目前沒有教學組資料</td></tr>
              ) : renderCombinedPlanRows(teachingGroups, 'tch', 'text-blue-600 dark:text-blue-400')}
            </tbody>

            {/* 3. 營期物品 */}
            <tbody data-testid="camp-items-body">
              <tr>
                <td colSpan={colCount} className="px-4 py-3 font-mono text-xs uppercase tracking-widest text-emerald-600 dark:text-emerald-400 bg-emerald-500/5 dark:bg-emerald-500/10 border-b border-stone-200/80 dark:border-white/10 font-medium">
                  // 03. 營期其他物品 // 物資統籌確認
                </td>
              </tr>
              {blocks.length === 0 ? (
                <tr><td colSpan={colCount} className="text-center py-4 text-fg-muted font-mono text-xs border-b border-stone-200/80 dark:border-white/10">目前沒有營期物品資料</td></tr>
              ) : blocks.map((block) => (
                block.items.map((item, pIndex) => (
                  <tr key={`cmp-${item.id}`} data-testid={`camp-item-row-${item.id}`} className={cn(
                    "group hover:bg-stone-500/[0.03] dark:hover:bg-white/[0.02] transition-colors duration-200 border-b border-stone-200/60 dark:border-white/10 last:border-0",
                    item.isChecked && item.isPacked ? "bg-emerald-500/[0.06] dark:bg-emerald-500/10" : "bg-transparent"
                  )}>
                    {pIndex === 0 && (
                      <td data-testid={`camp-item-usage-${block.items[0].id}`} className={cn("font-mono text-xs text-foreground align-top border-r border-stone-200/80 dark:border-white/10 break-all font-normal", isLocked ? "px-4 py-3" : "p-0")} rowSpan={block.items.length}>
                        {isLocked ? (
                          block.usage ?? UNASSIGNED_USAGE_LABEL
                        ) : (
                          <PropInput
                            value={block.usage ?? ''}
                            placeholder={UNASSIGNED_USAGE_LABEL}
                            // 改分類吃**整個 block** —— 「只改群組的一部分」在型別上
                            // 不存在，而且這裡只寫一次，不是對每一筆各寫一次。
                            onChange={(v) => editCampItems({ kind: 'assign-usage', block, usage: v })}
                            disabled={isLocked}
                            className="font-normal text-foreground text-center"
                          />
                        )}
                      </td>
                    )}
                    <td className="p-0 align-middle border-r border-stone-200/80 dark:border-white/10">
                      <PropInput
                        value={item.name}
                        onChange={(v) => editCampItems({ kind: 'patch', itemId: item.id, patch: { name: v } })}
                        disabled={isLocked}
                        className="font-normal text-foreground text-center"
                        testId={`camp-item-name-${item.id}`}
                      />
                    </td>
                    <td className="px-4 py-3 text-xs text-fg-muted align-middle border-r border-stone-200/80 dark:border-white/10 text-center">
                      -
                    </td>
                    <td className="px-4 py-3 text-xs text-fg-muted align-middle border-r border-stone-200/80 dark:border-white/10 text-center">
                      -
                    </td>
                    <td className="px-4 py-3 text-center align-middle border-r border-stone-200/80 dark:border-white/10">
                      <div className="flex justify-center items-center h-full">
                        <Checkbox
                          checked={item.isPacked || false}
                          disabled={isLocked}
                          onCheckedChange={(c) => editCampItems({ kind: 'patch', itemId: item.id, patch: { isPacked: c === true } })}
                          className="h-5 w-5 rounded-md"
                        />
                      </div>
                    </td>
                    <td className="px-4 py-3 text-center align-middle border-r border-stone-200/80 dark:border-white/10">
                      <div className="flex justify-center items-center h-full">
                        <Checkbox
                          checked={item.isChecked || false}
                          disabled={isLocked}
                          onCheckedChange={(c) => editCampItems({ kind: 'patch', itemId: item.id, patch: { isChecked: c === true } })}
                          className="h-5 w-5 rounded-md"
                        />
                      </div>
                    </td>
                    {!isLocked && (
                      <td className={cn("px-4 py-3 text-center align-middle", MOBILE_ACTION_CELL)}>
                        <Button
                          variant="ghost"
                          size="sm"
                          data-testid={`camp-item-delete-${item.id}`}
                          onClick={() => editCampItems({ kind: 'remove', itemId: item.id })}
                          className={cn("h-7 px-2 text-rose-500 hover:text-rose-600 hover:bg-rose-500/10 md:opacity-0 md:group-hover:opacity-100 transition-opacity font-mono text-xs", MOBILE_ICON_BUTTON)}
                        >
                          <Trash2 aria-hidden className="size-3.5 md:hidden" />
                          <span className="max-md:sr-only">刪除</span>
                        </Button>
                      </td>
                    )}
                  </tr>
                ))
              ))}

              {/* Empty placeholder rows */}
              {Array.from({ length: 25 }).map((_, i) => (
                <tr key={`empty-combined-${i}`} className="h-[46px] border-b border-stone-200/40 dark:border-white/[0.04] bg-transparent hover:bg-stone-500/[0.02] dark:hover:bg-white/[0.02]">
                  <td className="border-r border-stone-200/40 dark:border-white/[0.04] h-[46px] min-h-[46px] p-0 m-0 leading-none text-transparent select-none">&nbsp;</td>
                  <td className="border-r border-stone-200/40 dark:border-white/[0.04] h-[46px] min-h-[46px] p-0 m-0 leading-none text-transparent select-none">&nbsp;</td>
                  <td className="border-r border-stone-200/40 dark:border-white/[0.04] h-[46px] min-h-[46px] p-0 m-0 leading-none text-transparent select-none">&nbsp;</td>
                  <td className="border-r border-stone-200/40 dark:border-white/[0.04] h-[46px] min-h-[46px] p-0 m-0 leading-none text-transparent select-none">&nbsp;</td>
                  <td className="border-r border-stone-200/40 dark:border-white/[0.04] h-[46px] min-h-[46px] p-0 m-0 leading-none text-transparent select-none">&nbsp;</td>
                  <td className="border-r border-stone-200/40 dark:border-white/[0.04] h-[46px] min-h-[46px] p-0 m-0 leading-none text-transparent select-none">&nbsp;</td>
                  {!isLocked && <td className="h-[46px] min-h-[46px] p-0 m-0 leading-none text-transparent select-none">&nbsp;</td>}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={colCount} className="px-4 py-3 bg-stone-500/[0.02] dark:bg-white/[0.01] border-t border-stone-200/80 dark:border-white/10">
                  {!isLocked && (
                    <Button
                      data-testid="camp-items-add"
                      // id 在呼叫端產生，camp-items.ts 才能保持是純函式
                      onClick={() => editCampItems({ kind: 'add', id: Math.random().toString(36).slice(2, 11) })}
                      size="sm"
                      variant="ghost"
                      className="w-full h-10 text-fg-muted hover:text-foreground hover:bg-stone-500/10 dark:hover:bg-white/5 transition-all gap-2 font-mono text-xs uppercase tracking-widest border-none"
                    >
                      <Plus className="h-4 w-4" /> 新增道具
                    </Button>
                  )}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    );
  };

  return (
    <div className="flex flex-col bg-[#FAF8F5] dark:bg-[#0B1012] text-foreground animate-in fade-in duration-500 relative transition-colors font-sans min-h-screen">
      <main className="flex-1 min-w-0 w-full relative flex flex-col">
        <div className={cn("w-full pt-14 sm:pt-16 pb-8 md:pb-12 transition-all duration-300 flex-1 flex flex-col", activeMainTab === 'props' ? "px-0 pt-14 sm:pt-16 pb-0" : "px-4 sm:px-6 md:px-8 lg:px-10")}>
          <Tabs value={activeMainTab} onValueChange={handleMainTabChange} className={cn("w-full flex flex-col items-stretch flex-1", activeMainTab === 'props' ? "space-y-0" : "space-y-4 sm:space-y-6")}>

            <ActionBar position="top" title="操作列" className="scrollbar-hide">
                <div data-testid="admin-action-bar" className="flex w-full items-center justify-between gap-1.5 sm:gap-3 flex-nowrap min-w-0">
                  
                  {/* Left Cluster: Lock & Contextual Controls */}
                  <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
                    {!compactTable && (role === 'admin' || activeMainTab !== 'timer') && (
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
                        "h-8 sm:h-9 px-2.5 sm:px-3 rounded-md font-mono text-xs gap-1.5 transition-all cursor-pointer",
                        isLocked
                          ? "bg-rose-500/10 text-rose-600 dark:text-rose-400 hover:bg-rose-500/20 border border-rose-500/20"
                          : "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/20 border border-emerald-500/20"
                      )}
                      title={isLocked ? "點擊解鎖編輯" : "點擊鎖定"}
                    >
                      <span className={cn("w-1.5 h-1.5 rounded-full shrink-0", isLocked ? "bg-rose-500" : "bg-emerald-500 animate-pulse")} />
                      {isLocked ? <Lock className="h-3.5 w-3.5 shrink-0" /> : <Unlock className="h-3.5 w-3.5 shrink-0" />}
                      <span className="hidden sm:inline font-medium">{isLocked ? "已鎖定" : "可編輯"}</span>
                    </Button>
                    )}

                    {/* 分隔線只有在它右邊真的有東西時才畫 —— 計時頁右邊是空的 */}
                    {activeMainTab !== 'timer' && !compactTable && (
                      <div className={cn(actionBarTheme.separator, "mx-0.5")} />
                    )}

                    {/* Tables: Day selector + Wizard + Add table */}
                    {activeMainTab === 'tables' && (
                      <div className="flex items-center gap-1.5 sm:gap-2">
                        {/* Day Selector */}
                        <div className="flex items-center gap-1 bg-stone-200/60 dark:bg-white/10 rounded-lg px-2 py-0.5 border border-stone-300/60 dark:border-white/10">
                          <Calendar className="h-3.5 w-3.5 text-orange-500 shrink-0" />
                          <Select value={selectedDay} onValueChange={setSelectedDay}>
                            <SelectTrigger aria-label="闖關日期" className="h-7 w-16 sm:w-20 border-0 bg-transparent shadow-none font-mono text-xs text-foreground focus:ring-0 p-0 text-center font-medium">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent className="rounded-lg border border-stone-200/80 dark:border-white/10 shadow-2xl bg-white dark:bg-[#14191C] font-mono text-xs p-1">
                              {dayOptions.map(d => (
                                <SelectItem key={d} value={d} className="rounded-lg text-xs cursor-pointer">{d}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>

                        {!compact && !tableReadOnly && (
                          <>
                            <Button
                              onClick={() => setIsWizardOpen(true)}
                              size="sm"
                              className="rounded-md font-mono text-xs uppercase tracking-wider gap-1.5 h-8 px-2.5 sm:px-3.5 bg-gradient-to-r from-orange-500 to-amber-500 hover:from-orange-600 hover:to-amber-600 text-white shadow-xs cursor-pointer transition-all hover:scale-[1.02] active:scale-[0.98]"
                            >
                              <Zap className="h-3.5 w-3.5 fill-white shrink-0" />
                              <span className="hidden sm:inline">智能排關</span>
                              <span className="sm:hidden">排關</span>
                            </Button>

                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => onAddTable(selectedDay)}
                              className="rounded-md font-mono text-xs uppercase tracking-wider gap-1 h-8 px-2.5 sm:px-3 border-stone-300 dark:border-white/10 text-stone-700 dark:text-stone-300 hover:bg-stone-100 dark:hover:bg-white/5 shadow-2xs cursor-pointer"
                              title="新增空白輪替表"
                            >
                              <Plus className="h-3.5 w-3.5 shrink-0" />
                              <span className="hidden sm:inline">空白表</span>
                            </Button>
                          </>
                        )}
                      </div>
                    )}

                    {/* Props: Sub-tabs */}
                    {activeMainTab === 'props' && (
                      <div className="flex items-center gap-1 p-0.5 sm:p-1 bg-stone-200/60 dark:bg-white/10 rounded-lg border border-stone-300/60 dark:border-white/10">
                        {(['activity', 'teaching', 'all-props'] as const).map((tab) => (
                          <button
                            key={tab}
                            data-testid={`admin-props-tab-${tab}`}
                            onClick={() => setActivePropsTab(tab)}
                            className={cn(
                              "px-2.5 sm:px-3.5 py-1 rounded-md text-xs font-mono tracking-wider transition-all cursor-pointer whitespace-nowrap",
                              activePropsTab === tab
                                ? "bg-white dark:bg-white/20 text-orange-600 dark:text-orange-400 font-semibold shadow-xs"
                                : "text-stone-600 hover:text-foreground dark:text-stone-400"
                            )}
                          >
                            {tab === 'activity' ? '活動道具' : tab === 'teaching' ? '教學道具' : '全營期道具'}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Right Cluster: Tools & Export */}
                  <div className="flex items-center gap-1 sm:gap-2 shrink-0 ml-auto">
                    {/* Tables: Undo / Redo & Zoom */}
                    {activeMainTab === 'tables' && !compact && (
                      <>
                        <div className="hidden sm:flex items-center bg-stone-200/60 dark:bg-white/10 rounded-lg p-0.5 border border-stone-300/60 dark:border-white/10">
                          <Button 
                            variant="ghost" 
                            size="icon" 
                            onClick={onUndoTable} 
                            disabled={!canUndoTable || tableReadOnly}
                            className="h-7 w-7 rounded-md text-foreground hover:bg-white dark:hover:bg-white/10 disabled:opacity-30 cursor-pointer"
                            title="復原 (Undo)"
                          >
                            <Undo2 className="h-3.5 w-3.5" />
                          </Button>
                          <Button 
                            variant="ghost" 
                            size="icon" 
                            onClick={onRedoTable} 
                            disabled={!canRedoTable || tableReadOnly}
                            className="h-7 w-7 rounded-md text-foreground hover:bg-white dark:hover:bg-white/10 disabled:opacity-30 cursor-pointer"
                            title="重做 (Redo)"
                          >
                            <Redo2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>

                        {/* Zoom Dropdown (Desktop) */}
                        <div className="hidden sm:block">
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button 
                                variant="ghost" 
                                size="sm" 
                                className="h-8 px-2.5 rounded-md font-mono text-xs uppercase tracking-wider gap-1 bg-stone-200/60 dark:bg-white/10 border border-stone-300/60 dark:border-white/10 hover:bg-stone-300/80 dark:hover:bg-white/15"
                                title="縮放表格"
                              >
                                <ZoomIn className="h-3.5 w-3.5 text-stone-600 dark:text-stone-300" />
                                <span>{Math.round(zoom * 100)}%</span>
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" sideOffset={6} className="w-36 bg-white dark:bg-[#14191C] border border-stone-200/80 dark:border-white/10 shadow-2xl rounded-lg p-1 font-mono text-xs">
                              <DropdownMenuItem onClick={handleZoomIn} disabled={zoom >= 2} className="cursor-pointer gap-2 py-1.5 rounded-md">
                                <ZoomIn className="h-3.5 w-3.5" /> 放大 (+10%)
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={handleZoomOut} disabled={zoom <= 0.3} className="cursor-pointer gap-2 py-1.5 rounded-md">
                                <ZoomOut className="h-3.5 w-3.5" /> 縮小 (-10%)
                              </DropdownMenuItem>
                              <DropdownMenuItem onClick={handleFitAll} className="cursor-pointer gap-2 py-1.5 rounded-md">
                                <Maximize className="h-3.5 w-3.5" /> 重設 (100%)
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>

                        <div className={cn(actionBarTheme.separator, "hidden sm:block mx-0.5")} />
                      </>
                    )}

                    {/* Export Dropdown —— 匯出的內容是輪替表與道具（handleExportExcel），
                        計時頁沒有可匯出的東西 */}
                    {activeMainTab !== 'timer' && !compactTable && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-8 px-2.5 sm:px-3.5 rounded-md font-mono text-xs tracking-wider uppercase bg-stone-200/80 dark:bg-white/15 hover:bg-stone-300 dark:hover:bg-white/20 gap-1.5 text-foreground cursor-pointer"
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
                        {/* On mobile, also expose Undo/Redo/Zoom in the dropdown */}
                        {activeMainTab === 'tables' && (
                          <div className="sm:hidden border-t border-stone-200 dark:border-white/10 mt-1 pt-1">
                            <DropdownMenuItem onSelect={onUndoTable} disabled={!canUndoTable || tableReadOnly} className="cursor-pointer font-medium text-xs py-1.5 px-3 rounded-md gap-2">
                              <Undo2 className="h-3.5 w-3.5" /> 復原 (Undo)
                            </DropdownMenuItem>
                            <DropdownMenuItem onSelect={onRedoTable} disabled={!canRedoTable || tableReadOnly} className="cursor-pointer font-medium text-xs py-1.5 px-3 rounded-md gap-2">
                              <Redo2 className="h-3.5 w-3.5" /> 重做 (Redo)
                            </DropdownMenuItem>
                            <DropdownMenuItem onSelect={handleFitAll} className="cursor-pointer font-medium text-xs py-1.5 px-3 rounded-md gap-2">
                              <Maximize className="h-3.5 w-3.5" /> 縮放重設 (100%)
                            </DropdownMenuItem>
                          </div>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                    )}
                  </div>

                </div>
            </ActionBar>

            <div className="w-full flex-1 relative">
              <TabsContent value="timer" className="m-0 h-full w-full">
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

              <TabsContent value="tables" className="m-0 data-[state=active]:flex flex-col space-y-4 pb-32">
                <div role="group" aria-label="闖關表視圖" className="mx-auto grid w-full max-w-2xl grid-cols-3 gap-1 rounded-xl border border-stone-200/80 dark:border-white/10 bg-white/80 dark:bg-white/[0.04] p-1 backdrop-blur-md shadow-xs sm:w-auto">
                  {rotationViews.map(option => {
                    const Icon = option.id === "full" ? TableIcon : option.id === "team" ? Users : Flag;
                    const active = view === option.id;
                    return (
                      <Button key={option.id} type="button" variant="ghost" size="sm" aria-pressed={active}
                        onClick={() => setRotationView({ scope: viewScope, view: option.id })}
                        className={cn(
                          "h-10 min-w-0 gap-1.5 rounded-lg px-2 text-xs sm:px-4 transition-all",
                          active
                            ? "bg-white dark:bg-white/15 text-orange-600 dark:text-orange-400 font-semibold shadow-xs border border-stone-200/80 dark:border-white/10"
                            : "text-fg-muted hover:text-foreground",
                        )}>
                        <Icon className="size-3.5 shrink-0" aria-hidden="true" />
                        <span className="truncate">{option.label}</span>
                      </Button>
                    );
                  })}
                </div>
                {view === "station" ? (
                  <StationRotationView key={teamPreferenceKey} tables={filteredTables} plans={plans} />
                ) : view === "team" ? (
                  <TeamRotationView key={teamPreferenceKey} tables={filteredTables} storageKey={teamPreferenceKey} />
                ) : (
                  <div
                    className="w-full flex flex-col space-y-12"
                    style={{ touchAction: 'pan-x pan-y' }}
                    onTouchStart={handleTouchStart}
                    onTouchMove={handleTouchMove}
                    onTouchEnd={handleTouchEnd}
                  >
                    <div
                      className="w-full space-y-12 origin-top-left"
                      style={{ zoom }}
                    >
                      {filteredTables.length > 0 ? (
                        filteredTables.map((table) => (
                          <AdminRotationTable
                            key={table.id}
                            table={table}
                            isReadOnly={tableReadOnly}
                            onUpdate={(updates) => onUpdateTable(table.id, updates)}
                            onDelete={() => onDeleteTable(table.id)}
                          />
                        ))
                      ) : (
                        <div className="flex flex-col items-center justify-center py-24 text-center space-y-4">
                          <div className="w-14 h-14 rounded-lg bg-white/80 dark:bg-white/[0.03] backdrop-blur-md border border-stone-200/80 dark:border-white/10 flex items-center justify-center text-fg-muted shadow-xs">
                            <TableIcon className="h-6 w-6" />
                          </div>
                          <p className="text-xs font-mono text-fg-muted tracking-widest uppercase">目前無輪替表資料</p>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </TabsContent>

              <TabsContent value="props" className="m-0 data-[state=active]:flex flex-col flex-1 min-h-0 pb-0">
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
                    <div className={cn("transition-opacity duration-300 flex-1 flex flex-col", isLocked ? "opacity-90" : "opacity-100")}>
                      {activePropsTab === 'activity' && renderPropTable('活動組', activityPropsFlattened, activityPlans)}
                      {activePropsTab === 'teaching' && renderPropTable('教學組', teachingPropsFlattened, teachingPlans)}
                      {activePropsTab === 'all-props' && renderCombinedTable()}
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
      <SmartRotationWizardModal
        isOpen={isWizardOpen}
        onClose={() => setIsWizardOpen(false)}
        plans={plans}
        defaultDay={selectedDay}
        onGenerate={handleWizardGenerate}
      />
    </div>
  );
}
