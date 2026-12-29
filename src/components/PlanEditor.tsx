"use client"

import { LessonPlan, SCHEDULE_OPTIONS, PlanVersion, Group } from "@/types/plan";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useOverlayScrim } from "@/lib/theme-color";
import { ResponsiveActivitySelectV3 } from "@/components/responsive-activity-select-v3";
import { O2RichEditor } from "@/components/O2RichEditor";
import { ActiveEditorProvider, useActiveEditor } from "@/components/editor/editor-context";
import type { MobileSheetType } from "@/components/editor/mobile/MobileEditorTopBar";
import type { FormatSheetSubView } from "@/components/editor/mobile/MobileFormatSheet";
import { READ_PENDING_HTML, type PendingHtml } from "@/components/editor/docs-behavior";
import { usePlanVersions } from "@/hooks/use-plan-versions";
import { usePlanDraftSync } from "@/hooks/use-plan-draft-sync";
import { versionChain } from "@/lib/version-chain";
import { PropsTable } from "@/components/PropsTable";
import { usePlans } from "@/hooks/use-plans";
import {
  applyPropOps,
  diffProps,
  type PropPatchOp,
} from "@/lib/plan-props";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Loader2,
  ArrowLeft,
  FileDown,
  Plus,
  Trash2,
  FileText,
  Users,
  Package,
  StickyNote,
  MapPin,
  Clock,
  Target,
  Layout,
  Layers,
  BookOpen,
  Undo2,
  Redo2,
  History,
  Save,
  ZoomIn,
  ZoomOut,
  Maximize,
  MoreHorizontal,
  RotateCcw,
  Smartphone,
  Check,
  Pencil,
  Palette,
  PanelLeft,
  ChevronUp,
  ChevronDown,
  Cloud,
  CloudOff
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { format } from "date-fns";
import dynamic from "next/dynamic";
import React, { useState, useMemo, useEffect, useRef, useCallback } from "react";
import { cn, getUnifiedGroupBadgeParams } from "@/lib/utils";
import { PlanAssigneeInput } from "@/components/PlanAssigneeInput";
import { hasFailedWrite, settleSent, trackSent, type SentUpdates } from "@/lib/plan-sync";
import { mergePlanUpdate, readPlanPersonnel, withPersonnelNames, type PersonnelRole } from "@/lib/plan-personnel";
import type { PlanAssignee } from "@/types/plan";
import { useRouter } from "next/navigation";
import { actionBarTheme } from "@/lib/actionbar-theme";
import { useTranslation } from "@/lib/i18n-context";
import { useMascotStore } from "@/store/mascot-store";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { utf8Length } from "@/lib/editor-image";
import { usePresence } from "@/hooks/use-presence";
import { useAuth } from "@/lib/auth-context";
import { LogoLoader } from "@/components/LogoLoader";
import { LEGACY_VERSION_AUTHOR, resolveMemberNickname } from "@/lib/member";
import { AnimatePresence, m, useReducedMotion } from "framer-motion";
import { M3_SPRING_DEFAULT_SPATIAL } from "@/lib/m3-motion";


const FabricCanvas = dynamic(
  () => import("@/components/FabricCanvas").then((mod) => mod.FabricCanvas),
  {
    ssr: false,
    loading: () => (
      <LogoLoader
        label="正在載入藍圖畫布..."
        className="h-[500px] border border-dashed border-stone-200/80 dark:border-white/10 rounded-lg bg-stone-50/50 dark:bg-white/[0.02]"
      />
    )
  }
);
const VersionHistorySidebar = dynamic(
  () => import("./VersionHistorySidebar").then((mod) => mod.VersionHistorySidebar),
  { ssr: false }
);
const DiffHighlighter = dynamic(
  () => import("./DiffHighlighter").then((mod) => mod.DiffHighlighter),
  { ssr: false }
);
const ShortcutsDialog = dynamic(
  () => import("@/components/editor/ShortcutsDialog").then((mod) => mod.ShortcutsDialog),
  { ssr: false }
);
const MobileFormatBar = dynamic(
  () => import("@/components/editor/mobile/MobileFormatBar").then((mod) => mod.MobileFormatBar),
  { ssr: false }
);
const MobileFormatSheet = dynamic(
  () => import("@/components/editor/mobile/MobileFormatSheet").then((mod) => mod.MobileFormatSheet),
  { ssr: false }
);
const MobileInsertSheet = dynamic(
  () => import("@/components/editor/mobile/MobileInsertSheet").then((mod) => mod.MobileInsertSheet),
  { ssr: false }
);
const MobileTableSheet = dynamic(
  () => import("@/components/editor/mobile/MobileTableSheet").then((mod) => mod.MobileTableSheet),
  { ssr: false }
);
const MobileOutlineSheet = dynamic(
  () => import("@/components/editor/mobile/MobileOutlineSheet").then((mod) => mod.MobileOutlineSheet),
  { ssr: false }
);
const MarkdownToolbar = dynamic(
  () => import("@/components/MarkdownToolbar").then((mod) => mod.MarkdownToolbar),
  { ssr: false }
);
const MobileEditorTopBar = dynamic(
  () => import("@/components/editor/mobile/MobileEditorTopBar").then((mod) => mod.MobileEditorTopBar),
  { ssr: false }
);

const LOCK_BADGE_COLORS = [
  "#b91c1c", // red-700
  "#c2410c", // orange-700
  "#0f766e", // teal-700
  "#0369a1", // sky-700
  "#1d4ed8", // blue-700
  "#6d28d9", // violet-700
  "#a21caf", // fuchsia-700
  "#be123c", // rose-700
] as const;

const FieldContainer = ({
  children,
  field,
  isLockedByOther,
  getLockInfo,
  onTakeover
}: {
  children: React.ReactNode,
  field: string,
  isLockedByOther: (f: string) => boolean,
  getLockInfo: (f: string) => any,
  onTakeover?: (f: string, name: string) => void
}) => {
  const locked = isLockedByOther(field);
  const info = getLockInfo(field);
  return (
    <div className="relative group" data-editor-field={field} data-testid={`editor-field-${field}`}>
      <div inert={locked || undefined} className={cn("transition-opacity duration-150 motion-reduce:transition-none", locked && "opacity-50 pointer-events-none")}>
        {children}
      </div>
      {locked && info && (() => {
        let hash = 0;
        const uid = info.uid || '';
        for (let i = 0; i < uid.length; i++) {
          hash = uid.charCodeAt(i) + ((hash << 5) - hash);
        }
        const badgeColor = LOCK_BADGE_COLORS[Math.abs(hash) % LOCK_BADGE_COLORS.length];
        return (
          <div 
            style={{ backgroundColor: badgeColor }}
            className="absolute -top-3 right-2 z-10 text-white text-xs font-bold px-2 py-0.5 rounded-sm shadow-md flex items-center gap-1.5 motion-safe:animate-in motion-safe:fade-in-30 motion-safe:zoom-in-95 motion-safe:duration-200 motion-reduce:animate-none pointer-events-auto"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-white" />
            <span>{info.name} 編輯中</span>
            {onTakeover && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onTakeover(field, info.name || "營隊成員");
                }}
                className="ml-1 min-h-8 px-1.5 py-0.5 bg-black/30 hover:bg-black/50 motion-safe:active:scale-95 text-xs font-medium rounded transition-transform duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white cursor-pointer underline hover:no-underline md:min-h-0"
                title="若對方意外斷線或未釋放，可點擊強制接管編輯"
              >
                強制接管
              </button>
            )}
          </div>
        );
      })()}
    </div>
  );
};


const SectionHeader = ({ title, icon: Icon, tag, actions }: {
  title: string;
  icon?: React.ElementType;
  tag?: string;
  actions?: React.ReactNode;
}) => (
  <div className="flex items-center justify-between gap-3 mb-2.5 pt-2 md:pt-4 first:pt-0 border-b hairline-divider pb-2 transition-colors">
    <div className="flex items-center gap-2.5">
      <h3 className="text-base sm:text-lg font-sans font-medium text-foreground tracking-tight transition-colors">
        {title}
      </h3>
    </div>
    <div className="flex shrink-0 items-center gap-2">
      {actions}
      {tag && (
        <span className="text-xs text-fg-muted hidden sm:inline-flex">
          {tag}
        </span>
      )}
      {Icon && <Icon className="h-4 w-4 text-muted-foreground/60 transition-colors" />}
    </div>
  </div>
);

interface PlanEditorProps {
  plan: LessonPlan;
  groups: Group[];
  onUpdate: (id: string, updates: Partial<LessonPlan>) => Promise<boolean>;
  isSaving: boolean;
  activityTypes?: string[];
}

function stripPlainText(html?: string | null): string {
  if (!html) return "";
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * 給單行 input 的 value 用。舊資料是富文字存的，帶有標籤或 &nbsp; 時才轉成純文字；
 * 其餘原樣回傳，否則正在輸入的空格會被 stripPlainText 的 trim 吃掉。
 */
function toInputText(value?: string | null): string {
  if (!value) return "";
  return /<[^>]*>|&nbsp;|[\r\n]/i.test(value) ? stripPlainText(value) : value;
}

const saveStatuses = {
  saved: { icon: Cloud, text: "已儲存至雲端", className: "text-stone-500 dark:text-stone-400", iconClass: "text-emerald-600 dark:text-emerald-400" },
  saving: { icon: Loader2, text: "儲存中…", className: "text-stone-600 dark:text-stone-300", iconClass: "motion-safe:animate-spin motion-reduce:animate-none" },
  slow: { icon: CloudOff, text: "連線不穩，還沒存好", className: "text-amber-700 dark:text-amber-400", iconClass: "" },
  offline: { icon: CloudOff, text: "離線中，連線後會自動儲存", className: "text-amber-700 dark:text-amber-400", iconClass: "" },
  error: { icon: CloudOff, text: "儲存失敗", className: "text-rose-700 dark:text-rose-400", iconClass: "" },
} as const;

function SaveStatus({ status }: { status: keyof typeof saveStatuses }) {
  const prefersReducedMotion = useReducedMotion();
  const { icon: Icon, text, className, iconClass } = saveStatuses[status];
  return (
    <span
  className={cn(
    "inline-flex min-w-4 shrink-0 items-center whitespace-nowrap text-xs lg:min-w-[calc(6em+1.375rem)]",
    className,
  )}
  title={text}
>
      <AnimatePresence mode="wait" initial={false}>
        <m.span
          key={status}
          initial={prefersReducedMotion ? false : { opacity: 0, y: -2 }}
          animate={{ opacity: 1, y: 0 }}
          exit={prefersReducedMotion ? undefined : { opacity: 0, y: 2 }}
          transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.12, ease: [0.22, 1, 0.36, 1] }}
          className="inline-flex items-center gap-1.5"
        >
          {status === "saved" ? (
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className={cn("size-4 shrink-0", iconClass)}
              aria-hidden="true"
            >
              <path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z" />
              <m.path
                d="M8.5 13.2 10.7 15.4 14.8 11.2"
                initial={prefersReducedMotion ? false : { opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={
                  prefersReducedMotion
                    ? { duration: 0 }
                    : { duration: 0.14, ease: [0.22, 1, 0.36, 1] }
                }
              />
            </svg>
          ) : (
            <Icon className={cn("size-4 shrink-0", iconClass)} aria-hidden="true" />
          )}
          <span className="max-lg:sr-only">{text}</span>
        </m.span>
      </AnimatePresence>
    </span>
  );
}

export function PlanEditor(props: PlanEditorProps) {
  return (
    <ActiveEditorProvider key={props.plan.id}>
      <PlanEditorInner {...props} />
    </ActiveEditorProvider>
  );
}

function PlanEditorInner({
  plan, groups, onUpdate: updatePlanFields, isSaving,
  activityTypes = []
}: PlanEditorProps) {
  const { updatePlanProps } = usePlans();
  const {
    versions, onSaveVersion, onRestoreVersion, onDeleteVersion, onAutoSave, getFullVersionState,
    isUnchangedFromLatest, onUpdateVersionName, loadMoreVersions, versionsLoading, versionsFailed,
  } = usePlanVersions(plan);
  const { t, language } = useTranslation();
  const prefersReducedMotion = useReducedMotion();
  const { member, memberNicknames, memberRealNames, nicknameIndex, accountHints, memberDirectoryReady } = useAuth();
  const { activeEditor, setActiveEditor, canUndo, canRedo, canUndoDrawing, canRedoDrawing, undo, redo, recordPlanChange, clearHistory, setPatchHandler } = useActiveEditor();
  const router = useRouter();
  const { toast } = useToast();
  const flushPendingUpdatesRef = useRef<() => void>(() => {});
  const handleLockDisplaced = useCallback((_field: string, displacedByName: string) => {
    flushPendingUpdatesRef.current();
    toast({
      title: "編輯權已被接管",
      description: `「${displacedByName}」已接管此欄位的編輯權，欄位已暫時鎖定以避免內容衝突。`,
      variant: "destructive",
    });
  }, [toast]);
  const { lockField, unlockField, forceTakeoverField, isLockedByOther, getLockInfo, activeViewers } = usePresence(plan.id, {
    onLockDisplaced: handleLockDisplaced,
  });
  const otherViewers = useMemo(
    () => activeViewers.filter((viewer) => viewer.uid !== member?.uid),
    [activeViewers, member?.uid]
  );

  const [takeoverTarget, setTakeoverTarget] = useState<{ field: string; name: string } | null>(null);
  const [restoreConfirmVersionId, setRestoreConfirmVersionId] = useState<string | null>(null);
  const [deleteConfirmVersionId, setDeleteConfirmVersionId] = useState<string | null>(null);

  const handleTakeover = useCallback((field: string, name: string) => {
    setTakeoverTarget({ field, name });
  }, []);

  const confirmTakeover = useCallback(() => {
    if (!takeoverTarget) return;
    forceTakeoverField(takeoverTarget.field);
    setTakeoverTarget(null);
    toast({
      title: "已接管欄位編輯權",
      description: "您已成功接管該欄位，可直接開始編輯。",
    });
  }, [takeoverTarget, forceTakeoverField, toast]);

  // History Mode State
  const [blueprintMode, setBlueprintMode] = useState<'text' | 'canvas'>(plan.canvasData ? 'canvas' : 'text');

  const blueprintPlanId = useRef(plan.id);
  /** 手機從閱讀模式按「編輯藍圖」：直接進全螢幕，不用再按第二次 */
  const openDrawingRef = useRef(false);
  useEffect(() => {
    if (blueprintPlanId.current === plan.id) return;
    blueprintPlanId.current = plan.id;
    setBlueprintMode(plan.canvasData ? 'canvas' : 'text');
  }, [plan.id, plan.canvasData]);

  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const versionPanelRef = useRef<HTMLDivElement>(null);
  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(null);
  const selectedVersion = versions.find((version) => version.id === selectedVersionId);
  const selectedIndex = versions.findIndex((version) => version.id === selectedVersionId);
  const previousVersion = selectedIndex >= 0 ? versions[selectedIndex + 1] : undefined;
  const isHistoryMode = Boolean(selectedVersionId);
  const showHistoryBar = isSidebarOpen || isHistoryMode;
  const [previewPlan, setPreviewPlan] = useState<LessonPlan | null>(null);
  const [previousPlan, setPreviousPlan] = useState<LessonPlan | null>(null);
  const [isLoadingPreview, setIsLoadingPreview] = useState(false);
  const [previewError, setPreviewError] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);
  const previewContentRef = useRef<HTMLDivElement>(null);
  const planEditorRef = useRef<HTMLDivElement>(null);
  const [changePosition, setChangePosition] = useState(-1);
  const [changeCount, setChangeCount] = useState(0);

  const jumpToChange = (direction: number) => {
    if (changeCount === 0) return;
    setChangePosition((position) => position < 0
      ? (direction > 0 ? 0 : changeCount - 1)
      : (position + direction + changeCount) % changeCount);
  };

  useEffect(() => {
    if (changePosition < 0) return;
    const changes = previewContentRef.current?.querySelectorAll<HTMLElement>("[data-version-change]");
    changes?.forEach((element, index) => {
      for (const token of ["outline", "outline-2", "outline-orange-500"]) {
        element.classList.toggle(token, index === changePosition);
      }
    });
    changes?.[changePosition]?.scrollIntoView({ block: "center" });
  }, [changePosition, previewPlan, previousPlan]);

  const returnToEditor = () => {
    setSelectedVersionId(null);
    setIsSidebarOpen(false);
  };


  // Global Editor Zoom
  const [pageZoom, setPageZoom] = useState(1);
  const [windowWidth, setWindowWidth] = useState(0);
  const zoomContentRef = useRef<HTMLDivElement>(null);
  const [scaledHeight, setScaledHeight] = useState<number | null>(null);
  const PRINT_PAGE_WIDTH = 794;
  const MOBILE_PRINT_SIDE_PADDING = 24;
  const SCROLL_DELTA_THRESHOLD = 6;

  useEffect(() => {
    const handleResize = () => setWindowWidth(window.innerWidth);
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  const isMobile = windowWidth > 0 && windowWidth < 768;
  useOverlayScrim(isSidebarOpen && isMobile, 0.35, versionPanelRef);
  const handleBack = useCallback(() => {
    if (typeof window !== "undefined" && window.history.length > 1) {
      const ref = document.referrer;
      if (ref) {
        try {
          if (new URL(ref).origin === window.location.origin) {
            router.back();
            return;
          }
        } catch {
          // Malformed referrer — fall through to /plans
        }
      }
    }
    router.push("/plans");
  }, [router]);

  const [isMobilePrintView, setIsMobilePrintView] = useState(false);
  const [isEditingMode, setIsEditingMode] = useState(false);
  const [activeMobileSheet, setActiveMobileSheet] = useState<MobileSheetType>(null);
  const [formatSheetInitialView, setFormatSheetInitialView] = useState<FormatSheetSubView>("main");

  useEffect(() => {
    if (!isEditingMode) openDrawingRef.current = false;
  }, [isEditingMode]);

  // Mobile defaults to read-only; desktop stays unlocked (like Google Docs mobile)
  const hasMeasuredViewport = windowWidth > 0;
  useEffect(() => {
    if (!hasMeasuredViewport) return;
    setIsEditingMode(!isMobile);
    setActiveMobileSheet(null);
  }, [hasMeasuredViewport, isMobile]);

  const dismissKeyboard = useCallback(() => {
    if (typeof document !== "undefined" && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  }, []);

  const handleOpenMobileFormat = useCallback(
    (initialView: FormatSheetSubView = "main") => {
      setFormatSheetInitialView(initialView);
      if (activeMobileSheet === "format" && initialView === "main") {
        setActiveMobileSheet(null);
        return;
      }
      dismissKeyboard();
      setActiveMobileSheet("format");
    },
    [activeMobileSheet, dismissKeyboard],
  );

  const handleToggleMobileInsert = useCallback(() => {
    if (activeMobileSheet === "insert") {
      setActiveMobileSheet(null);
      return;
    }
    dismissKeyboard();
    setActiveMobileSheet("insert");
  }, [activeMobileSheet, dismissKeyboard]);

  const handleToggleMobileOutline = useCallback(() => {
    if (activeMobileSheet === "outline") {
      setActiveMobileSheet(null);
      return;
    }
    dismissKeyboard();
    setActiveMobileSheet("outline");
  }, [activeMobileSheet, dismissKeyboard]);

  const handleOpenMobileTable = useCallback(() => {
    dismissKeyboard();
    setActiveMobileSheet("table");
  }, [dismissKeyboard]);

  // Google Docs style top bar collapse state (persisted)
  const [isTopBarCollapsed, setIsTopBarCollapsed] = useState<boolean>(() => {
    if (typeof window !== "undefined") {
      try {
        return localStorage.getItem("plan-editor-topbar-collapsed") === "true";
      } catch {
        return false;
      }
    }
    return false;
  });

  const toggleTopBar = (collapsed: boolean) => {
    setIsTopBarCollapsed(collapsed);
    if (typeof window !== "undefined") {
      try {
        localStorage.setItem("plan-editor-topbar-collapsed", String(collapsed));
      } catch {
        // ignore
      }
    }
  };
  const [isFabVisible, setIsFabVisible] = useState(true);
  const isPrintMode = !showHistoryBar && (!isMobile || isMobilePrintView);
  const isReadOnlyMode = isMobile && !isEditingMode;
  const isInteractionLocked = showHistoryBar || isReadOnlyMode;

  const lastScrollYRef = useRef(0);
  const scrollTickingRef = useRef(false);

  const getClampedScrollY = useCallback(() => {
    if (typeof window === 'undefined') return 0;
    const maxScrollable = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    return Math.min(Math.max(window.scrollY || 0, 0), maxScrollable);
  }, []);

  useEffect(() => {
    if (isEditingMode) {
      setIsFabVisible(false);
      return;
    }

    lastScrollYRef.current = getClampedScrollY();
    setIsFabVisible(true);

    const updateFabVisibility = () => {
      scrollTickingRef.current = false;
      const currentY = getClampedScrollY();
      const previousY = lastScrollYRef.current;
      const delta = currentY - previousY;

      if (currentY <= 8) {
        setIsFabVisible(true);
        lastScrollYRef.current = currentY;
        return;
      }

      if (Math.abs(delta) >= SCROLL_DELTA_THRESHOLD) {
        setIsFabVisible(delta < 0);
        lastScrollYRef.current = currentY;
      }
    };

    const handleScroll = () => {
      if (scrollTickingRef.current) return;
      scrollTickingRef.current = true;
      window.requestAnimationFrame(updateFabVisibility);
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, [getClampedScrollY, isEditingMode, SCROLL_DELTA_THRESHOLD]);

  const mobilePrintFitZoom = useMemo(() => {
    if (!isMobile || !isMobilePrintView || windowWidth <= 0) return 1;
    const availableWidth = Math.max(0, windowWidth - MOBILE_PRINT_SIDE_PADDING);
    return Math.min(1, availableWidth / PRINT_PAGE_WIDTH);
  }, [isMobile, isMobilePrintView, windowWidth]);

  useEffect(() => {
    if (isMobile && isMobilePrintView) {
      setPageZoom(mobilePrintFitZoom);
    }
  }, [isMobile, isMobilePrintView, mobilePrintFitZoom]);

  const handleZoomIn = () => setPageZoom(prev => Math.min(2, prev + 0.1));
  const handleZoomOut = () => setPageZoom(prev => Math.max(0.3, prev - 0.1));
  const handleFitAll = () => setPageZoom(1);

  const handlePrint = async () => {
    try {
      toast({ title: "匯出中", description: "正在產生 PDF 檔案..." });
      const { exportToPdf } = await import("@/lib/export-utils");
      const result = await exportToPdf(withPersonnelNames(getLiveDraft(), memberNicknames, nicknameIndex), { useSaveDialog: false });
      if (result.usedFallback) {
        const detail = result.droppedRichContent.length
          ? `伺服器匯出暫時無法使用，已改用本機產生簡化版 PDF（可能遺失：${result.droppedRichContent.join("、")}）。`
          : "伺服器匯出暫時無法使用，已改用本機產生 PDF，排版可能與預期略有差異。";
        toast({ title: "已下載簡化版 PDF", description: detail });
        return;
      }
      toast({ title: "匯出成功", description: "已下載 PDF 檔案" });
    } catch (err) {
      console.error("PDF export failed", err);
      toast({ title: "匯出失敗", description: "發生錯誤", variant: "destructive" });
    }
  };
  const handleExportWord = async () => {
    try {
      toast({ title: "匯出中", description: "正在產生 Word 檔案..." });
      const { exportToDocx } = await import("@/lib/export-utils");
      await exportToDocx(withPersonnelNames(getLiveDraft(), memberNicknames, nicknameIndex), undefined, { useSaveDialog: false });
      toast({ title: "匯出成功", description: "已經成功下載 Word 檔案" });
    } catch (err) {
      console.error("Word export failed", err);
      toast({ title: "匯出失敗", description: "發生錯誤", variant: "destructive" });
    }
  };

  // Local state for smooth typing without spamming Firestore
  const [localPlan, setLocalPlan] = useState<LessonPlan>(plan);
  const pendingUpdatesRef = useRef<Partial<LessonPlan>>({});
  const sentUpdatesRef = useRef<SentUpdates | null>(null);
  const timeoutRef = useRef<NodeJS.Timeout | null>(null);

  const pendingPropOpsRef = useRef<PropPatchOp[]>([]);
  const sentPropBatchesRef = useRef(new Set<PropPatchOp[]>());
  const propBaseRef = useRef(plan.props ?? []);

  const onUpdate = useCallback((
    id: string,
    updates: Partial<LessonPlan>,
  ): Promise<boolean> => {
    if (updates.props === undefined) {
      return updatePlanFields(id, updates);
    }

    const otherUpdates = { ...updates };
    delete otherUpdates.props;
    const ops = pendingPropOpsRef.current;
    pendingPropOpsRef.current = [];

    // 道具使用操作佇列保護，避免整份舊陣列遮住其他裝置的更新。
    if (sentUpdatesRef.current?.planId === id) {
      delete sentUpdatesRef.current.fields.props;
    }

    if (!ops.length) {
      return Object.keys(otherUpdates).length
        ? updatePlanFields(id, otherUpdates)
        : Promise.resolve(true);
    }

    const batches = sentPropBatchesRef.current;
    batches.add(ops);

    return updatePlanProps(id, ops, otherUpdates).then(
      (ok) => {
        batches.delete(ops);

        if (!ok) {
          let next = propBaseRef.current;
          for (const batch of batches) {
            next = applyPropOps(next, batch);
          }
          next = applyPropOps(next, pendingPropOpsRef.current);

          if (pendingUpdatesRef.current.props !== undefined) {
            pendingUpdatesRef.current.props = next;
          }

          setLocalPlan(current => ({ ...current, props: next }));
        }

        return ok;
      },
      (error) => {
        batches.delete(ops);
        throw error;
      },
    );
  }, [updatePlanFields, updatePlanProps]);
  const {
    syncStatus, setSyncStatus, isOffline, saveSequenceRef,
    dirtyEditorsRef, writeResultsRef, outstanding, markDirty, markFlushedSaved,
  } = usePlanDraftSync(pendingUpdatesRef);
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);

  const [isOutlineOpen, setIsOutlineOpen] = useState(true);
  const [activeSectionId, setActiveSectionId] = useState("section-meta");

  const flushPendingUpdates = useCallback(() => {
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
    if (Object.keys(pendingUpdatesRef.current).length > 0) {
      const updates = pendingUpdatesRef.current;
      pendingUpdatesRef.current = {};
      sentUpdatesRef.current = trackSent(sentUpdatesRef.current, plan.id, updates, Date.now());
      markFlushedSaved(onUpdate(plan.id, updates), updates);
    }
  }, [plan.id, onUpdate, markFlushedSaved]);

  const handleFocus = useCallback((field: string) => {
    setActiveMobileSheet(null);
    const richFields = new Set(["purpose", "process", "content", "openingClosingRemarks", "remarks"]);
    if (!richFields.has(field)) {
      setActiveEditor(null);
    }
    lockField(field);
  }, [lockField, setActiveEditor]);

  const handleBlur = useCallback((field: string) => {
    unlockField(field);
    flushPendingUpdates();
  }, [unlockField, flushPendingUpdates]);

  useEffect(() => {
    // 一般欄位沿用原本的草稿保護。
    sentUpdatesRef.current = settleSent(sentUpdatesRef.current, plan, Date.now());

    const fields = {
      ...sentUpdatesRef.current?.fields,
      ...pendingUpdatesRef.current,
    };

    // 道具在最新快照上重播本機尚未完成的操作。
    propBaseRef.current = plan.props ?? [];
    let props = propBaseRef.current;

    for (const batch of sentPropBatchesRef.current) {
      props = applyPropOps(props, batch);
    }

    props = applyPropOps(props, pendingPropOpsRef.current);

    if (pendingUpdatesRef.current.props !== undefined) {
      pendingUpdatesRef.current.props = props;
    }

    setLocalPlan(mergePlanUpdate(plan, { ...fields, props }));
  }, [plan]);

  // Ensure any pending typing updates are flushed to Firestore before unmount (tab close: handleBeforeUnload below)
  useEffect(() => () => flushPendingUpdates(), [flushPendingUpdates]);
  flushPendingUpdatesRef.current = flushPendingUpdates;
  const syncStatusRef = useRef(syncStatus);
  syncStatusRef.current = syncStatus;

  /** 內文欄位的復原由編輯器負責，走 handleRichUpdate；其他欄位在這裡記下前後的值。 */
  const handlePlanUpdate = (updates: Partial<LessonPlan>) => {
    if (!isUnmountingRef.current) {
      const before = Object.fromEntries(Object.keys(updates).map((key) => {
        const value = localPlan[key as keyof LessonPlan];
        return [key, value ?? (key.endsWith("Assignees") || key.startsWith("canvas") ? null : "")];
      })) as Partial<LessonPlan>;
      recordPlanChange(before, updates);
    }
    handleRichUpdate(updates);
  };

  const handleRichUpdate = useCallback((updates: Partial<LessonPlan>) => {
    // 卸載進行中（父層的清理函式**先於**子層執行，實測確認）：
    // 這時候再排一個 400ms 的 debounce，等於把子層卸載時補送上來的內容
    // 交給一個沒人會再結算的計時器。直接寫出去。
    if (isUnmountingRef.current) {
      pendingUpdatesRef.current = { ...pendingUpdatesRef.current, ...updates };
      latestPlanRef.current = mergePlanUpdate(latestPlanRef.current, updates);
      onUpdateRef.current(planIdRef.current, pendingUpdatesRef.current);
      pendingUpdatesRef.current = {};
      return;
    }
    setLocalPlan(prev => mergePlanUpdate(prev, updates));
    markDirty();

    // Merge into pending
    pendingUpdatesRef.current = { ...pendingUpdatesRef.current, ...updates };

    // Debounce the actual Firestore write with responsive 400ms window
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    timeoutRef.current = setTimeout(() => {
      flushPendingUpdates();
    }, 400);
  }, [flushPendingUpdates, markDirty]);

  const richFieldHandlers = useMemo(() => {
    const make = (field: "purpose" | "process" | "content" | "openingClosingRemarks" | "remarks") => ({
      onChange: (val: string) => {
        handleRichUpdate({ [field]: val });
        dirtyEditorsRef.current.delete(field);
      },
      onFocus: () => handleFocus(field),
      onBlur: () => handleBlur(field),
    });
    return {
      purpose: make("purpose"),
      process: make("process"),
      content: make("content"),
      openingClosingRemarks: make("openingClosingRemarks"),
      remarks: make("remarks"),
    };
  }, [handleRichUpdate, handleFocus, handleBlur, dirtyEditorsRef]);

  const handlePlanUpdateImmediate = (
    updates: Partial<LessonPlan>,
    from: Partial<LessonPlan>,
  ) => {
    if (updates.props !== undefined) {
      const ops = diffProps(from.props ?? [], updates.props);
      pendingPropOpsRef.current.push(...ops);

      const currentProps =
        pendingUpdatesRef.current.props ?? localPlan.props ?? [];

      updates = {
        ...updates,
        props: applyPropOps(currentProps, ops),
      };
    }

    setLocalPlan(prev => mergePlanUpdate(prev, updates));
    pendingUpdatesRef.current = { ...pendingUpdatesRef.current, ...updates };
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
    const pending = pendingUpdatesRef.current;
    pendingUpdatesRef.current = {};
    sentUpdatesRef.current = trackSent(sentUpdatesRef.current, plan.id, pending, Date.now());
    markFlushedSaved(onUpdate(plan.id, pending), pending);
  };

  // 頁面放大到和大綱擠在一起時，先收起大綱（288 是大綱、間距與兩側留白）
  const [outlineFits, setOutlineFits] = useState(true);
  useEffect(() => {
    const query = window.matchMedia(`(min-width: ${Math.ceil(PRINT_PAGE_WIDTH * pageZoom) + 288}px)`);
    const update = () => setOutlineFits(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, [pageZoom]);

  const handlePatchRef = useRef(handlePlanUpdateImmediate);
  useEffect(() => {
    handlePatchRef.current = handlePlanUpdateImmediate;
  });
  useEffect(() => {
    setPatchHandler((patch, from) => handlePatchRef.current(patch, from));
  }, [setPatchHandler]);

  // 換一份教案就是新的一份復原紀錄
  useEffect(() => clearHistory, [plan.id, clearHistory]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      if (e.key === "/") {
        e.preventDefault();
        setIsShortcutsOpen(true);
        return;
      }
      const target = e.target as HTMLElement;
      if (isInteractionLocked || ['INPUT', 'TEXTAREA'].includes(target.tagName) || target.isContentEditable) {
        return;
      }
      const key = e.key.toLowerCase();
      if (key === 'z' || key === 'y') {
        e.preventDefault();
        if (key === 'y' || e.shiftKey) redo();
        else undo();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isInteractionLocked, undo, redo]);

  /** 編輯器裡剛打、還沒等到停手送出來的內文。 */
  const readUnsentEditorText = () => {
    const unsent: Partial<LessonPlan> = {};
    for (const element of planEditorRef.current?.querySelectorAll<HTMLElement>("[data-editor-field]") ?? []) {
      const field = element.dataset.editorField as keyof LessonPlan;
      const richText = element.querySelector<HTMLElement>("[data-rich-text-editor]");
      if (!richText) continue;
      // 只補上編輯器裡還沒送出的字。不要複製畫面的 HTML：裡面有核取清單的報讀文字等
      // 只給畫面用的東西，存進版本再還原，就會寫回教案。
      const detail: PendingHtml = {};
      richText.dispatchEvent(new CustomEvent(READ_PENDING_HTML, { detail }));
      if (detail.html !== undefined) Object.assign(unsent, { [field]: detail.html });
    }
    return unsent;
  };
  const readUnsentEditorTextRef = useRef(readUnsentEditorText);
  readUnsentEditorTextRef.current = readUnsentEditorText;

  const getLiveDraft = (): LessonPlan => ({ ...unsavedDraft(), ...readUnsentEditorText() });

  // Leave room for Firestore's document overhead and edits after pasting.
  const getLiveDraftRef = useRef(getLiveDraft);
  getLiveDraftRef.current = getLiveDraft;
  const remainingPasteBytes = useCallback(
    () => Math.max(0, 900_000 - utf8Length(JSON.stringify(getLiveDraftRef.current()))),
    []
  );
  // 藍圖加圖片時，匯出用的預覽圖也會跟著變大，要先留給它
  const remainingDrawingBytes = () => remainingPasteBytes() - Math.max(0, 160_000 - (localPlan.canvasImage?.length ?? 0));

  const currentPlan = isHistoryMode ? (previewPlan || plan) : localPlan;

  useEffect(() => {
    const el = zoomContentRef.current;
    if (!el || pageZoom === 1) {
      setScaledHeight(null);
      return;
    }
    const measure = () => setScaledHeight(Math.ceil(el.offsetHeight * pageZoom));
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [pageZoom, isPrintMode, currentPlan.id]);
  const isScriptMode = currentPlan.scheduledName === '劇本';

  const personnel = readPlanPersonnel(currentPlan);
  const historyPersonnel = (entry?: LessonPlan | null) => entry
    ? withPersonnelNames(entry, memberNicknames, nicknameIndex, memberDirectoryReady)
    : undefined;
  const previousPersonnel = isHistoryMode ? historyPersonnel(previousPlan ?? previewPlan) : undefined;
  const previewPersonnel = isHistoryMode ? historyPersonnel(previewPlan) : undefined;

  const updatePersonnel = (role: PersonnelRole, assignees: PlanAssignee[]) => {
    const names = assignees.map(entry => entry.name).join("、");
    handlePlanUpdate(role === "lead"
      ? { leadMember: names, leadAssignees: assignees }
      : { assistantMember: names, assistantAssignees: assignees });
  };

  // Auto-Save Trigger
  const autoSaveRef = useRef(onAutoSave);
  // Keep the ref updated with the latest function without triggering effect re-runs
  useEffect(() => {
    autoSaveRef.current = onAutoSave;
  }, [onAutoSave]);

  const onUpdateRef = useRef(onUpdate);
  const planIdRef = useRef(plan.id);
  /** 卸載是否已經開始（父層清理函式一跑就是 true，子層的卸載補送會晚於它）。 */
  const isUnmountingRef = useRef(false);
  /** 自動存版本用的最新內容；不能用父層的 plan，它要等 Firestore 繞一圈才會更新。 */
  const latestPlanRef = useRef(localPlan);
  useEffect(() => {
    latestPlanRef.current = localPlan;
  }, [localPlan]);
  const unsavedDraft = () => mergePlanUpdate(latestPlanRef.current, { ...sentUpdatesRef.current?.fields, ...pendingUpdatesRef.current });

  useEffect(() => {
    onUpdateRef.current = onUpdate;
    planIdRef.current = plan.id;
  }, [onUpdate, plan.id]);

  useEffect(() => {
    // ⚠️ 一定要在這裡重設回 false。
    // React 的嚴格模式（dev）會 mount → 跑清理函式 → 再 mount，所以下面那個
    // `isUnmountingRef.current = true` 在**畫面剛開好時**就會被設成 true。
    // 不重設的話它會一直是 true → 每一次打字都走「立即寫入」那條路
    // → 父層每個字都重新 render → 受控的 input 把後面的字吃掉。
    // 實測症狀：在主關主欄位打「王小明」，資料庫裡只存到「小明」。
    isUnmountingRef.current = false;

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      // 關分頁時來不及等 debounce：連編輯器裡還沒送出的字一起，現在就寫出去
      pendingUpdatesRef.current = { ...pendingUpdatesRef.current, ...readUnsentEditorTextRef.current() };
      const draft = unsavedDraft();
      flushPendingUpdatesRef.current();
      autoSaveRef.current?.(draft);
      // 寫入還沒確認、離線或失敗時，請瀏覽器先問一聲，不要讓內容默默不見
      if (outstanding.current.size > 0 || !navigator.onLine || syncStatusRef.current === "error") {
        e.preventDefault();
        e.returnValue = "";
      }
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      isUnmountingRef.current = true;
      latestPlanRef.current = unsavedDraft();
      // Flush pending on unmount
      if (Object.keys(pendingUpdatesRef.current).length > 0) {
        onUpdateRef.current(planIdRef.current, pendingUpdatesRef.current);
        pendingUpdatesRef.current = {};
      }
      // Only execute auto-save on true component unmount (e.g. navigation)
      // 子層的編輯器比這裡晚清理，最後幾個字那時才會送上來，所以等它們都清理完再存
      const autoSave = autoSaveRef.current;
      queueMicrotask(() => { if (isUnmountingRef.current) autoSave?.(latestPlanRef.current); });
    };
  }, [outstanding]);

  useEffect(() => {
    setPreviewPlan(null);
    setPreviousPlan(null);
    setPreviewError(false);
    setChangePosition(-1);
    setChangeCount(0);
    if (!selectedVersion) {
      setIsLoadingPreview(false);
      return;
    }

    // A selected patch or its comparison baseline may straddle the page boundary.
    if (versionsLoading || loadMoreVersions) {
      const incomplete = (v: PlanVersion) => {
        try { return !versionChain(versions, plan.id, v.id); } catch { return false; }
      };
      if (!previousVersion || incomplete(selectedVersion) || incomplete(previousVersion)) {
        setIsLoadingPreview(true);
        loadMoreVersions?.();
        return;
      }
    }
    let cancelled = false;
    setIsLoadingPreview(true);
    const load = async () => {
      try {
        const target = await getFullVersionState(selectedVersion);
        const prior = previousVersion
          ? await getFullVersionState(previousVersion).catch(() => null)
          : null;
        if (cancelled) return;
        setPreviewPlan(target);
        setPreviousPlan(prior);
      } catch (error) {
        if (cancelled) return;
        console.error("Failed to load version preview:", error);
        setPreviewError(true);
      } finally {
        if (!cancelled) setIsLoadingPreview(false);
      }
    };
    void load();
    return () => { cancelled = true; };
  }, [selectedVersion, previousVersion, getFullVersionState, versions, plan.id, versionsLoading, loadMoreVersions]);

  useEffect(() => {
    const content = previewContentRef.current;
    if (!content) return;
    const countChanges = () => setChangeCount(content.querySelectorAll("[data-version-change]").length);
    countChanges();
    const observer = new MutationObserver(countChanges);
    observer.observe(content, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [previewPlan, previousPlan, blueprintMode, isLoadingPreview]);

  const handleSaveVersion = async (name: string) => {
    const draft = getLiveDraft();
    flushPendingUpdates();

    const nameToSave = name.trim();
    if (!nameToSave) {
      toast({ title: "請輸入版本名稱", variant: "destructive" });
      return;
    }
    const unchanged = isUnchangedFromLatest(draft);
    // 手動存檔即使內容與最新版相同，仍建立具名快照作為書籤（見 save-restore.cy.ts）。
    let saved = false;
    try {
      if (
        (await Promise.all(outstanding.current)).every(Boolean)
        && !hasFailedWrite(writeResultsRef.current)
      ) {
        saved = await onSaveVersion(nameToSave, false, draft);
      }
    } catch (err) {
      console.error('[PlanEditor] 儲存版本失敗:', err);
      saved = false;
    }

    if (!saved) {
      toast({
        title: "版本沒有存成",
        description: "請稍後再試一次；目前的內容沒有受到影響。",
        variant: "destructive",
      });
      throw new Error("Version was not saved");
    }

    useMascotStore.getState().triggerCelebrate();
    toast({
      title: "版本已儲存",
      description: unchanged ? "內容與最新版本相同，已為目前內容建立具名書籤。" : undefined,
    });
  };

  /**
   * 還原到某一個版本。
   * 等它結束 → 用回傳狀態換掉本地草稿並清除復原堆疊 → 退出歷史模式並報成功。
   */
  const handleRestoreVersion = async (versionId: string) => {
    if (isRestoring) return;
    readUnsentEditorText();
    flushPendingUpdates();
    setIsRestoring(true);
    let restored: LessonPlan | null | undefined;
    let failureReason = "這個版本重建不出來（基準快照可能已被刪除），目前的內容沒有被改動。";
    try {
      if (
        (await Promise.all(outstanding.current)).every(Boolean)
        && !hasFailedWrite(writeResultsRef.current)
      ) {
        restored = await onRestoreVersion(versionId);
      } else {
        failureReason = "目前有尚未儲存完成的變更，請確認網路連線後再試。";
      }
    } catch (err) {
      console.error('[PlanEditor] 還原版本失敗:', err);
      const code = err instanceof Error ? err.message : "";
      if (code === "PLAN_CHANGED") {
        failureReason = "這份教案已在其他地方被更新，請重新整理後再還原。";
      } else if (code === "VERSION_CHANGED") {
        failureReason = "版本紀錄已變更，請重新選擇版本後再試。";
      } else if (code === "PLAN_MISSING") {
        failureReason = "找不到這份教案，可能已被刪除。";
      } else if (code === "MISSING_BASE_SNAPSHOT") {
        failureReason = "缺少基準快照，無法完整重建這個版本，目前的內容沒有被改動。";
      }
      restored = null;
    } finally {
      setIsRestoring(false);
    }

    if (!restored) {
      toast({
        title: "還原失敗",
        description: failureReason,
        variant: "destructive",
      });
      return;
    }

    // 丟掉還沒送出的草稿與舊復原紀錄 —— 「還原」的語意就是「不要現在這一份」
    saveSequenceRef.current++;
    pendingUpdatesRef.current = {};
    sentUpdatesRef.current = null;
    pendingPropOpsRef.current = [];
    sentPropBatchesRef.current.clear();
    propBaseRef.current = restored.props ?? [];
    dirtyEditorsRef.current.clear();
    writeResultsRef.current = new Map();
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
    clearHistory();
    setLocalPlan(restored);
    setSyncStatus("saved");

    returnToEditor();
    toast({ title: "已還原版本" });
  };

  /**
   * 刪一筆版本紀錄（經由 AlertDialog 確認後執行）。
   */
  const handleDeleteVersion = async (versionId: string) => {
    let deleted = false;
    try {
      deleted = (await onDeleteVersion?.(versionId)) ?? false;
    } catch (err) {
      console.error('[PlanEditor] 刪除版本失敗:', err);
      deleted = false;
    }

    if (!deleted) {
      toast({
        title: "版本沒有刪掉",
        description: "這一筆是後面版本的重建基準，而那些版本接不回去；為了不讓歷史變成救不回來的廢資料，這次沒有刪除。",
        variant: "destructive",
      });
      return;
    }

    if (selectedVersion?.id === versionId) {
      setSelectedVersionId(null);
    }
    toast({ title: "已刪除版本" });
  };

  const currentGroup = groups.find(group => group.id === currentPlan.groupId)
    || groups.find(group => currentPlan.category === 'teaching' ? group.slug === 'teaching' : group.slug === 'activity')
    || null;
  const currentGroupLabel = currentGroup
    ? (language === 'zh' ? currentGroup.nameZh : currentGroup.nameEn)
    : (currentPlan.category === 'teaching' ? t('TEACHING_PLAN') : t('ACTIVITY_PLAN'));

  const outlineItems = useMemo(() => {
    const items = [
      {
        id: "section-meta",
        label: "基本屬性",
        done: Boolean(stripPlainText(currentPlan.activityName) || currentPlan.scheduledName || personnel.lead.length),
      },
      {
        id: "section-purpose",
        label: t("MISSION_OBJ"),
        done: Boolean(stripPlainText(currentPlan.purpose)),
      },
      ...(!isScriptMode
        ? [
            {
              id: "section-process",
              label: t("PROCEDURES"),
              done: Boolean(stripPlainText(currentPlan.process)),
            },
          ]
        : []),
      {
        id: "section-blueprint",
        label: t("VISUAL_BLUEPRINT"),
        done: Boolean(stripPlainText(currentPlan.content) || currentPlan.canvasData),
      },
      {
        id: "section-props",
        label: t("MATERIALS"),
        done: (currentPlan.props?.length ?? 0) > 0,
      },
      ...(!isScriptMode
        ? [
            {
              id: "section-remarks",
              label: t("OPENING_CLOSING") || "開場與結語",
              done: Boolean(stripPlainText(currentPlan.openingClosingRemarks)),
            },
          ]
        : []),
      {
        id: "section-notes",
        label: "備註",
        done: Boolean(stripPlainText(currentPlan.remarks)),
      },
    ];
    return items;
  }, [currentPlan, isScriptMode, personnel.lead.length, t]);

  const totalCharCount = useMemo(() => {
    const combined = [
      currentPlan.purpose,
      isScriptMode ? "" : currentPlan.process,
      currentPlan.content,
      isScriptMode ? "" : currentPlan.openingClosingRemarks,
      currentPlan.remarks,
    ]
      .map((part) => stripPlainText(part))
      .join("");
    return combined.replace(/\s+/g, "").length;
  }, [currentPlan, isScriptMode]);

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const elements = outlineItems
      .map((item) => document.getElementById(item.id))
      .filter((el): el is HTMLElement => Boolean(el));
    if (!elements.length) return;

    const isAtBottom = () => {
      const docHeight = document.documentElement.scrollHeight;
      return docHeight > window.innerHeight && window.scrollY + window.innerHeight >= docHeight - 24;
    };

    const observer = new IntersectionObserver(
      (entries) => {
        if (isAtBottom()) {
          setActiveSectionId(elements[elements.length - 1].id);
          return;
        }
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]?.target.id) {
          setActiveSectionId(visible[0].target.id);
        }
      },
      { rootMargin: "-20% 0px -65% 0px", threshold: 0 },
    );
    elements.forEach((el) => observer.observe(el));

    const handleScroll = () => {
      if (isAtBottom()) {
        setActiveSectionId(elements[elements.length - 1].id);
      }
    };
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", handleScroll);
    };
  }, [outlineItems, isHistoryMode]);

  const scrollToSection = (sectionId: string) => {
    setActiveSectionId(sectionId);
    document.getElementById(sectionId)?.scrollIntoView({
      behavior: prefersReducedMotion ? "instant" : "smooth",
      block: "start",
    });
  };

  const handleDoneMobileEditing = useCallback(async () => {
    setActiveMobileSheet(null);
    if (typeof document !== "undefined" && document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    const unsent = readUnsentEditorTextRef.current();
    if (Object.keys(unsent).length > 0) {
      pendingUpdatesRef.current = { ...pendingUpdatesRef.current, ...unsent };
    }
    flushPendingUpdates();

    if (typeof navigator !== "undefined" && !navigator.onLine) {
      setIsEditingMode(false);
      toast({
        title: "離線中",
        description: "變更已暫存，將於恢復連線後自動儲存。",
      });
      return;
    }

    if (outstanding.current.size > 0 || hasFailedWrite(writeResultsRef.current)) {
      const pending = Promise.all(Array.from(outstanding.current)).then((results) => ({
        done: true as const,
        ok: results.every(Boolean) && !hasFailedWrite(writeResultsRef.current),
      }));
      const timeout = new Promise<{ done: false }>((resolve) =>
        window.setTimeout(() => resolve({ done: false }), 3000)
      );
      const outcome = await Promise.race([pending, timeout]);
      if (outcome.done && !outcome.ok) {
        toast({
          title: "儲存未完成",
          description: "部分變更尚未儲存成功，請確認網路後再試一次。",
          variant: "destructive",
        });
        return;
      }
      if (!outcome.done) {
        toast({
          title: "仍在同步中",
          description: "變更正在上傳至雲端，請留意上方儲存狀態。",
        });
      }
    }

    setIsEditingMode(false);
  }, [flushPendingUpdates, toast]);

  const effectiveSaving = isSaving && syncStatus === "saved";
  const resolvedSyncStatus = isOffline ? "offline" : effectiveSaving ? "saving" : syncStatus;

  return (
    <div ref={planEditorRef} className={cn(
      "flex flex-row font-body transition-colors relative w-full min-h-[100dvh] bg-background text-foreground"
    )}>
      <div className="flex-1 min-w-0 relative flex flex-col">
        {showHistoryBar ? (
          <header data-testid={isHistoryMode ? "editor-history-banner" : undefined}
            className="no-print sticky top-0 z-40 flex flex-wrap items-center gap-2 border-b bg-card px-3 py-2 sm:px-5">
            <Button type="button" variant="ghost" size="icon" aria-label="返回教案編輯"
              className="h-11 w-11 md:h-9 md:w-9"
              data-testid="editor-version-cancel" onClick={returnToEditor} disabled={isRestoring}>
              <ArrowLeft className="h-4 w-4" />
            </Button>
            <div className="mr-auto min-w-0">
              <p className="truncate text-sm font-semibold">
                {selectedVersion ? selectedVersion.versionName || selectedVersion.name : "當前版本"}
              </p>
              {selectedVersion && (
                <p className="text-xs text-muted-foreground">
                  {format(selectedVersion.createdAt, "yyyy/MM/dd HH:mm:ss")} · {resolveMemberNickname(memberNicknames, selectedVersion.authorId, selectedVersion.authorName, LEGACY_VERSION_AUTHOR)}
                </p>
              )}
            </div>
            {selectedVersion && (
              <div className="flex items-center gap-0.5" aria-label="變更位置">
                <Button type="button" variant="ghost" size="icon" aria-label="上一個變更"
                  disabled={!changeCount} onClick={() => jumpToChange(-1)} className="h-11 w-11 md:h-8 md:w-8">
                  <ChevronUp className="h-4 w-4" />
                </Button>
                <span className="min-w-9 text-center text-xs text-muted-foreground tabular-nums" aria-live="polite">
                  {changePosition + 1}/{changeCount}
                </span>
                <Button type="button" variant="ghost" size="icon" aria-label="下一個變更"
                  disabled={!changeCount} onClick={() => jumpToChange(1)} className="h-11 w-11 md:h-8 md:w-8">
                  <ChevronDown className="h-4 w-4" />
                </Button>
              </div>
            )}
            {!isSidebarOpen && (
              <Button type="button" variant="outline" size="sm" onClick={() => setIsSidebarOpen(true)}
                className="min-h-11 md:min-h-0"
                aria-label="展開版本紀錄" data-testid="editor-history-trigger" disabled={isRestoring}>
                <History className="h-4 w-4" /> <span className="hidden sm:inline">版本紀錄</span>
              </Button>
            )}
            {selectedVersion && (
              <Button type="button" size="sm" data-testid="editor-version-restore"
                className="min-h-11 md:min-h-0"
                disabled={isLoadingPreview || !previewPlan || isRestoring}
                onClick={() => setRestoreConfirmVersionId(selectedVersion.id)}>
                {isRestoring ? <Loader2 className="h-4 w-4 motion-safe:animate-spin motion-reduce:animate-none" /> : <RotateCcw className="h-4 w-4" />}
                還原此版本
              </Button>
            )}
          </header>
        ) : (
        <TooltipProvider delayDuration={200}>
          <div className="no-print sticky top-0 z-40 w-full bg-[#FAF8F5] dark:bg-[#0B1012] border-b border-stone-200/80 dark:border-white/10 shadow-2xs select-none">
            {/* Mobile Top Bar (Google Docs M3 Expressive) */}
            {isMobile && (
              <MobileEditorTopBar
                title={toInputText(currentPlan.activityName)}
                groupDotClass={getUnifiedGroupBadgeParams(currentGroup?.slug || currentPlan.category, currentGroup?.nameZh || "").colorDot}
                isEditingMode={isEditingMode}
                isMobilePrintView={isMobilePrintView}
                syncStatus={resolvedSyncStatus}
                otherViewerCount={otherViewers.length}
                canUndo={canUndo && !isInteractionLocked}
                canRedo={canRedo && !isInteractionLocked}
                activeSheet={activeMobileSheet}
                onBack={handleBack}
                onDoneEditing={handleDoneMobileEditing}
                onUndo={undo}
                onRedo={redo}
                onToggleInsert={handleToggleMobileInsert}
                onOpenOutline={handleToggleMobileOutline}
                onTogglePrintView={() => setIsMobilePrintView((prev) => !prev)}
                onOpenHistory={() => {
                  setActiveMobileSheet(null);
                  setIsSidebarOpen(true);
                }}
                onExportPdf={() => void handlePrint()}
                onExportWord={() => void handleExportWord()}
              />
            )}

            {/* Desktop Top Bar (Row 1 + Row 2) */}
            <div className="hidden md:block">
            {/* Row 1: Document Info & Global Actions (Collapsible) */}
            <div
              inert={isTopBarCollapsed || undefined}
              aria-hidden={isTopBarCollapsed || undefined}
              className={cn(
                "w-full px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-4 transition-opacity duration-150 ease-camp-enter motion-reduce:transition-none overflow-hidden bg-[#FAF8F5] dark:bg-[#0B1012]",
                isTopBarCollapsed
                  ? "max-h-0 opacity-0 py-0 border-b-0 pointer-events-none"
                  : "max-h-20 opacity-100 py-1.5 sm:py-2 border-b border-stone-200/60 dark:border-white/5"
              )}
            >
              {/* Left: Navigation, Badge, Title Input, Cloud Status */}
              <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
                <button
                  type="button"
                  data-testid="editor-back"
                  onClick={handleBack}
                  className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg text-xs font-medium text-stone-600 dark:text-stone-300 hover:bg-stone-200/70 dark:hover:bg-white/10 cursor-pointer group shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary focus-visible:ring-inset"
                  title="返回上一頁"
                  aria-label="返回上一頁"
                >
                  <ArrowLeft className="w-4 h-4 transition-transform duration-150 motion-safe:group-hover:-translate-x-0.5 motion-reduce:transition-none text-orange-500" />
                  <span className="hidden sm:inline">返回</span>
                </button>

                <div className="w-px h-4 bg-stone-200 dark:bg-white/10 shrink-0" />

                {/* Group Badge */}
                {(() => {
                  const params = getUnifiedGroupBadgeParams(currentGroup?.slug || currentPlan.category, currentGroup?.nameZh || '');
                  return (
                    <span className={cn(
                      "inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border shrink-0",
                      params.softBg,
                      params.softText,
                      params.softBorder
                    )}>
                      <span className={cn("w-1.5 h-1.5 rounded-full shrink-0 shadow-xs", params.colorDot)} />
                      <span>{currentGroupLabel}</span>
                    </span>
                  );
                })()}

                {/* Editable Document Title (Google Docs style) */}
                <input
                  data-testid="editor-title-input"
                  value={toInputText(currentPlan.activityName)}
                  onChange={(e) => handlePlanUpdate({ activityName: e.target.value })}
                  className="text-sm sm:text-base font-bold font-headline tracking-tight bg-transparent hover:bg-stone-200/50 dark:hover:bg-white/5 focus:bg-white dark:focus:bg-stone-900 border border-transparent hover:border-stone-300/70 dark:hover:border-white/15 focus:border-orange-500/50 rounded-lg px-2 py-0.5 transition-colors text-foreground truncate max-w-[140px] sm:max-w-[240px] md:max-w-[380px] lg:max-w-[500px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 placeholder:text-muted-foreground/40"
                  placeholder={t('ENTER_TITLE')}
                  readOnly={isInteractionLocked}
                  title="教案名稱 (點擊修改)"
                />

                {/* Cloud Save Status */}
                <div className="flex items-center gap-1.5 shrink-0 pl-1" data-testid="editor-save-status" role="status">
                  <SaveStatus status={resolvedSyncStatus} />
                </div>
              </div>

              {/* Right: Active Viewers, Outline, History, Export */}
              <div className="flex items-center gap-1 sm:gap-2 shrink-0">
                {otherViewers.length > 0 && (
                  <div
                    data-testid="editor-active-viewers"
                    className="hidden sm:flex items-center gap-1.5 pr-1"
                    title={otherViewers.map((v) => v.name).join("、")}
                    aria-label={`另有 ${otherViewers.length} 人正在檢視：${otherViewers.map((v) => v.name).join("、")}`}
                  >
                    <div className="flex -space-x-1.5">
                      {otherViewers.slice(0, 3).map((viewer) => {
                        let hash = 0;
                        for (let i = 0; i < viewer.uid.length; i++) {
                          hash = viewer.uid.charCodeAt(i) + ((hash << 5) - hash);
                        }
                        const hue = Math.abs(hash) % 360;
                        return (
                          <span
                            key={viewer.uid}
                            style={{ backgroundColor: `hsl(${hue}, 68%, 42%)` }}
                            className="inline-flex h-6 w-6 items-center justify-center rounded-full border-2 border-[#FAF8F5] text-xs font-semibold text-white dark:border-[#0B1012]"
                          >
                            {viewer.name.slice(0, 1)}
                          </span>
                        );
                      })}
                    </div>
                    <span className="hidden lg:inline text-xs text-muted-foreground tabular-nums">
                      {otherViewers.length} 人檢視中
                    </span>
                  </div>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  title={isOutlineOpen ? "收合章節大綱" : "展開章節大綱"}
                  onClick={() => setIsOutlineOpen((prev) => !prev)}
                  className={cn(
                    "hidden xl:inline-flex h-8 px-2.5 rounded-lg text-xs font-medium text-stone-600 dark:text-stone-300 hover:bg-stone-200/70 dark:hover:bg-white/10 gap-1.5",
                    isOutlineOpen && "bg-orange-500/10 text-orange-600 dark:text-orange-400"
                  )}
                >
                  <PanelLeft className="w-4 h-4" />
                  <span>大綱</span>
                </Button>

                <Button
                  variant="ghost"
                  size="sm"
                  title="版本紀錄"
                  data-testid="editor-history-trigger"
                  onClick={() => setIsSidebarOpen(true)}
                  className={cn(
                    "h-8 px-2.5 rounded-lg text-xs font-medium text-stone-600 dark:text-stone-300 hover:bg-stone-200/70 dark:hover:bg-white/10 gap-1.5",
                    isSidebarOpen && "bg-stone-200 dark:bg-white/15 text-orange-600 dark:text-orange-400"
                  )}
                >
                  <History className="w-4 h-4" />
                  <span className="hidden sm:inline">版本紀錄</span>
                </Button>

                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="sm"
                      data-testid="editor-export-trigger"
                      className="h-8 px-2.5 rounded-lg text-xs font-medium text-stone-600 dark:text-stone-300 hover:bg-stone-200/70 dark:hover:bg-white/10 gap-1.5"
                    >
                      <FileDown className="w-4 h-4" />
                      <span className="hidden sm:inline">匯出</span>
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-36 rounded-lg border border-stone-200/80 dark:border-white/10 bg-white dark:bg-[#14191C] shadow-2xl p-1.5 z-[60]">
                    <DropdownMenuItem data-testid="editor-export-pdf" onClick={handlePrint} className="text-xs py-2 px-3 rounded-md cursor-pointer hover:bg-stone-100 dark:hover:bg-white/5 flex items-center gap-2">
                      <FileText className="w-4 h-4 text-rose-500" />
                      <span>PDF (.pdf)</span>
                    </DropdownMenuItem>
                    <DropdownMenuItem data-testid="editor-export-word" onClick={handleExportWord} className="text-xs py-2 px-3 rounded-md cursor-pointer hover:bg-stone-100 dark:hover:bg-white/5 flex items-center gap-2">
                      <FileText className="w-4 h-4 text-orange-500" />
                      <span>WORD (.docx)</span>
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>

              </div>
            </div>

            {/* Row 2: Formatting Toolbar (Desktop only: Sticks flush to top: 0 when Row 1 is collapsed, Hidden on mobile) */}
            <div className="hidden md:flex w-full px-2 sm:px-4 py-1 items-center justify-between gap-1 bg-[#FAF8F5] dark:bg-[#0B1012]">
              <div className="flex min-w-0 flex-1 items-center gap-0.5">
                {/* Undo / Redo */}
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={undo}
                      disabled={!canUndo || isInteractionLocked}
                      className="h-8 w-8 rounded-lg text-stone-600 dark:text-stone-300 hover:bg-stone-200/70 dark:hover:bg-white/10 shrink-0 disabled:opacity-40"
                      aria-label="復原"
                    >
                      <Undo2 className="h-4 w-4" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom" className="text-xs">復原 (Ctrl+Z)</TooltipContent>
                </Tooltip>

                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={redo}
                      disabled={!canRedo || isInteractionLocked}
                      className="h-8 w-8 rounded-lg text-stone-600 dark:text-stone-300 hover:bg-stone-200/70 dark:hover:bg-white/10 shrink-0 disabled:opacity-40"
                      aria-label="重做"
                    >
                      <Redo2 className="h-4 w-4" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom" className="text-xs">重做 (Ctrl+Y)</TooltipContent>
                </Tooltip>

                <div className="w-px h-4 bg-stone-200 dark:bg-white/10 mx-0.5 shrink-0" />

                {/* Zoom Dropdown */}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-8 px-2 rounded-lg text-xs tabular-nums text-stone-600 dark:text-stone-300 hover:bg-stone-200/70 dark:hover:bg-white/10 gap-1 shrink-0"
                      title="縮放頁面"
                    >
                      <span>{Math.round(pageZoom * 100)}%</span>
                      <ChevronDown className="h-3 w-3 text-stone-400" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="start" className="w-40 rounded-lg border border-stone-200/80 dark:border-white/10 bg-white dark:bg-[#14191C] shadow-2xl p-1.5 z-[60]">
                    <DropdownMenuItem onClick={handleZoomIn} disabled={pageZoom >= 2} className="text-xs py-2 px-3 rounded-md gap-2 cursor-pointer hover:bg-stone-100 dark:hover:bg-white/5">
                      <ZoomIn className="h-3.5 w-3.5" /> 放大
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={handleZoomOut} disabled={pageZoom <= 0.3} className="text-xs py-2 px-3 rounded-md gap-2 cursor-pointer hover:bg-stone-100 dark:hover:bg-white/5">
                      <ZoomOut className="h-3.5 w-3.5" /> 縮小
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={handleFitAll} className="text-xs py-2 px-3 rounded-md gap-2 cursor-pointer hover:bg-stone-100 dark:hover:bg-white/5">
                      <Maximize className="h-3.5 w-3.5" /> 回到 100%
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>

                <div className="w-px h-4 bg-stone-200 dark:bg-white/10 mx-0.5 shrink-0" />

                {/* Rich Text Markdown Formatting Toolbar */}
                {!isMobile && <MarkdownToolbar onShowShortcuts={() => setIsShortcutsOpen(true)} />}
              </div>

              {/* Right actions: Expand/Collapse Toggle */}
              <div className="flex items-center gap-1 shrink-0 pl-2">
                {/* 第一列收起來時，儲存狀態改顯示在這裡 */}
                {isTopBarCollapsed && (
                  <div className="flex shrink-0 items-center pr-1" data-testid="editor-save-status-compact" role="status">
                    <SaveStatus status={resolvedSyncStatus} />
                  </div>
                )}
                {/* Google Docs-style Collapse / Expand Chevron on the right of toolbar */}
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => toggleTopBar(!isTopBarCollapsed)}
                      className={cn(
                        "h-8 w-8 rounded-lg shrink-0 transition-colors",
                        isTopBarCollapsed
                          ? "text-orange-600 dark:text-orange-400 bg-orange-500/10 hover:bg-orange-500/20"
                          : "text-stone-500 hover:text-foreground hover:bg-stone-200/70 dark:hover:bg-white/10"
                      )}
                      aria-expanded={!isTopBarCollapsed}
aria-label={isTopBarCollapsed ? "展開頂部列" : "收闔頂部列"}
                    >
                      {isTopBarCollapsed ? (
                        <ChevronDown className="w-4 h-4" />
                      ) : (
                        <ChevronUp className="w-4 h-4" />
                      )}
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom" className="text-xs">
                    {isTopBarCollapsed ? "展開頂部列" : "收闔頂部列 (只留工具列)"}
                  </TooltipContent>
                </Tooltip>
              </div>
            </div>
            </div>
          </div>
        </TooltipProvider>
        )}

        <div className={cn(
          "w-full flex items-start justify-center gap-6 px-0 sm:px-4 md:px-6 xl:px-8 pt-3 sm:pt-6",
          !showHistoryBar && "mx-auto max-w-[1160px]"
        )} style={!isMobile && !showHistoryBar && isPrintMode && pageZoom > 1 ? { maxWidth: 1160 * pageZoom, justifyContent: "safe center" } : undefined}>
          {/* Desktop Left Outline / TOC */}
          {!showHistoryBar && isOutlineOpen && outlineFits && (
            <aside
              aria-label="教案章節大綱"
              className="hidden xl:flex w-52 shrink-0 flex-col gap-3 sticky top-28 self-start pt-4"
            >
              <div className="rounded-xl border border-stone-200/80 dark:border-white/10 bg-white/70 dark:bg-white/[0.02] backdrop-blur-md p-3 space-y-2.5">
                <div className="flex items-center justify-between px-1">
                  <span className="text-xs font-medium text-muted-foreground">
                    章節大綱
                  </span>
                  <span className="text-xs tabular-nums text-muted-foreground">
                    {outlineItems.filter((item) => item.done).length}/{outlineItems.length}
                  </span>
                </div>
                <nav className="space-y-0.5">
                  {outlineItems.map((item) => {
                    const active = activeSectionId === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => scrollToSection(item.id)}
                        className={cn(
                          "relative flex w-full items-center gap-2 rounded-lg py-1.5 pl-3 pr-2 text-left text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary",
                          active
                            ? "bg-orange-500/10 font-medium text-orange-700 dark:text-orange-300"
                            : "text-muted-foreground hover:bg-stone-100 hover:text-foreground dark:hover:bg-white/5",
                        )}
                      >
                        {active && (
                          <m.span
                            layoutId="editor-outline-active"
                            aria-hidden="true"
                            transition={prefersReducedMotion ? { duration: 0 } : M3_SPRING_DEFAULT_SPATIAL}
                            className="absolute left-0.5 top-1.5 bottom-1.5 w-[3px] rounded-full bg-orange-500 dark:bg-orange-400"
                          />
                        )}
                        <span
                          className={cn(
                            "size-1.5 shrink-0 rounded-full transition-colors",
                            item.done
                              ? "bg-orange-500"
                              : "bg-stone-300 dark:bg-stone-700",
                          )}
                        />
                        <span className="truncate">{item.label}</span>
                      </button>
                    );
                  })}
                </nav>
                <div className="border-t border-stone-200/70 dark:border-white/10 pt-2 px-1 space-y-1 text-xs text-muted-foreground">
                  <div className="flex items-center justify-between">
                    <span>內文字數</span>
                    <span className="tabular-nums text-foreground">{totalCharCount}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span>道具項目</span>
                    <span className="tabular-nums text-foreground">{currentPlan.props?.length ?? 0}</span>
                  </div>
                  <p className="pt-1 text-xs leading-relaxed text-muted-foreground/80">
                    提示：在段落輸入 <kbd className="rounded border px-1 text-xs font-medium">@</kbd> 插入表格、清單等
                  </p>
                </div>
              </div>
            </aside>
          )}

          <div className="w-full min-w-0 flex-1 flex flex-col items-center"
            style={!isMobile && isPrintMode ? { minWidth: PRINT_PAGE_WIDTH * pageZoom } : undefined}>
            <main className="flex-1 w-full flex flex-col items-center relative shrink-0 overflow-visible pb-24 sm:pb-40">
              <div
                className="relative"
                style={{
                  width: isPrintMode ? `${PRINT_PAGE_WIDTH * pageZoom}px` : '100%',
                  maxWidth: isPrintMode ? 'none' : showHistoryBar ? '900px' : '100%',
                  height: pageZoom !== 1 && scaledHeight !== null ? `${scaledHeight}px` : undefined,
                }}
              >
                <div
                  ref={zoomContentRef}
                  style={{
                    width: isPrintMode ? `${PRINT_PAGE_WIDTH}px` : '100%',
                    ...(pageZoom !== 1
                      ? {
                          transform: `scale(${pageZoom})`,
                          transformOrigin: isPrintMode ? 'top left' : 'top center',
                        }
                      : undefined),
                  }}
                  className={cn(
                    "transition-opacity duration-200 ease-out motion-reduce:transition-none",
                    !isPrintMode && "[&_.prose]:text-[inherit] [&_.prose_p]:text-[inherit] [&_.prose_li]:text-[inherit] [&_.prose_h1]:text-[2em] [&_.prose_h2]:text-[1.5em] [&_.prose_h3]:text-[1.17em]"
                  )}
                >
                  {isHistoryMode && !previewPlan ? (
                    <div role={previewError || !selectedVersion ? "alert" : "status"}
                      className="flex min-h-[260px] w-full items-center justify-center gap-2 p-4 text-muted-foreground">
                      {!previewError && selectedVersion && <Loader2 className="h-5 w-5 motion-safe:animate-spin motion-reduce:animate-none" />}
                      {previewError || !selectedVersion ? "無法開啟此版本，請選擇另一個版本。" : "正在載入版本…"}
                    </div>
                  ) : (
                    <div className={cn(
                      "w-full overflow-visible transition-opacity duration-150 motion-reduce:transition-none",
                      isPrintMode
                        ? "studio-sheet rounded-none sm:rounded-xl"
                        : "studio-sheet rounded-none border-x-0 border-t-0 my-0 sm:rounded-xl sm:border sm:hairline-divider sm:my-6"
                    )}>
                      <div className={cn(
                        "leading-[1.65]",
                        isPrintMode ? "px-6 md:px-10 py-10 space-y-6 md:space-y-8" : "px-3.5 py-5 space-y-6 sm:px-8 sm:py-10 sm:space-y-8 md:px-12"
                      )}>
                        {isHistoryMode && previousVersion && !previousPlan && (
                          <p role="status" className="text-sm text-muted-foreground">無法載入前一版本作為比較基準，以下僅顯示所選版本內容（未標記差異）。</p>
                        )}
                        {isHistoryMode && !previousVersion && previewPlan && (
                          <p role="status" className="text-sm text-muted-foreground">此為目前最早的版本，無前一版本可比較。</p>
                        )}
                        <div ref={previewContentRef} className="space-y-8 md:space-y-10">
                          {/* Document Header + Notion-style Compact Properties Card */}
                          <section id="section-meta" className="scroll-mt-28 space-y-5">
                            {!isScriptMode && (
                              <div>
                                {isHistoryMode ? (
                                  <div className="text-2xl sm:text-3xl font-bold tracking-tight">
                                    <DiffHighlighter type="markdown" oldValue={(previousPlan ?? previewPlan)?.activityName} newValue={previewPlan?.activityName} />
                                  </div>
                                ) : (
                                  <FieldContainer field="activityName" isLockedByOther={isLockedByOther} getLockInfo={getLockInfo} onTakeover={handleTakeover}>
                                    <input
                                      type="text"
                                      aria-label={t('SUBJECT')}
                                      value={toInputText(currentPlan.activityName)}
                                      onChange={(e) => handlePlanUpdate({ activityName: e.target.value })}
                                      onFocus={() => handleFocus('activityName')}
                                      onBlur={() => handleBlur('activityName')}
                                      placeholder="輸入教案名稱 / Enter subject title"
                                      readOnly={isInteractionLocked}
                                      className={cn(
                                        "w-full border-0 border-b border-transparent bg-transparent px-1 py-1 text-2xl sm:text-3xl font-bold font-headline tracking-tight text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 placeholder:text-muted-foreground/35",
                                        isInteractionLocked
                                          ? "cursor-default"
                                          : "hover:border-stone-200 focus:border-orange-500/60 dark:hover:border-white/10"
                                      )}
                                    />
                                  </FieldContainer>
                                )}
                              </div>
                            )}

                            <div className={cn(
                              "rounded-2xl p-3.5 sm:p-4 space-y-3 transition-colors",
                              isHistoryMode
                                ? "border border-foreground/[0.06] bg-surface-container/35 dark:bg-white/[0.02]"
                                : "bg-surface-container/60 dark:bg-[#0B1012]/65"
                            )}>
                              {/* Property Row: Activity Type */}
                              <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-3">
                                <div className="flex w-28 shrink-0 items-center gap-1.5 text-xs font-medium text-muted-foreground">
                                  <Layers className="size-3.5 text-orange-500" aria-hidden="true" />
                                  <span>活動類型</span>
                                </div>
                                <div className="min-w-0 flex-1">
                                  {isHistoryMode ? (
                                    <div className="px-1 py-0.5 text-sm text-foreground">
                                      <DiffHighlighter type="text" oldValue={(previousPlan ?? previewPlan)?.scheduledName} newValue={previewPlan?.scheduledName} />
                                    </div>
                                  ) : (
                                    <ResponsiveActivitySelectV3
                                      value={currentPlan.scheduledName || ""}
                                      onValueChange={(val) => handlePlanUpdate({ scheduledName: val })}
                                      options={activityTypes}
                                      disabled={isInteractionLocked}
                                    />
                                  )}
                                </div>
                              </div>

                              {!isScriptMode && (
                                <>
                                  <div className="border-t border-foreground/[0.08] pt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4">
                                    <div className="space-y-1.5">
                                      <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                                        <span className="w-1.5 h-1.5 rounded-full bg-orange-500" />
                                        <span>{t('LEAD')}</span>
                                      </div>
                                      {isHistoryMode ? (
                                        <div className="px-1 py-0.5 text-sm text-foreground">
                                          <DiffHighlighter
                                            type="text"
                                            oldValue={previousPersonnel?.leadMember ?? ''}
                                            newValue={previewPersonnel?.leadMember ?? ''}
                                          />
                                        </div>
                                      ) : (
                                        <FieldContainer field="leadMember" isLockedByOther={isLockedByOther} getLockInfo={getLockInfo} onTakeover={handleTakeover}>
                                          <PlanAssigneeInput
                                            label={t("LEAD")}
                                            value={personnel.lead}
                                            nicknames={memberNicknames}
                                            realNames={memberRealNames}
                                            byName={nicknameIndex}
                                            accountHints={accountHints}
                                            directoryReady={memberDirectoryReady}
                                            disabled={isInteractionLocked || isLockedByOther("leadMember")}
                                            onUpdate={entries => updatePersonnel("lead", entries)}
                                            onFocus={() => handleFocus("leadMember")}
                                            onBlur={() => handleBlur("leadMember")}
                                          />
                                        </FieldContainer>
                                      )}
                                    </div>
                                    <div className="space-y-1.5">
                                      <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                                        <span className="w-1.5 h-1.5 rounded-full bg-stone-400" />
                                        <span>{t('ASSISTANT')}</span>
                                      </div>
                                      {isHistoryMode ? (
                                        <div className="px-1 py-0.5 text-sm text-foreground">
                                          <DiffHighlighter
                                            type="text"
                                            oldValue={previousPersonnel?.assistantMember ?? ''}
                                            newValue={previewPersonnel?.assistantMember ?? ''}
                                          />
                                        </div>
                                      ) : (
                                        <FieldContainer field="assistantMember" isLockedByOther={isLockedByOther} getLockInfo={getLockInfo} onTakeover={handleTakeover}>
                                          <PlanAssigneeInput
                                            label={t("ASSISTANT")}
                                            value={personnel.assistant}
                                            nicknames={memberNicknames}
                                            realNames={memberRealNames}
                                            byName={nicknameIndex}
                                            accountHints={accountHints}
                                            directoryReady={memberDirectoryReady}
                                            disabled={isInteractionLocked || isLockedByOther("assistantMember")}
                                            onUpdate={entries => updatePersonnel("assistant", entries)}
                                            onFocus={() => handleFocus("assistantMember")}
                                            onBlur={() => handleBlur("assistantMember")}
                                          />
                                        </FieldContainer>
                                      )}
                                    </div>
                                  </div>

                                  <div className="border-t border-foreground/[0.08] pt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4">
                                    <div className="flex items-center gap-2.5">
                                      <div className="flex w-20 shrink-0 items-center gap-1.5 text-xs font-medium text-muted-foreground">
                                        <Clock className="size-3.5 text-orange-500" aria-hidden="true" />
                                        <span>{t('TIME_WINDOW')}</span>
                                      </div>
                                      <div className="min-w-0 flex-1">
                                        {isHistoryMode ? (
                                          <div className="px-1 py-0.5 text-sm text-foreground">
                                            <DiffHighlighter type="text" oldValue={(previousPlan ?? previewPlan)?.time} newValue={previewPlan?.time} />
                                          </div>
                                        ) : (
                                          <FieldContainer field="time" isLockedByOther={isLockedByOther} getLockInfo={getLockInfo} onTakeover={handleTakeover}>
                                            <input
                                              type="text"
                                              aria-label={t('TIME_WINDOW')}
                                              value={toInputText(currentPlan.time)}
                                              onChange={(e) => handlePlanUpdate({ time: e.target.value })}
                                              onFocus={() => handleFocus('time')}
                                              onBlur={() => handleBlur('time')}
                                              placeholder="20min"
                                              readOnly={isInteractionLocked}
                                              className={cn(
                                                "h-9 w-full rounded-lg text-base sm:text-sm text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 placeholder:text-muted-foreground/40",
                                                isInteractionLocked
                                                  ? "border border-transparent bg-transparent px-1 cursor-default"
                                                  : "border border-stone-200/80 bg-white px-3 hover:border-stone-300 focus:border-orange-500/60 dark:border-white/10 dark:bg-white/5"
                                              )}
                                            />
                                          </FieldContainer>
                                        )}
                                      </div>
                                    </div>
                                    <div className="flex items-center gap-2.5">
                                      <div className="flex w-20 shrink-0 items-center gap-1.5 text-xs font-medium text-muted-foreground">
                                        <MapPin className="size-3.5 text-orange-500" aria-hidden="true" />
                                        <span>{t('VENUE')}</span>
                                      </div>
                                      <div className="min-w-0 flex-1">
                                        {isHistoryMode ? (
                                          <div className="px-1 py-0.5 text-sm text-foreground">
                                            <DiffHighlighter type="text" oldValue={(previousPlan ?? previewPlan)?.location} newValue={previewPlan?.location} />
                                          </div>
                                        ) : (
                                          <FieldContainer field="location" isLockedByOther={isLockedByOther} getLockInfo={getLockInfo} onTakeover={handleTakeover}>
                                            <input
                                              type="text"
                                              aria-label={t('VENUE')}
                                              value={toInputText(currentPlan.location)}
                                              onChange={(e) => handlePlanUpdate({ location: e.target.value })}
                                              onFocus={() => handleFocus('location')}
                                              onBlur={() => handleBlur('location')}
                                              placeholder="3F Main Hall"
                                              readOnly={isInteractionLocked}
                                              className={cn(
                                                "h-9 w-full rounded-lg text-base sm:text-sm text-foreground transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 placeholder:text-muted-foreground/40",
                                                isInteractionLocked
                                                  ? "border border-transparent bg-transparent px-1 cursor-default"
                                                  : "border border-stone-200/80 bg-white px-3 hover:border-stone-300 focus:border-orange-500/60 dark:border-white/10 dark:bg-white/5"
                                              )}
                                            />
                                          </FieldContainer>
                                        )}
                                      </div>
                                    </div>
                                  </div>
                                </>
                              )}
                            </div>
                          </section>

                          <section id="section-purpose" className="scroll-mt-28">
                            <SectionHeader title={t('MISSION_OBJ')} icon={Target} />
                            {isHistoryMode ? (
                              <DiffHighlighter type="markdown" oldValue={(previousPlan ?? previewPlan)?.purpose} newValue={previewPlan?.purpose} />
                            ) : (
                              <FieldContainer field="purpose" isLockedByOther={isLockedByOther} getLockInfo={getLockInfo} onTakeover={handleTakeover}>
                                <O2RichEditor
                                  fieldName="purpose"
                                  ariaLabel={t('MISSION_OBJ')}
                                  getPasteBudget={remainingPasteBytes}
                                  value={currentPlan.purpose || ""}
                                  onChange={richFieldHandlers.purpose.onChange}
                                  onDirty={markDirty}
                                  onFocus={richFieldHandlers.purpose.onFocus}
                                  onBlur={richFieldHandlers.purpose.onBlur}
                                  placeholder="描述活動目標與宗旨，或輸入 @ 插入…"
                                  minHeight="88px"
                                  readOnly={isInteractionLocked}
                                />
                              </FieldContainer>
                            )}
                          </section>

                          {!isScriptMode && (
                            <section id="section-process" className="scroll-mt-28">
                              <SectionHeader title={t('PROCEDURES')} icon={Layout} />
                              {isHistoryMode ? (
                                <DiffHighlighter type="markdown" oldValue={(previousPlan ?? previewPlan)?.process} newValue={previewPlan?.process} />
                              ) : (
                                <FieldContainer field="process" isLockedByOther={isLockedByOther} getLockInfo={getLockInfo} onTakeover={handleTakeover}>
                                  <O2RichEditor
                                    fieldName="process"
                                    ariaLabel={t('PROCEDURES')}
                                    getPasteBudget={remainingPasteBytes}
                                    value={currentPlan.process}
                                    onChange={richFieldHandlers.process.onChange}
                                    onDirty={markDirty}
                                    onFocus={richFieldHandlers.process.onFocus}
                                    onBlur={richFieldHandlers.process.onBlur}
                                    placeholder="詳細描述活動流程，或輸入 @ 插入表格、核取清單…"
                                    minHeight="150px"
                                    readOnly={isInteractionLocked}
                                  />
                                </FieldContainer>
                              )}
                            </section>
                          )}

                           <section id="section-blueprint" className="scroll-mt-28 flex w-full flex-col">
                             <SectionHeader title={t('VISUAL_BLUEPRINT')} actions={!isHistoryMode && (
                               <div role="group" aria-label={language === 'zh' ? '教案內容檢視' : 'Lesson content view'}
                                 className="flex items-center gap-0.5 rounded-lg border bg-muted/35 p-0.5">
                                 {([
                                   ['text', language === 'zh' ? '文字描述' : 'Text', FileText],
                                   ['canvas', language === 'zh' ? '手繪藍圖' : 'Drawing', Palette],
                                 ] as const).map(([mode, label, Icon]) => (
                                   <button key={mode} type="button" aria-pressed={blueprintMode === mode}
                                     onClick={() => setBlueprintMode(mode)}
                                     className={cn("flex min-h-11 items-center gap-1.5 rounded-md px-2 text-xs font-medium md:min-h-8 sm:px-3",
                                       blueprintMode === mode ? "bg-background text-foreground shadow-sm"
                                         : "text-muted-foreground hover:bg-muted hover:text-foreground")}>
                                     <Icon className="h-3.5 w-3.5" />
                                     {label}
                                   </button>
                                 ))}
                               </div>
                             )} />

                             {isHistoryMode && (
                               <DiffHighlighter type="markdown" oldValue={(previousPlan ?? previewPlan)?.content} newValue={previewPlan?.content} />
                             )}
                             {(!isHistoryMode || currentPlan.canvasImage ||
                               (previousPlan && previousPlan.canvasData !== previewPlan?.canvasData)) && (blueprintMode === 'text' && !isHistoryMode ? (
                               <FieldContainer field="content" isLockedByOther={isLockedByOther} getLockInfo={getLockInfo} onTakeover={handleTakeover}>
                                 <O2RichEditor
                                   fieldName="content"
                                   ariaLabel={t('VISUAL_BLUEPRINT')}
                                   getPasteBudget={remainingPasteBytes}
                                   value={currentPlan.content}
                                   onChange={richFieldHandlers.content.onChange}
                                   onDirty={markDirty}
                                   onFocus={richFieldHandlers.content.onFocus}
                                   onBlur={richFieldHandlers.content.onBlur}
                                   placeholder="撰寫教案內容，可以直接貼上圖片，或輸入 @ 插入…"
                                   minHeight="150px"
                                   readOnly={isInteractionLocked}
                                 />
                               </FieldContainer>
                             ) : (
                               <div className="w-full relative">
                                 {isInteractionLocked ? (
                                   <div className="relative border border-stone-200/80 dark:border-white/10 rounded-lg p-4 bg-white/80 dark:bg-white/[0.03] flex flex-col items-center justify-center gap-3 min-h-[300px]">
                                     {isHistoryMode && previousPlan && previousPlan.canvasData !== previewPlan?.canvasData && (
                                       <span data-version-change className="absolute left-3 top-3 rounded bg-muted px-2 py-1 text-xs">手繪藍圖已修改</span>
                                     )}
                                     {currentPlan.canvasImage ? (
                                       <img 
                                         src={currentPlan.canvasImage} 
                                         alt="手繪視覺藍圖" 
                                         className="max-w-full h-auto object-contain rounded-lg"
                                         style={{ maxHeight: `${currentPlan.canvasHeight || 500}px` }}
                                       />
                                     ) : (
                                       <span className="text-muted-foreground text-sm font-bold">（尚無手繪視覺藍圖）</span>
                                     )}
                                     {isReadOnlyMode && !showHistoryBar && (
                                       <Button type="button" variant="outline" size="sm" onClick={() => {
                                         openDrawingRef.current = true;
                                         setIsEditingMode(true);
                                       }}>
                                         <Pencil className="h-4 w-4" />
                                         {language === 'zh' ? '編輯藍圖' : 'Edit drawing'}
                                       </Button>
                                     )}
                                   </div>
                                 ) : (
                                   <FieldContainer field="canvasData" isLockedByOther={isLockedByOther} getLockInfo={getLockInfo} onTakeover={handleTakeover}>
                                     <div 
                                       className="w-full"
                                       onFocus={(event) => {
                                         if (!event.currentTarget.contains(event.relatedTarget)) handleFocus('canvasData');
                                       }}
                                       onBlur={(event) => {
                                         if (!event.currentTarget.contains(event.relatedTarget)) handleBlur('canvasData');
                                       }}
                                     >
                                       <FabricCanvas
                                         mobile={isMobile}
                                         startFullscreen={openDrawingRef.current}
                                         history={{ undo, redo, canUndoDrawing, canRedoDrawing }}
                                         getImageBudget={remainingDrawingBytes}
                                         initialData={currentPlan.canvasData}
                                         initialHeight={currentPlan.canvasHeight || 500}
                                         onSave={(data, height, image) => {
                                           handlePlanUpdate({
                                             canvasData: data,
                                             canvasHeight: height,
                                             canvasImage: image
                                           });
                                         }}
                                       />
                                     </div>
                                   </FieldContainer>
                                 )}
                               </div>
                             ))}
                           </section>

                          {isHistoryMode && (previewPlan?.divisionOfLabor || previousPlan?.divisionOfLabor) && (
                            <section>
                              <SectionHeader title="分工" icon={Users} />
                              <DiffHighlighter type="markdown" oldValue={(previousPlan ?? previewPlan)?.divisionOfLabor} newValue={previewPlan?.divisionOfLabor} />
                            </section>
                          )}

                          <section id="section-props" className="scroll-mt-28 w-full flex flex-col">
                            <SectionHeader title={t('MATERIALS')} icon={Package} />
                            {isHistoryMode ? (
                              <DiffHighlighter type="table" oldValue={(previousPlan ?? previewPlan)?.props} newValue={previewPlan?.props} />
                            ) : (
                              <div className="w-full">
                                <FieldContainer field="props" isLockedByOther={isLockedByOther} getLockInfo={getLockInfo} onTakeover={handleTakeover}>
                                  <PropsTable
                                    value={currentPlan.props}
                                    onChange={(val) => {
                                      const ops = diffProps(currentPlan.props ?? [], val);
                                      if (!ops.length) return;

                                      pendingPropOpsRef.current.push(...ops);
                                      handlePlanUpdate({ props: val });
                                    }}
                                    onFocus={() => handleFocus('props')}
                                    onBlur={() => handleBlur('props')}
                                    readOnly={isInteractionLocked}
                                  />
                                </FieldContainer>
                              </div>
                            )}
                          </section>

                          {!isScriptMode && (
                            <section id="section-remarks" className="scroll-mt-28">
                              <SectionHeader title={t('OPENING_CLOSING') || "開場與結語"} icon={StickyNote} />
                              {isHistoryMode ? (
                                <DiffHighlighter type="markdown" oldValue={(previousPlan ?? previewPlan)?.openingClosingRemarks} newValue={previewPlan?.openingClosingRemarks} />
                              ) : (
                                <FieldContainer field="openingClosingRemarks" isLockedByOther={isLockedByOther} getLockInfo={getLockInfo} onTakeover={handleTakeover}>
                                  <O2RichEditor
                                    fieldName="openingClosingRemarks"
                                    ariaLabel={t('OPENING_CLOSING') || "開場與結語"}
                                    getPasteBudget={remainingPasteBytes}
                                    value={currentPlan.openingClosingRemarks || ""}
                                    onChange={richFieldHandlers.openingClosingRemarks.onChange}
                                    onDirty={markDirty}
                                    onFocus={richFieldHandlers.openingClosingRemarks.onFocus}
                                    onBlur={richFieldHandlers.openingClosingRemarks.onBlur}
                                    placeholder="開場與結語，或輸入 @ 插入…"
                                    minHeight="88px"
                                    readOnly={isInteractionLocked}
                                  />
                                </FieldContainer>
                              )}
                            </section>
                          )}

                          <section id="section-notes" className="scroll-mt-28">
                            <SectionHeader title="備註" icon={StickyNote} />
                            {isHistoryMode ? (
                              <DiffHighlighter type="markdown" oldValue={(previousPlan ?? previewPlan)?.remarks} newValue={previewPlan?.remarks} />
                            ) : (
                              <FieldContainer field="remarks" isLockedByOther={isLockedByOther} getLockInfo={getLockInfo} onTakeover={handleTakeover}>
                                <O2RichEditor
                                  fieldName="remarks"
                                  ariaLabel="備註"
                                  getPasteBudget={remainingPasteBytes}
                                  value={currentPlan.remarks || ""}
                                  onChange={richFieldHandlers.remarks.onChange}
                                  onDirty={markDirty}
                                  onFocus={richFieldHandlers.remarks.onFocus}
                                  onBlur={richFieldHandlers.remarks.onBlur}
                                  placeholder="加入備註（選填），或輸入 @ 插入…"
                                  minHeight="88px"
                                  readOnly={isInteractionLocked}
                                />
                              </FieldContainer>
                            )}
                          </section>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </main>
          </div>
        </div>
      </div>


      {/* ── MOBILE BOTTOM FORMAT BAR & SHEETS (Google Docs M3 Expressive) ── */}
      {!showHistoryBar && isMobile && (
        <>
          <MobileFormatBar
            editor={activeEditor}
            visible={isEditingMode && activeMobileSheet === null}
            isFormatOpen={activeMobileSheet === "format"}
            onOpenFormat={handleOpenMobileFormat}
            onOpenTable={handleOpenMobileTable}
          />

          <MobileFormatSheet
            editor={activeEditor}
            open={isEditingMode && activeMobileSheet === "format"}
            initialView={formatSheetInitialView}
            onClose={() => setActiveMobileSheet(null)}
          />

          <MobileInsertSheet
            editor={activeEditor}
            open={isEditingMode && activeMobileSheet === "insert"}
            onClose={() => setActiveMobileSheet(null)}
          />

          <MobileTableSheet
            editor={activeEditor}
            open={isEditingMode && activeMobileSheet === "table"}
            onClose={() => setActiveMobileSheet(null)}
          />

          <MobileOutlineSheet
            open={activeMobileSheet === "outline"}
            items={outlineItems}
            activeSectionId={activeSectionId}
            totalCharCount={totalCharCount}
            propsCount={currentPlan.props?.length ?? 0}
            onSelectSection={scrollToSection}
            onClose={() => setActiveMobileSheet(null)}
          />
        </>
      )}

      {isShortcutsOpen && <ShortcutsDialog open={isShortcutsOpen} onOpenChange={setIsShortcutsOpen} />}

      {/* Floating Action Button (FAB) for entering edit mode on mobile (Google Docs M3 Expressive squircle) */}
      {!showHistoryBar && (() => {
        const isFabShown = !isEditingMode && isFabVisible && activeMobileSheet === null;
        return (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            data-testid="mobile-edit-fab"
            inert={!isFabShown || undefined}
            aria-hidden={!isFabShown || undefined}
            onClick={() => setIsEditingMode(true)}
            title="進入編輯模式"
            aria-label="進入編輯模式"
            className={cn(
              "fixed right-4 bottom-[calc(env(safe-area-inset-bottom)+20px)] z-[35] h-14 w-14 rounded-full bg-tonal-primary text-tonal-on-primary shadow-[0_10px_28px_rgba(194,65,12,0.28)] border-none transition-[transform,opacity] duration-200 ease-camp-enter motion-safe:active:scale-95 motion-reduce:transition-none md:hidden",
              isFabShown ? "translate-y-0 opacity-100 pointer-events-auto" : "translate-y-8 opacity-0 pointer-events-none"
            )}
          >
            <Pencil className="h-5 w-5" />
          </Button>
        );
      })()}

      <AnimatePresence>
        {isSidebarOpen && (
          <m.button
            key="version-sidebar-overlay"
            type="button"
            aria-label="收起版本紀錄"
            data-testid="version-sidebar-overlay"
            initial={prefersReducedMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={prefersReducedMotion ? undefined : { opacity: 0 }}
            transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            className="fixed inset-0 z-50 bg-black/35 md:hidden"
            onClick={() => setIsSidebarOpen(false)}
          />
        )}
        {isSidebarOpen && (
          <m.div
            key="version-sidebar-panel"
            ref={versionPanelRef}
            initial={
              prefersReducedMotion
                ? false
                : isMobile
                  ? { y: "100%", opacity: 0.9 }
                  : { x: 28, opacity: 0 }
            }
            animate={{ x: 0, y: 0, opacity: 1 }}
            exit={
              prefersReducedMotion
                ? undefined
                : isMobile
                  ? { y: "100%", opacity: 0.9 }
                  : { x: 28, opacity: 0 }
            }
            transition={prefersReducedMotion ? { duration: 0 } : M3_SPRING_DEFAULT_SPATIAL}
            className="fixed inset-x-0 bottom-0 z-[60] h-[min(65dvh,34rem)] overflow-hidden rounded-t-xl border bg-card shadow-xl md:sticky md:inset-x-auto md:bottom-auto md:top-0 md:z-30 md:h-[100dvh] md:w-72 md:shrink-0 md:self-start md:rounded-none md:border-y-0 md:border-r-0 md:shadow-none lg:w-80"
          >
            <VersionHistorySidebar
              versions={versions}
              onLoadMore={loadMoreVersions}
              loading={versionsLoading}
              failed={versionsFailed}
              selectedVersionId={selectedVersionId}
              memberNicknames={memberNicknames}
              onSelectVersion={(version) => {
                if (isRestoring) return;
                if (version.id !== selectedVersionId) {
                  setPreviewPlan(null);
                  setPreviousPlan(null);
                  setPreviewError(false);
                  setSelectedVersionId(version.id);
                }
                if (isMobile) setIsSidebarOpen(false);
              }}
              onDelete={isRestoring ? undefined : (versionId) => setDeleteConfirmVersionId(versionId)}
              onClose={() => setIsSidebarOpen(false)}
              onBackToCurrent={() => {
                if (isRestoring) return;
                setSelectedVersionId(null);
                if (isMobile) setIsSidebarOpen(false);
              }}
              onUpdateVersionName={onUpdateVersionName}
              onSaveVersion={handleSaveVersion}
            />
          </m.div>
        )}
      </AnimatePresence>

      <AlertDialog open={Boolean(takeoverTarget)} onOpenChange={(open) => { if (!open) setTakeoverTarget(null); }}>
        <AlertDialogContent data-testid="field-takeover-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>確認強制接管編輯權？</AlertDialogTitle>
            <AlertDialogDescription>
              「{takeoverTarget?.name}」目前正在編輯此欄位。強制接管後對方將被鎖定，若對方仍在輸入，可能會造成尚未同步的內容被覆蓋。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="field-takeover-cancel">取消</AlertDialogCancel>
            <AlertDialogAction data-testid="field-takeover-confirm" onClick={confirmTakeover}>
              確認接管
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={Boolean(restoreConfirmVersionId)} onOpenChange={(open) => { if (!open) setRestoreConfirmVersionId(null); }}>
        <AlertDialogContent data-testid="version-restore-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>確定要還原此版本嗎？</AlertDialogTitle>
            <AlertDialogDescription>
              還原將會覆蓋目前教案的內容，並清除此分頁的復原／重做紀錄。建議先確認是否需要先儲存目前版本。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="version-restore-cancel">取消</AlertDialogCancel>
            <AlertDialogAction
              data-testid="version-restore-confirm"
              onClick={() => {
                const targetId = restoreConfirmVersionId;
                setRestoreConfirmVersionId(null);
                if (targetId) void handleRestoreVersion(targetId);
              }}
            >
              確認還原
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={Boolean(deleteConfirmVersionId)} onOpenChange={(open) => { if (!open) setDeleteConfirmVersionId(null); }}>
        <AlertDialogContent data-testid="version-delete-dialog">
          <AlertDialogHeader>
            <AlertDialogTitle>確定要刪除此版本紀錄嗎？</AlertDialogTitle>
            <AlertDialogDescription>
              刪除後無法復原這筆版本紀錄；若它是其他版本的重建基準，系統會自動取消刪除以保護歷史紀錄。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="version-delete-cancel">取消</AlertDialogCancel>
            <AlertDialogAction
              data-testid="version-delete-confirm"
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => {
                const targetId = deleteConfirmVersionId;
                setDeleteConfirmVersionId(null);
                if (targetId) void handleDeleteVersion(targetId);
              }}
            >
              確認刪除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
