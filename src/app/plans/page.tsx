"use client";

import { LogoLoader } from "@/components/LogoLoader";
import { CollectionLoadError } from "@/components/CollectionLoadError";
import { usePlans } from "@/hooks/use-plans";
import { accessibleCamps } from "@/lib/camp-access";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useAuth } from "@/hooks/use-account";
import {
  planPersonalRelationship,
  withPersonnelNames,
  type PlanPersonalRelationship,
} from "@/lib/plan-personnel";
import {
  useState,
  useMemo,
  useEffect,
  useRef,
  useCallback,
  startTransition,
} from "react";
import { lightFormat as format } from "date-fns/lightFormat";
import {
  Plus,
  FileText,
  LayoutGrid,
  List,
  Clock,
  Filter,
  ArrowUp,
  ArrowDown,
  Download,
  MoreHorizontal,
  Trash2,
  Users,
  Lock,
  Search,
  Kanban,
  X,
  SlidersHorizontal,
  ChevronDown,
  Star,
  Check,
  Package2,
  Dices,
} from "lucide-react";
import { useMascotStore } from "@/store/mascot-store";
import {
  PageHeader,
  TonalCard,
  TonalPillButton,
  BottomSheet,
} from "@/components/ui/studio-primitives";
import { cn, getUnifiedGroupBadgeParams, getCampYear } from "@/lib/utils";
import { m, useReducedMotion } from "framer-motion";
import { M3_SPRING_DEFAULT_SPATIAL, M3_SPRING_FAST_SPATIAL } from "@/lib/m3-motion";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/lib/i18n-context";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { LessonPlan } from "@/types/plan";
import { useOverviewPreferences, type OverviewPreferences } from "./overview-preferences";
import { PlanListRow, useDesktopList, planTableColumns } from "./PlanListRow";

const normalizeKey = (value?: string | null) => (value || "").trim().toLowerCase();
const toPlainText = (value?: string | null) =>
  (value || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/[`*_~#>[\]()!]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const getPlanDisplayName = (plan: LessonPlan) =>
  toPlainText(plan.activityName) || "未命名文件";
const getPlanDisplayCategory = (plan: LessonPlan) =>
  toPlainText(plan.scheduledName) || "無分類";

const mapCategoryToSlug = (value?: string | null) => {
  const key = normalizeKey(value);
  if (key === "teaching" || key === "教學" || key === "teachinggroup" || key === "teaching-group") {
    return "teaching";
  }
  if (key === "activity" || key === "活動" || key === "activitygroup" || key === "activity-group") {
    return "activity";
  }
  return key;
};

const personalPriority: Record<PlanPersonalRelationship, number> = {
  lead: 0,
  draft: 0,
  assistant: 1,
  participant: 2,
};
const savedGroupPriority = 3;
const inferredGroupPriority = 4;
const otherPlanPriority = 5;

const MENU_CONTENT_CLASS =
  "rounded-2xl bg-surface-container border border-foreground/10 shadow-xl p-1.5 z-50";
const MENU_ITEM_CLASS =
  "cursor-pointer text-[13px] py-2 px-3 rounded-xl flex items-center gap-2 focus:bg-surface-container-high hover:bg-surface-container-high transition-colors";

type MobileSheetType = null | "camp" | "add" | "options" | "export";

// Keep native Radix activation and focus management, but build the portal and
// the full list of group actions only when the user first opens this menu.
function PlanActionsMenu({ id, children }: { id: string; children: () => React.ReactNode }) {
  const [opened, setOpened] = useState(false);
  return (
    <div className="relative z-10" onClick={(e) => e.stopPropagation()}>
      <DropdownMenu onOpenChange={(open) => { if (open) setOpened(true); }}>
        <DropdownMenuTrigger asChild>
          <button
            data-testid={`plan-actions-${id}`}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
            className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-surface-container-high hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary md:h-8 md:w-8"
            aria-label="教案操作"
          >
            <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
          </button>
        </DropdownMenuTrigger>
        {opened && children()}
      </DropdownMenu>
    </div>
  );
}

export default function PlansOverview() {
  const desktopList = useDesktopList();
  const prefersReducedMotion = useReducedMotion();
  const { role, member, memberNicknames, nicknameIndex, memberDirectoryReady } = useAuth();
  const {
    plans,
    isLoading,
    plansReady,
    plansError,
    addPlan,
    groups,
    setActivePlanId,
    activeCampId,
    setActiveCampId,
    defaultCampId,
    camps,
    deletePlan,
    updatePlan,
  } = usePlans();
  const { language, t } = useTranslation();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { toast } = useToast();
  const activeCamp = camps.find((c) => c.id === activeCampId);
  const isAdmin = role === "admin";

  const visibleCamps = useMemo(() => accessibleCamps(camps, role), [camps, role]);

  const defaultCamp = useMemo(
    () => camps.find((c) => c.id === defaultCampId) || null,
    [camps, defaultCampId],
  );

  const yearsWithCamps = useMemo(() => {
    const map = new Map<string, typeof camps>();
    visibleCamps.forEach((camp) => {
      const yr = getCampYear(camp);
      if (!map.has(yr)) map.set(yr, []);
      map.get(yr)!.push(camp);
    });
    const sortedYears = Array.from(map.keys()).sort((a, b) => b.localeCompare(a));
    return { map, sortedYears };
  }, [visibleCamps]);

  const currentYear = useMemo(
    () =>
      activeCamp
        ? getCampYear(activeCamp)
        : yearsWithCamps.sortedYears[0] || new Date().getFullYear().toString(),
    [activeCamp, yearsWithCamps.sortedYears],
  );

  const isViewingOtherProject = !!(
    defaultCampId &&
    activeCampId &&
    activeCampId !== defaultCampId
  );

  const [preferences, updatePreferences] = useOverviewPreferences(
    activeCampId,
    member?.uid,
    role,
  );
  const { viewType, searchQuery, sortBy, sortDirection } = preferences;
  const setViewType = (nextView: OverviewPreferences["viewType"]) => {
    hasSwitchedViewRef.current = true;
    updatePreferences({ viewType: nextView });
  };
  const setSearchQuery = (nextQuery: string) =>
    updatePreferences({ searchQuery: nextQuery });

  const [isAdding, setIsAdding] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null);
  const [deleteInput, setDeleteInput] = useState("");
  const [isBatchDownloading, setIsBatchDownloading] = useState(false);
  const [isDownloadMenuOpen, setIsDownloadMenuOpen] = useState(false);
  const [mobileSheet, setMobileSheet] = useState<MobileSheetType>(null);
  const [swipeDirection, setSwipeDirection] = useState<1 | -1>(1);
  const hasSwitchedViewRef = useRef(false);
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);
  const tabRefs = useRef<{ [key: string]: HTMLButtonElement | null }>({});
  const prefetchedPlansRef = useRef<Set<string>>(new Set());
  const deleteInputRef = useRef<HTMLInputElement>(null);
const searchInputRef = useRef<HTMLInputElement>(null);

  const prefetchPlan = useCallback(
    (id: string) => {
      if (prefetchedPlansRef.current.has(id)) return;
      prefetchedPlansRef.current.add(id);
      router.prefetch(`/plans/${encodeURIComponent(id)}`);
    },
    [router],
  );

  const handleSortClick = (nextSortBy: OverviewPreferences["sortBy"]) => {
    if (nextSortBy === "smart") {
      updatePreferences({ sortBy: "smart", sortDirection: "desc" });
      return;
    }
    const direction =
      sortBy === nextSortBy
        ? sortDirection === "asc"
          ? "desc"
          : "asc"
        : nextSortBy === "updatedAt"
          ? "desc"
          : "asc";
    updatePreferences({ sortBy: nextSortBy, sortDirection: direction });
  };

  const groupOrder = useMemo(() => ["all", ...groups.map((g) => g.slug)], [groups]);

  const personnelByPlan = useMemo(
    () =>
      new Map(
        plans.map((plan) => [
          plan.id,
          withPersonnelNames(plan, memberNicknames, nicknameIndex, memberDirectoryReady).members,
        ]),
      ),
    [plans, memberNicknames, nicknameIndex, memberDirectoryReady],
  );
  const getPlanDisplayMembers = (plan: LessonPlan) => personnelByPlan.get(plan.id) ?? "";
  const exportPersonnel = useCallback(
    (plan: LessonPlan) => withPersonnelNames(plan, memberNicknames, nicknameIndex),
    [memberNicknames, nicknameIndex],
  );

  const { groupByPlan, groupCounts } = useMemo(() => {
    const resolvePlanGroup = (plan: LessonPlan) => {
      const key = normalizeKey(plan.groupId);
      const direct = groups.find((g) => g.id === plan.groupId || normalizeKey(g.slug) === key);
      if (direct) return direct;
      if (key) return null;
      const fallback = mapCategoryToSlug(plan.category);
      return groups.find((g) => normalizeKey(g.slug) === fallback) ?? null;
    };

    const nextGroupByPlan = new Map<string, (typeof groups)[number] | null>();
    const nextGroupCounts = new Map<string, number>();
    for (const plan of plans) {
      const group = resolvePlanGroup(plan);
      nextGroupByPlan.set(plan.id, group);
      if (group) nextGroupCounts.set(group.slug, (nextGroupCounts.get(group.slug) ?? 0) + 1);
    }
    return { groupByPlan: nextGroupByPlan, groupCounts: nextGroupCounts };
  }, [plans, groups]);

  const getPlanGroup = useCallback(
    (plan: LessonPlan) => groupByPlan.get(plan.id) ?? null,
    [groupByPlan],
  );

  const smartRanks = useMemo(() => {
    const ranks = new Map<string, number>();
    if (sortBy !== "smart" || !member || !activeCampId) return ranks;

    const campPlans = plans.filter((plan) => plan.campId === activeCampId);
    const assignedGroups = new Set<string>();
    for (const plan of campPlans) {
      const relationship = planPersonalRelationship(plan, member.uid, nicknameIndex);
      if (relationship) ranks.set(plan.id, personalPriority[relationship]);
      if (relationship === "lead") {
        const groupId = getPlanGroup(plan)?.id;
        if (groupId) assignedGroups.add(groupId);
      }
    }

    const savedGroupIds = new Set(member.campGroups?.[activeCampId]);
    const inferredGroupId = assignedGroups.size === 1 ? [...assignedGroups][0] : undefined;
    for (const plan of campPlans) {
      if (ranks.has(plan.id)) continue;
      const groupId = getPlanGroup(plan)?.id;
      if (!groupId) continue;
      if (savedGroupIds.has(groupId)) ranks.set(plan.id, savedGroupPriority);
      else if (groupId === inferredGroupId) ranks.set(plan.id, inferredGroupPriority);
    }
    return ranks;
  }, [plans, getPlanGroup, sortBy, activeCampId, member, nicknameIndex]);

  const groupParam = searchParams.get("group");
  const resolveGroup = (value: string) =>
    normalizeKey(value) === "all"
      ? "all"
      : groups.find((group) => normalizeKey(group.slug) === normalizeKey(value))?.slug;
  const linkedGroup = groupParam === null ? undefined : resolveGroup(groupParam);
  const filterGroup =
    (groupParam === null ? resolveGroup(preferences.filterGroup) : linkedGroup) ?? "all";

  const openDraw = useMascotStore((s) => s.openDraw);

  useEffect(() => {
    if (linkedGroup) updatePreferences({ filterGroup: linkedGroup });
  }, [linkedGroup, updatePreferences]);

  const setFilterGroup = (group: string) => {
    updatePreferences({ filterGroup: group });
    if (groupParam !== null && linkedGroup !== group) {
      const url = new URL(window.location.href);
      url.searchParams.set("group", group);
      window.history.replaceState(null, "", url);
    }
  };

  useEffect(() => {
    const el = tabRefs.current[filterGroup];
    if (el) {
      el.scrollIntoView({
        behavior: prefersReducedMotion ? "instant" : "smooth",
        block: "nearest",
        inline: "center",
      });
    }
  }, [filterGroup, prefersReducedMotion]);

  const switchGroupByDirection = (direction: 1 | -1) => {
    if (groupOrder.length <= 1) return;
    const currentIndex = groupOrder.indexOf(filterGroup);
    const safeIndex = currentIndex >= 0 ? currentIndex : 0;
    const nextIndex = safeIndex + direction;
    if (nextIndex < 0 || nextIndex >= groupOrder.length) return;
    hasSwitchedViewRef.current = true;
    setSwipeDirection(direction);
    setFilterGroup(groupOrder[nextIndex]);
  };

  const handleSwipeStart = (e: React.TouchEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (
      target.closest(".action-bar-container") ||
      target.closest(".plans-mobile-bar") ||
      target.closest("input") ||
      target.closest("textarea") ||
      target.closest(".group-tabs-scroll")
    ) {
      swipeStartRef.current = null;
      return;
    }
    const touch = e.touches[0];
    swipeStartRef.current = { x: touch.clientX, y: touch.clientY };
  };

  const handleSwipeEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    if (viewType === "board") {
      swipeStartRef.current = null;
      return;
    }
    const target = e.target as HTMLElement;
    if (
      target.closest(".action-bar-container") ||
      target.closest(".plans-mobile-bar") ||
      target.closest("input") ||
      target.closest("textarea") ||
      target.closest(".group-tabs-scroll")
    ) {
      swipeStartRef.current = null;
      return;
    }
    const start = swipeStartRef.current;
    if (!start) return;

    const touch = e.changedTouches[0];
    const deltaX = touch.clientX - start.x;
    const deltaY = touch.clientY - start.y;

    if (Math.abs(deltaX) > 40 && Math.abs(deltaX) > Math.abs(deltaY) * 1.3) {
      switchGroupByDirection(deltaX < 0 ? 1 : -1);
    }

    swipeStartRef.current = null;
  };

  const filteredPlans = useMemo(() => {
    let result = plans;
    if (filterGroup !== "all") {
      const target = normalizeKey(filterGroup);
      result = result.filter((p) => {
        const groupIdKey = normalizeKey(p.groupId);
        const group = getPlanGroup(p);
        if (group && normalizeKey(group.slug) === target) return true;
        if (groupIdKey) return groupIdKey === target;
        return mapCategoryToSlug(p.category) === target;
      });
    }
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      result = result.filter((p) => {
        const group = getPlanGroup(p);
        return (
          toPlainText(p.activityName).toLowerCase().includes(q) ||
          toPlainText(p.scheduledName).toLowerCase().includes(q) ||
          toPlainText(p.location).toLowerCase().includes(q) ||
          (group?.nameZh || "").toLowerCase().includes(q) ||
          (group?.nameEn || "").toLowerCase().includes(q) ||
          (personnelByPlan.get(p.id) ?? "").toLowerCase().includes(q) ||
          toPlainText(p.members).toLowerCase().includes(q) ||
          toPlainText(p.leadMember).toLowerCase().includes(q) ||
          toPlainText(p.assistantMember).toLowerCase().includes(q)
        );
      });
    }
    if (sortBy === "smart") {
      const rank = (planId: string) => smartRanks.get(planId) ?? otherPlanPriority;
      return [...result].sort(
        (a, b) => rank(a.id) - rank(b.id) || (b.updatedAt ?? 0) - (a.updatedAt ?? 0),
      );
    }
    result = [...result].sort((a, b) => {
      if (sortBy === "updatedAt") {
        const timeCompare = (a.updatedAt || 0) - (b.updatedAt || 0);
        return sortDirection === "asc" ? timeCompare : -timeCompare;
      }
      if (sortBy === "category") {
        const catA = getPlanDisplayCategory(a) || "";
        const catB = getPlanDisplayCategory(b) || "";
        const catCompare = catA.localeCompare(catB, "zh-Hant-TW");
        return sortDirection === "asc" ? catCompare : -catCompare;
      }
      const nameCompare = toPlainText(a.activityName).localeCompare(
        toPlainText(b.activityName),
        "zh-Hant-TW",
      );
      return sortDirection === "asc" ? nameCompare : -nameCompare;
    });
    return result;
  }, [plans, filterGroup, searchQuery, sortBy, sortDirection, getPlanGroup, smartRanks, personnelByPlan]);

  const crewToast = useCallback(
    () =>
      toast({
        title: "唯讀模式",
        description: "您目前的權限為組員，如需修改請聯繫管理員。",
      }),
    [toast],
  );

  const handleAddMenuOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setIsAdding(false);
      return;
    }
    if (!isAdmin) {
      crewToast();
      return;
    }
    if (groups.length === 0) {
      toast({
        title: "無法新增",
        description: "目前沒有可用組別，請先到設定新增組別。",
        variant: "destructive",
      });
      return;
    }
    setIsAdding(true);
  };

  const handleCreatePlan = async (groupSlug: string) => {
    if (!isAdmin) {
      crewToast();
      return;
    }
    if (isCreating) return;
    setIsCreating(true);
    const created = await addPlan(groupSlug);
    setIsCreating(false);
    if (!created) {
      toast({
        title: "建立失敗",
        description: "教案沒有建立。請確認網路連線後再試一次。",
        variant: "destructive",
      });
      return;
    }
    setMobileSheet(null);
    toast({ title: "已建立", description: "全新教案已加入清單。" });
  };

  const handleSelectCamp = (camp: (typeof camps)[number]) => {
    setActiveCampId(camp.id);
    setMobileSheet(null);
    toast({
      title: t("SWITCHING_PROJECT"),
      description: t("SWITCHING_PROJECT_DESC", { name: camp.name }),
    });
  };

  const handleOpenPlan = useCallback(
    (id: string) => {
      startTransition(() => setActivePlanId(id));
      router.push(`/plans/${encodeURIComponent(id)}`);
    },
    [router, setActivePlanId],
  );

  const renderPlanLink = useCallback(
    (plan: LessonPlan, className?: string) => (
      <Link
        href={`/plans/${encodeURIComponent(plan.id)}`}
        prefetch={false}
        onClick={(event) => event.stopPropagation()}
        onNavigate={() => startTransition(() => setActivePlanId(plan.id))}
        onFocus={(event) => {
          prefetchPlan(plan.id);
          const link = event.currentTarget;
          if (
            link.matches(":focus-visible") &&
            link.getBoundingClientRect().bottom > window.innerHeight - 96
          ) {
            link.scrollIntoView({ block: "center" });
          }
        }}
        className={cn(
          "min-w-0 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background",
          className,
        )}
      >
        {getPlanDisplayName(plan)}
      </Link>
    ),
    [prefetchPlan, setActivePlanId],
  );

  const handleDeletePlan = useCallback(
    (id: string, name: string) => {
      if (!isAdmin) {
        crewToast();
        return;
      }
      setDeleteTarget({ id, name });
      setDeleteInput("");
    },
    [isAdmin, crewToast],
  );

  const handleChangePlanGroup = useCallback(
    (plan: LessonPlan, targetGroupId: string) => {
      if (!isAdmin) {
        crewToast();
        return;
      }

      const targetGroup = groups.find((g) => g.id === targetGroupId);
      if (!targetGroup) return;

      updatePlan(plan.id, {
        groupId: targetGroup.id,
        category: targetGroup.slug === "teaching" ? "teaching" : "activity",
      });

      toast({
        title: "已更新組別",
        description: `「${getPlanDisplayName(plan)}」已移動到「${language === "zh" ? targetGroup.nameZh : targetGroup.nameEn}」。`,
      });
    },
    [isAdmin, crewToast, groups, language, toast, updatePlan],
  );

  const confirmDelete = async () => {
    if (!deleteTarget || deleteInput !== "delete" || isDeleting) return;
    const target = deleteTarget;
    setIsDeleting(true);
    const deleted = await deletePlan(target.id);
    setIsDeleting(false);
    if (!deleted) {
      toast({
        title: "刪除失敗",
        description: `教案「${target.name}」還在。請確認網路連線後再試一次。`,
        variant: "destructive",
      });
      return;
    }
    toast({
      title: "已刪除",
      description: `教案「${target.name}」已刪除。`,
    });
    // 等待時可能已經關掉、改開另一份教案的視窗，只關自己的
    setDeleteInput("");
    setDeleteTarget((current) => (current?.id === target.id ? null : current));
  };

  const handleDownloadPlan = useCallback(
    async (plan: LessonPlan, fileFormat: "word" | "pdf") => {
      try {
        const { exportToDocx, exportToPdf } = await import("@/lib/export-utils");
        if (fileFormat === "word") {
          await exportToDocx(exportPersonnel(plan));
          toast({ title: "匯出成功", description: "已下載 Word 教案。" });
          return;
        }
        const result = await exportToPdf(exportPersonnel(plan));
        if (result.usedFallback) {
          const detail = result.droppedRichContent.length
            ? `伺服器匯出暫時無法使用，已改用本機產生簡化版 PDF（可能遺失：${result.droppedRichContent.join("、")}）。`
            : "伺服器匯出暫時無法使用，已改用本機產生 PDF，排版可能與預期略有差異。";
          toast({ title: "已下載簡化版 PDF", description: detail });
          return;
        }
        toast({ title: "匯出成功", description: "已下載 PDF 教案。" });
      } catch {
        toast({
          title: "匯出失敗",
          description: "目前無法下載教案，請稍後再試。",
          variant: "destructive",
        });
      }
    },
    [exportPersonnel, toast],
  );

  const handleBatchDownload = async (
    fileFormat: "word" | "pdf",
    scope: "all" | "filtered",
  ) => {
    if (isBatchDownloading) return;
    const targetPlans = scope === "filtered" ? filteredPlans : plans;

    if (targetPlans.length === 0) {
      toast({
        title: "沒有可下載的教案",
        description: "目前沒有教案可供匯出。",
      });
      return;
    }

    setIsBatchDownloading(true);
    setIsDownloadMenuOpen(false);
    setMobileSheet(null);
    let successCount = 0;
    let failCount = 0;

    toast({
      title: "批次下載中",
      description: `正在打包 ${targetPlans.length} 份教案為 ZIP（${fileFormat === "word" ? "Word" : "PDF"}）。`,
    });

    try {
      const zipName =
        scope === "filtered"
          ? `plans_filtered_${fileFormat}_${Date.now()}.zip`
          : `plans_all_${fileFormat}_${Date.now()}.zip`;
      const { exportPlansAsZip } = await import("@/lib/export-utils");
      await exportPlansAsZip(targetPlans.map(exportPersonnel), fileFormat, {
        useSaveDialog: false,
        zipName,
      });
      successCount = targetPlans.length;
    } catch {
      failCount = targetPlans.length;
    }

    setIsBatchDownloading(false);

    if (failCount === 0) {
      toast({
        title: "批次下載完成",
        description: `已下載 ZIP（內含 ${successCount} 份${fileFormat === "word" ? " Word " : " PDF "}教案）。`,
      });
      return;
    }

    toast({
      title: successCount === 0 ? "匯出失敗" : "批次下載完成（部分失敗）",
      description:
        successCount === 0
          ? `${failCount} 份教案下載失敗，請確認網路連線後再試一次。`
          : `成功 ${successCount} 份，失敗 ${failCount} 份。請再試一次。`,
      variant: "destructive",
    });
  };

  const renderPlanActions = useCallback(
    (plan: LessonPlan) => (
      <PlanActionsMenu id={plan.id}>
        {() => (
          <DropdownMenuContent
            align="end"
            onClick={(e) => e.stopPropagation()}
            className={cn("w-48", MENU_CONTENT_CLASS)}
          >
            <DropdownMenuItem
              data-testid={`plan-action-word-${plan.id}`}
              onSelect={(e) => {
                e.preventDefault();
                e.stopPropagation();
                void handleDownloadPlan(plan, "word");
              }}
              className={MENU_ITEM_CLASS}
            >
              <Download className="h-4 w-4 text-tonal-primary" aria-hidden="true" />
              <span>{language === "en" ? "Download Word (.docx)" : "下載 Word (.docx)"}</span>
            </DropdownMenuItem>
            <DropdownMenuItem
              data-testid={`plan-action-pdf-${plan.id}`}
              onSelect={(e) => {
                e.preventDefault();
                e.stopPropagation();
                void handleDownloadPlan(plan, "pdf");
              }}
              className={MENU_ITEM_CLASS}
            >
              <FileText className="h-4 w-4 text-rose-500" aria-hidden="true" />
              <span>{language === "en" ? "Download PDF (.pdf)" : "下載 PDF (.pdf)"}</span>
            </DropdownMenuItem>
            {isAdmin && groups.length > 0 && (
              <DropdownMenuSub>
                <DropdownMenuSubTrigger className={MENU_ITEM_CLASS}>
                  <Users className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                  <span>{language === "en" ? "Move Group" : "更換組別"}</span>
                </DropdownMenuSubTrigger>
                <DropdownMenuSubContent className={cn("w-48", MENU_CONTENT_CLASS)}>
                  {groups.map((group) => {
                    const params = getUnifiedGroupBadgeParams(group.slug, group.nameZh);
                    return (
                      <DropdownMenuItem
                        key={group.id}
                        onSelect={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          handleChangePlanGroup(plan, group.id);
                        }}
                        className={MENU_ITEM_CLASS}
                      >
                        <span
                          className={cn("h-2 w-2 shrink-0 rounded-full", params.colorDot)}
                          aria-hidden="true"
                        />
                        <span>{language === "zh" ? group.nameZh : group.nameEn}</span>
                      </DropdownMenuItem>
                    );
                  })}
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            )}
            {isAdmin && (
              <DropdownMenuItem
                data-testid={`plan-action-delete-${plan.id}`}
                onSelect={(e) => {
                  // Intentionally do NOT call e.preventDefault() here so Radix closes
                  // [role="menu"] and releases its modal pointer-events lock before the
                  // delete confirmation dialog receives clicks and focus.
                  e.stopPropagation();
                  handleDeletePlan(plan.id, getPlanDisplayName(plan));
                }}
                className={cn(
                  MENU_ITEM_CLASS,
                  "text-rose-600 focus:bg-rose-500/10 focus:text-rose-600 hover:bg-rose-500/10 dark:text-rose-400",
                )}
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                <span>{language === "en" ? "Delete Plan" : "刪除教案"}</span>
              </DropdownMenuItem>
            )}
          </DropdownMenuContent>
        )}
      </PlanActionsMenu>
    ),
    [groups, language, isAdmin, handleDeletePlan, handleDownloadPlan, handleChangePlanGroup],
  );

  const mobileSheetLabel =
    mobileSheet === "camp"
      ? "選擇營隊專案"
      : mobileSheet === "add"
        ? "選擇組別新增教案"
        : mobileSheet === "options"
          ? "版型與排序"
          : "批次匯出";

  const sortOptions: Array<{
    id: OverviewPreferences["sortBy"];
    label: string;
    mobileLabel: string;
    icon: React.ReactNode;
  }> = [
    { id: "smart", label: language === "zh" ? "智慧" : "Smart", mobileLabel: language === "zh" ? "智慧排序" : "Smart sort", icon: <Star className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> },
    { id: "updatedAt", label: language === "zh" ? "時間" : "Time", mobileLabel: language === "zh" ? "更新時間" : "Updated time", icon: <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> },
    { id: "name", label: language === "zh" ? "名稱" : "Name", mobileLabel: language === "zh" ? "教案名稱" : "Plan name", icon: <FileText className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> },
    { id: "category", label: language === "zh" ? "類別" : "Type", mobileLabel: language === "zh" ? "分類組別" : "Category", icon: <Filter className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> },
  ];

  const viewOptions: Array<{
    id: OverviewPreferences["viewType"];
    label: string;
    title: string;
    icon: React.ReactNode;
  }> = [
    { id: "list", label: language === "zh" ? "清單" : "List", title: "清單視圖 (List)", icon: <List className="h-4 w-4" aria-hidden="true" /> },
    { id: "grid", label: language === "zh" ? "卡片" : "Grid", title: "畫廊視圖 (Grid)", icon: <LayoutGrid className="h-4 w-4" aria-hidden="true" /> },
    { id: "board", label: language === "zh" ? "看板" : "Board", title: "看板視圖 (Board)", icon: <Kanban className="h-4 w-4" aria-hidden="true" /> },
  ];

  const isFiltered = filterGroup !== "all" || searchQuery.trim().length > 0;
  const clearFilters = () => {
    setSearchQuery("");
    setFilterGroup("all");
  };

  const handleTabKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (groupOrder.length <= 1) return;
    const currentIndex = Math.max(0, groupOrder.indexOf(filterGroup));
    let nextIndex = -1;
    if (event.key === "ArrowRight") nextIndex = (currentIndex + 1) % groupOrder.length;
    else if (event.key === "ArrowLeft") nextIndex = (currentIndex - 1 + groupOrder.length) % groupOrder.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = groupOrder.length - 1;
    if (nextIndex < 0) return;
    event.preventDefault();
    const nextGroup = groupOrder[nextIndex];
    hasSwitchedViewRef.current = true;
    setSwipeDirection(nextIndex >= currentIndex ? 1 : -1);
    setFilterGroup(nextGroup);
    tabRefs.current[nextGroup]?.focus();
  };

  return (
    <div
      className="relative flex min-h-[100dvh] flex-col overflow-x-clip overscroll-x-none bg-background font-sans text-foreground transition-colors sm:block touch-auto"
      onTouchStart={handleSwipeStart}
      onTouchEnd={handleSwipeEnd}
    >
      <div className="relative z-10 mx-auto w-full max-w-[1280px] px-4 pb-28 pt-16 sm:px-8 sm:pb-24 sm:pt-24 md:px-10 touch-auto">
        {/* ── DESKTOP HEADER ── */}
        <div className="mb-4 hidden md:block">
          <PageHeader
            title={language === "zh" ? "教案總覽" : "Plans Overview"}
            extra={
              yearsWithCamps.sortedYears.length > 0 && (
                <div className="flex min-w-0 items-center gap-2">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <TonalPillButton
                        variant="tonal"
                        size="sm"
                        aria-label={t("SELECT_YEAR")}
                        className="h-9 max-w-[144px] bg-surface-container px-3 text-[13px] hover:bg-surface-container-high lg:max-w-[260px] lg:px-3.5"
                      >
                        {activeCamp?.id === defaultCampId && (
                          <Star className="h-3.5 w-3.5 shrink-0 fill-tonal-primary text-tonal-primary" aria-hidden="true" />
                        )}
                        <span className="truncate tabular-nums">
                          {activeCamp?.name
                            ? /\b20\d{2}\b/.test(activeCamp.name)
                              ? activeCamp.name
                              : `${currentYear} · ${activeCamp.name}`
                            : t("SELECT_YEAR")}
                        </span>
                        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                      </TonalPillButton>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" sideOffset={8} className={cn("w-64", MENU_CONTENT_CLASS)}>
                      {yearsWithCamps.sortedYears.map((year) => {
                        const campsOfYear = yearsWithCamps.map.get(year) || [];
                        return (
                          <div key={year} className="py-1">
                            <div className="px-3 py-1 text-xs font-medium text-muted-foreground tabular-nums">
                              {year} 年度
                            </div>
                            {campsOfYear.map((camp) => {
                              const isSelected = camp.id === activeCampId;
                              const isDefault = camp.id === defaultCampId;
                              return (
                                <DropdownMenuItem
                                  key={camp.id}
                                  onSelect={() => handleSelectCamp(camp)}
                                  className={cn(
                                    MENU_ITEM_CLASS,
                                    "justify-between",
                                    isSelected &&
                                      "bg-tonal-primary-soft text-tonal-on-primary-soft font-semibold focus:bg-tonal-primary-soft focus:text-tonal-on-primary-soft",
                                  )}
                                >
                                  <span className="truncate">{camp.name}</span>
                                  {isDefault ? (
                                    <Star className="h-3.5 w-3.5 shrink-0 fill-tonal-primary text-tonal-primary" aria-hidden="true" />
                                  ) : isSelected ? (
                                    <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
                                  ) : null}
                                </DropdownMenuItem>
                              );
                            })}
                          </div>
                        );
                      })}
                    </DropdownMenuContent>
                  </DropdownMenu>

                  {isViewingOtherProject && defaultCamp && (
                    <TonalPillButton
                      variant="soft"
                      size="sm"
                      onClick={() => handleSelectCamp(defaultCamp)}
                      title={t("RETURN_TO_DEFAULT_PROJECT")}
                      className="h-9 max-w-[200px] px-3 text-xs"
                    >
                      <Star className="h-3 w-3 shrink-0 fill-current" aria-hidden="true" />
                      <span className="truncate">{defaultCamp.name}</span>
                    </TonalPillButton>
                  )}
                </div>
              )
            }
            actions={
              <>
                <TonalPillButton
                  type="button"
                  data-testid="plans-draw-trigger"
                  variant="soft"
                  size="md"
                  aria-label={language === "en" ? "Draw" : "拉霸抽籤"}
                  title={language === "en" ? "Draw" : "拉霸抽籤"}
                  onClick={(e) => {
                    const r = e.currentTarget.getBoundingClientRect();
                    openDraw(filterGroup, { x: r.left + r.width / 2, y: r.top + r.height / 2 });
                  }}
                  className="px-3 lg:px-4"
                >
                  <Dices className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="hidden lg:inline">{language === "en" ? "Draw" : "抽籤"}</span>
                </TonalPillButton>

                <Link
                  href="/admin?tab=props"
                  data-testid="plans-props-link"
                  className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-tonal-primary-soft px-4 text-sm font-medium text-tonal-on-primary-soft transition-[opacity,transform] duration-150 hover:opacity-90 motion-safe:active:scale-[0.97] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                >
                  <Package2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{language === "en" ? "Props" : "道具總覽"}</span>
                </Link>

                <DropdownMenu open={isDownloadMenuOpen} onOpenChange={setIsDownloadMenuOpen}>
                  <DropdownMenuTrigger asChild>
                    <TonalPillButton
                      data-testid="plans-batch-export-trigger"
                      variant="tonal"
                      size="md"
                      disabled={isBatchDownloading || plans.length === 0}
                    >
                      <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{isBatchDownloading ? (language === "en" ? "Exporting…" : "封裝下載中...") : (language === "en" ? "Batch Export" : "批次匯出")}</span>
                    </TonalPillButton>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" sideOffset={8} className={cn("w-56", MENU_CONTENT_CLASS)}>
                    <DropdownMenuItem
                      data-testid="plans-batch-export-word-all"
                      onSelect={(e) => {
                        e.preventDefault();
                        void handleBatchDownload("word", "all");
                      }}
                      className={MENU_ITEM_CLASS}
                    >
                      <FileText className="h-4 w-4 text-tonal-primary" aria-hidden="true" />
                      <span>{language === "en" ? "All Word (.docx)" : "所有 Word (.docx)"}</span>
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      data-testid="plans-batch-export-pdf-all"
                      onSelect={(e) => {
                        e.preventDefault();
                        void handleBatchDownload("pdf", "all");
                      }}
                      className={MENU_ITEM_CLASS}
                    >
                      <FileText className="h-4 w-4 text-rose-500" aria-hidden="true" />
                      <span>{language === "en" ? "All PDF (.pdf)" : "所有 PDF (.pdf)"}</span>
                    </DropdownMenuItem>
                    <div className="mx-2 my-1 border-t border-foreground/[0.08]" />
                    <DropdownMenuItem
                      data-testid="plans-batch-export-word-filtered"
                      onSelect={(e) => {
                        e.preventDefault();
                        void handleBatchDownload("word", "filtered");
                      }}
                      className={cn(MENU_ITEM_CLASS, "text-muted-foreground")}
                    >
                      <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{language === "en" ? "Filtered only (Word)" : "僅限目前篩選 (Word)"}</span>
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      data-testid="plans-batch-export-pdf-filtered"
                      onSelect={(e) => {
                        e.preventDefault();
                        void handleBatchDownload("pdf", "filtered");
                      }}
                      className={cn(MENU_ITEM_CLASS, "text-muted-foreground")}
                    >
                      <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>{language === "en" ? "Filtered only (PDF)" : "僅限目前篩選 (PDF)"}</span>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>

                <DropdownMenu open={isAdding} onOpenChange={handleAddMenuOpenChange}>
                  <DropdownMenuTrigger asChild>
                    <TonalPillButton
                      data-testid="plans-add-trigger"
                      variant="primary"
                      size="md"
                      disabled={isCreating}
                      className={cn(!isAdmin && "cursor-not-allowed opacity-50")}
                    >
                      {!isAdmin ? (
                        <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      ) : (
                        <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                      )}
                      <span>{isCreating ? (language === "en" ? "Creating…" : "建立中…") : (language === "en" ? "New Plan" : "新增檔案")}</span>
                    </TonalPillButton>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" sideOffset={8} className={cn("w-48", MENU_CONTENT_CLASS)}>
                    {groups.map((group) => {
                      const params = getUnifiedGroupBadgeParams(group.slug, group.nameZh);
                      return (
                        <DropdownMenuItem
                          key={group.id}
                          data-testid={`plans-add-group-${group.slug}`}
                          onSelect={() => void handleCreatePlan(group.slug)}
                          className={MENU_ITEM_CLASS}
                        >
                          <span
                            className={cn("h-2 w-2 shrink-0 rounded-full", params.colorDot)}
                            aria-hidden="true"
                          />
                          <span>{language === "zh" ? group.nameZh : group.nameEn}</span>
                        </DropdownMenuItem>
                      );
                    })}
                  </DropdownMenuContent>
                </DropdownMenu>
              </>
            }
          />
        </div>

        {/* ── STICKY TOP BAR (MOBILE HEADER + GROUP TABS) ── */}
        <div className="sticky top-[calc(3.5rem+env(safe-area-inset-top))] z-30 -mx-4 mb-4 overflow-hidden border-b border-foreground/[0.08] bg-background/90 px-4 pt-1 backdrop-blur-md md:top-[calc(3.75rem+env(safe-area-inset-top))] sm:-mx-8 sm:mb-5 sm:px-8 md:-mx-10 md:px-10">
          <div className="pb-1 md:hidden">
            <PageHeader
              title={language === "zh" ? "教案總覽" : "Plans"}
              extra={
                yearsWithCamps.sortedYears.length > 0 && (
                  <TonalPillButton
                    variant="tonal"
                    size="sm"
                    onClick={() => setMobileSheet("camp")}
                    aria-label={t("SELECT_YEAR")}
                    className="h-11 max-w-[144px] bg-surface-container px-2.5 text-xs text-muted-foreground hover:bg-surface-container-high"
                  >
                    <span className="truncate tabular-nums">
                      {activeCamp?.name
                        ? /\b20\d{2}\b/.test(activeCamp.name)
                          ? activeCamp.name
                          : `${currentYear} · ${activeCamp.name}`
                        : t("SELECT_YEAR")}
                    </span>
                    <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  </TonalPillButton>
                )
              }
              actions={
                <>
                  <TonalPillButton
                    type="button"
                    data-testid="plans-draw-trigger-mobile"
                    variant="soft"
                    size="icon"
                    onClick={(e) => {
                      const r = e.currentTarget.getBoundingClientRect();
                      openDraw(filterGroup, { x: r.left + r.width / 2, y: r.top + r.height / 2 });
                    }}
                    aria-label={language === "en" ? "Slot Draw" : "拉霸抽籤"}
                    title={language === "en" ? "Slot Draw" : "拉霸抽籤"}
                    className="h-11 w-11"
                  >
                    <Dices className="h-4 w-4" aria-hidden="true" />
                  </TonalPillButton>
                  <TonalPillButton
                    variant="tonal"
                    size="icon"
                    onClick={() => setMobileSheet("options")}
                    aria-label="版型與排序"
                    title="版型與排序"
                    className="h-11 w-11 bg-surface-container hover:bg-surface-container-high"
                  >
                    <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
                  </TonalPillButton>
                  <TonalPillButton
                    variant="tonal"
                    size="icon"
                    disabled={isBatchDownloading || plans.length === 0}
                    onClick={() => setMobileSheet("export")}
                    aria-label="批次匯出"
                    title="批次匯出"
                    className="h-11 w-11 bg-surface-container hover:bg-surface-container-high"
                  >
                    <Download className="h-4 w-4" aria-hidden="true" />
                  </TonalPillButton>
                </>
              }
            />
          </div>

          <div
            role="tablist"
            aria-label={language === "zh" ? "組別篩選" : "Group filter"}
            onKeyDown={handleTabKeyDown}
            className="group-tabs-scroll no-scrollbar flex items-center gap-6 overflow-x-auto sm:gap-7"
          >
            <button
              type="button"
              role="tab"
              data-testid="plans-group-tab-all"
              aria-selected={filterGroup === "all"}
              tabIndex={filterGroup === "all" ? 0 : -1}
              ref={(el) => {
                tabRefs.current.all = el;
              }}
              onClick={() => {
                hasSwitchedViewRef.current = true;
                const currentIndex = groupOrder.indexOf(filterGroup);
                setSwipeDirection(currentIndex > 0 ? -1 : 1);
                setFilterGroup("all");
              }}
              className={cn(
                "relative flex min-h-11 shrink-0 cursor-pointer select-none items-center gap-1 whitespace-nowrap pb-2 pt-2 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary md:min-h-0 md:pb-2.5 md:pt-1",
                filterGroup === "all"
                  ? "font-semibold text-foreground"
                  : "font-normal text-muted-foreground hover:text-foreground",
              )}
            >
              <span>{language === "zh" ? "全部" : "All"}</span>
              <span className="text-xs tabular-nums opacity-75">
                ({plansError ? "—" : isLoading ? "…" : plans.length})
              </span>
              {filterGroup === "all" && (
                <m.div
                  layoutId="group-tab-underline"
                  className="absolute inset-x-0 bottom-0 h-[2.5px] rounded-full bg-tonal-primary"
                  transition={prefersReducedMotion ? { duration: 0 } : M3_SPRING_DEFAULT_SPATIAL}
                />
              )}
            </button>

            {groups.map((group) => {
              const isActive = filterGroup === group.slug;
              const count = groupCounts.get(group.slug) ?? 0;

              return (
                <button
                  key={group.id}
                  type="button"
                  role="tab"
                  data-testid={`plans-group-tab-${group.slug}`}
                  aria-selected={isActive}
                  tabIndex={isActive ? 0 : -1}
                  ref={(el) => {
                    tabRefs.current[group.slug] = el;
                  }}
                  onClick={() => {
                    hasSwitchedViewRef.current = true;
                    const currentIndex = groupOrder.indexOf(filterGroup);
                    const targetIndex = groupOrder.indexOf(group.slug);
                    setSwipeDirection(targetIndex >= currentIndex ? 1 : -1);
                    setFilterGroup(group.slug);
                  }}
                  className={cn(
                    "relative flex min-h-11 shrink-0 cursor-pointer select-none items-center gap-1 whitespace-nowrap pb-2 pt-2 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary md:min-h-0 md:pb-2.5 md:pt-1",
                    isActive
                      ? "font-semibold text-foreground"
                      : "font-normal text-muted-foreground hover:text-foreground",
                  )}
                >
                  <span>{language === "zh" ? group.nameZh : group.nameEn}</span>
                  <span className="text-xs tabular-nums opacity-75">
                    ({plansError ? "—" : isLoading ? "…" : count})
                  </span>
                  {isActive && (
                    <m.div
                      layoutId="group-tab-underline"
                      className="absolute inset-x-0 bottom-0 h-[2.5px] rounded-full bg-tonal-primary"
                      transition={prefersReducedMotion ? { duration: 0 } : M3_SPRING_DEFAULT_SPATIAL}
                    />
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* ── TOOLBAR (SEARCH + DESKTOP SORT & VIEW PILLS) ── */}
        <div className="mb-5 flex flex-col justify-between gap-3 md:flex-row md:items-center">
          <div className="flex min-w-0 flex-1 items-center gap-2">
          <div className="relative min-w-0 flex-1 md:min-w-[280px]">
            <Search
              className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              aria-hidden="true"
            />
            <input
              ref={searchInputRef}
              data-testid="plans-search-input"
              type="text"
              aria-label={language === "zh" ? "搜尋教案" : "Search plans"}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={language === "en" ? "Search title, type, venue, or owner" : "搜尋教案名稱、類別、場地或負責人"}
              className="h-11 w-full rounded-full bg-surface-container pl-10 pr-11 text-base text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-tonal-primary md:pr-10 md:text-sm"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery("");
                  searchInputRef.current?.focus({ preventScroll: true });
                }}
                aria-label="清除搜尋"
                className="absolute right-0.5 top-1/2 inline-flex h-11 w-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-surface-container-high hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary md:right-2 md:h-7 md:w-7"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
          <Link
            href="/admin?tab=props"
            data-testid="plans-props-link-mobile"
            className="inline-flex h-11 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-full bg-tonal-primary-soft px-3.5 text-xs font-semibold text-tonal-on-primary-soft transition-[opacity,transform] duration-150 hover:opacity-90 active:scale-[0.97] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary md:hidden"
          >
            <Package2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{language === "en" ? "Props" : "道具總覽"}</span>
          </Link>
          </div>

          <div className="hidden shrink-0 items-center gap-2 md:flex">
            {/* Sort Segmented Pill */}
            <div
              className="inline-flex items-center gap-0.5 rounded-full bg-surface-container p-1"
              role="group"
              aria-label="排序方式"
            >
              {sortOptions.map((option) => {
                const isActive = sortBy === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => handleSortClick(option.id)}
                    aria-pressed={isActive}
                    aria-label={option.mobileLabel}
                    title={option.mobileLabel}
                    className={cn(
                      "relative inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary",
                      isActive
                        ? "font-semibold text-tonal-on-primary-soft"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {isActive && (
                      <m.span
                        layoutId="plans-sort-pill"
                        aria-hidden="true"
                        transition={prefersReducedMotion ? { duration: 0 } : M3_SPRING_FAST_SPATIAL}
                        className="absolute inset-0 rounded-full bg-tonal-primary-soft"
                      />
                    )}
                    <span className="relative z-10 inline-flex items-center gap-1.5">
                      {option.icon}
                      {/* 直式平板放不下四個標籤，只留目前選的那一個 */}
                      <span className={cn(!isActive && "hidden min-[820px]:inline")}>{option.label}</span>
                      {option.id !== "smart" && (
                        sortDirection === "asc" ? (
                          <ArrowUp
                            className={cn(
                              "h-3 w-3 transition-opacity duration-150 motion-reduce:transition-none",
                              isActive ? "opacity-100" : "hidden opacity-0 min-[820px]:block",
                            )}
                            aria-hidden="true"
                          />
                        ) : (
                          <ArrowDown
                            className={cn(
                              "h-3 w-3 transition-opacity duration-150 motion-reduce:transition-none",
                              isActive ? "opacity-100" : "hidden opacity-0 min-[820px]:block",
                            )}
                            aria-hidden="true"
                          />
                        )
                      )}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* View Switcher Pill */}
            <div
              className="inline-flex items-center gap-0.5 rounded-full bg-surface-container p-1"
              role="group"
              aria-label="檢視版型"
            >
              {viewOptions.map((option) => {
                const isActive = viewType === option.id;
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => setViewType(option.id)}
                    title={option.title}
                    aria-label={option.title}
                    aria-pressed={isActive}
                    className={cn(
                      "relative inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary",
                      isActive
                        ? "text-tonal-on-primary"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {isActive && (
                      <m.span
                        layoutId="plans-view-pill"
                        aria-hidden="true"
                        transition={prefersReducedMotion ? { duration: 0 } : M3_SPRING_FAST_SPATIAL}
                        className="absolute inset-0 rounded-full bg-tonal-primary"
                      />
                    )}
                    <span className="relative z-10 inline-flex items-center justify-center">
                      {option.icon}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* ── CONTENT ── */}
        <div className="relative w-full flex-1 overflow-hidden overflow-y-auto pr-0 touch-pan-y sm:min-h-[50vh] sm:flex-none sm:overflow-y-visible">
          <m.div
            key={`${filterGroup}-${viewType}`}
            initial={hasSwitchedViewRef.current && !prefersReducedMotion ? { opacity: 0, x: swipeDirection * 18 } : false}
            animate={{ opacity: 1, x: 0 }}
            transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            className="w-full"
          >
            {plansError ? (
              <CollectionLoadError resource="plans" />
            ) : isLoading || (!!activeCampId && !plansReady) ? (
              <LogoLoader showSlow className="relative min-h-[420px] text-center" />
            ) : filteredPlans.length === 0 ? (
              <TonalCard
                data-testid="plans-empty-state"
                className="flex min-h-[360px] flex-col items-center justify-center px-6 py-14 text-center sm:px-10 sm:py-20"
              >
                <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-surface-container-high text-muted-foreground">
                  {isFiltered && plans.length > 0 ? (
                    <Search className="h-6 w-6" aria-hidden="true" />
                  ) : (
                    <FileText className="h-6 w-6" aria-hidden="true" />
                  )}
                </div>
                <h3 className="mb-1.5 text-lg font-medium text-foreground">
                  {isFiltered && plans.length > 0 ? "找不到符合條件的教案" : "目前沒有任何教案"}
                </h3>
                <p className="max-w-sm text-sm leading-relaxed text-muted-foreground">
                  {isFiltered && plans.length > 0
                    ? "請調整組別或搜尋關鍵字，或清除篩選條件查看全部教案。"
                    : "這個營隊還沒有任何教案，可以建立第一份教案內容。"}
                </p>
                <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                  {isFiltered && plans.length > 0 && (
                    <TonalPillButton
                      data-testid="plans-empty-clear-filters"
                      variant="primary"
                      size="md"
                      className="h-11 px-6"
                      onClick={clearFilters}
                    >
                      <X className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>清除篩選條件</span>
                    </TonalPillButton>
                  )}
                  {isAdmin && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <TonalPillButton
                          data-testid="plans-empty-add-trigger"
                          variant={isFiltered && plans.length > 0 ? "tonal" : "primary"}
                          size="md"
                          disabled={isCreating}
                          className="h-11 px-6"
                          onClick={(e) => {
                            if (groups.length === 0) {
                              e.preventDefault();
                              toast({
                                title: "無法新增",
                                description: "目前沒有可用組別，請先到設定新增組別。",
                                variant: "destructive",
                              });
                            }
                          }}
                        >
                          <Plus className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span>{isCreating ? (language === "en" ? "Creating…" : "建立中…") : (language === "en" ? "Create Plan" : "立即新增教案")}</span>
                        </TonalPillButton>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent
                        align="center"
                        side="bottom"
                        sideOffset={8}
                        className={cn("w-52", MENU_CONTENT_CLASS)}
                      >
                        {groups.map((group) => {
                          const params = getUnifiedGroupBadgeParams(group.slug, group.nameZh);
                          return (
                            <DropdownMenuItem
                              key={group.id}
                              data-testid={`plans-empty-add-group-${group.slug}`}
                              onSelect={() => void handleCreatePlan(group.slug)}
                              className={MENU_ITEM_CLASS}
                            >
                              <span
                                className={cn("h-2 w-2 shrink-0 rounded-full", params.colorDot)}
                                aria-hidden="true"
                              />
                              <span>{language === "zh" ? group.nameZh : group.nameEn}</span>
                            </DropdownMenuItem>
                          );
                        })}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </div>
              </TonalCard>
            ) : viewType === "grid" ? (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {filteredPlans.map((plan, i) => {
                  const group = getPlanGroup(plan);
                  const groupBadge = getUnifiedGroupBadgeParams(
                    group?.slug || plan.category,
                    group?.nameZh || "",
                  );
                  const members = getPlanDisplayMembers(plan);
                  const groupLabel = group
                    ? language === "zh"
                      ? group.nameZh
                      : group.nameEn
                    : "未分類";

                  return (
                    <m.div
                      key={plan.id}
                      initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={
                        prefersReducedMotion
                          ? { duration: 0 }
                          : {
                              delay: Math.min(i, 6) * 0.018,
                              duration: 0.16,
                              ease: [0.22, 1, 0.36, 1],
                            }
                      }
                      className="h-full"
                    >
                      <TonalCard
                        as="article"
                        onClick={() => handleOpenPlan(plan.id)}
                        onPointerEnter={() => prefetchPlan(plan.id)}
                        onTouchStart={() => prefetchPlan(plan.id)}
                        className="group flex h-full cursor-pointer flex-col justify-between gap-4 rounded-[24px] p-5 transition-transform duration-200 ease-camp-enter motion-safe:hover:-translate-y-0.5 motion-safe:active:translate-y-0 motion-reduce:transition-none hover:shadow-[0_4px_12px_rgba(37,30,25,0.06),0_16px_32px_-18px_rgba(37,30,25,0.18)] dark:hover:bg-surface-container-high dark:hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.12),0_18px_36px_-20px_rgba(0,0,0,0.88)]"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="inline-flex min-w-0 items-center gap-2 text-[13px] font-medium text-foreground">
                            <span
                              className={cn("font-headline text-sm font-semibold tabular-nums shrink-0", groupBadge.softText)}
                            >
                              {String(i + 1).padStart(2, "0")}
                            </span>
                            <span
                              className={cn("h-2 w-2 shrink-0 rounded-full", groupBadge.colorDot)}
                              aria-hidden="true"
                            />
                            <span className="truncate">{groupLabel}</span>
                          </span>
                          <div onClick={(e) => e.stopPropagation()}>{renderPlanActions(plan)}</div>
                        </div>

                        <div className="min-w-0 flex-1">
                          <h3 className="font-headline text-[17px] font-semibold leading-snug tracking-[-0.015em] text-foreground transition-colors group-hover:text-tonal-primary">
                            {renderPlanLink(plan, "line-clamp-2")}
                          </h3>
                          <p className="mt-1 line-clamp-2 text-[13px] text-muted-foreground">
                            {getPlanDisplayCategory(plan)}
                          </p>
                        </div>

                        <div className="flex items-center justify-between gap-2 border-t border-foreground/[0.08] pt-3 text-[13px] text-muted-foreground">
                          <span className="truncate">{members || "—"}</span>
                          <span className="shrink-0 tabular-nums">
                            {plan.updatedAt ? format(new Date(plan.updatedAt), "MM/dd") : "—"}
                          </span>
                        </div>
                      </TonalCard>
                    </m.div>
                  );
                })}
              </div>
            ) : viewType === "board" ? (
              <div className="no-scrollbar flex h-full min-h-[520px] snap-x gap-4 overflow-x-auto pb-4">
                {groups.map((group) => {
                  const items = filteredPlans.filter((p) => getPlanGroup(p)?.slug === group.slug);
                  const badgeParams = getUnifiedGroupBadgeParams(group.slug, group.nameZh);
                  return (
                    <TonalCard
                      key={group.id}
                      as="div"
                      className="flex w-[272px] shrink-0 snap-center flex-col gap-3 bg-surface-container p-4 ring-0 shadow-none dark:bg-surface-container dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] sm:w-[292px]"
                    >
                      <div className="flex items-center justify-between px-1">
                        <h3 className="inline-flex items-center gap-2 text-sm font-semibold text-foreground">
                          <span
                            className={cn("h-2 w-2 shrink-0 rounded-full", badgeParams.colorDot)}
                            aria-hidden="true"
                          />
                          <span>{language === "zh" ? group.nameZh : group.nameEn}</span>
                        </h3>
                        <span className="text-xs tabular-nums text-muted-foreground">
                          {items.length}
                        </span>
                      </div>

                      <div className="no-scrollbar flex flex-1 flex-col gap-2.5 overflow-y-auto">
                        {items.map((plan, i) => {
                          const members = getPlanDisplayMembers(plan);
                          return (
                            <m.div
                              key={plan.id}
                              initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
                              animate={{ opacity: 1, y: 0 }}
                              transition={
                                prefersReducedMotion
                                  ? { duration: 0 }
                                  : {
                                      delay: Math.min(i, 6) * 0.018,
                                      duration: 0.16,
                                      ease: [0.22, 1, 0.36, 1],
                                    }
                              }
                            >
                              <div
                                onClick={() => handleOpenPlan(plan.id)}
                                onPointerEnter={() => prefetchPlan(plan.id)}
                                onTouchStart={() => prefetchPlan(plan.id)}
                                className="group cursor-pointer space-y-1.5 rounded-[18px] bg-white p-3.5 ring-1 ring-foreground/[0.05] shadow-[0_1px_2px_rgba(37,30,25,0.06)] transition-transform duration-150 motion-safe:hover:-translate-y-0.5 motion-safe:active:translate-y-0 motion-reduce:transition-none dark:bg-surface-container-high/80 dark:ring-0 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] dark:hover:bg-surface-container-high"
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <h4 className="flex min-w-0 items-baseline gap-2 text-sm font-medium leading-snug text-foreground group-hover:text-tonal-primary">
                                    <span
                                      className={cn("font-headline text-xs font-semibold tabular-nums shrink-0", badgeParams.softText)}
                                    >
                                      {String(i + 1).padStart(2, "0")}
                                    </span>
                                    {renderPlanLink(plan, "line-clamp-2")}
                                  </h4>
                                  <div
                                    className="opacity-100 transition-opacity duration-150 motion-reduce:transition-none md:opacity-0 md:group-focus-within:opacity-100 md:group-hover:opacity-100 [@media(hover:none)]:opacity-100"
                                    onClick={(e) => e.stopPropagation()}
                                  >
                                    {renderPlanActions(plan)}
                                  </div>
                                </div>
                                <p className="truncate text-xs text-muted-foreground">
                                  {getPlanDisplayCategory(plan)}
                                </p>
                                <div className="flex items-center justify-between gap-2 pt-1 text-xs text-muted-foreground">
                                  <span className="truncate">{members || "—"}</span>
                                  <span className="shrink-0 tabular-nums">
                                    {plan.updatedAt ? format(new Date(plan.updatedAt), "MM/dd") : "—"}
                                  </span>
                                </div>
                              </div>
                            </m.div>
                          );
                        })}
                        {items.length === 0 && (
                          <p className="px-1 py-6 text-center text-xs text-muted-foreground">
                            {language === "en" ? "No plans yet" : "尚無教案"}
                          </p>
                        )}
                      </div>
                    </TonalCard>
                  );
                })}
              </div>
            ) : (
              /* ── LIST VIEW (Light Mode: divider lines only, no enclosing box; Dark Mode: tonal container) ── */
              <div className="overflow-visible bg-transparent dark:rounded-[24px] dark:bg-surface-container dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.07)] md:dark:rounded-[28px]">
                <div
                  className={cn(
                    "hidden items-center border-b border-foreground/[0.08] py-3 text-[13px] font-medium text-fg-secondary md:grid",
                    planTableColumns,
                  )}
                >
                  <div aria-hidden="true" />
                  <div>{language === "en" ? "Plan Name" : "教案名稱"}</div>
                  <div>{language === "en" ? "Group" : "組別"}</div>
                  <div>{language === "en" ? "Owner" : "負責人"}</div>
                  <div>{language === "en" ? "Updated" : "更新"}</div>
                  <div />
                </div>

                <div className="divide-y divide-foreground/[0.08]">
                  {filteredPlans.map((plan, index) => (
                    <PlanListRow
                      key={plan.id}
                      plan={plan}
                      group={getPlanGroup(plan)}
                      category={getPlanDisplayCategory(plan)}
                      members={getPlanDisplayMembers(plan)}
                      index={index}
                      language={language}
                      desktop={desktopList}
                      animateLayout={!prefersReducedMotion && filteredPlans.length <= 25}
                      handleOpenPlan={handleOpenPlan}
                      prefetchPlan={prefetchPlan}
                      renderPlanLink={renderPlanLink}
                      renderPlanActions={renderPlanActions}
                    />
                  ))}
                </div>
              </div>
            )}
          </m.div>
        </div>
      </div>

      {/* ── MOBILE SQUIRCLE FAB (Matches AdminTimer.tsx) ── */}
      {isAdmin && (
        <button
          type="button"
          data-testid="plans-add-trigger-mobile"
          aria-label="新增教案"
          onClick={() => {
            if (groups.length === 0) {
              toast({
                title: "無法新增",
                description: "目前沒有可用組別，請先到設定新增組別。",
                variant: "destructive",
              });
              return;
            }
            setMobileSheet("add");
          }}
          className={cn(
            "md:hidden fixed right-4 bottom-[calc(var(--mobile-dock-height,4rem)+max(0.875rem,env(safe-area-inset-bottom))+0.75rem)] z-30 h-14 w-14 rounded-[16px] bg-tonal-primary text-tonal-on-primary shadow-[0_6px_18px_-6px_rgba(0,0,0,0.35)] inline-flex items-center justify-center cursor-pointer",
            "transition-transform duration-150 active:scale-[0.94] motion-reduce:transition-none",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary focus-visible:ring-offset-2",
          )}
        >
          <Plus className="h-6 w-6" strokeWidth={2.2} aria-hidden="true" />
        </button>
      )}

      {/* ── MOBILE SHARED BOTTOM SHEET ── */}
      <BottomSheet
        open={mobileSheet !== null}
        onClose={() => setMobileSheet(null)}
        ariaLabel={mobileSheetLabel}
      >
        {mobileSheet === "camp" && (
          <div className="space-y-3 pb-4">
            <h3 className="text-base font-semibold text-foreground">選擇營隊專案</h3>
            <div className="space-y-1.5">
              {yearsWithCamps.sortedYears.map((year) => {
                const campsOfYear = yearsWithCamps.map.get(year) || [];
                return (
                  <div key={year} className="space-y-1.5">
                    <div className="px-1 pt-1 text-xs font-medium text-muted-foreground tabular-nums">
                      {year} 年度
                    </div>
                    {campsOfYear.map((camp) => {
                      const isSelected = camp.id === activeCampId;
                      const isDefault = camp.id === defaultCampId;
                      return (
                        <button
                          key={camp.id}
                          type="button"
                          onClick={() => handleSelectCamp(camp)}
                          className={cn(
                            "flex h-12 w-full cursor-pointer items-center justify-between gap-2 rounded-2xl px-4 text-sm transition-colors",
                            isSelected
                              ? "bg-tonal-primary-soft font-semibold text-tonal-on-primary-soft"
                              : "bg-surface-container-high font-medium text-foreground hover:bg-surface-container-hover",
                          )}
                        >
                          <span className="truncate">{camp.name}</span>
                          {isDefault ? (
                            <Star className="h-3.5 w-3.5 shrink-0 fill-tonal-primary text-tonal-primary" aria-hidden="true" />
                          ) : isSelected ? (
                            <Check className="h-4 w-4 shrink-0" aria-hidden="true" />
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {mobileSheet === "add" && (
          <div className="space-y-3 pb-4">
            <h3 role="status" className="text-base font-semibold text-foreground">{isCreating ? "建立中…" : "選擇組別新增教案"}</h3>
            <div className="space-y-1.5">
              {groups.map((group) => {
                const params = getUnifiedGroupBadgeParams(group.slug, group.nameZh);
                return (
                  <button
                    key={group.id}
                    type="button"
                    data-testid={`plans-add-group-mobile-${group.slug}`}
                    disabled={isCreating}
                    onClick={() => void handleCreatePlan(group.slug)}
                    className="flex h-12 w-full cursor-pointer items-center gap-3 rounded-2xl bg-surface-container-high px-4 text-sm font-medium text-foreground transition-colors hover:bg-surface-container-hover disabled:cursor-wait disabled:opacity-50"
                  >
                    <span
                      className={cn("h-2.5 w-2.5 shrink-0 rounded-full", params.colorDot)}
                      aria-hidden="true"
                    />
                    <span>{language === "zh" ? group.nameZh : group.nameEn}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {mobileSheet === "options" && (
          <div className="space-y-5 pb-4">
            <div>
              <h3 className="mb-2 text-sm font-semibold text-muted-foreground">檢視版型</h3>
              <div className="grid grid-cols-3 gap-2">
                {viewOptions.map((option) => {
                  const isActive = viewType === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      onClick={() => setViewType(option.id)}
                      aria-pressed={isActive}
                      className={cn(
                        "inline-flex h-11 cursor-pointer items-center justify-center gap-1.5 rounded-full text-sm font-medium transition-colors",
                        isActive
                          ? "bg-tonal-primary text-tonal-on-primary"
                          : "bg-surface-container-high text-foreground hover:bg-surface-container-hover",
                      )}
                    >
                      {option.icon}
                      <span>{option.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <h3 className="mb-2 text-sm font-semibold text-muted-foreground">排序方式</h3>
              <div className="grid grid-cols-2 gap-2">
                {sortOptions.map((option) => {
                  const isActive = sortBy === option.id;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      onClick={() => handleSortClick(option.id)}
                      aria-pressed={isActive}
                      className={cn(
                        "inline-flex h-11 cursor-pointer items-center justify-center gap-1.5 rounded-full text-sm font-medium transition-colors",
                        isActive
                          ? "bg-tonal-primary-soft text-tonal-on-primary-soft"
                          : "bg-surface-container-high text-foreground hover:bg-surface-container-hover",
                      )}
                    >
                      {option.icon}
                      <span>{option.mobileLabel}</span>
                      {isActive && option.id !== "smart" && (
                        sortDirection === "asc" ? (
                          <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                        )
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {mobileSheet === "export" && (
          <div className="space-y-3 pb-4">
            <h3 className="text-base font-semibold text-foreground">批次匯出</h3>
            <div className="space-y-1.5">
              <button
                type="button"
                onClick={() => void handleBatchDownload("word", "all")}
                className="flex h-12 w-full cursor-pointer items-center gap-3 rounded-2xl bg-surface-container-high px-4 text-sm font-medium text-foreground transition-colors hover:bg-surface-container-hover"
              >
                <FileText className="h-4 w-4 text-tonal-primary" aria-hidden="true" />
                <span>所有 Word (.docx)</span>
              </button>
              <button
                type="button"
                onClick={() => void handleBatchDownload("pdf", "all")}
                className="flex h-12 w-full cursor-pointer items-center gap-3 rounded-2xl bg-surface-container-high px-4 text-sm font-medium text-foreground transition-colors hover:bg-surface-container-hover"
              >
                <FileText className="h-4 w-4 text-rose-500" aria-hidden="true" />
                <span>所有 PDF (.pdf)</span>
              </button>
              <button
                type="button"
                onClick={() => void handleBatchDownload("word", "filtered")}
                className="flex h-12 w-full cursor-pointer items-center gap-3 rounded-2xl bg-surface-container-high px-4 text-sm font-medium text-muted-foreground transition-colors hover:bg-surface-container-hover hover:text-foreground"
              >
                <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>僅限目前篩選 (Word)</span>
              </button>
              <button
                type="button"
                onClick={() => void handleBatchDownload("pdf", "filtered")}
                className="flex h-12 w-full cursor-pointer items-center gap-3 rounded-2xl bg-surface-container-high px-4 text-sm font-medium text-muted-foreground transition-colors hover:bg-surface-container-hover hover:text-foreground"
              >
                <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>僅限目前篩選 (PDF)</span>
              </button>
            </div>
          </div>
        )}
      </BottomSheet>

      {/* ── DELETE CONFIRMATION ── */}
      <Dialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteTarget(null);
            setDeleteInput("");
          }
        }}
      >
        <DialogContent
          data-testid="plan-delete-dialog"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            deleteInputRef.current?.focus();
          }}
          className="w-[calc(100%-2rem)] max-w-sm space-y-5 rounded-[28px] bg-surface-container p-6 shadow-2xl sm:p-7"
        >
          <DialogHeader className="space-y-2 text-left">
            <DialogTitle className="text-lg font-medium text-foreground">刪除教案檔案</DialogTitle>
            <DialogDescription className="text-[13px] leading-relaxed text-muted-foreground">
              請輸入{" "}
              <span className="rounded-md bg-rose-500/[0.12] px-1.5 py-0.5 font-semibold text-rose-600 dark:text-rose-400">
                delete
              </span>{" "}
              以確認永久刪除「{deleteTarget?.name}」。此動作不可撤銷。
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <label htmlFor="plan-delete-input" className="text-xs font-medium text-muted-foreground">
              輸入 delete 以確認刪除
            </label>
            <input
              id="plan-delete-input"
              ref={deleteInputRef}
              data-testid="plan-delete-input"
              type="text"
              value={deleteInput}
              onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                setDeleteInput(e.target.value)
              }
              placeholder="delete"
              className="h-11 w-full rounded-full bg-surface-container-high px-4 text-base text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-rose-500 md:text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <TonalPillButton
              data-testid="plan-delete-cancel"
              variant="ghost"
              size="md"
              onClick={() => {
                setDeleteTarget(null);
                setDeleteInput("");
              }}
            >
              {/* 已經送出就不能取消了，這時只是關掉視窗 */}
              {isDeleting ? "關閉" : "取消"}
            </TonalPillButton>
            <TonalPillButton
              data-testid="plan-delete-confirm"
              variant="primary"
              size="md"
              onClick={() => void confirmDelete()}
              disabled={deleteInput !== "delete" || isDeleting}
              className="bg-rose-600 text-white hover:bg-rose-700"
            >
              {isDeleting ? "刪除中…" : "確認刪除"}
            </TonalPillButton>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
