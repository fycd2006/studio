"use client";

import { Fragment, useEffect, useMemo, useRef, useState, type ClipboardEvent } from "react";
import Link from "next/link";
import {
  DragDropContext,
  Draggable,
  Droppable,
  type DropResult,
} from "@hello-pangea/dnd";
import {
  AlertTriangle,
  Anchor,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Flag,
  GripVertical,
  Minus,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Plus,
  Settings2,
  SlidersHorizontal,
  StickyNote,
  Trash2,
  Waves,
  X,
} from "lucide-react";
import type { Camp, RotationTableData } from "@/types/plan";
import type {
  ScheduleDay,
  ScheduleHighlightColor,
  SchedulePhase,
  ScheduleSlot,
  ScheduleSubItem,
} from "@/types/schedule";
import {
  detectDayConflicts,
  formatSlotTimeRange,
  getLiveSlotStatus,
  type ScheduleConflict,
} from "@/lib/schedule-time";
import {
  alignToPrevious,
  applySlotEdit,
  durationUntil,
  insertByTime,
  insertNewSlot,
  insertSlotAt,
  keepAcrossMidnight,
  pasteIntoSlots,
  reorderSlots,
  type ScheduleColumn,
} from "@/lib/schedule-edit";
import { sameValue } from "@/lib/plan-sync";
import { mergeSlotEdit } from "@/lib/schedule-merge";
import {
  applyTitleSuggestion,
  buildSlotsFromLines,
  describeSlotImpact,
  suggestTitles,
  suggestValues,
} from "@/lib/schedule-suggest";
import {
  findDoubleBooked,
  shortenFlexibleForCollision,
  type DoubleBookedConflict,
} from "@/lib/schedule-day-check";
import {
  detectRotationSlot,
  findExplicitRotationTable,
  matchRotationTable,
} from "@/lib/schedule-rotation-bridge";
import { CAMP_DAYS } from "@/lib/camp-day";
import {
  applyDayDate,
  dateChoices,
  dayShortName,
  formatDayChipDate,
  formatDayDate,
  inferDayFromDate,
} from "@/lib/schedule-days";
import {
  countDoubleBookedPairs,
  groupConflictsBySlot,
  createBlankSlot,
  createScheduleId,
  describeConflict,
  formatPhaseLabel,
  SCHEDULE_COLOR_MAP,
  SCHEDULE_COLOR_OPTIONS,
  SCHEDULE_PHASE_OPTIONS,
} from "./schedule-ui-helpers";
import {
  DurationCell,
  focusScheduleCell,
  isPickingCharacter,
  TextCell,
  TimeCell,
  type CellSuggestion,
} from "./schedule-cells";
import { ScheduleSlotSheet, type ResumedSlotDraft } from "./ScheduleSlotSheet";
import { ToastAction } from "@/components/ui/toast";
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
import { TonalPillButton } from "@/components/ui/studio-primitives";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

/** 欄寬寫在每一格上，拖曳時整列脫離表格也不會塌掉 */
const COL = {
  drag: "w-7",
  time: "w-[152px]",
  duration: "hidden w-[96px] lg:table-cell",
  person: "w-[76px] lg:w-[104px]",
  location: "w-[80px] lg:w-[108px]",
  remarks: "w-[110px] lg:w-[22%]",
  actions: "w-[60px]",
};

/** 顯示給使用者的日期：中文加上星期括號避免 `1/25 一` 像破折號。 */
function formatDayDateDisplay(date: string | null | undefined, isEn: boolean): string {
  const raw = formatDayDate(date, isEn);
  if (!raw || isEn) return raw;
  return raw.replace(/^(\d+\/\d+)\s+(.+)$/, "$1 ($2)");
}

interface ScheduleAdminEditorProps {
  day: ScheduleDay;
  allDays: ScheduleDay[];
  camp?: Camp | null;
  openSettingsSignal?: number;
  campNotes: string;
  tables: RotationTableData[];
  isToday: boolean;
  nowMinutes: number;
  isLocked: boolean;
  isEn: boolean;
  onUpdateDay: (
    dayId: string,
    updater: (day: ScheduleDay) => ScheduleDay,
    historyKey?: string,
  ) => void;
  onUpdateDays: (updater: (days: ScheduleDay[]) => ScheduleDay[]) => void;
  onDeleteDay: (dayId: string) => void;
  onSelectDay: (dayId: string) => void;
  onUndo: () => void;
  onUpdateCampNotes: (notes: string) => void;
  onMoveSlotToDay: (
    edited: ScheduleSlot,
    opened: ScheduleSlot,
    fromDayId: string,
    toDayId: string,
    linkedTableToSync: RotationTableData | null,
  ) => void;
  onUnlinkTable: (tableId: string) => void;
}

const ACTION_CLASS =
  "flex h-11 w-7 cursor-pointer items-center justify-center rounded-lg text-muted-foreground/60 transition-colors hover:bg-surface-container-high hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary focus-visible:text-foreground group-hover:text-muted-foreground lg:h-7";

/** 分類：預設「一般」平常只留極淡小點不印字，非預設分類才顯色標。 */
function ColorPicker({
  color,
  isEn,
  onChange,
  compact = false,
}: {
  color: ScheduleHighlightColor;
  isEn: boolean;
  onChange: (color: ScheduleHighlightColor) => void;
  compact?: boolean;
}) {
  const meta = SCHEDULE_COLOR_MAP.get(color) ?? SCHEDULE_COLOR_MAP.get("none")!;
  const isDefault = color === "none";
  return (
    <span
      className={cn(
        "relative inline-flex shrink-0 items-center gap-1 rounded-full text-xs focus-within:ring-2 focus-within:ring-tonal-primary hover:bg-surface-container-high",
        compact
          ? isDefault
            ? "h-6 w-6 justify-center text-foreground/25 group-hover:text-muted-foreground"
            : cn("h-6 px-2 font-medium", meta.pillClass)
          : "h-11 rounded-lg px-2 text-fg-secondary lg:h-8",
      )}
    >
      <span className={cn("h-2 w-2 rounded-full", meta.dotClass)} aria-hidden="true" />
      {(!compact || !isDefault) && (
        <span className={cn(compact ? "leading-none" : "hidden lg:inline")}>
          {isEn ? meta.labelEn : meta.labelZh}
        </span>
      )}
      <select
        aria-label={isEn ? "Color tag" : "分類色標"}
        title={isEn ? meta.labelEn : `分類：${meta.labelZh}`}
        value={color}
        onChange={(e) => onChange(e.target.value as ScheduleHighlightColor)}
        className="absolute inset-0 cursor-pointer opacity-0"
      >
        {SCHEDULE_COLOR_OPTIONS.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {isEn ? opt.labelEn : opt.labelZh}
          </option>
        ))}
      </select>
    </span>
  );
}

/** 重疊是警告；空檔常常是刻意留的，只用淡色提示。兩種都能一鍵把時間接起來。 */
function ConflictNote({
  conflict,
  isEn,
  onAlign,
  onShortenFlexible,
}: {
  conflict: ScheduleConflict;
  isEn: boolean;
  onAlign?: () => void;
  onShortenFlexible?: () => void;
}) {
  const isGap = conflict.kind === "gap";
  return (
    <div
      className={cn(
        "text-xs leading-5",
        isGap ? "text-muted-foreground" : "text-tonal-on-alert-soft dark:text-rose-300",
      )}
    >
      {!isGap && <AlertTriangle className="mr-1 inline h-3 w-3 align-[-1px]" aria-hidden="true" />}
      <span>
        {isGap
          ? isEn
            ? `${conflict.minutes} min free before this`
            : `前面空 ${conflict.minutes} 分`
          : describeConflict(conflict, isEn)}
      </span>
      {onAlign && conflict.kind !== "pinned_collision" && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onAlign();
          }}
          className="ml-1 inline-flex min-h-11 cursor-pointer items-center rounded-full px-2 font-semibold text-tonal-primary hover:bg-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary md:min-h-7"
        >
          {isGap ? (isEn ? "Close gap" : "往前接上") : isEn ? "Push later" : "往後順延"}
        </button>
      )}
      {onShortenFlexible && conflict.kind === "pinned_collision" && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onShortenFlexible();
          }}
          className="ml-1 inline-flex min-h-11 cursor-pointer items-center rounded-full px-2 font-semibold text-tonal-primary hover:bg-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary md:min-h-7"
        >
          {isEn ? "Shorten flexible" : "縮短彈性時段"}
        </button>
      )}
    </div>
  );
}

function DoubleBookedNote({
  item,
  isEn,
  onOpenOther,
}: {
  item: DoubleBookedConflict;
  isEn: boolean;
  onOpenOther?: () => void;
}) {
  const titleText = item.otherTitle.trim() || (isEn ? "Untitled" : "未命名時段");
  const label = isEn
    ? `${item.assignee} is also in "${titleText}"`
    : `${item.assignee}同時排在「${titleText}」`;

  if (!onOpenOther) {
    return (
      <div className="text-xs leading-5 text-tonal-on-alert-soft dark:text-rose-300">
        <AlertTriangle className="mr-1 inline h-3 w-3 align-[-1px]" aria-hidden="true" />
        <span>{label}</span>
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onOpenOther();
      }}
      className="inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-lg px-1 text-left text-xs leading-5 text-tonal-on-alert-soft hover:bg-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary md:min-h-7 dark:text-rose-300"
    >
      <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </button>
  );
}

export function ScheduleAdminEditor({
  day,
  allDays,
  camp,
  openSettingsSignal,
  campNotes,
  tables,
  isToday,
  nowMinutes,
  isLocked,
  isEn,
  onUpdateDay,
  onUpdateDays,
  onDeleteDay,
  onSelectDay,
  onUndo,
  onUpdateCampNotes,
  onMoveSlotToDay,
  onUnlinkTable,
}: ScheduleAdminEditorProps) {
  // 查看時直接攤開備忘；編輯時先收起來，讓第一個時段不用捲動就看得到
  const [notesToggle, setNotesToggle] = useState<boolean | null>(null);
  const notesOpen = notesToggle ?? (isLocked && Boolean(campNotes.trim()));
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [notesRailOpen, setNotesRailOpen] = useState(true);
  const [isXl, setIsXl] = useState(true);
  const [hoveredInsertIdx, setHoveredInsertIdx] = useState<number | null>(null);
  const [focusedInsertIdx, setFocusedInsertIdx] = useState<number | null>(null);
  const [dayMoreOpen, setDayMoreOpen] = useState(false);
  const [customDateOpen, setCustomDateOpen] = useState(false);
  const dateInputRef = useRef<HTMLInputElement>(null);
  const selectedDateChipRef = useRef<HTMLButtonElement>(null);
  const settingsPopoverRef = useRef<HTMLDivElement>(null);
  const settingsToggleRef = useRef<HTMLButtonElement>(null);
  const { toast } = useToast();

  // 1280px 以上才使用左側並排備忘欄，避免 1024–1279px 擠壓項目欄寬度
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1280px)");
    const sync = () => setIsXl(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  const closeSettings = (restoreFocus = false) => {
    setSettingsOpen(false);
    if (restoreFocus) {
      requestAnimationFrame(() => settingsToggleRef.current?.focus());
    }
  };

  useEffect(() => {
    if (!settingsOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSettingsOpen(false);
        requestAnimationFrame(() => settingsToggleRef.current?.focus());
      }
    };
    const onPointerDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (settingsPopoverRef.current?.contains(target)) return;
      if (settingsToggleRef.current?.contains(target)) return;
      // 點擊上方日期列切換日子時不關掉浮層（方便連續對齊日期）
      if (target.closest('[role="tablist"], [data-testid^="schedule-day-pill-"]')) return;
      setSettingsOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onPointerDown);
    };
  }, [settingsOpen]);

  useEffect(() => {
    setNotesToggle(null);
    setSettingsOpen(false);
  }, [isLocked]);

  useEffect(() => {
    if (openSettingsSignal && openSettingsSignal > 0 && !isLocked) {
      setSettingsOpen(true);
    }
  }, [openSettingsSignal, isLocked]);

  useEffect(() => {
    setDayMoreOpen(false);
    setCustomDateOpen(false);
  }, [day.id, settingsOpen]);

  const dayDateChoices = useMemo(
    () => dateChoices(camp, allDays, day),
    [camp, allDays, day],
  );
  const choicesHaveMultiplePhases = useMemo(
    () => new Set(dayDateChoices.map((c) => c.phase)).size > 1,
    [dayDateChoices],
  );
  const isCustomDate =
    Boolean(day.date) && !dayDateChoices.some((c) => c.date === day.date);
  const duplicateDateDay = useMemo(
    () =>
      day.date
        ? allDays.find((d) => d.id !== day.id && d.date === day.date) ?? null
        : null,
    [allDays, day.date, day.id],
  );
  const inferredForDay = useMemo(
    () => (day.date ? inferDayFromDate(camp, day.date) : null),
    [camp, day.date],
  );
  const moreDiffSummary = useMemo(() => {
    if (!inferredForDay) return "";
    const parts: string[] = [];
    if (day.phase !== inferredForDay.phase) {
      parts.push(formatPhaseLabel(day.phase, isEn));
    }
    if ((day.campDayKey || undefined) !== (inferredForDay.campDayKey || undefined)) {
      parts.push(day.campDayKey || (isEn ? "Not linked" : "不連結闖關表"));
    }
    return parts.join(" · ");
  }, [inferredForDay, day.phase, day.campDayKey, isEn]);

  useEffect(() => {
    if (!settingsOpen || !day.date) return;
    const chip = selectedDateChipRef.current;
    if (!chip) return;
    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    chip.scrollIntoView({
      block: "nearest",
      inline: "nearest",
      behavior: reducedMotion ? "auto" : "smooth",
    });
  }, [settingsOpen, day.date]);

  const openNativeDatePicker = () => {
    const input = dateInputRef.current;
    if (!input) {
      setCustomDateOpen(true);
      return;
    }
    if (typeof input.showPicker === "function") {
      try {
        input.showPicker();
        return;
      } catch {
        // 瀏覽器不允許程式呼叫 showPicker 時改顯示輸入框並聚焦
      }
    }
    setCustomDateOpen(true);
    requestAnimationFrame(() => dateInputRef.current?.focus());
  };

  // 追蹤 lg 斷點以修正展開細項列的 colSpan（md–lg 隱藏分鐘欄）
  const [isLg, setIsLg] = useState(true);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const sync = () => setIsLg(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);

  const pendingFocusRef = useRef<string | null>(null);
  useEffect(() => {
    const index = day.slots.findIndex((slot) => slot.id === pendingFocusRef.current);
    if (index >= 0 && focusScheduleCell(index, "title")) pendingFocusRef.current = null;
  }, [day.slots]);

  const [expandedSlotIds, setExpandedSlotIds] = useState<Set<string>>(() => new Set());
  const [editingSlot, setEditingSlot] = useState<ScheduleSlot | null>(null);
  const [resumedDraft, setResumedDraft] = useState<ResumedSlotDraft | null>(null);
  /** 手機新增：按下儲存才真的插入，取消就不會留下空白時段 */
  const [insertAt, setInsertAt] = useState<number | null>(null);
  const [deleteSlotTarget, setDeleteSlotTarget] = useState<ScheduleSlot | null>(null);
  const [moveRequest, setMoveRequest] = useState<{
    slot: ScheduleSlot;
    opened: ScheduleSlot;
    targetDayId: string;
    linkedTable: RotationTableData;
  } | null>(null);
  const [confirmDeleteDay, setConfirmDeleteDay] = useState(false);

  const allDaysRef = useRef(allDays);
  allDaysRef.current = allDays;

  const [desktopQuickText, setDesktopQuickText] = useState("");
  const [mobileQuickText, setMobileQuickText] = useState("");
  const [highlightedSlotId, setHighlightedSlotId] = useState<string | null>(null);
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const desktopQuickInputRef = useRef<HTMLInputElement>(null);
  const mobileQuickInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    };
  }, []);

  const conflicts = useMemo(() => detectDayConflicts(day.slots), [day.slots]);
  const clashCount = conflicts.filter((conflict) => conflict.kind !== "gap").length;
  const conflictsBySlot = useMemo(() => groupConflictsBySlot(conflicts), [conflicts]);

  const doubleBooked = useMemo(() => findDoubleBooked(day.slots), [day.slots]);
  const doubleBookedPairCount = useMemo(() => countDoubleBookedPairs(doubleBooked), [doubleBooked]);
  const doubleBookedBySlot = useMemo(() => groupConflictsBySlot(doubleBooked), [doubleBooked]);

  const desktopQuickPreview = useMemo(() => {
    if (!desktopQuickText.trim()) return null;
    return buildSlotsFromLines([desktopQuickText], day.slots, allDays).added[0] ?? null;
  }, [desktopQuickText, day.slots, allDays]);

  const mobileQuickPreview = useMemo(() => {
    if (!mobileQuickText.trim()) return null;
    return buildSlotsFromLines([mobileQuickText], day.slots, allDays).added[0] ?? null;
  }, [mobileQuickText, day.slots, allDays]);

  const timeHint = isEn ? "Try 930 or 9:30" : "看不懂這個時間，試試 930 或 9:30";
  const live = isToday ? getLiveSlotStatus(day, nowMinutes) : null;

  const toggleSubExpand = (slotId: string) => {
    setExpandedSlotIds((prev) => {
      const next = new Set(prev);
      if (next.has(slotId)) next.delete(slotId);
      else next.add(slotId);
      return next;
    });
  };

  /** field 相同的連續輸入會合成一步復原 */
  const commitSlotUpdate = (
    slotId: string,
    updater: (slot: ScheduleSlot) => ScheduleSlot,
    field?: string,
  ) => {
    onUpdateDay(
      day.id,
      (current) => {
        const slot = current.slots.find((item) => item.id === slotId);
        return slot
          ? { ...current, slots: applySlotEdit(current.slots, updater(slot)) }
          : current;
      },
      field ? `${slotId}:${field}` : undefined,
    );
  };

  const updateSlots = (updater: (slots: ScheduleSlot[]) => ScheduleSlot[]) =>
    onUpdateDay(day.id, (current) => ({ ...current, slots: updater(current.slots) }));

  const handleInsertSlot = (index: number) => {
    const blank = createBlankSlot();
    pendingFocusRef.current = blank.id;
    updateSlots((slots) => insertSlotAt(slots, index, blank, { fitGap: true }));
  };

  const openInsertSheet = (index: number, baseSlots: ScheduleSlot[] = day.slots) => {
    const at = Math.max(0, Math.min(index, baseSlots.length));
    const blank = createBlankSlot();
    const preview = insertSlotAt(baseSlots, at, blank, { fitGap: true });
    const placed = preview.find((slot) => slot.id === blank.id) ?? blank;
    setResumedDraft(null);
    setInsertAt(at);
    setEditingSlot(placed);
  };

  const handleSaveSlot = (edited: ScheduleSlot, opened: ScheduleSlot) => {
    if (insertAt !== null) {
      updateSlots((slots) => insertNewSlot(slots, edited));
      setInsertAt(null);
      return;
    }
    if (sameValue(opened, edited)) return;

    onUpdateDays((prevDays) => {
      const ownerDay = prevDays.find((d) =>
        d.slots.some((slot) => slot.id === edited.id),
      );
      if (ownerDay) {
        return prevDays.map((d) => {
          if (d.id !== ownerDay.id) return d;
          const current = d.slots.find((slot) => slot.id === edited.id)!;
          const merged = mergeSlotEdit(opened, edited, current);
          return { ...d, slots: applySlotEdit(d.slots, merged) };
        });
      }
      // 編輯期間被別人刪除但使用者有改動：按開始時間插回原本這一天，不默默丟失輸入
      return prevDays.map((d) =>
        d.id === day.id ? { ...d, slots: insertByTime(d.slots, edited) } : d,
      );
    });
  };

  const handleDuplicateSlot = (edited: ScheduleSlot, opened: ScheduleSlot) => {
    updateSlots((slots) => {
      const index = slots.findIndex((slot) => slot.id === edited.id);
      const current = index >= 0 ? slots[index] : null;
      const base = current ? mergeSlotEdit(opened, edited, current) : edited;
      return insertSlotAt(slots, index >= 0 ? index + 1 : slots.length, {
        ...base,
        id: createScheduleId("slot"),
        subItems: base.subItems?.map((sub) => ({ ...sub, id: createScheduleId("sub") })),
        rotation: base.rotation ? { ...base.rotation, linkedTableId: null } : undefined,
      });
    });
  };

  const handlePasteTable = (row: number, column: ScheduleColumn, table: string[][]) => {
    const { rowCount } = pasteIntoSlots(day.slots, row, column, table, createBlankSlot);
    if (rowCount === 0) return;
    updateSlots((slots) => pasteIntoSlots(slots, row, column, table, createBlankSlot).slots);
    toast({
      title: isEn ? `Pasted ${rowCount} row(s)` : `已貼上 ${rowCount} 列`,
      description: isEn ? "Press Ctrl+Z to undo." : "貼錯位置的話，按 Ctrl+Z 就能復原。",
    });
  };

  const handleAlign = (slotId: string) =>
    updateSlots((slots) =>
      alignToPrevious(slots, slots.findIndex((slot) => slot.id === slotId)),
    );

  const handleShortenFlexible = (conflict: ScheduleConflict) =>
    updateSlots((slots) => shortenFlexibleForCollision(slots, conflict) ?? slots);

  const flashAndScrollToSlot = (slotId: string, isMobileTarget: boolean) => {
    if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    setHighlightedSlotId(slotId);
    highlightTimerRef.current = setTimeout(() => {
      setHighlightedSlotId(null);
      highlightTimerRef.current = null;
    }, 1500);
    requestAnimationFrame(() => {
      const selector = isMobileTarget
        ? `[data-testid="schedule-card-${slotId}"]`
        : `[data-testid="schedule-row-${slotId}"]`;
      document.querySelector(selector)?.scrollIntoView({
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "auto"
          : "smooth",
        block: "nearest",
      });
    });
  };

  const commitQuickLines = (
    rawLines: string[],
    isMobileTarget: boolean,
    showBatchToast: boolean,
  ): boolean => {
    const preview = buildSlotsFromLines(rawLines, day.slots, allDays);
    if (preview.added.length === 0) return false;
    const ids = preview.added.map(() => createScheduleId("slot"));
    updateSlots(
      (slots) =>
        buildSlotsFromLines(rawLines, slots, allDays, (idx) => ids[idx] ?? createScheduleId("slot"))
          .slots,
    );
    const lastId = ids[ids.length - 1];
    if (lastId) flashAndScrollToSlot(lastId, isMobileTarget);
    if (showBatchToast) {
      toast({
        title: isEn
          ? `Added ${ids.length} slot${ids.length === 1 ? "" : "s"}`
          : `已加入 ${ids.length} 段`,
      });
    }
    return true;
  };

  const handleQuickAddSubmit = (isMobileTarget: boolean) => {
    const text = isMobileTarget ? mobileQuickText : desktopQuickText;
    if (!text.trim()) {
      if (isMobileTarget) openInsertSheet(day.slots.length);
      else handleInsertSlot(day.slots.length);
      return;
    }
    if (commitQuickLines([text], isMobileTarget, false)) {
      if (isMobileTarget) {
        setMobileQuickText("");
        mobileQuickInputRef.current?.focus();
      } else {
        setDesktopQuickText("");
        desktopQuickInputRef.current?.focus();
      }
    }
  };

  const handleQuickAddPaste = (
    e: ClipboardEvent<HTMLInputElement>,
    isMobileTarget: boolean,
  ) => {
    const text = e.clipboardData.getData("text/plain");
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length <= 1) return;
    e.preventDefault();
    if (commitQuickLines(lines, isMobileTarget, true)) {
      if (isMobileTarget) setMobileQuickText("");
      else setDesktopQuickText("");
    }
  };

  const handleExtendLiveSlot = (slot: ScheduleSlot) => {
    if (slot.durationMinutes === null) return;
    const extended: ScheduleSlot = {
      ...slot,
      durationMinutes: slot.durationMinutes + 5,
    };
    const impact = describeSlotImpact(day.slots, slot, extended, false);
    updateSlots((slots) => {
      const cur = slots.find((item) => item.id === slot.id);
      if (!cur || cur.durationMinutes === null) return slots;
      return applySlotEdit(slots, { ...cur, durationMinutes: cur.durationMinutes + 5 });
    });
    toast({
      title:
        impact && impact.count > 0
          ? isEn
            ? `Extended 5 min, ${impact.count} later slot${impact.count === 1 ? "" : "s"} moved`
            : `已延長 5 分，後面 ${impact.count} 段順延`
          : isEn
            ? "Extended 5 min"
            : "已延長 5 分",
      action: (
        <ToastAction altText={isEn ? "Undo" : "復原"} onClick={() => onUndo()}>
          {isEn ? "Undo" : "復原"}
        </ToastAction>
      ),
    });
  };

  const openSlotById = (slotId: string) => {
    const target = day.slots.find((item) => item.id === slotId);
    if (!target || isLocked) return;
    setResumedDraft(null);
    setInsertAt(null);
    setEditingSlot(target);
  };

  const formatQuickPreview = (slot: ScheduleSlot) => {
    const extras = [slot.location, slot.assignee].filter(Boolean).join(" · ");
    return `${formatSlotTimeRange(slot)} ${slot.title}${extras ? ` · ${extras}` : ""}`;
  };

  const handleDeleteSlotConfirmed = (slot: ScheduleSlot) => {
    const matched = findExplicitRotationTable(slot, tables);
    if (matched) {
      onUnlinkTable(matched.id);
    }
    updateSlots((slots) => slots.filter((item) => item.id !== slot.id));
    setDeleteSlotTarget(null);
  };

  const handleRequestMoveDay = (
    edited: ScheduleSlot,
    targetDayId: string,
    opened: ScheduleSlot,
  ) => {
    const current = day.slots.find((item) => item.id === edited.id);
    const merged = current ? mergeSlotEdit(opened, edited, current) : edited;
    const matched = findExplicitRotationTable(merged, tables);
    if (matched) {
      setMoveRequest({ slot: edited, opened, targetDayId, linkedTable: matched });
      return;
    }
    onMoveSlotToDay(edited, opened, day.id, targetDayId, null);
  };

  const handleDragEnd = (result: DropResult) => {
    if (isLocked || !result.destination) return;
    const { source, destination } = result;
    if (source.index === destination.index) return;
    if (day.slots[source.index]?.isPinned) {
      toast({
        title: isEn
          ? "Unpin this slot before moving it"
          : "固定時段不能拖曳，請先解除固定",
      });
      return;
    }
    updateSlots((slots) => reorderSlots(slots, source.index, destination.index));
  };

  const handleCellEnter = (rowIndex: number, column: ScheduleColumn) => {
    if (focusScheduleCell(rowIndex + 1, column)) return;
    // 最後一列打完名稱按 Enter 就接著新增；空白列不再往下長
    if (column === "title" && day.slots[rowIndex]?.title.trim()) {
      handleInsertSlot(day.slots.length);
    }
  };

  const addSubItem = (slotId: string) => {
    const sub: ScheduleSubItem = {
      id: createScheduleId("sub"),
      title: "Walk",
      assignee: "",
      location: "",
      remarks: "",
    };
    commitSlotUpdate(slotId, (slot) => ({
      ...slot,
      subItems: [...(slot.subItems ?? []), sub],
    }));
    setExpandedSlotIds((prev) => new Set(prev).add(slotId));
  };

  const updateSubItem = (
    slotId: string,
    subId: string,
    partial: Partial<ScheduleSubItem>,
  ) => {
    commitSlotUpdate(
      slotId,
      (slot) => ({
        ...slot,
        subItems: (slot.subItems ?? []).map((sub) =>
          sub.id === subId ? { ...sub, ...partial } : sub,
        ),
      }),
      `${subId}:${Object.keys(partial).join()}`,
    );
  };

  const removeSubItem = (slotId: string, subId: string) => {
    commitSlotUpdate(slotId, (slot) => ({
      ...slot,
      subItems: (slot.subItems ?? []).filter((sub) => sub.id !== subId),
    }));
  };

  const deleteSlotLinkedTable = deleteSlotTarget
    ? findExplicitRotationTable(deleteSlotTarget, tables)
    : null;

  const formattedDayHeaderDate = formatDayDateDisplay(day.date, isEn);
  const daySetupSummary = [formattedDayHeaderDate, day.venue].filter(Boolean).join(" · ");

  return (
    <div
      className="camp-tab-panel motion-reduce:animate-none xl:flex xl:items-start xl:gap-4"
      data-state="active"
      data-testid="schedule-admin-editor"
    >
      {/* Desktop (>=1280px) 左側可收合共通備忘（sticky 直接設在 aside，跨日捲動固定對照） */}
      {isXl && (
        <aside
          aria-label={isEn ? "Camp-wide notes" : "共通備忘"}
          className={cn(
            "hidden shrink-0 xl:sticky xl:top-[calc(4.75rem+env(safe-area-inset-top))] xl:block xl:self-start",
            notesRailOpen ? "w-[224px]" : "w-10",
          )}
        >
          {notesRailOpen ? (
            <div className="flex max-h-[calc(100dvh-104px)] flex-col rounded-2xl border border-foreground/[0.09] bg-card p-3.5 shadow-sm">
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-1.5">
                  <StickyNote className="h-4 w-4 shrink-0 text-tonal-primary" aria-hidden="true" />
                  <span className="truncate text-sm font-semibold text-foreground">
                    {isEn ? "Camp notes" : "共通備忘"}
                  </span>
                </div>
                <button
                  type="button"
                  data-testid="schedule-camp-notes-collapse"
                  aria-label={isEn ? "Collapse camp notes" : "收合共通備忘"}
                  title={isEn ? "Collapse camp notes" : "收合共通備忘"}
                  onClick={() => setNotesRailOpen(false)}
                  className="flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-surface-container-high hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
                >
                  <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              {isLocked ? (
                <div className="overflow-y-auto whitespace-pre-wrap break-words text-xs leading-6 text-fg-secondary">
                  {campNotes.trim() || (isEn ? "No camp-wide notes yet." : "尚無營期共通備忘。")}
                </div>
              ) : (
                <textarea
                  data-testid="schedule-camp-notes-input"
                  aria-label={isEn ? "Camp-wide notes" : "共通備忘"}
                  value={campNotes}
                  onChange={(e) => onUpdateCampNotes(e.target.value)}
                  placeholder={
                    isEn
                      ? "Reminders shared across all days..."
                      : "輸入各日共用的提醒事項（集合規則、雨備原則、哨音約定）…"
                  }
                  className="min-h-[260px] flex-1 resize-y rounded-xl bg-surface-container px-3 py-2.5 text-xs leading-6 text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-tonal-primary"
                />
              )}
              <p className="mt-2 text-xs text-muted-foreground">
                {isEn ? "Shared across all days" : "全營隊共用 · 跨日隨時對照"}
              </p>
            </div>
          ) : (
            <button
              type="button"
              data-testid="schedule-camp-notes-expand"
              aria-label={isEn ? "Expand camp notes" : "展開共通備忘"}
              title={isEn ? "Expand camp notes" : "展開共通備忘"}
              onClick={() => setNotesRailOpen(true)}
              className="flex w-10 cursor-pointer flex-col items-center gap-2 rounded-2xl border border-foreground/[0.09] bg-card py-3 text-muted-foreground shadow-sm transition-colors hover:bg-surface-container hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
            >
              <PanelLeftOpen className="h-4 w-4 text-tonal-primary" aria-hidden="true" />
              <span className="text-xs font-medium [writing-mode:vertical-rl]">
                {isEn ? "Notes" : "共通備忘"}
              </span>
            </button>
          )}
        </aside>
      )}

      {/* 右側主工作區 */}
      <div className="min-w-0 flex-1 space-y-3">
        {/* 手機／窄桌面 (<1280px)：獨立精簡的共通備忘條（避免 1024px 側欄擠壓項目欄） */}
        {!isXl && (
          <div className="rounded-2xl border border-foreground/[0.09] bg-card shadow-sm xl:hidden">
            <button
              type="button"
              onClick={() => setNotesToggle(!notesOpen)}
              aria-expanded={notesOpen}
              data-testid="schedule-camp-notes-toggle"
              className="flex min-h-11 w-full min-w-0 cursor-pointer items-center gap-2 rounded-2xl px-3.5 py-2 text-left transition-colors hover:bg-surface-container/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary"
            >
              <StickyNote className="h-4 w-4 shrink-0 text-tonal-primary" aria-hidden="true" />
              <span className="shrink-0 text-xs font-semibold text-foreground">
                {isEn ? "Notes" : "共通備忘"}
              </span>
              <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
                {!notesOpen && campNotes.trim()}
              </span>
              {notesOpen ? (
                <ChevronUp className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              )}
            </button>

            {notesOpen && (
              <div className="px-3.5 pb-3 pt-1">
                {isLocked ? (
                  <div className="whitespace-pre-wrap text-sm leading-relaxed text-fg-secondary">
                    {campNotes.trim() || (isEn ? "No camp-wide notes yet." : "尚無營期共通備忘。")}
                  </div>
                ) : (
                  <textarea
                    rows={4}
                    data-testid="schedule-camp-notes-input"
                    aria-label={isEn ? "Camp-wide notes" : "共通備忘"}
                    value={campNotes}
                    onChange={(e) => onUpdateCampNotes(e.target.value)}
                    placeholder={
                      isEn
                        ? "Enter reminders shared across all days..."
                        : "輸入各日共用的提醒事項（例如集合規則、雨備原則、哨音約定）…"
                    }
                    className="min-h-[88px] w-full rounded-xl bg-surface-container px-3 py-2 text-base leading-relaxed text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-tonal-primary md:text-sm"
                  />
                )}
              </div>
            )}
          </div>
        )}

        {/* 極細單列資訊列 + 當天設定浮層（不往下推擠流程表） */}
        {(!isLocked || daySetupSummary) && (
          <div className="relative flex min-h-9 flex-wrap items-center justify-between gap-2 px-0.5">
            <span className="text-xs tabular-nums text-muted-foreground">
              {isEn
                ? `${day.slots.length} slot(s)${isLocked && daySetupSummary ? ` · ${daySetupSummary}` : ""}`
                : `共 ${day.slots.length} 段${isLocked && daySetupSummary ? ` · ${daySetupSummary}` : ""}`}
            </span>

            {!isLocked && (
              <div>
                <button
                  ref={settingsToggleRef}
                  type="button"
                  onClick={() => setSettingsOpen((open) => !open)}
                  aria-expanded={settingsOpen}
                  aria-label={
                    daySetupSummary
                      ? isEn
                        ? `Day setup: ${daySetupSummary}`
                        : `當天設定：${daySetupSummary}`
                      : isEn
                        ? "Day setup"
                        : "當天設定"
                  }
                  data-testid="schedule-day-settings-toggle"
                  className={cn(
                    "inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full border border-foreground/[0.09] bg-card px-3 py-1 text-xs shadow-sm transition-colors hover:bg-surface-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary",
                    settingsOpen && "bg-surface-container ring-1 ring-tonal-primary",
                  )}
                >
                  {daySetupSummary ? (
                    <span className="font-medium tabular-nums text-foreground">
                      {daySetupSummary}
                    </span>
                  ) : (
                    <span className="font-medium text-foreground">
                      {isEn ? "Day setup" : "當天設定"}
                    </span>
                  )}
                  <Settings2 className="h-3.5 w-3.5 shrink-0 text-tonal-primary" aria-hidden="true" />
                </button>

                {settingsOpen && (
                  <div
                    ref={settingsPopoverRef}
                    data-testid="schedule-day-settings-popover"
                    className="absolute right-0 top-[calc(100%+6px)] z-30 w-[min(calc(100vw-2rem),360px)] space-y-3 rounded-2xl border border-foreground/10 bg-popover p-4 shadow-xl"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-foreground">
                        {isEn ? "Day setup" : "當天設定"}
                      </span>
                      <button
                        type="button"
                        aria-label={isEn ? "Close day setup" : "關閉當天設定"}
                        onClick={() => closeSettings(true)}
                        className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-surface-container-high hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
                      >
                        <X className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>

                    {/* 1. 日期：以低彩度精簡膠囊呈現，避免與上方天數分頁撞臉 */}
                    <div className="space-y-1.5">
                      <span className="block text-xs font-medium text-fg-secondary">
                        {isEn ? "Date" : "日期"}
                      </span>
                      {dayDateChoices.length > 0 ? (
                        <>
                          <div className="grid grid-cols-4 gap-1.5">
                            {dayDateChoices.map((choice) => {
                              const selected = day.date === choice.date;
                              const usedByDay = choice.usedByLabel
                                ? allDays.find(
                                    (d) => d.id !== day.id && d.date === choice.date,
                                  )
                                : undefined;
                              const usedByText = usedByDay
                                ? dayShortName(usedByDay, allDays, isEn)
                                : choice.usedByLabel;
                              const subText =
                                usedByText ||
                                (choicesHaveMultiplePhases
                                  ? formatPhaseLabel(choice.phase, isEn)
                                  : null);

                              return (
                                <button
                                  key={choice.date}
                                  ref={selected ? selectedDateChipRef : undefined}
                                  type="button"
                                  data-testid={`schedule-date-chip-${choice.date}`}
                                  aria-pressed={selected}
                                  onClick={() =>
                                    onUpdateDay(day.id, (cur) =>
                                      applyDayDate(cur, choice.date, camp),
                                    )
                                  }
                                  className={cn(
                                    "flex min-h-11 cursor-pointer flex-col items-center justify-center rounded-xl px-1.5 py-1 text-center transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary",
                                    selected
                                      ? "bg-tonal-primary-soft text-tonal-on-primary-soft ring-1 ring-tonal-primary"
                                      : usedByText
                                        ? "bg-surface-container/60 text-muted-foreground hover:bg-surface-container-high"
                                        : "bg-surface-container text-foreground hover:bg-surface-container-high",
                                  )}
                                >
                                  <span className="whitespace-nowrap text-xs font-semibold leading-tight tabular-nums">
                                    {formatDayChipDate(choice.date, isEn)}
                                  </span>
                                  {subText && (
                                    <span
                                      className={cn(
                                        "max-w-full truncate text-xs leading-tight",
                                        selected
                                          ? "text-tonal-on-primary-soft/80"
                                          : "text-muted-foreground",
                                      )}
                                    >
                                      {subText}
                                    </span>
                                  )}
                                </button>
                              );
                            })}

                            <button
                              type="button"
                              data-testid="schedule-date-other"
                              aria-pressed={isCustomDate}
                              onClick={openNativeDatePicker}
                              className={cn(
                                "flex min-h-11 cursor-pointer flex-col items-center justify-center rounded-xl px-1.5 py-1 text-center transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary",
                                isCustomDate
                                  ? "bg-tonal-primary-soft text-tonal-on-primary-soft ring-1 ring-tonal-primary"
                                  : "bg-surface-container-high text-fg-secondary hover:bg-surface-container-hover",
                              )}
                            >
                              <span className="whitespace-nowrap text-xs font-semibold leading-tight">
                                {isEn ? "Other" : "其他日期"}
                              </span>
                              {isCustomDate && day.date && (
                                <span className="whitespace-nowrap text-xs leading-tight tabular-nums text-tonal-on-primary-soft/80">
                                  {formatDayChipDate(day.date, isEn)}
                                </span>
                              )}
                            </button>
                          </div>

                          <input
                            ref={dateInputRef}
                            type="date"
                            value={day.date ?? ""}
                            aria-label={isEn ? "Date" : "日期"}
                            tabIndex={customDateOpen || isCustomDate ? undefined : -1}
                            onChange={(e) =>
                              onUpdateDay(day.id, (cur) =>
                                applyDayDate(cur, e.target.value || undefined, camp),
                              )
                            }
                            className={
                              customDateOpen || isCustomDate
                                ? "h-10 w-full rounded-xl bg-surface-container px-3 text-base tabular-nums text-foreground focus:outline-none focus:ring-2 focus:ring-tonal-primary md:text-sm"
                                : "sr-only"
                            }
                          />
                        </>
                      ) : (
                        <input
                          ref={dateInputRef}
                          type="date"
                          value={day.date ?? ""}
                          aria-label={isEn ? "Date" : "日期"}
                          onChange={(e) =>
                            onUpdateDay(day.id, (cur) =>
                              applyDayDate(cur, e.target.value || undefined, camp),
                            )
                          }
                          className="h-10 w-full rounded-xl bg-surface-container px-3 text-base tabular-nums text-foreground focus:outline-none focus:ring-2 focus:ring-tonal-primary md:text-sm"
                        />
                      )}

                      {duplicateDateDay && (
                        <p className="text-xs text-muted-foreground">
                          {isEn
                            ? `Same date as "${dayShortName(duplicateDateDay, allDays, true)}"`
                            : `和「${dayShortName(duplicateDateDay, allDays, false)}」同一天`}
                        </p>
                      )}
                    </div>

                    {/* 2. 顯示名稱與主場地（加上明確標籤） */}
                    <div className="space-y-2.5">
                      <label className="block space-y-1">
                        <span className="block text-xs font-medium text-fg-secondary">
                          {isEn ? "Day label" : "顯示名稱"}
                        </span>
                        <input
                          type="text"
                          data-testid="schedule-day-label-input"
                          value={day.label}
                          onChange={(e) =>
                            onUpdateDay(
                              day.id,
                              (cur) => ({ ...cur, label: e.target.value }),
                              "day:label",
                            )
                          }
                          placeholder={isEn ? "Day label" : "例如：01/25 第一天"}
                          className="h-10 w-full rounded-xl bg-surface-container px-3 text-base font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-tonal-primary md:text-sm"
                        />
                      </label>
                      <label className="block space-y-1">
                        <span className="block text-xs font-medium text-fg-secondary">
                          {isEn ? "Venue" : "主場地"}
                        </span>
                        <input
                          type="text"
                          value={day.venue ?? ""}
                          onChange={(e) =>
                            onUpdateDay(
                              day.id,
                              (cur) => ({ ...cur, venue: e.target.value || undefined }),
                              "day:venue",
                            )
                          }
                          placeholder={isEn ? "Venue" : "例如：活動中心"}
                          className="h-10 w-full rounded-xl bg-surface-container px-3 text-base text-foreground focus:outline-none focus:ring-2 focus:ring-tonal-primary md:text-sm"
                        />
                      </label>
                    </div>

                    {/* 3. 更多（階段、連結闖關表天數、刪除這一天） */}
                    <div className="space-y-2 border-t border-foreground/[0.09] pt-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          data-testid="schedule-day-more"
                          aria-expanded={dayMoreOpen}
                          onClick={() => setDayMoreOpen((prev) => !prev)}
                          className={cn(
                            "inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary",
                            dayMoreOpen
                              ? "bg-surface-container-high text-foreground"
                              : "bg-surface-container text-fg-secondary hover:bg-surface-container-high",
                          )}
                        >
                          <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>{isEn ? "More" : "更多"}</span>
                          {dayMoreOpen ? (
                            <ChevronUp className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          )}
                        </button>
                        {moreDiffSummary && (
                          <span className="text-xs text-muted-foreground">
                            {moreDiffSummary}
                          </span>
                        )}
                      </div>

                      {dayMoreOpen && (
                        <div className="grid grid-cols-1 gap-2 rounded-xl bg-surface-container/60 p-2.5">
                          <select
                            value={day.phase}
                            aria-label={isEn ? "Phase" : "階段"}
                            onChange={(e) =>
                              onUpdateDay(day.id, (cur) => ({
                                ...cur,
                                phase: e.target.value as SchedulePhase,
                              }))
                            }
                            className="h-10 rounded-xl bg-background/80 px-3 text-base text-foreground focus:outline-none focus:ring-2 focus:ring-tonal-primary md:text-sm dark:bg-surface-container"
                          >
                            {SCHEDULE_PHASE_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {isEn ? opt.labelEn : opt.labelZh}
                              </option>
                            ))}
                          </select>
                          <select
                            value={day.campDayKey ?? ""}
                            aria-label={
                              isEn ? "Link to rotation table day" : "連結闖關表的天數"
                            }
                            onChange={(e) =>
                              onUpdateDay(day.id, (cur) => ({
                                ...cur,
                                campDayKey: e.target.value || undefined,
                              }))
                            }
                            className="h-10 rounded-xl bg-background/80 px-3 text-base tabular-nums text-foreground focus:outline-none focus:ring-2 focus:ring-tonal-primary md:text-sm dark:bg-surface-container"
                          >
                            <option value="">
                              {isEn ? "Not linked to rotation table" : "不連結闖關表"}
                            </option>
                            {CAMP_DAYS.map((key) => (
                              <option key={key} value={key}>
                                {isEn ? `Rotation table · ${key}` : `闖關表 ${key}`}
                              </option>
                            ))}
                          </select>
                          {allDays.length > 1 && (
                            <button
                              type="button"
                              onClick={() => {
                                setSettingsOpen(false);
                                setConfirmDeleteDay(true);
                              }}
                              aria-label={isEn ? "Delete day" : "刪除這一天"}
                              className="inline-flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-rose-500/10 px-3 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-500/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary dark:text-rose-300"
                            >
                              <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                              <span>{isEn ? "Delete this day" : "刪除這一天"}</span>
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

      {/* Conflict Summary Banner */}
      {(clashCount > 0 || doubleBookedPairCount > 0) && (
        <div
          data-testid="schedule-conflict-summary"
          className="flex flex-wrap items-center gap-2 rounded-2xl bg-tonal-alert-soft px-4 py-2.5 text-xs font-medium text-tonal-on-alert-soft"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            {!isEn && "這一天有 "}
            {[
              clashCount > 0
                ? isEn
                  ? `${clashCount} time conflict(s)`
                  : `${clashCount} 筆時間衝突`
                : null,
              doubleBookedPairCount > 0
                ? isEn
                  ? `${doubleBookedPairCount} double-booked assignee(s)`
                  : `${doubleBookedPairCount} 筆人員重複排班`
                : null,
            ]
              .filter(Boolean)
              .join(isEn ? " · " : "、")}
            {isEn ? " on this day." : "。"}
          </span>
        </div>
      )}

      {/* Desktop Inline Table Editor（極簡細線結構 + 暖紙色調 + 左側凸出 (+) 插入點） */}
      <div className="hidden pl-6 md:block">
        <div className="rounded-2xl border border-foreground/[0.09] bg-card shadow-sm">
          <div className="overflow-x-visible">
            <DragDropContext onDragEnd={handleDragEnd}>
              <table className="w-full table-fixed border-collapse text-left text-sm">
                <thead className="sticky top-[calc(3.75rem+env(safe-area-inset-top))] z-20 bg-card/95 backdrop-blur-sm">
                  <tr className="border-b border-foreground/[0.09] text-xs font-medium text-muted-foreground">
                    {!isLocked && (
                      <th
                        className={cn(COL.drag, "rounded-tl-2xl py-2")}
                        aria-label={isEn ? "Order" : "排序"}
                      />
                    )}
                    <th
                      className={cn(
                        COL.time,
                        "px-2 py-2",
                        isLocked && "rounded-tl-2xl pl-3",
                      )}
                    >
                      {isEn ? "Time" : "時間"}
                    </th>
                    <th className={cn(COL.duration, "px-2 py-2 text-center")}>
                      {isEn ? "Min" : "分鐘"}
                    </th>
                    <th className="px-3 py-2">{isEn ? "Item" : "項目"}</th>
                    <th className={cn(COL.person, "px-3 py-2")}>
                      {isEn ? "Assignee" : "負責人"}
                    </th>
                    <th className={cn(COL.location, "px-3 py-2")}>
                      {isEn ? "Location" : "地點"}
                    </th>
                    <th
                      className={cn(
                        COL.remarks,
                        "px-3 py-2",
                        isLocked && "rounded-tr-2xl pr-3",
                      )}
                    >
                      {isEn ? "Remarks" : "備註"}
                    </th>
                    {!isLocked && (
                      <th
                        className={cn(COL.actions, "rounded-tr-2xl")}
                        aria-label={isEn ? "Actions" : "操作"}
                      />
                    )}
                  </tr>
                </thead>

              <Droppable droppableId={`schedule-day-${day.id}`} isDropDisabled={isLocked}>
                {(provided) => (
                  <tbody
                    ref={provided.innerRef}
                    {...provided.droppableProps}
                    className="divide-y divide-foreground/[0.06]"
                  >
                    {day.slots.map((slot, index) => {
                      const isActive = isToday && live?.activeSlot?.id === slot.id;
                      const matchedTable = matchRotationTable(slot, day, tables);
                      const isRotation = detectRotationSlot(slot) || Boolean(matchedTable);
                      const slotConflicts = (conflictsBySlot.get(slot.id) ?? []).filter(
                        (conflict) => !isLocked || conflict.kind !== "gap",
                      );
                      const slotDoubleBooked = doubleBookedBySlot.get(slot.id) ?? [];
                      const isHighlighted = highlightedSlotId === slot.id;
                      const colorMeta =
                        SCHEDULE_COLOR_MAP.get(slot.color) ?? SCHEDULE_COLOR_MAP.get("none")!;
                      const hasSubs = (slot.subItems?.length ?? 0) > 0;
                      const isExpanded = expandedSlotIds.has(slot.id);

                      return (
                        <Fragment key={slot.id}>
                          <Draggable
                            draggableId={slot.id}
                            index={index}
                            isDragDisabled={isLocked}
                          >
                            {(dragProvided, snapshot) => (
                              <tr
                                ref={dragProvided.innerRef}
                                {...dragProvided.draggableProps}
                                data-testid={`schedule-row-${slot.id}`}
                                className={cn(
                                  "group relative",
                                  snapshot.isDragging && "table table-fixed bg-card shadow-xl",
                                  isHighlighted
                                    ? "bg-tonal-primary-soft/65"
                                    : isActive
                                      ? "bg-tonal-primary-soft/55"
                                      : slotConflicts.some((c) => c.kind === "pinned_collision")
                                        ? "bg-tonal-alert-soft/45"
                                        : "hover:bg-surface-container/45",
                                  slot.color !== "none" && colorMeta.rowAccentClass,
                                  index === 0 &&
                                    (hoveredInsertIdx === 0 || focusedInsertIdx === 0) &&
                                    "shadow-[inset_0_2px_0_0_hsl(var(--primary))]",
                                  (hoveredInsertIdx === index + 1 ||
                                    focusedInsertIdx === index + 1) &&
                                    "shadow-[inset_0_-2px_0_0_hsl(var(--primary))]",
                                )}
                              >
                                {!isLocked && (
                                  <td className={cn(COL.drag, "relative overflow-visible py-1 pl-0.5 align-middle")}>
                                    {/* Word 式左側凸出 (+) 熱區：嚴格等大於圓形 (+)，僅游標進入 (+) 或鍵盤聚焦時顯示；離開立即隱藏 */}
                                    {index === 0 && (
                                      <button
                                        type="button"
                                        data-testid="schedule-insert-at-0"
                                        aria-label={isEn ? "Insert at top" : "在最上方插入"}
                                        title={isEn ? "Insert at top" : "在最上方插入"}
                                        onMouseEnter={() => setHoveredInsertIdx(0)}
                                        onMouseLeave={() =>
                                          setHoveredInsertIdx((cur) => (cur === 0 ? null : cur))
                                        }
                                        onFocus={() => setFocusedInsertIdx(0)}
                                        onBlur={() =>
                                          setFocusedInsertIdx((cur) => (cur === 0 ? null : cur))
                                        }
                                        onClick={() => {
                                          setHoveredInsertIdx(null);
                                          setFocusedInsertIdx(null);
                                          handleInsertSlot(0);
                                        }}
                                        className={cn(
                                          "absolute -left-5 -top-2.5 z-10 flex h-5 w-5 cursor-pointer items-center justify-center rounded-full bg-tonal-primary text-tonal-on-primary shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                                          hoveredInsertIdx === 0 || focusedInsertIdx === 0
                                            ? "opacity-100"
                                            : "opacity-0",
                                        )}
                                      >
                                        <Plus className="h-3 w-3" aria-hidden="true" />
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      data-testid={`schedule-insert-at-${index + 1}`}
                                      aria-label={isEn ? "Insert below" : "在下方插入"}
                                      title={isEn ? "Insert below" : "在下方插入"}
                                      onMouseEnter={() => setHoveredInsertIdx(index + 1)}
                                      onMouseLeave={() =>
                                        setHoveredInsertIdx((cur) =>
                                          cur === index + 1 ? null : cur,
                                        )
                                      }
                                      onFocus={() => setFocusedInsertIdx(index + 1)}
                                      onBlur={() =>
                                        setFocusedInsertIdx((cur) =>
                                          cur === index + 1 ? null : cur,
                                        )
                                      }
                                      onClick={() => {
                                        setHoveredInsertIdx(null);
                                        setFocusedInsertIdx(null);
                                        handleInsertSlot(index + 1);
                                      }}
                                      className={cn(
                                        "absolute -bottom-2.5 -left-5 z-10 flex h-5 w-5 cursor-pointer items-center justify-center rounded-full bg-tonal-primary text-tonal-on-primary shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                                        hoveredInsertIdx === index + 1 ||
                                          focusedInsertIdx === index + 1
                                          ? "opacity-100"
                                          : "opacity-0",
                                      )}
                                    >
                                      <Plus className="h-3 w-3" aria-hidden="true" />
                                    </button>
                                    <button
                                      type="button"
                                      {...dragProvided.dragHandleProps}
                                      aria-label={isEn ? "Drag to reorder" : "拖曳調整順序"}
                                      className="flex h-11 w-6 cursor-grab items-center justify-center rounded-lg text-muted-foreground/60 transition-colors hover:bg-surface-container-high hover:text-foreground focus-visible:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary active:cursor-grabbing group-hover:text-muted-foreground lg:h-7"
                                    >
                                      <GripVertical className="h-3.5 w-3.5" aria-hidden="true" />
                                    </button>
                                  </td>
                                )}

                                {/* 時間：開始與結束都能直接改 */}
                                <td className={cn(COL.time, "px-1 py-1.5 align-middle")}>
                                  {isLocked ? (
                                    <div className="space-y-0.5 px-2">
                                      <div className="flex items-center gap-1.5">
                                        <span className="font-semibold tabular-nums text-foreground">
                                          {formatSlotTimeRange(slot)}
                                        </span>
                                        {slot.isPinned && (
                                          <Anchor
                                            role="img"
                                            className="h-3.5 w-3.5 shrink-0 text-amber-700 dark:text-amber-300"
                                            aria-label={isEn ? "Pinned" : "固定"}
                                          />
                                        )}
                                      </div>
                                      {isActive && (
                                        <span className="inline-flex rounded-full bg-tonal-primary px-2 py-0.5 text-xs font-semibold text-tonal-on-primary">
                                          {isEn ? "Now" : "進行中"}
                                        </span>
                                      )}
                                    </div>
                                  ) : (
                                    <div className="flex items-center">
                                      <TimeCell
                                        minutes={slot.startMinutes}
                                        label={isEn ? "Start time" : "開始時間"}
                                        invalidHint={timeHint}
                                        position={{
                                          row: index,
                                          column: "time",
                                          onPasteTable: handlePasteTable,
                                        }}
                                        onCommit={(value) => {
                                          if (!value) return;
                                          commitSlotUpdate(slot.id, (cur) => ({
                                            ...cur,
                                            startMinutes: keepAcrossMidnight(
                                              value.startMinutes,
                                              cur.startMinutes,
                                            ),
                                            durationMinutes:
                                              value.durationMinutes ?? cur.durationMinutes,
                                          }));
                                        }}
                                      />
                                      <span className="text-muted-foreground" aria-hidden="true">
                                        –
                                      </span>
                                      <TimeCell
                                        minutes={
                                          slot.durationMinutes === null
                                            ? null
                                            : slot.startMinutes + slot.durationMinutes
                                        }
                                        label={isEn ? "End time" : "結束時間"}
                                        emptyText={isEn ? "Open" : "不限"}
                                        allowEmpty
                                        allowEndOfDay
                                        invalidHint={timeHint}
                                        position={{
                                          row: index,
                                          column: "time",
                                          onPasteTable: handlePasteTable,
                                        }}
                                        className="font-medium text-fg-secondary"
                                        onCommit={(value) =>
                                          commitSlotUpdate(slot.id, (cur) => ({
                                            ...cur,
                                            durationMinutes: value
                                              ? durationUntil(cur.startMinutes, value.startMinutes)
                                              : null,
                                          }))
                                        }
                                      />
                                      <button
                                        type="button"
                                        aria-pressed={Boolean(slot.isPinned)}
                                        aria-label={isEn ? "Pin anchor" : "固定錨點"}
                                        title={
                                          isEn
                                            ? "Pin: earlier changes won't move this"
                                            : "固定時間：前面延後也不會推到它"
                                        }
                                        onClick={() =>
                                          commitSlotUpdate(slot.id, (cur) => ({
                                            ...cur,
                                            isPinned: !cur.isPinned,
                                          }))
                                        }
                                        className={cn(
                                          "ml-0.5 flex h-11 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary lg:h-7",
                                          slot.isPinned
                                            ? "bg-amber-500/15 text-amber-800 dark:text-amber-200"
                                            : "text-muted-foreground/60 hover:bg-surface-container-high hover:text-foreground focus-visible:text-foreground group-hover:text-muted-foreground",
                                        )}
                                      >
                                        <Anchor className="h-3.5 w-3.5" aria-hidden="true" />
                                      </button>
                                    </div>
                                  )}
                                </td>

                                {/* 分鐘 */}
                                <td className={cn(COL.duration, "px-1 py-1.5 align-middle")}>
                                  {isLocked ? (
                                    <div className="flex items-center gap-1 px-1 text-xs tabular-nums text-fg-secondary">
                                      <span>
                                        {slot.durationMinutes !== null
                                          ? isEn
                                            ? `${slot.durationMinutes} min`
                                            : `${slot.durationMinutes} 分`
                                          : isEn
                                            ? "Open"
                                            : "不限"}
                                      </span>
                                      {slot.isFlexible && (
                                        <Waves
                                          role="img"
                                          className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400"
                                          aria-label={isEn ? "Flexible" : "彈性"}
                                        />
                                      )}
                                    </div>
                                  ) : (
                                    <div className="flex items-center">
                                      {([-5, 5] as const).map((delta) => (
                                        <Fragment key={delta}>
                                          {delta > 0 && (
                                            <DurationCell
                                              minutes={slot.durationMinutes}
                                              label={isEn ? "Minutes" : "時長（分鐘）"}
                                              position={{
                                                row: index,
                                                column: "duration",
                                                onPasteTable: handlePasteTable,
                                              }}
                                              onCommit={(durationMinutes) =>
                                                commitSlotUpdate(slot.id, (cur) => ({
                                                  ...cur,
                                                  durationMinutes,
                                                }))
                                              }
                                            />
                                          )}
                                          <button
                                            type="button"
                                            aria-label={
                                              delta < 0
                                                ? isEn ? "Minus 5 min" : "減 5 分"
                                                : isEn ? "Plus 5 min" : "加 5 分"
                                            }
                                            onClick={() =>
                                              commitSlotUpdate(slot.id, (cur) => ({
                                                ...cur,
                                                durationMinutes: Math.max(
                                                  5,
                                                  (cur.durationMinutes ?? 10) + delta,
                                                ),
                                              }))
                                            }
                                            className="flex h-7 w-5 cursor-pointer items-center justify-center rounded-md text-muted-foreground/60 transition-colors hover:bg-surface-container-high hover:text-foreground focus-visible:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary group-hover:text-muted-foreground"
                                          >
                                            {delta < 0 ? (
                                              <Minus className="h-3 w-3" aria-hidden="true" />
                                            ) : (
                                              <Plus className="h-3 w-3" aria-hidden="true" />
                                            )}
                                          </button>
                                        </Fragment>
                                      ))}
                                      <button
                                        type="button"
                                        aria-pressed={Boolean(slot.isFlexible)}
                                        aria-label={isEn ? "Flexible" : "彈性緩衝"}
                                        title={
                                          isEn
                                            ? "Flexible: shorten this first when running late"
                                            : "彈性時段：時間不夠時優先縮短它"
                                        }
                                        onClick={() =>
                                          commitSlotUpdate(slot.id, (cur) => ({
                                            ...cur,
                                            isFlexible: !cur.isFlexible,
                                          }))
                                        }
                                        className={cn(
                                          "flex h-7 w-6 cursor-pointer items-center justify-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary",
                                          slot.isFlexible
                                            ? "bg-sky-500/15 text-sky-700 dark:text-sky-300"
                                            : "text-muted-foreground/60 hover:bg-surface-container-high hover:text-foreground focus-visible:text-foreground group-hover:text-muted-foreground",
                                        )}
                                      >
                                        <Waves className="h-3.5 w-3.5" aria-hidden="true" />
                                      </button>
                                    </div>
                                  )}
                                </td>

                                {/* 項目、闖關連結與時間提示（標題左緣與表頭「項目」對齊） */}
                                <td className="px-1 py-1 align-middle">
                                  <div className="flex items-center gap-1">
                                    {isLocked ? (
                                      <span className="min-w-0 flex-1 break-words px-2 font-medium text-foreground">
                                        {slot.title || (isEn ? "Untitled" : "未命名時段")}
                                      </span>
                                    ) : (
                                      <TextCell
                                        row={index}
                                        column="title"
                                        value={slot.title}
                                        label={isEn ? "Title" : "項目名稱"}
                                        placeholder={isEn ? "Title" : "輸入項目名稱"}
                                        className="min-w-0 flex-1 font-medium"
                                        getSuggestions={() =>
                                          suggestTitles(allDays, {
                                            query: slot.title,
                                            day,
                                            slot,
                                            limit: 4,
                                          }).map<CellSuggestion>((s) => {
                                            const parts: string[] = [];
                                            if (!slot.location.trim() && s.location) {
                                              parts.push(s.location);
                                            }
                                            if (!slot.assignee.trim() && s.assignee) {
                                              parts.push(s.assignee);
                                            }
                                            return {
                                              key: s.title,
                                              label: s.title,
                                              hint: parts.join(" · ") || undefined,
                                            };
                                          })
                                        }
                                        onSelectSuggestion={(titleKey) => {
                                          const match = suggestTitles(allDays, {
                                            query: slot.title,
                                            day,
                                            slot,
                                            limit: 4,
                                          }).find((s) => s.title === titleKey);
                                          if (!match) return;
                                          commitSlotUpdate(slot.id, (cur) =>
                                            applyTitleSuggestion(
                                              cur,
                                              match,
                                              new Set(["durationMinutes"]),
                                            ),
                                          );
                                        }}
                                        onChange={(value) =>
                                          commitSlotUpdate(
                                            slot.id,
                                            (cur) => ({ ...cur, title: value }),
                                            "title",
                                          )
                                        }
                                        onEnter={() => handleCellEnter(index, "title")}
                                        onPasteTable={handlePasteTable}
                                      />
                                    )}

                                    {!isLocked ? (
                                      <ColorPicker
                                        compact
                                        color={slot.color}
                                        isEn={isEn}
                                        onChange={(color) =>
                                          commitSlotUpdate(slot.id, (cur) => ({ ...cur, color }))
                                        }
                                      />
                                    ) : slot.color !== "none" ? (
                                      <span
                                        className={cn(
                                          "inline-flex shrink-0 rounded-full px-2 py-0.5 text-xs font-medium",
                                          colorMeta.pillClass,
                                        )}
                                      >
                                        {isEn ? colorMeta.labelEn : colorMeta.labelZh}
                                      </span>
                                    ) : null}

                                    {hasSubs && (
                                      <button
                                        type="button"
                                        onClick={() => toggleSubExpand(slot.id)}
                                        aria-expanded={isExpanded}
                                        aria-label={isEn ? "Sub-items" : "細項"}
                                        className="inline-flex h-11 shrink-0 cursor-pointer items-center gap-0.5 rounded-full bg-surface-container-high px-2 text-xs tabular-nums text-fg-secondary hover:bg-surface-container-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary lg:h-6"
                                      >
                                        <span>{slot.subItems!.length}</span>
                                        {isExpanded ? (
                                          <ChevronUp className="h-3 w-3" aria-hidden="true" />
                                        ) : (
                                          <ChevronDown className="h-3 w-3" aria-hidden="true" />
                                        )}
                                      </button>
                                    )}
                                  </div>

                                  {(isRotation ||
                                    slotConflicts.length > 0 ||
                                    slotDoubleBooked.length > 0 ||
                                    (!isLocked && isActive && slot.durationMinutes !== null)) && (
                                    <div className="flex flex-col items-start gap-0.5 px-1.5">
                                      {!isLocked && isActive && slot.durationMinutes !== null && (
                                        <button
                                          type="button"
                                          data-testid="schedule-extend-live"
                                          onClick={() => handleExtendLiveSlot(slot)}
                                          className="mt-1 inline-flex min-h-7 cursor-pointer items-center rounded-full bg-tonal-primary-soft px-2.5 text-xs font-semibold text-tonal-on-primary-soft hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
                                        >
                                          {isEn ? "+5 min" : "延長 5 分"}
                                        </button>
                                      )}
                                      {matchedTable ? (
                                        <Link
                                          href="/admin?tab=tables"
                                          data-testid={`schedule-linked-badge-${slot.id}`}
                                          className="inline-flex min-h-6 max-w-full items-center gap-1 rounded-full bg-tonal-ok-soft px-2 text-xs font-semibold text-tonal-on-ok-soft hover:opacity-90"
                                          title={`已連結：${matchedTable.title}`}
                                        >
                                          <Flag className="h-3 w-3 shrink-0" aria-hidden="true" />
                                          <span className="truncate">{matchedTable.title}</span>
                                        </Link>
                                      ) : isRotation ? (
                                        <span className="inline-flex min-h-6 items-center gap-0.5 rounded-full bg-tonal-primary-soft pl-2 pr-1 text-xs font-semibold text-tonal-on-primary-soft">
                                          <Link
                                            href={`/admin?tab=tables&openWizard=1&slotId=${encodeURIComponent(slot.id)}&dayId=${encodeURIComponent(day.id)}`}
                                            data-testid={`schedule-wizard-link-${slot.id}`}
                                            className="inline-flex items-center gap-1 whitespace-nowrap hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
                                          >
                                            <span>{isEn ? "Schedule" : "一鍵排關"}</span>
                                            <ArrowRight className="h-3 w-3 shrink-0" aria-hidden="true" />
                                          </Link>
                                          {!isLocked && (
                                            <button
                                              type="button"
                                              data-testid={`schedule-dismiss-rotation-${slot.id}`}
                                              aria-label={isEn ? "Mark as not a rotation" : "標記為非闖關"}
                                              title={isEn ? "Mark as not a rotation" : "這不是闖關（隱藏標籤）"}
                                              onClick={() =>
                                                commitSlotUpdate(slot.id, (cur) => ({
                                                  ...cur,
                                                  rotation: {
                                                    ...cur.rotation,
                                                    isRotation: false,
                                                  },
                                                }))
                                              }
                                              className="flex h-5 w-5 cursor-pointer items-center justify-center rounded-full text-tonal-on-primary-soft/70 transition-colors hover:bg-foreground/10 hover:text-tonal-on-primary-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
                                            >
                                              <X className="h-3 w-3" aria-hidden="true" />
                                            </button>
                                          )}
                                        </span>
                                      ) : null}
                                      {slotConflicts.map((conflict) => {
                                        const canShorten =
                                          !isLocked &&
                                          conflict.kind === "pinned_collision" &&
                                          shortenFlexibleForCollision(day.slots, conflict) !== null;
                                        return (
                                          <ConflictNote
                                            key={conflict.kind}
                                            conflict={conflict}
                                            isEn={isEn}
                                            onAlign={
                                              isLocked || slot.isPinned
                                                ? undefined
                                                : () => handleAlign(slot.id)
                                            }
                                            onShortenFlexible={
                                              canShorten
                                                ? () => handleShortenFlexible(conflict)
                                                : undefined
                                            }
                                          />
                                        );
                                      })}
                                      {slotDoubleBooked.map((item) => (
                                        <DoubleBookedNote
                                          key={`${item.otherSlotId}:${item.assignee}`}
                                          item={item}
                                          isEn={isEn}
                                          onOpenOther={
                                            isLocked ? undefined : () => openSlotById(item.otherSlotId)
                                          }
                                        />
                                      ))}
                                    </div>
                                  )}
                                </td>

                                <td className={cn(COL.person, "px-1 py-1.5 align-middle")}>
                                  {isLocked ? (
                                    <span className="block whitespace-pre-line px-2 text-xs leading-5 text-fg-secondary">
                                      {slot.assignee}
                                    </span>
                                  ) : (
                                    <TextCell
                                      row={index}
                                      column="assignee"
                                      value={slot.assignee}
                                      label={isEn ? "Assignee" : "負責人"}
                                      placeholder="—"
                                      getSuggestions={() =>
                                        suggestValues(allDays, "assignee", {
                                          query: slot.assignee,
                                          title: slot.title,
                                          dayId: day.id,
                                          slotId: slot.id,
                                          limit: 4,
                                        }).map<CellSuggestion>((val) => ({
                                          key: val,
                                          label: val,
                                        }))
                                      }
                                      onSelectSuggestion={(val) =>
                                        commitSlotUpdate(slot.id, (cur) => ({
                                          ...cur,
                                          assignee: val,
                                        }))
                                      }
                                      onChange={(value) =>
                                        commitSlotUpdate(
                                          slot.id,
                                          (cur) => ({ ...cur, assignee: value }),
                                          "assignee",
                                        )
                                      }
                                      onEnter={() => handleCellEnter(index, "assignee")}
                                      onPasteTable={handlePasteTable}
                                    />
                                  )}
                                </td>

                                <td className={cn(COL.location, "px-1 py-1 align-middle")}>
                                  {isLocked ? (
                                    <span className="block whitespace-pre-line px-2 text-xs leading-5 text-fg-secondary">
                                      {slot.location}
                                    </span>
                                  ) : (
                                    <TextCell
                                      row={index}
                                      column="location"
                                      value={slot.location}
                                      label={isEn ? "Location" : "地點"}
                                      placeholder="—"
                                      getSuggestions={() =>
                                        suggestValues(allDays, "location", {
                                          query: slot.location,
                                          title: slot.title,
                                          dayId: day.id,
                                          slotId: slot.id,
                                          limit: 4,
                                        }).map<CellSuggestion>((val) => ({
                                          key: val,
                                          label: val,
                                        }))
                                      }
                                      onSelectSuggestion={(val) =>
                                        commitSlotUpdate(slot.id, (cur) => ({
                                          ...cur,
                                          location: val,
                                        }))
                                      }
                                      onChange={(value) =>
                                        commitSlotUpdate(
                                          slot.id,
                                          (cur) => ({ ...cur, location: value }),
                                          "location",
                                        )
                                      }
                                      onEnter={() => handleCellEnter(index, "location")}
                                      onPasteTable={handlePasteTable}
                                    />
                                  )}
                                </td>

                                <td className={cn(COL.remarks, "px-1 py-1.5 align-middle")}>
                                  {isLocked ? (
                                    <span className="block whitespace-pre-line px-2 text-xs leading-5 text-fg-secondary">
                                      {slot.remarks}
                                    </span>
                                  ) : (
                                    <TextCell
                                      row={index}
                                      column="remarks"
                                      value={slot.remarks}
                                      label={isEn ? "Remarks" : "備註"}
                                      placeholder="—"
                                      onChange={(value) =>
                                        commitSlotUpdate(
                                          slot.id,
                                          (cur) => ({ ...cur, remarks: value }),
                                          "remarks",
                                        )
                                      }
                                      onEnter={() => handleCellEnter(index, "remarks")}
                                      onPasteTable={handlePasteTable}
                                    />
                                  )}
                                </td>

                                {!isLocked && (
                                  <td className={cn(COL.actions, "py-1 pr-1.5 text-right align-middle")}>
                                    <div className="inline-flex items-center">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setResumedDraft(null);
                                          setInsertAt(null);
                                          setEditingSlot(slot);
                                        }}
                                        aria-label={isEn ? "Edit details" : "詳細編輯"}
                                        title={isEn ? "Edit details" : "詳細編輯"}
                                        className={ACTION_CLASS}
                                      >
                                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setDeleteSlotTarget(slot)}
                                        aria-label={isEn ? "Delete slot" : "刪除時段"}
                                        title={isEn ? "Delete slot" : "刪除時段"}
                                        className={cn(
                                          ACTION_CLASS,
                                          "hidden hover:bg-rose-500/10 hover:text-rose-600 lg:flex dark:hover:text-rose-400",
                                        )}
                                      >
                                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                      </button>
                                    </div>
                                  </td>
                                )}
                              </tr>
                            )}
                          </Draggable>

                          {/* Expandable sub-items */}
                          {isExpanded && (
                            <tr className="bg-surface-container/40">
                              <td colSpan={(isLocked ? 5 : 7) + (isLg ? 1 : 0)} className="px-6 py-3">
                                <div className="space-y-2">
                                  {(slot.subItems ?? []).map((sub) => (
                                    <div key={sub.id} className="flex flex-wrap items-center gap-2 text-xs">
                                      <span className="h-1.5 w-1.5 rounded-full bg-tonal-primary" aria-hidden="true" />
                                      {isLocked ? (
                                        <>
                                          <span className="font-semibold text-foreground">{sub.title}</span>
                                          {sub.location && (
                                            <span className="text-muted-foreground">{sub.location}</span>
                                          )}
                                          {sub.assignee && (
                                            <span className="text-muted-foreground">{sub.assignee}</span>
                                          )}
                                          {sub.remarks && (
                                            <span className="text-fg-secondary">{sub.remarks}</span>
                                          )}
                                        </>
                                      ) : (
                                        <>
                                          <input
                                            type="text"
                                            value={sub.title}
                                            onChange={(e) =>
                                              updateSubItem(slot.id, sub.id, { title: e.target.value })
                                            }
                                            placeholder="細項名稱"
                                            className="h-8 w-32 rounded-lg bg-background px-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-tonal-primary"
                                          />
                                          <input
                                            type="text"
                                            value={sub.location}
                                            onChange={(e) =>
                                              updateSubItem(slot.id, sub.id, { location: e.target.value })
                                            }
                                            placeholder="地點"
                                            className="h-8 w-28 rounded-lg bg-background px-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-tonal-primary"
                                          />
                                          <input
                                            type="text"
                                            value={sub.assignee}
                                            onChange={(e) =>
                                              updateSubItem(slot.id, sub.id, { assignee: e.target.value })
                                            }
                                            placeholder="負責人"
                                            className="h-8 w-28 rounded-lg bg-background px-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-tonal-primary"
                                          />
                                          <input
                                            type="text"
                                            value={sub.remarks}
                                            onChange={(e) =>
                                              updateSubItem(slot.id, sub.id, { remarks: e.target.value })
                                            }
                                            placeholder="備註 / 轉場提示"
                                            className="h-8 min-w-[140px] flex-1 rounded-lg bg-background px-2 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-tonal-primary"
                                          />
                                          <button
                                            type="button"
                                            onClick={() => removeSubItem(slot.id, sub.id)}
                                            aria-label="刪除細項"
                                            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-rose-600 hover:bg-rose-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary dark:text-rose-400"
                                          >
                                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                          </button>
                                        </>
                                      )}
                                    </div>
                                  ))}
                                  {!isLocked && (
                                    <button
                                      type="button"
                                      onClick={() => addSubItem(slot.id)}
                                      className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-full bg-surface-container-high px-3 text-xs font-semibold text-foreground hover:bg-surface-container-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
                                    >
                                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                                      <span>{isEn ? "Add sub-item" : "新增 Walk / 細項"}</span>
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                    {provided.placeholder}
                  </tbody>
                )}
              </Droppable>
            </table>
          </DragDropContext>
        </div>

        {!isLocked && (
          <div className="border-t border-foreground/[0.06] px-4 py-3">
            <div className="flex items-center gap-2 rounded-2xl bg-surface-container/70 px-3 py-1 dark:bg-surface-container-high/70">
              <input
                ref={desktopQuickInputRef}
                type="text"
                data-testid="schedule-quick-add-input"
                value={desktopQuickText}
                onChange={(e) => setDesktopQuickText(e.target.value)}
                onPaste={(e) => handleQuickAddPaste(e, false)}
                onKeyDown={(e) => {
                  if (isPickingCharacter(e)) return;
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleQuickAddSubmit(false);
                  }
                }}
                aria-label={isEn ? "Quick add slot" : "單行新增時段"}
                placeholder={
                  isEn
                    ? "Type a slot, e.g. 1030 Icebreaker 60min @Field"
                    : "寫一段，例如：1030 破冰活動 60分 @操場"
                }
                className="h-10 min-w-0 flex-1 rounded-lg bg-transparent text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
              />
              <TonalPillButton
                variant="tonal"
                size="icon"
                data-testid="schedule-add-slot-btn"
                aria-label={isEn ? "Add Slot" : "新增時段"}
                title={isEn ? "Add Slot" : "新增時段"}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => handleQuickAddSubmit(false)}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
              </TonalPillButton>
            </div>
            {desktopQuickPreview && (
              <p
                data-testid="schedule-quick-add-preview"
                className="mt-1.5 px-2 text-xs tabular-nums text-muted-foreground"
              >
                {formatQuickPreview(desktopQuickPreview)}
              </p>
            )}
          </div>
        )}
        </div>
      </div>

      {/* 手機：點卡片編輯，按住右側把手拖曳換順序 */}
      <div className="md:hidden" data-testid="schedule-mobile-admin-list">
        <DragDropContext onDragEnd={handleDragEnd}>
          <Droppable droppableId={`schedule-mobile-${day.id}`} isDropDisabled={isLocked}>
            {(provided) => (
              <div ref={provided.innerRef} {...provided.droppableProps}>
                {day.slots.map((slot, index) => {
                  const isActive = isToday && live?.activeSlot?.id === slot.id;
                  const matchedTable = matchRotationTable(slot, day, tables);
                  const isRotation = detectRotationSlot(slot) || Boolean(matchedTable);
                  const slotConflicts = (conflictsBySlot.get(slot.id) ?? []).filter(
                    (conflict) => !isLocked || conflict.kind !== "gap",
                  );
                  const slotDoubleBooked = doubleBookedBySlot.get(slot.id) ?? [];
                  const isHighlighted = highlightedSlotId === slot.id;
                  const colorMeta =
                    SCHEDULE_COLOR_MAP.get(slot.color) ?? SCHEDULE_COLOR_MAP.get("none")!;
                  const openEditor = () => {
                    setResumedDraft(null);
                    setInsertAt(null);
                    setEditingSlot(slot);
                  };

                  return (
                    <Draggable
                      key={slot.id}
                      draggableId={`mobile-${slot.id}`}
                      index={index}
                      isDragDisabled={isLocked}
                    >
                      {(dragProvided, snapshot) => (
                        <div
                          ref={dragProvided.innerRef}
                          {...dragProvided.draggableProps}
                          data-testid={`schedule-card-${slot.id}`}
                          className="pb-2"
                        >
                          <div
                            className={cn(
                              "flex rounded-2xl bg-white dark:bg-surface-container",
                              isHighlighted
                                ? "bg-tonal-primary-soft/80 dark:bg-tonal-primary-soft"
                                : isActive && "bg-tonal-primary-soft dark:bg-tonal-primary-soft",
                              slot.color !== "none" && !isActive && colorMeta.rowAccentClass,
                              snapshot.isDragging && "shadow-xl",
                            )}
                          >
                            <div className="min-w-0 flex-1">
                              <div
                                role={isLocked ? undefined : "button"}
                                tabIndex={isLocked ? undefined : 0}
                                onClick={isLocked ? undefined : openEditor}
                                onKeyDown={(e) => {
                                  if (!isLocked && (e.key === "Enter" || e.key === " ")) {
                                    e.preventDefault();
                                    openEditor();
                                  }
                                }}
                                className={cn(
                                  "space-y-0.5 rounded-2xl px-4 py-3",
                                  !isLocked &&
                                    "cursor-pointer active:bg-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary",
                                )}
                              >
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-sm font-semibold tabular-nums text-foreground">
                                    {formatSlotTimeRange(slot)}
                                  </span>
                                  {slot.durationMinutes !== null && (
                                    <span className="text-xs font-medium tabular-nums text-muted-foreground">
                                      ·{" "}
                                      {isEn
                                        ? `${slot.durationMinutes} min`
                                        : `${slot.durationMinutes} 分`}
                                    </span>
                                  )}
                                  {slot.isPinned && (
                                    <Anchor
                                      role="img"
                                      className="h-3.5 w-3.5 text-amber-700 dark:text-amber-300"
                                      aria-label={isEn ? "Pinned" : "固定"}
                                    />
                                  )}
                                  {slot.isFlexible && (
                                    <Waves
                                      role="img"
                                      className="h-3.5 w-3.5 text-sky-700 dark:text-sky-300"
                                      aria-label={isEn ? "Flexible" : "彈性"}
                                    />
                                  )}
                                  {isActive && (
                                    <span className="rounded-full bg-tonal-primary px-2 py-0.5 text-xs font-semibold text-tonal-on-primary">
                                      {isEn ? "Now" : "進行中"}
                                    </span>
                                  )}
                                </div>
                                <div className="text-[15px] font-semibold leading-snug text-foreground">
                                  {slot.title || (isEn ? "Untitled" : "未命名時段")}
                                </div>
                                {(slot.location || slot.assignee) && (
                                  <div className="text-xs text-muted-foreground">
                                    {[slot.location, slot.assignee].filter(Boolean).join(" · ")}
                                  </div>
                                )}
                                {slot.remarks && (
                                  <div className="whitespace-pre-line text-xs leading-relaxed text-fg-secondary">
                                    {slot.remarks}
                                  </div>
                                )}
                                {(slot.subItems?.length ?? 0) > 0 && (
                                  <ul className="mt-1.5 space-y-1 rounded-xl bg-surface-container/60 px-2.5 py-1.5 text-xs leading-5 dark:bg-surface-container-high/60">
                                    {slot.subItems!.map((sub) => (
                                      <li key={sub.id} className="flex items-start gap-1.5">
                                        <span
                                          className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-tonal-primary"
                                          aria-hidden="true"
                                        />
                                        <div className="min-w-0 flex-1">
                                          <span className="font-medium text-foreground">
                                            {sub.title}
                                          </span>
                                          {(sub.location || sub.assignee) && (
                                            <span className="ml-1.5 text-muted-foreground">
                                              {[sub.location, sub.assignee]
                                                .filter(Boolean)
                                                .join(" · ")}
                                            </span>
                                          )}
                                          {sub.remarks && (
                                            <span className="ml-1.5 text-fg-secondary">
                                              {sub.remarks}
                                            </span>
                                          )}
                                        </div>
                                      </li>
                                    ))}
                                  </ul>
                                )}
                              </div>

                              {(isRotation ||
                                slotConflicts.length > 0 ||
                                slotDoubleBooked.length > 0 ||
                                (!isLocked && isActive && slot.durationMinutes !== null)) && (
                                <div className="flex flex-col items-start gap-1 px-4 pb-3">
                                  {!isLocked && isActive && slot.durationMinutes !== null && (
                                    <button
                                      type="button"
                                      data-testid="schedule-extend-live"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleExtendLiveSlot(slot);
                                      }}
                                      className="inline-flex min-h-11 cursor-pointer items-center rounded-full bg-tonal-primary-soft px-3 text-xs font-semibold text-tonal-on-primary-soft hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
                                    >
                                      {isEn ? "+5 min" : "延長 5 分"}
                                    </button>
                                  )}
                                  {matchedTable ? (
                                    <Link
                                      href="/admin?tab=tables"
                                      className="inline-flex min-h-11 items-center gap-1 rounded-full bg-tonal-ok-soft px-3 text-xs font-semibold text-tonal-on-ok-soft transition-opacity duration-150 hover:opacity-90 active:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary motion-reduce:transition-none"
                                    >
                                      <Flag className="h-3.5 w-3.5" aria-hidden="true" />
                                      <span>{matchedTable.title}</span>
                                    </Link>
                                  ) : isRotation ? (
                                    <span className="inline-flex min-h-11 items-center gap-1 rounded-full bg-tonal-primary-soft pl-3 pr-1.5 text-xs font-semibold text-tonal-on-primary-soft">
                                      <Link
                                        href={`/admin?tab=tables&openWizard=1&slotId=${encodeURIComponent(slot.id)}&dayId=${encodeURIComponent(day.id)}`}
                                        className="inline-flex items-center gap-1 transition-opacity duration-150 hover:opacity-90 active:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary motion-reduce:transition-none"
                                      >
                                        <span>{isEn ? "Create Rotation Table" : "尚未排關 → 一鍵排關"}</span>
                                        <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                                      </Link>
                                      {!isLocked && (
                                        <button
                                          type="button"
                                          data-testid={`schedule-dismiss-rotation-${slot.id}`}
                                          aria-label={isEn ? "Mark as not a rotation" : "標記為非闖關"}
                                          title={isEn ? "Mark as not a rotation" : "這不是闖關（隱藏標籤）"}
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            commitSlotUpdate(slot.id, (cur) => ({
                                              ...cur,
                                              rotation: {
                                                ...cur.rotation,
                                                isRotation: false,
                                              },
                                            }));
                                          }}
                                          className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-tonal-on-primary-soft/75 transition-colors hover:bg-foreground/10 hover:text-tonal-on-primary-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
                                        >
                                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                                        </button>
                                      )}
                                    </span>
                                  ) : null}
                                  {slotConflicts.map((conflict) => {
                                    const canShorten =
                                      !isLocked &&
                                      conflict.kind === "pinned_collision" &&
                                      shortenFlexibleForCollision(day.slots, conflict) !== null;
                                    return (
                                      <ConflictNote
                                        key={conflict.kind}
                                        conflict={conflict}
                                        isEn={isEn}
                                        onAlign={
                                          isLocked || slot.isPinned
                                            ? undefined
                                            : () => handleAlign(slot.id)
                                        }
                                        onShortenFlexible={
                                          canShorten
                                            ? () => handleShortenFlexible(conflict)
                                            : undefined
                                        }
                                      />
                                    );
                                  })}
                                  {slotDoubleBooked.map((item) => (
                                    <DoubleBookedNote
                                      key={`${item.otherSlotId}:${item.assignee}`}
                                      item={item}
                                      isEn={isEn}
                                      onOpenOther={
                                        isLocked ? undefined : () => openSlotById(item.otherSlotId)
                                      }
                                    />
                                  ))}
                                </div>
                              )}
                            </div>

                            {!isLocked && (
                              <button
                                type="button"
                                {...dragProvided.dragHandleProps}
                                aria-label={isEn ? "Hold to reorder" : "按住拖曳調整順序"}
                                className="flex min-h-11 w-11 shrink-0 cursor-grab select-none items-center justify-center rounded-2xl text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary active:cursor-grabbing active:bg-surface-container-high"
                              >
                                <GripVertical className="h-4 w-4" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                    </Draggable>
                  );
                })}
                {provided.placeholder}
              </div>
            )}
          </Droppable>
        </DragDropContext>

        {!isLocked && (
          <div className="mt-1">
            <div className="flex items-center gap-1.5 rounded-2xl bg-white px-3 py-1 dark:bg-surface-container">
              <input
                ref={mobileQuickInputRef}
                type="text"
                data-testid="schedule-quick-add-input-mobile"
                value={mobileQuickText}
                onFocus={(e) =>
                  e.currentTarget.scrollIntoView({
                    behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
                      ? "auto"
                      : "smooth",
                    block: "center",
                  })
                }
                onChange={(e) => setMobileQuickText(e.target.value)}
                onPaste={(e) => handleQuickAddPaste(e, true)}
                onKeyDown={(e) => {
                  if (isPickingCharacter(e)) return;
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleQuickAddSubmit(true);
                  }
                }}
                aria-label={isEn ? "Quick add slot" : "單行新增時段"}
                placeholder={
                  isEn
                    ? "Type a slot, e.g. 1030 Icebreaker 60min @Field"
                    : "寫一段，例如：1030 破冰活動 60分 @操場"
                }
                className="min-h-11 min-w-0 flex-1 rounded-xl bg-transparent text-base text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
              />
              <button
                type="button"
                data-testid="schedule-mobile-add-slot"
                aria-label={isEn ? "Add Slot" : "新增時段"}
                title={isEn ? "Add Slot" : "新增時段"}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => handleQuickAddSubmit(true)}
                className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full bg-surface-container-high text-foreground transition-[transform,opacity] duration-150 hover:bg-surface-container-hover active:opacity-80 motion-safe:active:scale-95 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            {mobileQuickPreview && (
              <p
                data-testid="schedule-quick-add-preview"
                className="mt-1.5 px-2 text-xs tabular-nums text-muted-foreground"
              >
                {formatQuickPreview(mobileQuickPreview)}
              </p>
            )}
          </div>
        )}
      </div>
      </div>

      {/* Slot Detail Sheet */}
      <ScheduleSlotSheet
        open={Boolean(editingSlot)}
        onOpenChange={(open) => {
          if (!open) {
            setEditingSlot(null);
            setInsertAt(null);
            setResumedDraft(null);
          }
        }}
        slot={editingSlot}
        initialDraft={resumedDraft}
        day={day}
        allDays={allDays}
        linkedTable={editingSlot ? matchRotationTable(editingSlot, day, tables) : null}
        isEn={isEn}
        isNew={insertAt !== null}
        onSave={handleSaveSlot}
        onSaveAndNext={(created) => {
          const nextSlots = insertNewSlot(day.slots, created);
          updateSlots((slots) => insertNewSlot(slots, created));
          const idx = nextSlots.findIndex((item) => item.id === created.id);
          openInsertSheet(idx >= 0 ? idx + 1 : nextSlots.length, nextSlots);
        }}
        onInsertAfter={(edited, opened) => {
          const current = day.slots.find((item) => item.id === edited.id);
          const movedElsewhere =
            !current &&
            allDays.some(
              (d) => d.id !== day.id && d.slots.some((item) => item.id === edited.id),
            );
          const nextSlots = current
            ? applySlotEdit(day.slots, mergeSlotEdit(opened, edited, current))
            : movedElsewhere || sameValue(opened, edited)
              ? day.slots
              : insertByTime(day.slots, edited);
          const idx = nextSlots.findIndex((item) => item.id === edited.id);
          openInsertSheet(idx >= 0 ? idx + 1 : nextSlots.length, nextSlots);
        }}
        onDuplicate={handleDuplicateSlot}
        onRequestDelete={(slot) => setDeleteSlotTarget(slot)}
        onRequestMoveDay={handleRequestMoveDay}
        onDismissUnsaved={({ draft: unsavedDraft, opened, timeInput, isNew: wasNew }) => {
          const savedInsertAt = wasNew ? insertAt : null;
          const originalDayId = day.id;
          toast({
            title: isEn ? "Not saved" : "還沒儲存",
            action: (
              <ToastAction
                altText={isEn ? "Keep editing" : "繼續編輯"}
                data-testid="schedule-sheet-resume"
                onClick={() => {
                  // 若使用者已切到別天，先切回原本那一天；原日期已被刪則不做任何動作
                  if (!allDaysRef.current.some((d) => d.id === originalDayId)) return;
                  onSelectDay(originalDayId);
                  setInsertAt(savedInsertAt);
                  setEditingSlot(opened);
                  setResumedDraft({ draft: unsavedDraft, timeInput });
                }}
              >
                {isEn ? "Keep editing" : "繼續編輯"}
              </ToastAction>
            ),
          });
        }}
      />

      {/* Delete Slot Confirmation (never deletes RotationTableData!) */}
      <AlertDialog
        open={Boolean(deleteSlotTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteSlotTarget(null);
        }}
      >
        <AlertDialogContent className="rounded-[24px]">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {isEn ? "Delete schedule slot?" : "確定要刪除此流程時段？"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {deleteSlotLinkedTable
                ? isEn
                  ? `This slot is linked to rotation table "${deleteSlotLinkedTable.title}". Deleting the slot will ONLY unlink it and will NOT delete the rotation table.`
                  : `此時段已連結闖關表「${deleteSlotLinkedTable.title}」。刪除流程時段只會解除連結，不會刪除原本的闖關表。`
                : isEn
                  ? "This action can be undone using the Undo button."
                  : "刪除後仍可使用上方的「復原」按鈕還原。"}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-full">
              {isEn ? "Cancel" : "取消"}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (deleteSlotTarget) handleDeleteSlotConfirmed(deleteSlotTarget);
              }}
              className="rounded-full bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isEn ? "Delete Slot" : "確定刪除"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Move Linked Slot Confirmation */}
      <AlertDialog
        open={Boolean(moveRequest)}
        onOpenChange={(open) => {
          if (!open) setMoveRequest(null);
        }}
      >
        <AlertDialogContent className="rounded-[24px]">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {isEn ? "Update linked rotation table day?" : "是否同時更新闖關表日期？"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {moveRequest
                ? isEn
                  ? `Slot "${moveRequest.slot.title}" is linked to "${moveRequest.linkedTable.title}". Would you like to update the rotation table's day as well?`
                  : `此時段已連結闖關表「${moveRequest.linkedTable.title}」。移動流程時段時，要一併同步更新闖關表的所屬天數嗎？`
                : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="flex-wrap gap-2">
            <AlertDialogCancel className="rounded-full">
              {isEn ? "Cancel" : "取消"}
            </AlertDialogCancel>
            <TonalPillButton
              variant="tonal"
              size="md"
              onClick={() => {
                if (!moveRequest) return;
                onMoveSlotToDay(
                  moveRequest.slot,
                  moveRequest.opened,
                  day.id,
                  moveRequest.targetDayId,
                  null,
                );
                setMoveRequest(null);
              }}
            >
              {isEn ? "Move slot only" : "僅移動時段"}
            </TonalPillButton>
            <AlertDialogAction
              onClick={() => {
                if (!moveRequest) return;
                onMoveSlotToDay(
                  moveRequest.slot,
                  moveRequest.opened,
                  day.id,
                  moveRequest.targetDayId,
                  moveRequest.linkedTable,
                );
                setMoveRequest(null);
              }}
              className="rounded-full bg-tonal-primary text-tonal-on-primary hover:opacity-90"
            >
              {isEn ? "Move & Sync Day" : "同步更新闖關表"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete Day Confirmation */}
      <AlertDialog open={confirmDeleteDay} onOpenChange={setConfirmDeleteDay}>
        <AlertDialogContent className="rounded-[24px]">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {isEn ? `Delete "${day.label}"?` : `確定刪除「${day.label}」？`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {isEn
                ? "All slots on this day will be removed from the schedule. Linked rotation tables will NOT be deleted."
                : "這會移除該日所有流程時段；已連結的闖關表不會被刪除。"}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-full">
              {isEn ? "Cancel" : "取消"}
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                onDeleteDay(day.id);
                setConfirmDeleteDay(false);
              }}
              className="rounded-full bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isEn ? "Delete Day" : "確定刪除"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
