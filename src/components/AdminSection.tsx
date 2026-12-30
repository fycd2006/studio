"use client"

import { useState, useMemo, useEffect, useRef, useCallback } from "react";
import { m, useReducedMotion } from "framer-motion";
import { M3_SPRING_DEFAULT_SPATIAL } from "@/lib/m3-motion";
import { RotationTableData, LessonPlan, PropItem, Camp, Group } from "@/types/plan";
import { campItemBlocks, type CampItemEdit } from "@/lib/camp-items";
import type { AddTable, StationEdit } from "@/hooks/use-table-history";
import type { CampUpdate } from "@/lib/plans-context";
import { usePlans } from "@/hooks/use-plans";
import type { PropPatchOp } from "@/lib/plan-props";
import { AdminTimer } from "@/components/AdminTimer";
import {
  StationRotationView,
  attachRotationScrollCue,
} from "@/components/StationRotationView";
import { stationAssignees } from "@/lib/rotation-personnel";
import { TeamRotationView } from "@/components/TeamRotationView";
import { CAMP_DAYS, defaultCampDay, localDate, readPickedDay } from "@/lib/camp-day";
import { useSchedule } from "@/hooks/use-schedule";
import { currentMinutesOfDay } from "@/lib/schedule-time";
import {
  ROTATION_LEAD_MINUTES,
  findActiveRotationWindow,
  getRotationWindowForTable,
  resolveLiveRotationRole,
} from "@/lib/schedule-rotation-bridge";
import type { RotationWizardPreset } from "@/components/SmartRotationWizardModal";
import { AdminRotationTable } from "@/components/AdminRotationTable";
import { Button } from "@/components/ui/button";
import { TonalCard, TonalPillButton, BottomSheet } from "@/components/ui/studio-primitives";
import { Table as TableIcon, Plus, Undo2, Redo2, MoreHorizontal, FileDown, Zap, Calendar, ChevronDown, Check, Film, Settings2, Trash2 } from "lucide-react";
import dynamic from "next/dynamic";
import { GeneratedSchedule } from "@/lib/rotation-scheduler";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import { PropsConfirmList, PropsPurchaseList } from "@/components/PropsBoard";
import { ReflowZoom } from "@/components/ui/ReflowZoom";

const SmartRotationWizardModal = dynamic(
  () => import("@/components/SmartRotationWizardModal").then(mod => ({ default: mod.SmartRotationWizardModal })),
  { ssr: false }
);
const PlanPreviewDialog = dynamic(
  () => import("@/components/PlanPreviewDialog").then(mod => ({ default: mod.PlanPreviewDialog })),
  { ssr: false }
);
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn, stripHtml } from "@/lib/utils";
import { useTranslation } from "@/lib/i18n-context";
import { useAuth } from "@/lib/auth-context";
import { useToast } from "@/hooks/use-toast";
import { ToastAction } from "@/components/ui/toast";
import { ActionBar } from "@/components/ActionBar";
import { usePathname, useSearchParams } from "next/navigation";
import { useActionBarStore } from "@/store/action-bar-store";
import { useAdminLockStore } from "@/store/admin-lock-store";
import { resolveAssigneeWithNickname, splitPersonnel, withPersonnelNames } from "@/lib/plan-personnel";

const rotationViews = [
  { id: "team", label: "小隊行程", labelEn: "Team View" },
  { id: "station", label: "關主視圖", labelEn: "Station View" },
  { id: "full", label: "完整總表", labelEn: "Full Matrix" },
] as const;
type RotationView = (typeof rotationViews)[number]["id"];

interface AdminSectionProps {
  tables: RotationTableData[];
  onAddTable: AddTable;
  onUpdateTable: (id: string, updates: Partial<RotationTableData>) => Promise<string | null>;
  onDeleteTable: (id: string) => Promise<string | null>;
  onUndoTable?: (entryId?: string) => void;
  onRedoTable?: () => void;
  canUndoTable?: boolean;
  canRedoTable?: boolean;
  plans: LessonPlan[];
  groups: Group[];
  onUpdatePlan: (id: string, updates: Partial<LessonPlan>) => void | Promise<boolean>;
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
  { id: 'activity', label: '活動道具', labelEn: 'Activity' },
  { id: 'teaching', label: '教學道具', labelEn: 'Teaching' },
  { id: 'all-props', label: '全營期道具', labelEn: 'All Props' },
] as const;
type PropsTab = (typeof PROPS_TABS)[number]['id'];

/** 道具頁的分頁列：三個分頁等寬，底線會滑到目前這一頁。 */
function PropsTabs({ value, onChange, isEn }: { value: PropsTab; onChange: (tab: PropsTab) => void; isEn: boolean }) {
  const index = PROPS_TABS.findIndex(({ id }) => id === value);
  return (
    <div role="group" aria-label={isEn ? "Props categories" : "道具分類"} className="relative grid h-12 min-w-0 flex-1 grid-cols-3 font-headline md:h-14 md:max-w-sm">
      {PROPS_TABS.map(({ id, label, labelEn }) => (
        <button
          key={id}
          type="button"
          data-testid={`admin-props-tab-${id}`}
          aria-pressed={id === value}
          onClick={() => onChange(id)}
          className={cn(
            "min-h-11 cursor-pointer whitespace-nowrap rounded-xl text-center text-sm transition-transform duration-150 ease-camp-enter motion-safe:active:scale-[0.97] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary",
            id === value
              ? "font-bold text-foreground"
              : "font-normal text-muted-foreground hover:text-foreground"
          )}
        >
          {isEn ? labelEn : label}
        </button>
      ))}
      <span
        aria-hidden
        data-testid="admin-props-tab-underline"
        className="pointer-events-none absolute bottom-0 left-0 w-1/3 px-1.5 transition-transform duration-200 ease-camp-enter motion-reduce:transition-none md:px-6"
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

  const { t, language } = useTranslation();
  const { updatePlanProps } = usePlans();
  const isEn = language === "en";
  const prefersReducedMotion = useReducedMotion();
  const { role, member, memberNicknames, nicknameIndex, memberDirectoryReady } = useAuth();
  const resolvePersonnel = (plan: LessonPlan) =>
    withPersonnelNames(plan, memberNicknames, nicknameIndex, memberDirectoryReady);
  const { toast } = useToast();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const shouldAutoEnterSaver = searchParams.get('saver') === '1';
  const dayOptions = CAMP_DAYS;
  // 定下來的日期只在同一營隊、同一天有效；隔天切回來會重新算成當天
  const [settledDay, setSettledDay] = useState<{ campId: string; on: string; day: string; manual?: boolean } | null>(null);
  const [today, setToday] = useState(() => localDate());
  const [nowMinutes, setNowMinutes] = useState<number | null>(null);
  useEffect(() => {
    const refresh = () => {
      setToday(localDate());
      setNowMinutes(currentMinutesOfDay());
    };
    refresh();
    const interval = window.setInterval(refresh, 30_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  const { schedule, linkSlotToTable } = useSchedule(activeCampId);
  const campForDay = camps.find((camp) => camp.id === activeCampId);
  const campTables = useMemo(() => tables.filter((table) => table.campId === activeCampId), [tables, activeCampId]);
  const daysWithTables = dayOptions.filter((day) => campTables.some((table) => (table.day || "Day 1") === day));
  const activeRotationWindow = useMemo(() => {
    if (!schedule || nowMinutes === null) return null;
    return findActiveRotationWindow({
      schedule,
      tables: campTables,
      today,
      nowMinutes,
      camp: campForDay,
      leadMinutes: ROTATION_LEAD_MINUTES,
    });
  }, [schedule, campTables, today, nowMinutes, campForDay]);
  const hasManualDayPick = Boolean(settledDay?.manual && settledDay.campId === activeCampId && settledDay.on === today);
  const liveWindowDay = activeRotationWindow
    ? (activeRotationWindow.day.campDayKey || activeRotationWindow.table.day || "Day 1")
    : null;
  const selectedDay = hasManualDayPick
    ? settledDay!.day
    : liveWindowDay ??
      (settledDay && settledDay.campId === activeCampId && settledDay.on === today
        ? settledDay.day
        : defaultCampDay({ today, start: campForDay?.campStartDate, end: campForDay?.campEndDate, daysWithTables }));
  const tablesReady = campTables.length > 0;

  useEffect(() => {
    if (!activeCampId) return;
    try {
      const picked = readPickedDay(window.localStorage.getItem(`admin-selected-day:${activeCampId}`), today);
      if (picked) setSettledDay({ campId: activeCampId, on: today, day: picked, manual: true });
    } catch {
      // 讀不到就用預設日期
    }
  }, [activeCampId, today]);

  // 表載入後就定住，之後刪掉或新增表不會自己跳到別天
  useEffect(() => {
    if (!activeCampId || !tablesReady) return;
    setSettledDay((current) =>
      current?.campId === activeCampId && current.on === today
        ? current
        : { campId: activeCampId, on: today, day: selectedDay, manual: false },
    );
  }, [activeCampId, tablesReady, today, selectedDay]);

  const handleSelectDay = useCallback((day: string) => {
    setSelectedTableId(null);
    if (!activeCampId) return;
    const on = localDate();
    setToday(on);
    setSettledDay({ campId: activeCampId, on, day, manual: true });
    try {
      window.localStorage.setItem(`admin-selected-day:${activeCampId}`, JSON.stringify({ day, on }));
    } catch {
      // Ignore storage quota/privacy mode failures
    }
  }, [activeCampId]);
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
  // 刻意三個後台分頁共用同一個鎖定狀態，方便管理員在計時／輪站／道具間切換操作（危險動作由各元件內確認對話框防護）
  const [isLocked, setIsLocked] = useState(true);
  const teamPreferenceKey = JSON.stringify(["rotation-team", member?.uid, activeCampId]);
  const viewScope = JSON.stringify([teamPreferenceKey, role]);
  const [rotationView, setRotationView] = useState<{ scope: string; view: RotationView } | null>(null);
  const autoCrewView = useMemo<RotationView>(() => {
    if (!activeRotationWindow || role === "admin") return "team";
    return resolveLiveRotationRole(
      activeRotationWindow.table,
      plans,
      member?.uid,
      memberNicknames,
      nicknameIndex,
    );
  }, [activeRotationWindow, role, plans, member?.uid, memberNicknames, nicknameIndex]);
  const view =
    rotationView?.scope === viewScope
      ? rotationView.view
      : role === "admin"
        ? "full"
        : autoCrewView;
  const compact = view !== "full";
  const compactTable = activeMainTab === "tables" && compact;
  const tableReadOnly = role !== "admin" || isLocked;
  const [activePropsTab, setActivePropsTab] = useState<PropsTab>('activity');
  const [preview, setPreview] = useState<{ id: string; trigger: HTMLButtonElement } | null>(null);
  /** 正在編輯哪個營隊的營期其他物品。記營隊 id，換營隊就自動離開編輯。 */
  const [editingItemsCampId, setEditingItemsCampId] = useState<string | null>(null);
  const [isWizardOpen, setIsWizardOpen] = useState(false);
  const [wizardPreset, setWizardPreset] = useState<RotationWizardPreset | null>(null);
  const handledWizardQueryRef = useRef<string | null>(null);
  const pendingLinkRef = useRef<{
    campId: string;
    dayId: string;
    slotId: string;
    title: string;
    day: string;
    prevIds: Set<string>;
  } | null>(null);
  const awaitingTable = useRef<{ title: string; day: string; known: Set<string> } | null>(null);
  const [selectedTableId, setSelectedTableId] = useState<string | null>(null);
  const [isTablePickerOpen, setIsTablePickerOpen] = useState(false);
  const [isMobileMoreOpen, setIsMobileMoreOpen] = useState(false);
  const [isExportingGif, setIsExportingGif] = useState(false);
  const [tableSettingsTrigger, setTableSettingsTrigger] = useState(0);
  const [tableDeleteTrigger, setTableDeleteTrigger] = useState(0);

  // Handle ?openWizard=1&slotId=...&dayId=... from /schedule "一鍵排關"
  useEffect(() => {
    const openWizard = searchParams.get("openWizard");
    const slotId = searchParams.get("slotId");
    const dayId = searchParams.get("dayId");
    if (openWizard !== "1" || !slotId || !dayId) {
      handledWizardQueryRef.current = null;
      return;
    }
    const queryKey = `${activeCampId ?? ""}:${dayId}:${slotId}`;
    if (handledWizardQueryRef.current === queryKey) return;
    if (!schedule || role !== "admin") return;

    const targetDay = schedule.days.find((d) => d.id === dayId);
    const targetSlot = targetDay?.slots.find((s) => s.id === slotId);
    if (!targetDay || !targetSlot) return;

    handledWizardQueryRef.current = queryKey;
    const presetDay = targetDay.campDayKey || selectedDay;
    setActiveMainTab("tables");
    setWizardPreset({
      dayId,
      slotId,
      day: presetDay,
      title: targetSlot.title || "",
    });
    setIsWizardOpen(true);

    const nextParams = new URLSearchParams(searchParams.toString());
    nextParams.set("tab", "tables");
    nextParams.delete("openWizard");
    nextParams.delete("slotId");
    nextParams.delete("dayId");
    const nextUrl = `${pathname}?${nextParams.toString()}${window.location.hash}`;
    window.history.replaceState(null, "", nextUrl);
  }, [searchParams, schedule, role, activeCampId, selectedDay, pathname]);

  // Link newly created table back to its schedule slot once snapshot arrives
  useEffect(() => {
    const pending = pendingLinkRef.current;
    if (!pending || pending.campId !== activeCampId) return;
    const candidates = tables.filter((t) => t.campId === pending.campId && !pending.prevIds.has(t.id));
    if (candidates.length === 0) return;
    const exactMatch = candidates.find(
      (t) => (t.day || "Day 1") === pending.day && t.title === pending.title,
    );
    const added = exactMatch ?? (candidates.length === 1 ? candidates[0] : null);
    if (!added) return;
    pendingLinkRef.current = null;
    void linkSlotToTable(pending.dayId, pending.slotId, added.id);
  }, [tables, activeCampId, linkSlotToTable]);

  const handleToggleLock = useCallback(() => {
    if (isLocked) {
      if (role === 'admin') setIsLocked(false);
      else toast({ title: "權限不足", description: "僅管理員能解鎖", variant: "destructive" });
    } else {
      commitActiveField();
      setIsLocked(true);
      setEditingItemsCampId(null);
    }
  }, [isLocked, role, toast]);

  const setLockControl = useAdminLockStore((s) => s.setLockControl);
  const resetLockControl = useAdminLockStore((s) => s.reset);
  const showLockInNavbar =
    activeMainTab === "timer"
      ? role === "admin"
      : activeMainTab === "tables"
        ? !compactTable || role === "admin"
        : true;

  useEffect(() => {
    setLockControl({
      visible: showLockInNavbar,
      isLocked,
      onToggle: handleToggleLock,
    });
  }, [setLockControl, showLockInNavbar, isLocked, handleToggleLock]);

  useEffect(() => () => resetLockControl(), [resetLockControl]);

  const handleWizardGenerate = useCallback(async (
    generated: GeneratedSchedule & { scheduleSlotId?: string },
    updatedPlans: Array<{ id: string; location: string; lead: string; assistant: string }>
  ) => {
    const plansById = new Map(plans.map(plan => [plan.id, plan]));
    const slotId = generated.scheduleSlotId ?? wizardPreset?.slotId;
    const table: Partial<RotationTableData> = {
      ...generated,
      ...(slotId ? { scheduleSlotId: slotId } : {}),
      stations: generated.stations.map(station => {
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
        toast({
          title: "同步教案失敗",
          description: `找不到要同步的教案（ID: ${p.id}），請重新整理後再試。`,
          variant: "destructive",
        });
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
    if (wizardPreset && activeCampId) {
      pendingLinkRef.current = {
        campId: activeCampId,
        dayId: wizardPreset.dayId,
        slotId: wizardPreset.slotId,
        title: generated.title,
        day: generated.day,
        prevIds: new Set(tables.map((t) => t.id)),
      };
    }
    // 訂閱可能比存檔結果先到，所以要在送出前就記下「原本有哪些表」
    awaitingTable.current = { title: generated.title, day: generated.day, known: new Set(campTables.map(t => t.id)) };
    if (!await onAddTable(table, edits)) {
      pendingLinkRef.current = null;
      awaitingTable.current = null;
      return false;
    }

    toast({
      title: "闖關表排好了",
      description: updatedPlans.length > 0
        ? `已新增「${generated.title}」，改過的地點和關主也存回教案了。`
        : `已新增「${generated.title}」，要調整可以直接在表上改。`,
    });
    return true;
  }, [onAddTable, toast, plans, memberNicknames, nicknameIndex, wizardPreset, activeCampId, tables, campTables]);

  // 排完直接停在新表，就算排的不是目前看的那一天、或那天已經有別張表
  useEffect(() => {
    const awaiting = awaitingTable.current;
    if (!awaiting) return;
    const added = campTables.find(t => !awaiting.known.has(t.id) && t.title === awaiting.title && t.day === awaiting.day);
    if (!added) return;
    awaitingTable.current = null;
    handleSelectDay(added.day);
    setSelectedTableId(added.id);
  }, [campTables, handleSelectDay]);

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
      const detail = e instanceof Error && e.message ? e.message : "無法產生 Excel 檔案，請稍後再試。";
      toast({ title: "匯出 Excel 失敗", description: detail, variant: "destructive" });
    }
  }, [activeCampId, camps, plans, tables, toast, memberNicknames, nicknameIndex]);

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
    const handleHashChange = () => {
      const normalized = window.location.hash.replace('#', '').toLowerCase();
      if (normalized !== 'timer' && normalized !== 'tables' && normalized !== 'rotation' && normalized !== 'props') {
        return;
      }
      const next = resolveMainTabFromHash(window.location.hash);
      setActiveMainTab(prev => (prev === next ? prev : next));
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, [resolveMainTabFromHash]);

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
    const rawHash = window.location.hash;
    const normalizedHash = rawHash.replace('#', '').toLowerCase();
    const isTabHash =
      normalizedHash === 'timer' ||
      normalizedHash === 'tables' ||
      normalizedHash === 'rotation' ||
      normalizedHash === 'props';
    const nextHash = isTabHash ? '' : rawHash;
    const nextUrl = `${pathname}?${params.toString()}${nextHash}`;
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
        onClick={event => {
          if (document.activeElement instanceof HTMLElement && document.activeElement !== event.currentTarget) {
            document.activeElement.blur();
          }
          setPreview({ id: plan.id, trigger: event.currentTarget });
        }}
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

  // 只送出使用者修改的道具與欄位，交易內再讀取最新陣列。
  const editProps = (planId: string, op: PropPatchOp) => {
    if (isLocked || !plans.some(plan => plan.id === planId)) return;
    return updatePlanProps(planId, [op]);
  };

  const handleUpdatePropItem = (
    planId: string,
    propId: string,
    updates: Partial<PropItem>,
  ) => {
    const changes = { ...updates };
    delete changes.id;

    return editProps(planId, {
      type: "update",
      propId,
      changes,
    });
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

    void editProps(planId, { type: "add", item: newProp });
  };

  const handleDeletePropFromPlan = (planId: string, propId: string) => {
    void editProps(planId, { type: "remove", propId });
  };

  const activeCamp = camps.find(c => c.id === activeCampId);
  const effectiveSelectedTableId =
    selectedTableId ??
    (activeRotationWindow && (activeRotationWindow.table.day || "Day 1") === selectedDay
      ? activeRotationWindow.table.id
      : null);
  const activeTable = filteredTables.find(t => t.id === effectiveSelectedTableId) ?? filteredTables[0] ?? null;
  const handleExportGif = useCallback(async () => {
    if (isExportingGif || !activeTable || activeTable.rounds.length === 0) return;
    setIsExportingGif(true);
    try {
      const { exportRotationTableGif } = await import("@/lib/export-gif");
      await exportRotationTableGif(activeTable);
      toast({
        title: "已匯出跑關 GIF",
        description: `${activeTable.title || "輪站跑關表"}（共 ${activeTable.rounds.length} 輪）已下載完成。`,
      });
    } catch (error) {
      toast({
        title: "匯出跑關 GIF 失敗",
        description: error instanceof Error ? error.message : "請稍後再試一次。",
        variant: "destructive",
      });
    } finally {
      setIsExportingGif(false);
    }
  }, [activeTable, isExportingGif, toast]);
  const activeTableWindow = useMemo(
    () => (activeTable ? getRotationWindowForTable(schedule, activeTable) : null),
    [schedule, activeTable],
  );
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
      canUnlock={role === 'admin'}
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
        canUnlock={role === 'admin'}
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
    <div className="flex flex-col bg-background text-foreground relative font-sans min-h-[100dvh]">
      <div className="flex-1 min-w-0 w-full relative flex flex-col">
        <div className={cn("w-full pt-[calc(3.5rem+env(safe-area-inset-top))] md:pt-[calc(3.75rem+env(safe-area-inset-top))] pb-8 md:pb-12 flex-1 flex flex-col", activeMainTab === 'props' ? "px-0 pb-0" : "px-4 sm:px-6 md:px-8 lg:px-10")}>
          <Tabs value={activeMainTab} onValueChange={handleMainTabChange} className={cn("w-full flex flex-col items-stretch flex-1", activeMainTab === 'props' ? "space-y-0" : "space-y-4 sm:space-y-6")}>

            {activeMainTab === 'props' && (
            <ActionBar position="top" tone="plain" className="scrollbar-hide">
                <div data-testid="admin-action-bar" className="flex w-full items-center justify-between gap-1.5 sm:gap-3 flex-nowrap min-w-0">
                  
                  {/* Left Cluster: Contextual Props Tabs */}
                  <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0 flex-1">
                    <PropsTabs
                      value={activePropsTab}
                      isEn={isEn}
                      onChange={(tab) => {
                        commitActiveField();
                        setActivePropsTab(tab);
                        setEditingItemsCampId(null);
                      }}
                    />
                  </div>

                  {/* Right Cluster: Tools & Export */}
                  <div className="flex items-center gap-1 sm:gap-2 shrink-0 ml-auto">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-9 rounded-full bg-surface-container-high px-2.5 sm:px-3.5 font-headline text-xs tracking-normal hover:bg-surface-container-hover sm:text-[0.8125rem] gap-1.5 text-foreground cursor-pointer"
                          aria-label="匯出"
                          title="匯出"
                          data-testid="admin-export-trigger"
                        >
                          <FileDown className="h-3.5 w-3.5" />
                          <span className="hidden sm:inline">{isEn ? "Export" : "匯出"}</span>
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" sideOffset={6} className="w-44 rounded-2xl border border-foreground/10 bg-surface-container shadow-xl p-1.5 font-sans">
                        <DropdownMenuItem onSelect={handleExportExcel} className="cursor-pointer font-medium text-xs py-2 px-3 rounded-xl hover:bg-surface-container-high transition-colors">
                          {isEn ? "Export Excel (.xlsx)" : "匯出 Excel (.xlsx)"}
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={handlePrint} className="cursor-pointer font-medium text-xs py-2 px-3 rounded-xl hover:bg-surface-container-high transition-colors">
                          {isEn ? "Print" : "列印 / Print"}
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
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
                  dayOptions={dayOptions}
                  onSelectDay={handleSelectDay}
                  camps={camps}
                  activeCampId={activeCampId}
                  onUpdateCamp={onUpdateCamp}
                  schedule={schedule}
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
                            className="print-keep inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-surface-container px-3.5 text-xs font-medium text-foreground hover:bg-surface-container-high transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
                          >
                            <Calendar className="size-3.5 text-tonal-primary" aria-hidden="true" />
                            <span className="tabular-nums">{selectedDay}</span>
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="start" sideOffset={6} className="w-48 rounded-2xl border border-foreground/10 bg-surface-container shadow-xl p-1.5">
                          <div className="px-3 py-1 text-xs font-medium text-muted-foreground mb-0.5">
                            {isEn ? "Switch Day" : "切換日期"}
                          </div>
                          {dayOptions.map(d => {
                            const count = tables.filter(t => (t.day || "Day 1") === d).length;
                            const active = selectedDay === d;
                            return (
                              <DropdownMenuItem
                                key={d}
                                onSelect={() => {
                                  handleSelectDay(d);
                                }}
                                className={cn(
                                  "flex items-center justify-between rounded-xl px-3 py-2 text-xs cursor-pointer tabular-nums",
                                  active && "bg-tonal-primary-soft text-tonal-on-primary-soft font-semibold focus:bg-tonal-primary-soft focus:text-tonal-on-primary-soft",
                                )}
                              >
                                <span>{d}</span>
                                <span className={cn("text-xs", active ? "text-tonal-on-primary-soft/80" : "text-muted-foreground")}>
                                  {count > 0 ? (isEn ? `${count}` : `${count} 張`) : (isEn ? "None" : "尚無")}
                                </span>
                              </DropdownMenuItem>
                            );
                          })}
                        </DropdownMenuContent>
                      </DropdownMenu>
                      <span data-testid="rotation-active-title" className="truncate text-[17px] font-medium tracking-[-0.015em] text-foreground">
                        {activeTable?.title || (isEn ? "No schedule yet" : "尚未排程")}
                      </span>
                    </div>

                    {/* Signature Underline Tabs */}
                    <div role="group" aria-label="闖關表視圖" className="no-print inline-flex items-center gap-6 shrink-0">
                      {rotationViews.map(option => {
                        const active = view === option.id;
                        return (
                          <button
                            key={option.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() => setRotationView({ scope: viewScope, view: option.id })}
                            className={cn(
                              "relative min-h-11 min-w-11 py-1.5 text-sm whitespace-nowrap transition-transform duration-150 ease-camp-enter motion-safe:active:scale-[0.97] motion-reduce:transition-none cursor-pointer rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary",
                              active ? "font-semibold text-foreground" : "font-medium text-muted-foreground hover:text-foreground",
                            )}
                          >
                            <span>{isEn ? option.labelEn : option.label}</span>
                            {active && (
                              <m.span
                                layoutId="rotation-view-tab-desktop"
                                transition={prefersReducedMotion ? { duration: 0 } : M3_SPRING_DEFAULT_SPATIAL}
                                aria-hidden="true"
                                className="absolute bottom-0 inset-x-0 h-[2.5px] rounded-full bg-tonal-primary"
                              />
                            )}
                          </button>
                        );
                      })}
                    </div>

                    <div className="no-print flex items-center justify-end gap-2 min-w-[200px]">
                      {role === 'admin' && !tableReadOnly && (
                        <TonalPillButton
                          data-testid="rotation-open-wizard"
                          variant="primary"
                          size="sm"
                          onClick={() => setIsWizardOpen(true)}
                        >
                          <Zap className="size-3.5 fill-current shrink-0" aria-hidden="true" />
                          <span>{isEn ? "One-Tap Schedule" : "一鍵排關"}</span>
                        </TonalPillButton>
                      )}

                      {(!compactTable || role === 'admin') && (
                        <DropdownMenu modal={false}>
                          <DropdownMenuTrigger asChild>
                            <TonalPillButton
                              variant="tonal"
                              size="icon"
                              title={isEn ? "More & Export" : "更多與匯出"}
                              aria-label={isEn ? "More & Export" : "更多與匯出"}
                              data-testid="admin-export-trigger"
                            >
                              <MoreHorizontal className="size-4" aria-hidden="true" />
                            </TonalPillButton>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" sideOffset={6} className="w-48 rounded-2xl border border-foreground/10 bg-surface-container shadow-xl p-1.5">
                            <div className="px-3 py-1 text-xs font-medium text-muted-foreground mb-0.5">
                              {isEn ? "Table Actions" : "表格操作"}
                            </div>
                            {role === 'admin' && !tableReadOnly && (
                              <>
                                <DropdownMenuItem onSelect={() => onAddTable(selectedDay)} className="cursor-pointer gap-2 rounded-xl px-3 py-2 text-xs">
                                  <Plus className="size-3.5" aria-hidden="true" /> {isEn ? "New Blank Table" : "新增空白表"}
                                </DropdownMenuItem>
                                {activeTable && view === "full" && (
                                  <DropdownMenuItem onSelect={() => setTableSettingsTrigger((n) => n + 1)} className="cursor-pointer gap-2 rounded-xl px-3 py-2 text-xs">
                                    <Settings2 className="size-3.5" aria-hidden="true" /> {isEn ? "Table Settings" : "表格設定／改名"}
                                  </DropdownMenuItem>
                                )}
                                <DropdownMenuItem data-testid="rotation-undo" onSelect={() => onUndoTable?.()} disabled={!canUndoTable} className="cursor-pointer gap-2 rounded-xl px-3 py-2 text-xs">
                                  <Undo2 className="size-3.5" aria-hidden="true" /> {isEn ? "Undo" : "復原 (Undo)"}
                                </DropdownMenuItem>
                                <DropdownMenuItem data-testid="rotation-redo" onSelect={onRedoTable} disabled={!canRedoTable} className="cursor-pointer gap-2 rounded-xl px-3 py-2 text-xs">
                                  <Redo2 className="size-3.5" aria-hidden="true" /> {isEn ? "Redo" : "重做 (Redo)"}
                                </DropdownMenuItem>
                                <div className="my-1 mx-2 h-px bg-foreground/[0.08]" />
                              </>
                            )}
                            <DropdownMenuItem onSelect={handleExportExcel} className="cursor-pointer gap-2 rounded-xl px-3 py-2 text-xs">
                              <FileDown className="size-3.5" aria-hidden="true" /> {isEn ? "Export Excel (.xlsx)" : "匯出 Excel (.xlsx)"}
                            </DropdownMenuItem>
                            {activeTable && activeTable.rounds.length > 0 && (
                              <DropdownMenuItem
                                disabled={isExportingGif}
                                onSelect={() => void handleExportGif()}
                                className="cursor-pointer gap-2 rounded-xl px-3 py-2 text-xs"
                              >
                                <Film className="size-3.5" aria-hidden="true" />
                                {isExportingGif ? (isEn ? "Generating GIF…" : "產生跑關 GIF 中…") : (isEn ? "Export Rotation GIF" : "匯出跑關 GIF")}
                              </DropdownMenuItem>
                            )}
                            <DropdownMenuItem onSelect={handlePrint} className="cursor-pointer gap-2 rounded-xl px-3 py-2 text-xs">
                              <TableIcon className="size-3.5" aria-hidden="true" /> {isEn ? "Print" : "列印 / Print"}
                            </DropdownMenuItem>
                            {role === 'admin' && !tableReadOnly && activeTable && view === "full" && (
                              <>
                                <div className="my-1 mx-2 h-px bg-foreground/[0.08]" />
                                <DropdownMenuItem
                                  data-testid="rotation-delete-table"
                                  onSelect={() => setTableDeleteTrigger((n) => n + 1)}
                                  className="cursor-pointer gap-2 rounded-xl px-3 py-2 text-xs text-rose-600 focus:bg-rose-500/10 focus:text-rose-600 dark:text-rose-400 dark:focus:text-rose-300"
                                >
                                  <Trash2 className="size-3.5" aria-hidden="true" /> {isEn ? "Delete Table" : "刪除這張闖關表"}
                                </DropdownMenuItem>
                              </>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}
                    </div>
                  </div>

                  {/* Mobile */}
                  <div className="md:hidden space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        aria-label={isEn ? "Switch day or rotation table" : "切換日期與闖關表"}
                        onClick={() => setIsTablePickerOpen(true)}
                        className="print-keep inline-flex h-10 min-w-0 max-w-full flex-1 items-center gap-1.5 rounded-full bg-surface-container px-3 text-left text-foreground hover:bg-surface-container-high select-none cursor-pointer transition-[transform,background-color] duration-150 ease-out motion-safe:active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary motion-reduce:transition-none"
                      >
                        <Calendar className="size-3.5 shrink-0 text-tonal-primary" aria-hidden="true" />
                        <span className="shrink-0 text-xs font-semibold tabular-nums">{selectedDay}</span>
                        <span aria-hidden="true" className="shrink-0 text-xs text-muted-foreground/60">·</span>
                        <span data-testid="mobile-rotation-title" className="min-w-0 flex-1 truncate text-xs font-medium text-foreground">
                          {activeTable?.title || (isEn ? "No schedule yet" : "尚未排程")}
                        </span>
                        {filteredTables.length > 1 && (
                          <span className="shrink-0 rounded-full bg-surface-container-high px-1.5 py-0.5 text-xs font-medium tabular-nums text-muted-foreground">
                            {Math.max(1, filteredTables.findIndex((t) => t.id === activeTable?.id) + 1)}/{filteredTables.length}
                          </span>
                        )}
                        <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                      </button>

                      <div className="no-print flex items-center gap-1.5 shrink-0">
                        {role === 'admin' && !tableReadOnly && (
                          <TonalPillButton
                            data-testid="mobile-rotation-wizard"
                            variant="primary"
                            size="sm"
                            onClick={() => setIsWizardOpen(true)}
                            className="h-10 px-3.5"
                          >
                            <Zap className="size-3.5 fill-current" aria-hidden="true" />
                            <span>{isEn ? "One-Tap Schedule" : "一鍵排關"}</span>
                          </TonalPillButton>
                        )}
                        {(!compactTable || role === 'admin') && (
                          <TonalPillButton
                            variant="tonal"
                            size="icon"
                            className="h-10 w-10"
                            aria-label={isEn ? "More & Export" : "更多與匯出"}
                            onClick={() => setIsMobileMoreOpen(true)}
                          >
                            <MoreHorizontal className="size-4" aria-hidden="true" />
                          </TonalPillButton>
                        )}
                      </div>
                    </div>

                    <div role="group" aria-label="闖關表視圖" className="no-print grid grid-cols-3 border-b border-foreground/[0.08]">
                      {rotationViews.map(option => {
                        const active = view === option.id;
                        return (
                          <button
                            key={option.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() => setRotationView({ scope: viewScope, view: option.id })}
                            className={cn(
                              "relative min-h-[44px] py-2 text-center text-sm whitespace-nowrap select-none transition-[color,transform,opacity] duration-150 ease-out active:scale-[0.97] active:opacity-75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary motion-reduce:transition-none cursor-pointer",
                              active ? "font-semibold text-foreground" : "font-medium text-muted-foreground",
                            )}
                          >
                            <span>{isEn ? option.labelEn : option.label}</span>
                            {active && (
                              <m.span
                                layoutId="rotation-view-tab-mobile"
                                transition={prefersReducedMotion ? { duration: 0 } : M3_SPRING_DEFAULT_SPATIAL}
                                aria-hidden="true"
                                className="absolute bottom-0 inset-x-5 h-[2.5px] rounded-full bg-tonal-primary"
                              />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Multi-Table Switcher Strip (desktop only; mobile switches inside unified picker BottomSheet) */}
                {filteredTables.length > 1 && (
                  <div
                    ref={attachRotationScrollCue}
                    className="no-print mx-auto hidden md:flex w-full max-w-[960px] items-center gap-1.5 overflow-x-auto no-scrollbar overscroll-x-contain py-1 px-1"
                  >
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
                            "h-11 md:h-8 shrink-0 rounded-full px-3.5 text-xs font-medium whitespace-nowrap transition-transform duration-150 ease-camp-enter motion-safe:active:scale-[0.96] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary motion-reduce:transition-none cursor-pointer",
                            active
                              ? "bg-tonal-primary text-tonal-on-primary"
                              : "bg-surface-container text-muted-foreground hover:bg-surface-container-high hover:text-foreground",
                          )}
                        >
                          {item.title || "闖關表"}
                        </button>
                      );
                    })}
                  </div>
                )}

                {activeTable && view === "station" ? (
                  <StationRotationView
                    key={teamPreferenceKey}
                    tables={activeTables}
                    plans={plans}
                    initialRoundIndex={initialRoundIndex}
                    whistleRule={activeTableWindow?.whistleRule}
                    transitionCue={activeTableWindow?.transitionCue}
                  />
                ) : activeTable && view === "team" ? (
                  <TeamRotationView
                    key={teamPreferenceKey}
                    tables={activeTables}
                    storageKey={teamPreferenceKey}
                    initialRoundIndex={initialRoundIndex}
                    whistleRule={activeTableWindow?.whistleRule}
                    transitionCue={activeTableWindow?.transitionCue}
                  />
                ) : activeTable ? (
                  <AdminRotationTable
                    key={activeTable.id}
                    table={activeTable}
                    plans={plans}
                    isReadOnly={tableReadOnly}
                    canUnlock={role === "admin"}
                    initialRoundIndex={initialRoundIndex}
                    settingsTrigger={tableSettingsTrigger}
                    deleteTrigger={tableDeleteTrigger}
                    onUpdate={(updates) => onUpdateTable(activeTable.id, updates)}
                    onUndo={onUndoTable}
                    onDelete={async () => {
                      const tableId = activeTable.id;
                      const tableTitle = activeTable.title || (isEn ? "Untitled table" : "未命名闖關表");
                      const entryId = await onDeleteTable(tableId);
                      if (entryId === null) return;
                      toast({
                        title: isEn ? `Deleted "${tableTitle}"` : `已刪除「${tableTitle}」`,
                        action: onUndoTable ? (
                          <ToastAction altText={isEn ? "Undo" : "復原"} onClick={() => onUndoTable(entryId)}>
                            {isEn ? "Undo" : "復原"}
                          </ToastAction>
                        ) : undefined,
                      });
                    }}
                  />
                ) : (
                  <TonalCard className="mx-auto w-full max-w-md px-6 py-14 text-center space-y-4">
                    <h2 className="text-lg font-medium text-foreground">
                      {isEn ? `No rotation table for ${selectedDay}` : `${selectedDay} 沒有闖關表`}
                    </h2>
                    {daysWithTables.length > 0 ? (
                      <div className="space-y-2.5">
                        <p className="text-sm text-muted-foreground">{isEn ? "Days with a table" : "這幾天有表"}</p>
                        <div data-testid="rotation-days-with-tables" className="flex flex-wrap justify-center gap-2">
                          {daysWithTables.map((day) => (
                            <TonalPillButton
                              key={day}
                              variant="tonal"
                              className="h-11 px-5 tabular-nums"
                              onClick={() => handleSelectDay(day)}
                            >
                              {day}
                            </TonalPillButton>
                          ))}
                        </div>
                      </div>
                    ) : (
                      <p className="text-sm text-muted-foreground leading-relaxed">
                        {!tableReadOnly && view === "full"
                          ? "按「一鍵排關」選好活動就能排出闖關表，也可以從空白表自己填。"
                          : (isEn ? "The activity team hasn't published a schedule yet." : "活動組還沒有發布排程。")}
                      </p>
                    )}
                    {!tableReadOnly && view === "full" && (
                      <div className="flex items-center justify-center gap-2 pt-1">
                        <TonalPillButton
                          variant="primary"
                          size="sm"
                          onClick={() => setIsWizardOpen(true)}
                        >
                          <Zap className="size-3.5 fill-current" aria-hidden="true" />
                          <span>一鍵排關</span>
                        </TonalPillButton>
                        <TonalPillButton
                          variant="tonal"
                          size="sm"
                          onClick={() => onAddTable(selectedDay)}
                        >
                          <Plus className="size-3.5" aria-hidden="true" />
                          <span>空白表</span>
                        </TonalPillButton>
                      </div>
                    )}
                  </TonalCard>
                )}
              </TabsContent>

              <TabsContent value="props" className="m-0 data-[state=active]:flex flex-col flex-1 min-h-0 pb-[calc(5.5rem+env(safe-area-inset-bottom))] route-enter">
                <ReflowZoom className="w-full flex-1 flex flex-col" isEn={isEn}>
                  {activePropsTab === 'activity' && renderPurchaseList("activity", activityGroups)}
                  {activePropsTab === 'teaching' && renderPurchaseList("teaching", teachingGroups)}
                  {activePropsTab === 'all-props' && renderConfirmList()}
                </ReflowZoom>
              </TabsContent>
            </div>
          </Tabs>
        </div>
      </div>

      {previewPlan && preview && (
        <PlanPreviewDialog
          key={previewPlan.id}
          plan={previewPlan}
          group={findPlanGroup(previewPlan) ?? groups.find(group => group.slug === resolvePlanMainType(previewPlan))}
          trigger={preview.trigger}
          onClose={() => setPreview(null)}
        />
      )}

      {/* Mobile Unified Day & Table Picker BottomSheet */}
      <BottomSheet
        open={isTablePickerOpen}
        onClose={() => setIsTablePickerOpen(false)}
        ariaLabel={isEn ? "Switch day and rotation table" : "切換日期與闖關表"}
      >
        <div className="space-y-4 pb-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-foreground">
              {isEn ? "Day & Table" : "切換日期與闖關表"}
            </h2>
          </div>

          <div className="grid grid-cols-5 gap-1.5">
            {dayOptions.map((d) => {
              const count = campTables.filter((t) => (t.day || "Day 1") === d).length;
              const active = selectedDay === d;
              return (
                <button
                  key={d}
                  type="button"
                  aria-pressed={active}
                  onClick={() => handleSelectDay(d)}
                  className={cn(
                    "relative flex h-12 flex-col items-center justify-center rounded-2xl text-xs font-medium tabular-nums cursor-pointer transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary motion-reduce:transition-none",
                    active
                      ? "bg-tonal-primary-soft font-semibold text-tonal-on-primary-soft"
                      : "bg-surface-container-high text-foreground hover:bg-surface-container-hover",
                  )}
                >
                  <span>{d.replace("Day ", "D")}</span>
                  <span className={cn("text-xs leading-none mt-0.5", active ? "text-tonal-on-primary-soft/80" : "text-muted-foreground")}>
                    {count > 0 ? `${count}` : "—"}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="space-y-1.5">
            <div className="px-1 text-xs font-medium text-muted-foreground tabular-nums">
              {isEn ? `${selectedDay} Tables (${filteredTables.length})` : `${selectedDay} 的闖關表 (${filteredTables.length})`}
            </div>
            {filteredTables.length > 0 ? (
              <div className="space-y-1.5">
                {filteredTables.map((item) => {
                  const active = activeTable?.id === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        setSelectedTableId(item.id);
                        setIsTablePickerOpen(false);
                      }}
                      className={cn(
                        "flex min-h-12 w-full items-center justify-between gap-2 rounded-2xl px-4 py-2.5 text-left text-sm cursor-pointer transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary motion-reduce:transition-none",
                        active
                          ? "bg-tonal-primary-soft font-semibold text-tonal-on-primary-soft"
                          : "bg-surface-container-high text-foreground hover:bg-surface-container-hover",
                      )}
                    >
                      <span className="min-w-0 flex-1 truncate">{item.title || (isEn ? "Untitled table" : "未命名闖關表")}</span>
                      <span className="shrink-0 text-xs font-normal tabular-nums text-muted-foreground">
                        {item.stations.length} 關 · {item.rounds.length} 輪
                      </span>
                      {active && <Check className="size-4 shrink-0" aria-hidden="true" />}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-2xl bg-surface-container-high/60 px-4 py-5 text-center space-y-3">
                <p className="text-xs text-muted-foreground">
                  {isEn ? `No rotation table on ${selectedDay}` : `${selectedDay} 目前沒有闖關表`}
                </p>
                {role === "admin" && !tableReadOnly && (
                  <div className="flex items-center justify-center gap-2">
                    <TonalPillButton
                      variant="primary"
                      size="sm"
                      className="h-10 px-4"
                      onClick={() => {
                        setIsTablePickerOpen(false);
                        setIsWizardOpen(true);
                      }}
                    >
                      <Zap className="size-3.5 fill-current" aria-hidden="true" />
                      <span>一鍵排關</span>
                    </TonalPillButton>
                    <TonalPillButton
                      variant="tonal"
                      size="sm"
                      className="h-10 px-4"
                      onClick={() => {
                        setIsTablePickerOpen(false);
                        void onAddTable(selectedDay);
                      }}
                    >
                      <Plus className="size-3.5" aria-hidden="true" />
                      <span>新增空白表</span>
                    </TonalPillButton>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </BottomSheet>

      {/* Mobile Unified More Actions BottomSheet */}
      <BottomSheet
        open={isMobileMoreOpen}
        onClose={() => setIsMobileMoreOpen(false)}
        ariaLabel={isEn ? "Table actions and export" : "表格操作與匯出"}
      >
        <div className="space-y-1.5 pb-3">
          <h2 className="px-1 pb-1.5 text-base font-semibold text-foreground">
            {isEn ? "More Actions" : "表格操作與匯出"}
          </h2>

          {role === "admin" && !tableReadOnly && (
            <>
              <button
                type="button"
                onClick={() => {
                  setIsMobileMoreOpen(false);
                  void onAddTable(selectedDay);
                }}
                className="flex min-h-12 w-full items-center gap-3 rounded-2xl px-4 text-left text-sm font-medium text-foreground hover:bg-surface-container-high cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
              >
                <Plus className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span>{isEn ? "New Blank Table" : "新增空白表"}</span>
              </button>
              {activeTable && view === "full" && (
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileMoreOpen(false);
                    setTableSettingsTrigger((n) => n + 1);
                  }}
                  className="flex min-h-12 w-full items-center gap-3 rounded-2xl px-4 text-left text-sm font-medium text-foreground hover:bg-surface-container-high cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
                >
                  <Settings2 className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <span>{isEn ? "Table Settings & Rename" : "表格設定／重新命名"}</span>
                </button>
              )}
              <button
                type="button"
                disabled={!canUndoTable}
                onClick={() => {
                  setIsMobileMoreOpen(false);
                  onUndoTable?.();
                }}
                className="flex min-h-12 w-full items-center gap-3 rounded-2xl px-4 text-left text-sm font-medium text-foreground hover:bg-surface-container-high disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
              >
                <Undo2 className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span>{isEn ? "Undo" : "復原 (Undo)"}</span>
              </button>
              <button
                type="button"
                disabled={!canRedoTable}
                onClick={() => {
                  setIsMobileMoreOpen(false);
                  onRedoTable?.();
                }}
                className="flex min-h-12 w-full items-center gap-3 rounded-2xl px-4 text-left text-sm font-medium text-foreground hover:bg-surface-container-high disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
              >
                <Redo2 className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span>{isEn ? "Redo" : "重做 (Redo)"}</span>
              </button>
              <div className="my-1.5 mx-2 h-px bg-foreground/[0.08]" />
            </>
          )}

          <button
            type="button"
            onClick={() => {
              setIsMobileMoreOpen(false);
              void handleExportExcel();
            }}
            className="flex min-h-12 w-full items-center gap-3 rounded-2xl px-4 text-left text-sm font-medium text-foreground hover:bg-surface-container-high cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
          >
            <FileDown className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span>{isEn ? "Export Excel (.xlsx)" : "匯出 Excel (.xlsx)"}</span>
          </button>
          {activeTable && activeTable.rounds.length > 0 && (
            <button
              type="button"
              disabled={isExportingGif}
              onClick={() => {
                setIsMobileMoreOpen(false);
                void handleExportGif();
              }}
              className="flex min-h-12 w-full items-center gap-3 rounded-2xl px-4 text-left text-sm font-medium text-foreground hover:bg-surface-container-high disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
            >
              <Film className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span>{isExportingGif ? (isEn ? "Generating GIF…" : "產生跑關 GIF 中…") : (isEn ? "Export Rotation GIF" : "匯出跑關 GIF")}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setIsMobileMoreOpen(false);
              handlePrint();
            }}
            className="flex min-h-12 w-full items-center gap-3 rounded-2xl px-4 text-left text-sm font-medium text-foreground hover:bg-surface-container-high cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
          >
            <TableIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <span>{isEn ? "Print" : "列印 / Print"}</span>
          </button>

          {role === "admin" && !tableReadOnly && activeTable && view === "full" && (
            <>
              <div className="my-1.5 mx-2 h-px bg-foreground/[0.08]" />
              <button
                type="button"
                data-testid="rotation-delete-table-mobile"
                onClick={() => {
                  setIsMobileMoreOpen(false);
                  setTableDeleteTrigger((n) => n + 1);
                }}
                className="flex min-h-12 w-full items-center gap-3 rounded-2xl px-4 text-left text-sm font-semibold text-rose-600 hover:bg-rose-500/10 cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 dark:text-rose-400"
              >
                <Trash2 className="size-4 shrink-0" aria-hidden="true" />
                <span>{isEn ? "Delete This Table" : "刪除這張闖關表"}</span>
              </button>
            </>
          )}
        </div>
      </BottomSheet>

      {/* Smart Rotation Wizard Modal */}
      {isWizardOpen && (
        <SmartRotationWizardModal
          isOpen={isWizardOpen}
          onClose={() => {
            setIsWizardOpen(false);
            setWizardPreset(null);
          }}
          plans={plans}
          tables={campTables}
          defaultDay={selectedDay}
          presetFromSlot={wizardPreset}
          onGenerate={handleWizardGenerate}
        />
      )}
    </div>
  );
}
