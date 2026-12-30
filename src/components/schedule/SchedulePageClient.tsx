"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  Plus,
  Redo2,
  Undo2,
  Upload,
} from "lucide-react";
import type { RotationTableData } from "@/types/plan";
import type { CampSchedule, ScheduleDay, ScheduleSlot } from "@/types/schedule";
import { useAuth } from "@/lib/auth-context";
import { useIsMobile } from "@/hooks/use-mobile";
import { accessibleCamps } from "@/lib/camp-access";
import { localDate } from "@/lib/camp-day";
import { usePlans } from "@/hooks/use-plans";
import { createEmptySchedule, useSchedule } from "@/hooks/use-schedule";
import { useAdminLockStore } from "@/store/admin-lock-store";
import { useToast } from "@/hooks/use-toast";
import { useTranslation } from "@/lib/i18n-context";
import {
  currentMinutesOfDay,
  readPickedScheduleDay,
  resolveDefaultScheduleDay,
} from "@/lib/schedule-time";
import { insertByTime } from "@/lib/schedule-edit";
import {
  hasDuplicateScheduleIds,
  mergeSlotEdit,
  reassignScheduleDayIds,
} from "@/lib/schedule-merge";
import {
  formatDayDate,
  insertDayInOrder,
  suggestNextDay,
} from "@/lib/schedule-days";
import { formatScheduleLoadError } from "@/lib/schedule-sync";
import {
  createScheduleId,
  scheduleDayStorageKey,
  writePickedScheduleDay,
} from "./schedule-ui-helpers";
import { ScheduleDayStrip } from "./ScheduleDayStrip";
import { ScheduleCrewView } from "./ScheduleCrewView";
import { ScheduleAdminCompactView } from "./ScheduleAdminCompactView";
import { ScheduleCopyDialog } from "./ScheduleCopyDialog";
import {
  ADMIN_SCHEDULE_VIEW_STORAGE_KEY,
  parseAdminScheduleViewMode,
  resolveAdminScheduleViewMode,
  type AdminScheduleViewMode,
} from "@/lib/schedule-view-mode";
import { ToastAction } from "@/components/ui/toast";
import { LogoLoader } from "@/components/LogoLoader";
import {
  PageHeader,
  TonalCard,
  TonalPillButton,
} from "@/components/ui/studio-primitives";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

const ScheduleAdminEditor = dynamic(
  () => import("./ScheduleAdminEditor").then((mod) => mod.ScheduleAdminEditor),
  {
    ssr: false,
    loading: () => <LogoLoader />,
  },
);

const ScheduleImportDialog = dynamic(
  () => import("./ScheduleImportDialog").then((mod) => mod.ScheduleImportDialog),
  { ssr: false },
);

export function SchedulePageClient() {
  const { role, member } = useAuth();
  const isAdmin = role === "admin";
  const { language, t } = useTranslation();
  const isEn = language === "en";
  const { toast } = useToast();

  const {
    camps,
    activeCampId,
    tables,
    updateTable,
    isLoading: plansLoading,
  } = usePlans();

  const activeCamp = useMemo(
    () => camps.find((c) => c.id === activeCampId) ?? null,
    [camps, activeCampId],
  );
  const campTables = useMemo(
    () => (activeCampId ? tables.filter((table) => table.campId === activeCampId) : []),
    [tables, activeCampId],
  );
  const visibleCamps = useMemo(() => accessibleCamps(camps, role), [camps, role]);

  const {
    schedule,
    isLoading: scheduleLoading,
    error: scheduleError,
    saveStatus,
    saveError,
    canRetry,
    retrySave,
    saveSchedule,
    updateDays,
    updateCampNotes,
    undo,
    redo,
    canUndo,
    canRedo,
  } = useSchedule(activeCampId);

  const [isLocked, setIsLocked] = useState(true);
  const isMobile = useIsMobile();
  const [savedAdminViewMode, setSavedAdminViewMode] = useState<AdminScheduleViewMode | null>(null);
  const [selectedDayId, setSelectedDayId] = useState<string | null>(null);

  useEffect(() => {
    try {
      setSavedAdminViewMode(
        parseAdminScheduleViewMode(localStorage.getItem(ADMIN_SCHEDULE_VIEW_STORAGE_KEY)),
      );
    } catch {
      setSavedAdminViewMode(null);
    }
  }, []);

  const adminViewMode = resolveAdminScheduleViewMode(savedAdminViewMode, isMobile);
  const handleChangeAdminViewMode = useCallback((mode: AdminScheduleViewMode) => {
    setSavedAdminViewMode(mode);
    try {
      localStorage.setItem(ADMIN_SCHEDULE_VIEW_STORAGE_KEY, mode);
    } catch {
      // ignore storage quota errors
    }
  }, []);
  const [today, setToday] = useState(() => localDate());
  const [nowMinutes, setNowMinutes] = useState(() => currentMinutesOfDay());
  const [importOpen, setImportOpen] = useState(false);
  const [copyOpen, setCopyOpen] = useState(false);
  const [openDaySetupSeq, setOpenDaySetupSeq] = useState(0);

  const setLockControl = useAdminLockStore((s) => s.setLockControl);
  const resetLockControl = useAdminLockStore((s) => s.reset);

  const handleToggleLock = useCallback(() => {
    setIsLocked((prev) => !prev);
  }, []);

  // Sync lock pill in TransparentNavbar (admin only; default locked).
  useEffect(() => {
    if (!isAdmin) {
      setIsLocked(true);
      resetLockControl();
      return;
    }
    setLockControl({
      visible: true,
      isLocked,
      onToggle: handleToggleLock,
    });
  }, [isAdmin, isLocked, handleToggleLock, setLockControl, resetLockControl]);

  useEffect(() => {
    return () => {
      resetLockControl();
    };
  }, [resetLockControl]);

  // Refresh live clock every 30s and on visibilitychange.
  useEffect(() => {
    const refreshClock = () => {
      setToday(localDate());
      setNowMinutes(currentMinutesOfDay());
    };
    const interval = window.setInterval(refreshClock, 30_000);
    const onVisibility = () => {
      if (document.visibilityState === "visible") refreshClock();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  // Ctrl/Cmd+Z 復原、Ctrl+Y 或 Ctrl+Shift+Z 重做，在格子裡打字時也有效
  const canEdit = isAdmin && !isLocked;
  useEffect(() => {
    if (!canEdit) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.isComposing || e.keyCode === 229) return;
      const key = e.key.toLowerCase();
      if (key !== "z" && key !== "y") return;
      const target = e.target as HTMLElement | null;
      // 面板裡的草稿、還沒套用的時間，交給瀏覽器自己的復原
      if (target?.closest?.('[role="dialog"], [role="alertdialog"], [data-local-edit]')) return;
      e.preventDefault();
      if (key === "y" || e.shiftKey) void redo();
      else void undo();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [canEdit, undo, redo]);

  const days = useMemo(() => schedule?.days ?? [], [schedule?.days]);

  // Auto-resolve today's day + daily localStorage memory.
  useEffect(() => {
    if (!activeCampId || days.length === 0) {
      setSelectedDayId(null);
      return;
    }
    setSelectedDayId((current) => {
      if (current && days.some((d) => d.id === current)) return current;
      let picked: { dayId: string; on: string } | null = null;
      try {
        picked = readPickedScheduleDay(
          localStorage.getItem(scheduleDayStorageKey(activeCampId)),
          today,
        );
      } catch {
        picked = null;
      }
      const resolved = resolveDefaultScheduleDay({
        days,
        today,
        camp: activeCamp,
        pickedDayId: picked?.dayId,
        pickedOn: picked?.on,
      });
      return resolved?.id ?? days[0].id;
    });
  }, [activeCampId, days, today, activeCamp]);

  const todayDayId = useMemo(() => {
    const resolved = resolveDefaultScheduleDay({
      days,
      today,
      camp: activeCamp,
    });
    return resolved?.id ?? null;
  }, [days, today, activeCamp]);

  const activeDay = useMemo(
    () => days.find((d) => d.id === selectedDayId) ?? days[0] ?? null,
    [days, selectedDayId],
  );

  const handleSelectDay = (dayId: string) => {
    setSelectedDayId(dayId);
    if (activeCampId) {
      writePickedScheduleDay(activeCampId, dayId, today);
    }
  };

  const handleAddDay = async () => {
    const suggested = suggestNextDay(days, activeCamp);
    const newDay: ScheduleDay = {
      id: createScheduleId("day"),
      phase: suggested.phase,
      label: suggested.label,
      ...(suggested.date ? { date: suggested.date } : {}),
      ...(suggested.campDayKey ? { campDayKey: suggested.campDayKey } : {}),
      slots: [],
    };
    const ok = await updateDays((prev) => insertDayInOrder(prev, newDay), {
      immediate: true,
    });
    if (ok) {
      handleSelectDay(newDay.id);
      const dateText = formatDayDate(newDay.date, isEn);
      if (dateText) {
        toast({
          title: isEn ? `Added ${dateText}` : `已新增 ${dateText}`,
          action: (
            <ToastAction
              altText={isEn ? "Change date" : "改日期"}
              onClick={() => {
                handleSelectDay(newDay.id);
                setOpenDaySetupSeq((n) => n + 1);
              }}
            >
              {isEn ? "Change date" : "改日期"}
            </ToastAction>
          ),
        });
      }
    } else {
      toast({
        title: isEn ? "Failed to add day" : "新增失敗",
        description: isEn
          ? "Please check your connection and try again."
          : "請確認網路連線後再試一次。",
        variant: "destructive",
      });
    }
  };

  const handleUpdateDay = useCallback(
    (dayId: string, updater: (day: ScheduleDay) => ScheduleDay, historyKey?: string) => {
      void updateDays((prev) => prev.map((d) => (d.id === dayId ? updater(d) : d)), {
        historyKey: historyKey && `${dayId}:${historyKey}`,
      });
    },
    [updateDays],
  );

  const handleUpdateDays = useCallback(
    (updater: (days: ScheduleDay[]) => ScheduleDay[]) => {
      void updateDays(updater);
    },
    [updateDays],
  );

  const handleDeleteDay = useCallback(
    async (dayId: string) => {
      const ok = await updateDays((prev) => prev.filter((d) => d.id !== dayId), {
        immediate: true,
      });
      if (!ok) {
        toast({
          title: isEn ? "Failed to delete day" : "刪除失敗",
          description: isEn
            ? "Please check your connection and try again."
            : "請確認網路連線後再試一次。",
          variant: "destructive",
        });
      }
    },
    [updateDays, toast, isEn],
  );

  const handleMoveSlotToDay = useCallback(
    async (
      edited: ScheduleSlot,
      opened: ScheduleSlot,
      fromDayId: string,
      toDayId: string,
      linkedTableToSync: RotationTableData | null,
    ) => {
      const targetDay = days.find((d) => d.id === toDayId);
      const ok = await updateDays(
        (prev) => {
          let current: ScheduleSlot | undefined;
          for (const d of prev) {
            const found = d.slots.find((s) => s.id === edited.id);
            if (found) {
              current = found;
              break;
            }
          }
          const mergedSlot = current ? mergeSlotEdit(opened, edited, current) : edited;
          return prev.map((day) => {
            if (day.id === toDayId) {
              const withoutDup = day.slots.filter((s) => s.id !== mergedSlot.id);
              return { ...day, slots: insertByTime(withoutDup, mergedSlot) };
            }
            if (day.id === fromDayId || day.slots.some((s) => s.id === mergedSlot.id)) {
              return { ...day, slots: day.slots.filter((s) => s.id !== mergedSlot.id) };
            }
            return day;
          });
        },
        { immediate: true },
      );
      if (ok) {
        if (linkedTableToSync && targetDay?.campDayKey) {
          updateTable(linkedTableToSync.id, { day: targetDay.campDayKey });
        }
        toast({
          title: isEn ? "Slot moved" : "已移動時段",
          description:
            linkedTableToSync && targetDay?.campDayKey
              ? isEn
                ? `Rotation table "${linkedTableToSync.title}" synced to ${targetDay.campDayKey}.`
                : `已同步更新闖關表「${linkedTableToSync.title}」為 ${targetDay.campDayKey}。`
              : undefined,
        });
      } else {
        toast({
          title: isEn
            ? "Move failed; the slot is still on its original day"
            : "搬移失敗，時段還在原本那一天",
          variant: "destructive",
        });
      }
    },
    [days, updateDays, updateTable, toast, isEn],
  );

  const handleUnlinkTable = useCallback(
    (tableId: string) => {
      updateTable(tableId, { scheduleSlotId: "" });
    },
    [updateTable],
  );

  const rejectDuplicateIds = (nextDays: ScheduleDay[]) => {
    if (!hasDuplicateScheduleIds(nextDays)) return false;
    toast({
      title: isEn ? "Duplicate schedule IDs. Changes not saved." : "流程表 ID 重複，未儲存變更",
      variant: "destructive",
    });
    return true;
  };

  const handleApplyImport = async (payload: {
    days: ScheduleDay[];
    campNotes: string;
    dayMode: "overwrite" | "merge";
    notesMode: "keep" | "append" | "overwrite";
  }): Promise<boolean> => {
    if (!activeCampId || !activeCamp || (schedule && schedule.campId !== activeCampId)) {
      return false;
    }
    const base = schedule ?? createEmptySchedule(activeCampId, member?.uid || "");
    const importedDays = reassignScheduleDayIds(payload.days, base.days, {
      batchId: createScheduleId("batch"),
    });
    const nextDays = payload.dayMode === "overwrite" ? importedDays : [...base.days, ...importedDays];
    if (rejectDuplicateIds(nextDays)) return false;

    let nextNotes = base.campNotes;
    if (payload.notesMode === "overwrite") {
      nextNotes = payload.campNotes;
    } else if (payload.notesMode === "append" && payload.campNotes.trim()) {
      nextNotes = base.campNotes.trim()
        ? `${base.campNotes.trim()}\n\n${payload.campNotes.trim()}`
        : payload.campNotes.trim();
    }

    const ok = await saveSchedule(
      { ...base, days: nextDays, campNotes: nextNotes },
      { immediate: true, requireUniqueIds: true },
    ).catch(() => false);

    if (ok) {
      if (importedDays[0]) handleSelectDay(importedDays[0].id);
      toast({
        title: isEn ? "Import complete" : "匯入完成",
        description: isEn
          ? `Imported ${payload.days.length} day(s).`
          : `已匯入 ${payload.days.length} 天流程。`,
      });
    } else {
      toast({
        title: isEn ? "Import failed" : "匯入失敗",
        description: isEn ? "Please check your connection." : "請確認網路連線後再試一次。",
        variant: "destructive",
      });
    }
    return ok;
  };

  const handleApplyCopy = async (
    shifted: CampSchedule,
    mode: "overwrite" | "merge",
  ): Promise<boolean> => {
    if (!activeCampId || !activeCamp || (schedule && schedule.campId !== activeCampId)) {
      return false;
    }
    const base = schedule ?? createEmptySchedule(activeCampId, member?.uid || "");
    const clonedDays = reassignScheduleDayIds(shifted.days, base.days, {
      batchId: createScheduleId("batch"),
      unlinkRotation: true,
    });
    const nextDays = mode === "overwrite" ? clonedDays : [...base.days, ...clonedDays];
    if (rejectDuplicateIds(nextDays)) return false;

    const ok = await saveSchedule(
      {
        ...base,
        campNotes: mode === "overwrite" ? shifted.campNotes : base.campNotes || shifted.campNotes,
        days: nextDays,
      },
      { immediate: true, requireUniqueIds: true },
    ).catch(() => false);

    if (ok) {
      if (clonedDays[0]) handleSelectDay(clonedDays[0].id);
      toast({
        title: isEn ? "Schedule copied" : "複製完成",
        description: isEn
          ? `Copied ${clonedDays.length} day(s) with shifted dates.`
          : `已複製 ${clonedDays.length} 天流程並完成日期平移。`,
      });
    } else {
      toast({
        title: isEn ? "Copy failed" : "複製失敗",
        variant: "destructive",
      });
    }
    return ok;
  };

  const handleExport = async (format: "docx" | "xlsx", mode?: "full" | "crew") => {
    if (!schedule || schedule.days.length === 0) return;
    try {
      const { downloadScheduleDocx, downloadScheduleXlsx } = await import(
        "@/lib/schedule-export"
      );
      const campName = activeCamp?.name || "camp";
      const crewExport = !isAdmin || mode === "crew";
      const exportOptions = crewExport ? { crew: true } : undefined;
      if (format === "docx") {
        await downloadScheduleDocx(schedule, campName, exportOptions);
        toast({
          title: crewExport
            ? isEn
              ? "Exported Crew Word"
              : "已匯出隊員版 Word 流程表"
            : isEn
              ? "Exported Word"
              : "已匯出 Word 流程表",
        });
      } else {
        downloadScheduleXlsx(schedule, campName, exportOptions);
        toast({
          title: crewExport
            ? isEn
              ? "Exported Crew Excel"
              : "已匯出隊員版 Excel 流程表"
            : isEn
              ? "Exported Excel"
              : "已匯出 Excel 流程表",
        });
      }
    } catch {
      toast({
        title: isEn ? "Export failed" : "匯出失敗",
        variant: "destructive",
      });
    }
  };

  if (plansLoading || scheduleLoading) {
    return <LogoLoader page label={isEn ? "Loading schedule..." : "載入流程表中…"} />;
  }

  const saveStatusLabel =
    saveStatus === "saving"
      ? isEn
        ? "Saving…"
        : "同步中…"
      : saveStatus === "saved"
        ? isEn
          ? "Saved"
          : "已同步"
        : saveStatus === "error"
          ? isEn
            ? "Save failed"
            : "同步失敗"
          : null;

  const syncErrorMessage =
    saveError || (scheduleError ? formatScheduleLoadError(scheduleError, isEn) : null);

  return (
    <div className="min-h-[100dvh] bg-background font-sans text-foreground">
      <div className="mx-auto w-full max-w-[1360px] px-4 pb-[calc(6.5rem+env(safe-area-inset-bottom))] pt-[calc(4.5rem+env(safe-area-inset-top))] sm:px-8 sm:pb-28 md:pt-[calc(5rem+env(safe-area-inset-top))]">
        {/* Page Header */}
        <PageHeader
          data-testid="schedule-page-header"
          title={t("SCHEDULE_TITLE")}
          subtitle={activeCamp?.name}
          className="flex-wrap gap-y-2"
          extra={
            saveStatusLabel && isAdmin && !syncErrorMessage ? (
              <span
                className={cn(
                  "inline-flex shrink-0 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium",
                  saveStatus === "error"
                    ? "bg-tonal-alert-soft text-tonal-on-alert-soft"
                    : "bg-surface-container text-muted-foreground",
                )}
              >
                {saveStatusLabel}
              </span>
            ) : undefined
          }
          actions={
            <div className="flex flex-wrap items-center gap-2">
              {canEdit && (
                <>
                  <TonalPillButton
                    variant="tonal"
                    size="icon"
                    data-testid="schedule-undo-btn"
                    disabled={!canUndo}
                    onClick={() => void undo()}
                    aria-label={isEn ? "Undo" : "復原"}
                    title={isEn ? "Undo (Ctrl+Z)" : "復原（Ctrl+Z）"}
                  >
                    <Undo2 className="h-4 w-4" aria-hidden="true" />
                  </TonalPillButton>
                  <TonalPillButton
                    variant="tonal"
                    size="icon"
                    data-testid="schedule-redo-btn"
                    disabled={!canRedo}
                    onClick={() => void redo()}
                    aria-label={isEn ? "Redo" : "重做"}
                    title={isEn ? "Redo (Ctrl+Y)" : "重做（Ctrl+Y）"}
                  >
                    <Redo2 className="h-4 w-4" aria-hidden="true" />
                  </TonalPillButton>
                </>
              )}

              {isAdmin && isLocked && (
                <div
                  role="group"
                  aria-label={isEn ? "View mode" : "檢視模式"}
                  data-testid="schedule-view-mode-group"
                  className="inline-flex h-9 items-center rounded-full bg-surface-container-high p-0.5 text-xs font-medium"
                >
                  <button
                    type="button"
                    data-testid="schedule-view-mode-compact"
                    aria-pressed={adminViewMode === "compact"}
                    onClick={() => handleChangeAdminViewMode("compact")}
                    className={cn(
                      "relative inline-flex h-8 cursor-pointer items-center justify-center rounded-full px-2.5 whitespace-nowrap select-none transition-[background-color,color] duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary after:absolute after:-inset-y-1 after:inset-x-0 after:content-[''] md:after:hidden",
                      adminViewMode === "compact"
                        ? "bg-white text-foreground font-semibold shadow-sm dark:bg-surface-container"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {isEn ? "Compact" : "精簡"}
                  </button>
                  <button
                    type="button"
                    data-testid="schedule-view-mode-full"
                    aria-pressed={adminViewMode === "full"}
                    onClick={() => handleChangeAdminViewMode("full")}
                    className={cn(
                      "relative inline-flex h-8 cursor-pointer items-center justify-center rounded-full px-2.5 whitespace-nowrap select-none transition-[background-color,color] duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary after:absolute after:-inset-y-1 after:inset-x-0 after:content-[''] md:after:hidden",
                      adminViewMode === "full"
                        ? "bg-white text-foreground font-semibold shadow-sm dark:bg-surface-container"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {isEn ? "Full" : "完整"}
                  </button>
                </div>
              )}

              {isAdmin && (
                <>
                  <TonalPillButton
                    variant="tonal"
                    size="sm"
                    data-testid="schedule-import-btn"
                    aria-label={t("SCHEDULE_IMPORT")}
                    title={t("SCHEDULE_IMPORT")}
                    onClick={() => setImportOpen(true)}
                  >
                    <Upload className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="hidden sm:inline">{t("SCHEDULE_IMPORT")}</span>
                  </TonalPillButton>
                  <TonalPillButton
                    variant="tonal"
                    size="sm"
                    data-testid="schedule-copy-btn"
                    aria-label={t("SCHEDULE_COPY_CAMP")}
                    title={t("SCHEDULE_COPY_CAMP")}
                    onClick={() => setCopyOpen(true)}
                    className="hidden sm:inline-flex"
                  >
                    <Copy className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="hidden lg:inline">{t("SCHEDULE_COPY_CAMP")}</span>
                  </TonalPillButton>
                </>
              )}

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <TonalPillButton
                    variant="tonal"
                    size="sm"
                    data-testid="schedule-export-btn"
                    aria-label={t("SCHEDULE_EXPORT")}
                    title={t("SCHEDULE_EXPORT")}
                    disabled={!schedule || schedule.days.length === 0}
                  >
                    <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span className="hidden sm:inline">{t("SCHEDULE_EXPORT")}</span>
                  </TonalPillButton>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="end"
                  sideOffset={8}
                  className="z-50 w-48 rounded-2xl border border-foreground/10 bg-surface-container p-1.5 shadow-xl"
                >
                  <DropdownMenuItem
                    data-testid="schedule-export-docx"
                    onSelect={() => void handleExport("docx", isAdmin ? "full" : "crew")}
                    className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl px-3 py-2 text-[13px] transition-opacity duration-150 hover:bg-surface-container-high active:opacity-80 focus:bg-surface-container-high focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary data-[highlighted]:bg-surface-container-high motion-reduce:transition-none md:min-h-9"
                  >
                    <FileText className="h-4 w-4 text-tonal-primary" aria-hidden="true" />
                    <span>Word (.docx)</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    data-testid="schedule-export-xlsx"
                    onSelect={() => void handleExport("xlsx", isAdmin ? "full" : "crew")}
                    className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl px-3 py-2 text-[13px] transition-opacity duration-150 hover:bg-surface-container-high active:opacity-80 focus:bg-surface-container-high focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary data-[highlighted]:bg-surface-container-high motion-reduce:transition-none md:min-h-9"
                  >
                    <FileSpreadsheet className="h-4 w-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                    <span>Excel (.xlsx)</span>
                  </DropdownMenuItem>
                  {isAdmin && (
                    <>
                      <div className="my-1 mx-2 h-px bg-foreground/[0.08]" />
                      <DropdownMenuItem
                        data-testid="schedule-export-crew-docx"
                        onSelect={() => void handleExport("docx", "crew")}
                        className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl px-3 py-2 text-[13px] transition-opacity duration-150 hover:bg-surface-container-high active:opacity-80 focus:bg-surface-container-high focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary data-[highlighted]:bg-surface-container-high motion-reduce:transition-none md:min-h-9"
                      >
                        <FileText className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                        <span>{isEn ? "Crew Word (.docx)" : "隊員版 Word (.docx)"}</span>
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        data-testid="schedule-export-crew-xlsx"
                        onSelect={() => void handleExport("xlsx", "crew")}
                        className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl px-3 py-2 text-[13px] transition-opacity duration-150 hover:bg-surface-container-high active:opacity-80 focus:bg-surface-container-high focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary data-[highlighted]:bg-surface-container-high motion-reduce:transition-none md:min-h-9"
                      >
                        <FileSpreadsheet className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
                        <span>{isEn ? "Crew Excel (.xlsx)" : "隊員版 Excel (.xlsx)"}</span>
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          }
        />

        {/* Sync Error Alert */}
        {syncErrorMessage && (
          <div
            role="alert"
            data-testid="schedule-sync-error"
            className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-tonal-alert-soft px-4 py-3 text-xs font-medium text-tonal-on-alert-soft"
          >
            <div className="flex min-w-0 items-start gap-2">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="leading-relaxed">{syncErrorMessage}</span>
            </div>
            {isAdmin && canRetry && (
              <TonalPillButton
                variant="tonal"
                size="sm"
                data-testid="schedule-retry-sync-btn"
                onClick={() => void retrySave()}
                className="min-h-11 shrink-0 sm:min-h-9"
              >
                <span>{isEn ? "Retry" : "重試"}</span>
              </TonalPillButton>
            )}
          </div>
        )}

        {/* Day Strip */}
        <ScheduleDayStrip
          days={days}
          activeDayId={activeDay?.id ?? null}
          todayDayId={todayDayId}
          canAddDay={isAdmin && !isLocked}
          compact={!isAdmin}
          isEn={isEn}
          onSelectDay={handleSelectDay}
          onAddDay={() => void handleAddDay()}
        />

        {/* Main Content */}
        <div className="mt-4">
          {!activeDay ? (
            <TonalCard className="flex flex-col items-center gap-4 px-6 py-16 text-center">
              <p className="text-base font-semibold text-foreground">
                {isEn ? "No schedule yet for this camp" : "這個營隊還沒有流程表"}
              </p>
              <p className="max-w-md text-sm text-muted-foreground">
                {isAdmin
                  ? isEn
                    ? "Import a Word/Excel/PDF schedule, copy from another camp, or start from a blank day."
                    : "可以匯入 Word / Excel / PDF 流程表、從其他營隊複製，或直接新增空白流程開始編輯。"
                  : isEn
                    ? "Ask an admin to publish the camp schedule."
                    : "請等待管理員建立或匯入流程表。"}
              </p>
              {isAdmin && (
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  <TonalPillButton
                    variant="primary"
                    size="md"
                    data-testid="schedule-empty-import-btn"
                    onClick={() => setImportOpen(true)}
                    className="min-h-11"
                  >
                    <Upload className="h-4 w-4" aria-hidden="true" />
                    <span>{t("SCHEDULE_IMPORT")}</span>
                  </TonalPillButton>
                  <TonalPillButton
                    variant="tonal"
                    size="md"
                    data-testid="schedule-empty-copy-btn"
                    onClick={() => setCopyOpen(true)}
                    className="min-h-11"
                  >
                    <Copy className="h-4 w-4" aria-hidden="true" />
                    <span>{t("SCHEDULE_COPY_CAMP")}</span>
                  </TonalPillButton>
                  <TonalPillButton
                    variant="soft"
                    size="md"
                    data-testid="schedule-empty-create-btn"
                    onClick={() => {
                      setIsLocked(false);
                      void handleAddDay();
                    }}
                    className="min-h-11"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    <span>{isEn ? "Create First Day" : "新增第一天"}</span>
                  </TonalPillButton>
                </div>
              )}
            </TonalCard>
          ) : !isAdmin ? (
            <ScheduleCrewView
              day={activeDay}
              tables={campTables}
              isToday={activeDay.id === todayDayId}
              nowMinutes={nowMinutes}
              isEn={isEn}
            />
          ) : isLocked && adminViewMode === "compact" ? (
            <ScheduleAdminCompactView
              day={activeDay}
              campNotes={schedule?.campNotes ?? ""}
              tables={campTables}
              isToday={activeDay.id === todayDayId}
              nowMinutes={nowMinutes}
              isEn={isEn}
            />
          ) : (
            <ScheduleAdminEditor
              day={activeDay}
              allDays={days}
              camp={activeCamp}
              openSettingsSignal={openDaySetupSeq}
              campNotes={schedule?.campNotes ?? ""}
              tables={campTables}
              isToday={activeDay.id === todayDayId}
              nowMinutes={nowMinutes}
              isLocked={isLocked}
              isEn={isEn}
              onUpdateDay={handleUpdateDay}
              onUpdateDays={handleUpdateDays}
              onDeleteDay={handleDeleteDay}
              onSelectDay={handleSelectDay}
              onUndo={() => void undo()}
              onUpdateCampNotes={(notes) => void updateCampNotes(notes, { historyKey: "camp-notes" })}
              onMoveSlotToDay={handleMoveSlotToDay}
              onUnlinkTable={handleUnlinkTable}
            />
          )}
        </div>
      </div>

      {/* Dialogs */}
      {isAdmin && (
        <>
          {importOpen && (
            <ScheduleImportDialog
              key={`schedule-import-${activeCampId ?? "no-camp"}`}
              open={importOpen}
              onOpenChange={setImportOpen}
              isEn={isEn}
              referenceDate={
                activeCamp?.campStartDate ||
                activeCamp?.trainingStartDate ||
                activeCamp?.siteStartDate
              }
              onApplyImport={handleApplyImport}
              onCopyFromCamp={() => {
                setImportOpen(false);
                setCopyOpen(true);
              }}
            />
          )}
          <ScheduleCopyDialog
            key={`schedule-copy-${activeCampId ?? "no-camp"}`}
            open={copyOpen}
            onOpenChange={setCopyOpen}
            camps={visibleCamps}
            targetCamp={activeCamp}
            isEn={isEn}
            onApplyCopy={handleApplyCopy}
          />
        </>
      )}
    </div>
  );
}
