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
  Pencil,
  Plus,
  Settings2,
  SlidersHorizontal,
  StickyNote,
  Trash2,
  Waves,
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
import { TonalCard, TonalPillButton } from "@/components/ui/studio-primitives";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";

/** 欄寬寫在每一格上，拖曳時整列脫離表格也不會塌掉 */
const COL = {
  time: "w-[168px]",
  duration: "hidden w-[128px] lg:table-cell",
  person: "w-[78px] lg:w-[128px]",
  remarks: "w-[112px] lg:w-[24%]",
  actions: "w-[72px] lg:w-[112px]",
};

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
  "flex h-11 w-8 cursor-pointer items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-surface-container-high hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary lg:h-9";

/** 分類：平常只看到色點與名稱，點下去就是系統選單。 */
function ColorPicker({
  color,
  isEn,
  onChange,
}: {
  color: ScheduleHighlightColor;
  isEn: boolean;
  onChange: (color: ScheduleHighlightColor) => void;
}) {
  const meta = SCHEDULE_COLOR_MAP.get(color) ?? SCHEDULE_COLOR_MAP.get("none")!;
  return (
    <span className="relative inline-flex h-11 shrink-0 items-center gap-1.5 rounded-lg px-2 text-xs text-fg-secondary focus-within:ring-2 focus-within:ring-tonal-primary hover:bg-surface-container-high lg:h-8">
      <span className={cn("h-2.5 w-2.5 rounded-full", meta.dotClass)} aria-hidden="true" />
      <span className="hidden lg:inline">{isEn ? meta.labelEn : meta.labelZh}</span>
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
  const [dayMoreOpen, setDayMoreOpen] = useState(false);
  const [customDateOpen, setCustomDateOpen] = useState(false);
  const dateInputRef = useRef<HTMLInputElement>(null);
  const selectedDateChipRef = useRef<HTMLButtonElement>(null);
  const { toast } = useToast();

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
    const matched = detectRotationSlot(slot) ? matchRotationTable(slot, day, tables) : null;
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
    const matched = detectRotationSlot(merged) ? matchRotationTable(merged, day, tables) : null;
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
    ? detectRotationSlot(deleteSlotTarget)
      ? matchRotationTable(deleteSlotTarget, day, tables)
      : null
    : null;

  return (
    <div
      className="camp-tab-panel space-y-4 motion-reduce:animate-none"
      data-state="active"
      data-testid="schedule-admin-editor"
    >
      {/* 備忘與這一天的設定：收成一列，大字體或窄螢幕放不下時自動改為上下堆疊 */}
      <TonalCard className="overflow-hidden">
        <div
          className={cn(
            "grid",
            !isLocked && "grid-cols-[repeat(auto-fit,minmax(min(100%,9.5rem),1fr))]",
          )}
        >
          <button
            type="button"
            onClick={() => setNotesToggle(!notesOpen)}
            aria-expanded={notesOpen}
            data-testid="schedule-camp-notes-toggle"
            className="flex min-h-12 min-w-0 cursor-pointer items-center gap-2 rounded-[28px] px-4 py-2.5 text-left transition-colors hover:bg-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary"
          >
            <StickyNote className="h-4 w-4 shrink-0 text-tonal-primary" aria-hidden="true" />
            <span className="shrink-0 text-sm font-semibold text-foreground">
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
          {!isLocked && (
            <button
              type="button"
              onClick={() => setSettingsOpen((open) => !open)}
              aria-expanded={settingsOpen}
              data-testid="schedule-day-settings-toggle"
              className="flex min-h-12 min-w-0 cursor-pointer items-center gap-2 rounded-[28px] px-4 py-2.5 text-left transition-colors hover:bg-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary"
            >
              <Settings2 className="h-4 w-4 shrink-0 text-tonal-primary" aria-hidden="true" />
              <span className="shrink-0 text-sm font-semibold text-foreground">
                {isEn ? "Day setup" : "當天設定"}
              </span>
              <span className="min-w-0 flex-1 truncate text-xs tabular-nums text-muted-foreground">
                {[formatDayDate(day.date, isEn), day.venue].filter(Boolean).join(" · ")}
              </span>
              {settingsOpen ? (
                <ChevronUp className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              )}
            </button>
          )}
        </div>

        {notesOpen && (
          <div className="px-4 pb-4 pt-1">
            {isLocked ? (
              <div className="whitespace-pre-wrap text-sm leading-relaxed text-fg-secondary">
                {campNotes.trim() || (isEn ? "No camp-wide notes yet." : "尚無營期共通備忘。")}
              </div>
            ) : (
              <textarea
                rows={3}
                data-testid="schedule-camp-notes-input"
                value={campNotes}
                onChange={(e) => onUpdateCampNotes(e.target.value)}
                placeholder={
                  isEn
                    ? "Enter reminders shared across all days..."
                    : "輸入各日共用的提醒事項（例如集合規則、雨備原則、哨音約定）…"
                }
                className="w-full rounded-2xl bg-surface-container px-3.5 py-2.5 text-base leading-relaxed text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-tonal-primary md:text-sm"
              />
            )}
          </div>
        )}

        {!isLocked && settingsOpen && (
          <div className="space-y-3 px-4 pb-4 pt-1">
            {/* 1. 日期：營隊有設定日期時以自動換行格線呈現，點一下就套用階段與對應天 */}
            <div className="space-y-2">
              {dayDateChoices.length > 0 ? (
                <>
                  <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-6 lg:grid-cols-7">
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
                            "flex min-h-11 cursor-pointer flex-col items-center justify-center rounded-xl px-1.5 py-1.5 text-center transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary",
                            selected
                              ? "bg-tonal-primary text-tonal-on-primary shadow-sm"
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
                                  ? "text-tonal-on-primary/80"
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
                        "flex min-h-11 cursor-pointer flex-col items-center justify-center rounded-xl px-1.5 py-1.5 text-center transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary",
                        isCustomDate
                          ? "bg-tonal-primary text-tonal-on-primary shadow-sm"
                          : "bg-surface-container-high text-fg-secondary hover:bg-surface-container-hover",
                      )}
                    >
                      <span className="whitespace-nowrap text-xs font-semibold leading-tight">
                        {isEn ? "Other date" : "其他日期"}
                      </span>
                      {isCustomDate && day.date && (
                        <span className="whitespace-nowrap text-xs leading-tight tabular-nums text-tonal-on-primary/80">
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
                    onChange={(e) =>
                      onUpdateDay(day.id, (cur) =>
                        applyDayDate(cur, e.target.value || undefined, camp),
                      )
                    }
                    className={
                      customDateOpen || isCustomDate
                        ? "h-11 w-full rounded-xl bg-surface-container px-3 text-base tabular-nums text-foreground focus:outline-none focus:ring-2 focus:ring-tonal-primary sm:max-w-[220px] md:h-10 md:text-sm"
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
                  className="h-11 w-full rounded-xl bg-surface-container px-3 text-base tabular-nums text-foreground focus:outline-none focus:ring-2 focus:ring-tonal-primary sm:max-w-[220px] md:h-10 md:text-sm"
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

            {/* 2. 原始標題與主場地 */}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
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
                placeholder={isEn ? "Day label" : "日期標題"}
                aria-label={isEn ? "Day label" : "日期標題"}
                className="h-11 w-full rounded-xl bg-surface-container px-3 text-base font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-tonal-primary md:h-10 md:text-sm"
              />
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
                placeholder={isEn ? "Venue" : "主場地"}
                aria-label={isEn ? "Venue" : "主場地"}
                className="h-11 w-full rounded-xl bg-surface-container px-3 text-base text-foreground focus:outline-none focus:ring-2 focus:ring-tonal-primary md:h-10 md:text-sm"
              />
            </div>

            {/* 3. 更多（階段、連結闖關表天數、刪除這一天） */}
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  data-testid="schedule-day-more"
                  aria-expanded={dayMoreOpen}
                  onClick={() => setDayMoreOpen((prev) => !prev)}
                  className={cn(
                    "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary md:min-h-9",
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
                <div className="grid grid-cols-1 gap-2 rounded-2xl bg-surface-container/60 p-3 sm:grid-cols-3">
                  <select
                    value={day.phase}
                    aria-label={isEn ? "Phase" : "階段"}
                    onChange={(e) =>
                      onUpdateDay(day.id, (cur) => ({
                        ...cur,
                        phase: e.target.value as SchedulePhase,
                      }))
                    }
                    className="h-11 rounded-xl bg-background/80 px-3 text-base text-foreground focus:outline-none focus:ring-2 focus:ring-tonal-primary md:h-10 md:text-sm dark:bg-surface-container"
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
                    className="h-11 rounded-xl bg-background/80 px-3 text-base tabular-nums text-foreground focus:outline-none focus:ring-2 focus:ring-tonal-primary md:h-10 md:text-sm dark:bg-surface-container"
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
                      onClick={() => setConfirmDeleteDay(true)}
                      aria-label={isEn ? "Delete day" : "刪除這一天"}
                      className="inline-flex h-11 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-rose-500/10 px-3 text-xs font-semibold text-rose-700 transition-colors hover:bg-rose-500/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary md:h-10 dark:text-rose-300"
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
      </TonalCard>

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

      {/* Desktop Inline Table Editor */}
      <TonalCard className="hidden overflow-hidden md:block">
        <div className="overflow-x-auto">
          <DragDropContext onDragEnd={handleDragEnd}>
            <table className="w-full table-fixed border-collapse text-left text-sm">
              <thead>
                <tr className="bg-surface-container-high text-xs font-semibold text-fg-secondary">
                  {!isLocked && <th className="w-9 py-2.5" aria-label={isEn ? "Order" : "排序"} />}
                  <th className={cn(COL.time, "px-3 py-2.5")}>{isEn ? "Time" : "時間"}</th>
                  <th className={cn(COL.duration, "px-2 py-2.5")}>{isEn ? "Min" : "分鐘"}</th>
                  <th className="px-3 py-2.5">{isEn ? "Item" : "項目"}</th>
                  <th className={cn(COL.person, "px-3 py-2.5")}>{isEn ? "Assignee" : "負責人"}</th>
                  <th className={cn(COL.person, "px-3 py-2.5")}>{isEn ? "Location" : "地點"}</th>
                  <th className={cn(COL.remarks, "px-3 py-2.5")}>{isEn ? "Remarks" : "備註"}</th>
                  {!isLocked && <th className={COL.actions} aria-label={isEn ? "Actions" : "操作"} />}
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
                      const isRotation = detectRotationSlot(slot);
                      const matchedTable = isRotation
                        ? matchRotationTable(slot, day, tables)
                        : null;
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
                                  "group",
                                  snapshot.isDragging && "table table-fixed bg-surface-container shadow-xl",
                                  isHighlighted
                                    ? "bg-tonal-primary-soft/65"
                                    : isActive
                                      ? "bg-tonal-primary-soft/55"
                                      : slotConflicts.some((c) => c.kind === "pinned_collision")
                                        ? "bg-tonal-alert-soft/45"
                                        : "hover:bg-surface-container/45",
                                  slot.color !== "none" && colorMeta.rowAccentClass,
                                )}
                              >
                                {!isLocked && (
                                  <td className="w-9 py-1.5 pl-1.5 align-middle">
                                    <button
                                      type="button"
                                      {...dragProvided.dragHandleProps}
                                      aria-label={isEn ? "Drag to reorder" : "拖曳調整順序"}
                                      className="flex h-11 w-7 cursor-grab items-center justify-center rounded-lg text-muted-foreground hover:bg-surface-container-high hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary active:cursor-grabbing lg:h-8"
                                    >
                                      <GripVertical className="h-4 w-4" aria-hidden="true" />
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
                                          "ml-0.5 flex h-11 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary lg:h-9",
                                          slot.isPinned
                                            ? "bg-amber-500/20 text-amber-800 dark:text-amber-200"
                                            : "text-muted-foreground hover:bg-surface-container-high hover:text-foreground",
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
                                            className="flex h-9 w-6 cursor-pointer items-center justify-center rounded-lg text-muted-foreground hover:bg-surface-container-high hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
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
                                          "flex h-9 w-7 cursor-pointer items-center justify-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary",
                                          slot.isFlexible
                                            ? "bg-sky-500/20 text-sky-700 dark:text-sky-300"
                                            : "text-muted-foreground hover:bg-surface-container-high hover:text-foreground",
                                        )}
                                      >
                                        <Waves className="h-3.5 w-3.5" aria-hidden="true" />
                                      </button>
                                    </div>
                                  )}
                                </td>

                                {/* 項目、闖關連結與時間提示 */}
                                <td className="px-1 py-1.5 align-middle">
                                  <div className="flex items-center gap-1">
                                    {!isLocked ? (
                                      <ColorPicker
                                        color={slot.color}
                                        isEn={isEn}
                                        onChange={(color) =>
                                          commitSlotUpdate(slot.id, (cur) => ({ ...cur, color }))
                                        }
                                      />
                                    ) : slot.color !== "none" ? (
                                      <span
                                        className={cn(
                                          "ml-2 inline-flex shrink-0 rounded-full px-2 py-0.5 text-xs font-medium",
                                          colorMeta.pillClass,
                                        )}
                                      >
                                        {isEn ? colorMeta.labelEn : colorMeta.labelZh}
                                      </span>
                                    ) : null}

                                    {isLocked ? (
                                      <span className="min-w-0 break-words px-2 font-medium text-foreground">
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

                                    {hasSubs && (
                                      <button
                                        type="button"
                                        onClick={() => toggleSubExpand(slot.id)}
                                        aria-expanded={isExpanded}
                                        aria-label={isEn ? "Sub-items" : "細項"}
                                        className="inline-flex h-11 shrink-0 cursor-pointer items-center gap-0.5 rounded-full bg-surface-container-high px-2 text-xs tabular-nums text-fg-secondary hover:bg-surface-container-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary lg:h-7"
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
                                    <div className="flex flex-col items-start gap-0.5 px-2">
                                      {!isLocked && isActive && slot.durationMinutes !== null && (
                                        <button
                                          type="button"
                                          data-testid="schedule-extend-live"
                                          onClick={() => handleExtendLiveSlot(slot)}
                                          className="mt-1 inline-flex min-h-8 cursor-pointer items-center rounded-full bg-tonal-primary-soft px-2.5 text-xs font-semibold text-tonal-on-primary-soft hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
                                        >
                                          {isEn ? "+5 min" : "延長 5 分"}
                                        </button>
                                      )}
                                      {matchedTable ? (
                                        <Link
                                          href="/admin?tab=tables"
                                          data-testid={`schedule-linked-badge-${slot.id}`}
                                          className="inline-flex min-h-7 max-w-full items-center gap-1 rounded-full bg-tonal-ok-soft px-2.5 text-xs font-semibold text-tonal-on-ok-soft hover:opacity-90"
                                          title={`已連結：${matchedTable.title}`}
                                        >
                                          <Flag className="h-3 w-3 shrink-0" aria-hidden="true" />
                                          <span className="truncate">{matchedTable.title}</span>
                                        </Link>
                                      ) : isRotation ? (
                                        <Link
                                          href={`/admin?tab=tables&openWizard=1&slotId=${encodeURIComponent(slot.id)}&dayId=${encodeURIComponent(day.id)}`}
                                          data-testid={`schedule-wizard-link-${slot.id}`}
                                          className="inline-flex min-h-7 items-center gap-1 whitespace-nowrap rounded-full bg-tonal-primary-soft px-2.5 text-xs font-semibold text-tonal-on-primary-soft hover:opacity-90"
                                        >
                                          <span>{isEn ? "Schedule" : "一鍵排關"}</span>
                                          <ArrowRight className="h-3 w-3 shrink-0" aria-hidden="true" />
                                        </Link>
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

                                <td className={cn(COL.person, "px-1 py-1.5 align-middle")}>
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
                                  <td className={cn(COL.actions, "py-1.5 pr-1 text-right align-middle")}>
                                    <div className="inline-flex items-center">
                                      <button
                                        type="button"
                                        onClick={() => handleInsertSlot(index + 1)}
                                        data-testid={`schedule-insert-below-${slot.id}`}
                                        aria-label={isEn ? "Insert below" : "在下方插入"}
                                        title={isEn ? "Insert below" : "在下方插入"}
                                        className={ACTION_CLASS}
                                      >
                                        <Plus className="h-4 w-4" aria-hidden="true" />
                                      </button>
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
      </TonalCard>

      {/* 手機：點卡片編輯，按住右側把手拖曳換順序 */}
      <div className="md:hidden" data-testid="schedule-mobile-admin-list">
        <DragDropContext onDragEnd={handleDragEnd}>
          <Droppable droppableId={`schedule-mobile-${day.id}`} isDropDisabled={isLocked}>
            {(provided) => (
              <div ref={provided.innerRef} {...provided.droppableProps}>
                {day.slots.map((slot, index) => {
                  const isActive = isToday && live?.activeSlot?.id === slot.id;
                  const isRotation = detectRotationSlot(slot);
                  const matchedTable = isRotation ? matchRotationTable(slot, day, tables) : null;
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
                                    <Link
                                      href={`/admin?tab=tables&openWizard=1&slotId=${encodeURIComponent(slot.id)}&dayId=${encodeURIComponent(day.id)}`}
                                      className="inline-flex min-h-11 items-center gap-1 rounded-full bg-tonal-primary-soft px-3 text-xs font-semibold text-tonal-on-primary-soft transition-opacity duration-150 hover:opacity-90 active:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary motion-reduce:transition-none"
                                    >
                                      <span>{isEn ? "Create Rotation Table" : "尚未排關 → 一鍵排關"}</span>
                                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                                    </Link>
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
        linkedTable={
          editingSlot && detectRotationSlot(editingSlot)
            ? matchRotationTable(editingSlot, day, tables)
            : null
        }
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
