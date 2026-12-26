"use client";

import { Fragment, useEffect, useMemo, useState, type KeyboardEvent } from "react";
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
  StickyNote,
  Trash2,
  Waves,
} from "lucide-react";
import type { RotationTableData } from "@/types/plan";
import type {
  ScheduleDay,
  ScheduleHighlightColor,
  SchedulePhase,
  ScheduleSlot,
  ScheduleSubItem,
} from "@/types/schedule";
import {
  formatMinutes,
  formatSlotTimeRange,
  getLiveSlotStatus,
  parseTimeRange,
  recalculateDayTimes,
} from "@/lib/schedule-time";
import {
  detectRotationSlot,
  matchRotationTable,
} from "@/lib/schedule-rotation-bridge";
import { CAMP_DAYS } from "@/lib/camp-day";
import {
  createBlankSlot,
  createScheduleId,
  describeConflict,
  SCHEDULE_COLOR_MAP,
  SCHEDULE_COLOR_OPTIONS,
  SCHEDULE_PHASE_OPTIONS,
} from "./schedule-ui-helpers";
import { ScheduleSlotSheet } from "./ScheduleSlotSheet";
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
import { cn } from "@/lib/utils";

interface ScheduleAdminEditorProps {
  day: ScheduleDay;
  allDays: ScheduleDay[];
  campNotes: string;
  tables: RotationTableData[];
  isToday: boolean;
  nowMinutes: number;
  isLocked: boolean;
  isEn: boolean;
  onUpdateDay: (dayId: string, updater: (day: ScheduleDay) => ScheduleDay) => void;
  onDeleteDay: (dayId: string) => void;
  onUpdateCampNotes: (notes: string) => void;
  onMoveSlotToDay: (
    slot: ScheduleSlot,
    fromDayId: string,
    toDayId: string,
    linkedTableToSync: RotationTableData | null,
  ) => void;
  onUnlinkTable: (tableId: string) => void;
}

function InlineTimeInput({
  valueMinutes,
  onCommit,
  ariaLabel,
}: {
  valueMinutes: number;
  onCommit: (parsed: { startMinutes: number; durationMinutes: number | null }) => void;
  ariaLabel: string;
}) {
  const [text, setText] = useState(() => formatMinutes(valueMinutes));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) setText(formatMinutes(valueMinutes));
  }, [valueMinutes, focused]);

  return (
    <input
      type="text"
      aria-label={ariaLabel}
      value={text}
      onFocus={() => setFocused(true)}
      onChange={(e) => {
        const next = e.target.value;
        setText(next);
        const parsed = parseTimeRange(next);
        if (parsed && /^\d{1,2}\s*[:：]\s*\d{2}/.test(next.trim())) {
          onCommit({
            startMinutes: parsed.startMinutes,
            durationMinutes: parsed.durationMinutes,
          });
        }
      }}
      onBlur={() => {
        setFocused(false);
        const parsed = parseTimeRange(text);
        if (parsed) {
          onCommit({
            startMinutes: parsed.startMinutes,
            durationMinutes: parsed.durationMinutes,
          });
          setText(formatMinutes(parsed.startMinutes));
        } else {
          setText(formatMinutes(valueMinutes));
        }
      }}
      className="h-8 w-[64px] rounded-lg bg-surface-container/75 px-1.5 text-center text-sm font-semibold tabular-nums text-foreground focus:bg-background focus:outline-none focus:ring-2 focus:ring-tonal-primary"
    />
  );
}

export function ScheduleAdminEditor({
  day,
  allDays,
  campNotes,
  tables,
  isToday,
  nowMinutes,
  isLocked,
  isEn,
  onUpdateDay,
  onDeleteDay,
  onUpdateCampNotes,
  onMoveSlotToDay,
  onUnlinkTable,
}: ScheduleAdminEditorProps) {
  const [notesOpen, setNotesOpen] = useState(Boolean(campNotes.trim()));
  const [notesToggledByUser, setNotesToggledByUser] = useState(false);

  useEffect(() => {
    if (!notesToggledByUser && campNotes.trim()) {
      setNotesOpen(true);
    }
  }, [campNotes, notesToggledByUser]);
  const [expandedSlotIds, setExpandedSlotIds] = useState<Set<string>>(() => new Set());
  const [editingSlot, setEditingSlot] = useState<ScheduleSlot | null>(null);
  const [deleteSlotTarget, setDeleteSlotTarget] = useState<ScheduleSlot | null>(null);
  const [moveRequest, setMoveRequest] = useState<{
    slot: ScheduleSlot;
    targetDayId: string;
    linkedTable: RotationTableData;
  } | null>(null);
  const [confirmDeleteDay, setConfirmDeleteDay] = useState(false);

  const { conflicts } = useMemo(() => recalculateDayTimes(day.slots, 0), [day.slots]);
  const conflictsBySlot = useMemo(() => {
    const map = new Map<string, typeof conflicts>();
    for (const conflict of conflicts) {
      const list = map.get(conflict.slotId) ?? [];
      list.push(conflict);
      map.set(conflict.slotId, list);
    }
    return map;
  }, [conflicts]);

  const live = isToday ? getLiveSlotStatus(day, nowMinutes) : null;

  const toggleSubExpand = (slotId: string) => {
    setExpandedSlotIds((prev) => {
      const next = new Set(prev);
      if (next.has(slotId)) next.delete(slotId);
      else next.add(slotId);
      return next;
    });
  };

  const commitSlotUpdate = (
    slotId: string,
    updater: (slot: ScheduleSlot) => ScheduleSlot,
    recalcFromIndex?: number,
  ) => {
    onUpdateDay(day.id, (current) => {
      const nextSlots = current.slots.map((slot) =>
        slot.id === slotId ? updater(slot) : slot,
      );
      if (typeof recalcFromIndex === "number") {
        return { ...current, slots: recalculateDayTimes(nextSlots, recalcFromIndex).slots };
      }
      return { ...current, slots: nextSlots };
    });
  };

  const handleAddSlot = () => {
    onUpdateDay(day.id, (current) => {
      const last = current.slots[current.slots.length - 1];
      const nextStart = last
        ? last.startMinutes + (last.durationMinutes ?? 30)
        : 9 * 60;
      return {
        ...current,
        slots: [...current.slots, createBlankSlot(nextStart)],
      };
    });
  };

  const handleDuplicateSlot = (target: ScheduleSlot) => {
    onUpdateDay(day.id, (current) => {
      const idx = current.slots.findIndex((s) => s.id === target.id);
      const copy: ScheduleSlot = {
        ...target,
        id: createScheduleId("slot"),
        startMinutes: target.startMinutes + (target.durationMinutes ?? 30),
        subItems: target.subItems?.map((sub) => ({ ...sub, id: createScheduleId("sub") })),
        rotation: target.rotation ? { ...target.rotation, linkedTableId: null } : undefined,
      };
      const nextSlots = [...current.slots];
      nextSlots.splice(idx >= 0 ? idx + 1 : nextSlots.length, 0, copy);
      return {
        ...current,
        slots: recalculateDayTimes(nextSlots, Math.max(0, idx)).slots,
      };
    });
  };

  const handleDeleteSlotConfirmed = (slot: ScheduleSlot) => {
    const matched = detectRotationSlot(slot) ? matchRotationTable(slot, day, tables) : null;
    if (matched) {
      onUnlinkTable(matched.id);
    }
    onUpdateDay(day.id, (current) => {
      const idx = current.slots.findIndex((s) => s.id === slot.id);
      const nextSlots = current.slots.filter((s) => s.id !== slot.id);
      return {
        ...current,
        slots: recalculateDayTimes(nextSlots, Math.max(0, idx - 1)).slots,
      };
    });
    setDeleteSlotTarget(null);
  };

  const handleRequestMoveDay = (slot: ScheduleSlot, targetDayId: string) => {
    const matched = detectRotationSlot(slot) ? matchRotationTable(slot, day, tables) : null;
    if (matched) {
      setMoveRequest({ slot, targetDayId, linkedTable: matched });
      return;
    }
    onMoveSlotToDay(slot, day.id, targetDayId, null);
  };

  const handleDragEnd = (result: DropResult) => {
    if (isLocked || !result.destination) return;
    const { source, destination } = result;
    if (source.index === destination.index) return;

    onUpdateDay(day.id, (current) => {
      const nextSlots = Array.from(current.slots);
      const [moved] = nextSlots.splice(source.index, 1);
      nextSlots.splice(destination.index, 0, moved);
      return {
        ...current,
        slots: recalculateDayTimes(nextSlots, 0).slots,
      };
    });
  };

  const handleCellEnter = (
    e: KeyboardEvent<HTMLInputElement>,
    rowIndex: number,
  ) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    if (rowIndex >= day.slots.length - 1) {
      handleAddSlot();
    } else {
      const nextInput = document.querySelector<HTMLInputElement>(
        `[data-schedule-title-row="${rowIndex + 1}"]`,
      );
      nextInput?.focus();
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
    commitSlotUpdate(slotId, (slot) => ({
      ...slot,
      subItems: (slot.subItems ?? []).map((sub) =>
        sub.id === subId ? { ...sub, ...partial } : sub,
      ),
    }));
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
    <div className="space-y-4" data-testid="schedule-admin-editor">
      {/* Collapsible Camp Notes */}
      <TonalCard className="overflow-hidden">
        <button
          type="button"
          onClick={() => {
            setNotesToggledByUser(true);
            setNotesOpen((prev) => !prev);
          }}
          aria-expanded={notesOpen}
          data-testid="schedule-camp-notes-toggle"
          className="flex min-h-12 w-full cursor-pointer items-center justify-between gap-2 px-5 py-3 text-left transition-colors hover:bg-surface-container/60"
        >
          <span className="inline-flex items-center gap-2 text-sm font-semibold text-foreground">
            <StickyNote className="h-4 w-4 text-tonal-primary" aria-hidden="true" />
            <span>{isEn ? "Camp-wide Notes" : "營期共通備忘"}</span>
            {!notesOpen && campNotes.trim() && (
              <span className="max-w-[200px] truncate text-xs font-normal text-muted-foreground sm:max-w-[360px]">
                {campNotes.trim()}
              </span>
            )}
          </span>
          {notesOpen ? (
            <ChevronUp className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          ) : (
            <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          )}
        </button>

        {notesOpen && (
          <div className="border-t border-foreground/[0.06] px-5 pb-4 pt-3">
            {isLocked ? (
              <p className="whitespace-pre-wrap text-sm leading-relaxed text-fg-secondary">
                {campNotes.trim() || (isEn ? "No camp-wide notes yet." : "尚無營期共通備忘。")}
              </p>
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
      </TonalCard>

      {/* Day Metadata Bar (unlocked admin only) */}
      {!isLocked && (
        <TonalCard className="p-4">
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-6">
            <input
              type="text"
              data-testid="schedule-day-label-input"
              value={day.label}
              onChange={(e) =>
                onUpdateDay(day.id, (cur) => ({ ...cur, label: e.target.value }))
              }
              placeholder={isEn ? "Day label" : "日期標題"}
              aria-label={isEn ? "Day label" : "日期標題"}
              className="h-10 rounded-xl bg-surface-container px-3 text-base font-medium text-foreground focus:outline-none focus:ring-2 focus:ring-tonal-primary md:text-sm lg:col-span-2"
            />
            <select
              value={day.phase}
              aria-label={isEn ? "Phase" : "階段"}
              onChange={(e) =>
                onUpdateDay(day.id, (cur) => ({
                  ...cur,
                  phase: e.target.value as SchedulePhase,
                }))
              }
              className="h-10 rounded-xl bg-surface-container px-3 text-base text-foreground focus:outline-none focus:ring-2 focus:ring-tonal-primary md:text-sm"
            >
              {SCHEDULE_PHASE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {isEn ? opt.labelEn : opt.labelZh}
                </option>
              ))}
            </select>
            <input
              type="date"
              value={day.date ?? ""}
              aria-label={isEn ? "Date" : "日期"}
              onChange={(e) =>
                onUpdateDay(day.id, (cur) => ({
                  ...cur,
                  date: e.target.value || undefined,
                }))
              }
              className="h-10 rounded-xl bg-surface-container px-3 text-base tabular-nums text-foreground focus:outline-none focus:ring-2 focus:ring-tonal-primary md:text-sm"
            />
            <select
              value={day.campDayKey ?? ""}
              aria-label={isEn ? "Camp day key" : "對應營期天"}
              onChange={(e) =>
                onUpdateDay(day.id, (cur) => ({
                  ...cur,
                  campDayKey: e.target.value || undefined,
                }))
              }
              className="h-10 rounded-xl bg-surface-container px-3 text-base tabular-nums text-foreground focus:outline-none focus:ring-2 focus:ring-tonal-primary md:text-sm"
            >
              <option value="">{isEn ? "No Day key" : "不對應 Day"}</option>
              {CAMP_DAYS.map((key) => (
                <option key={key} value={key}>
                  {key}
                </option>
              ))}
            </select>
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                value={day.venue ?? ""}
                onChange={(e) =>
                  onUpdateDay(day.id, (cur) => ({
                    ...cur,
                    venue: e.target.value || undefined,
                  }))
                }
                placeholder={isEn ? "Venue" : "主場地"}
                aria-label={isEn ? "Venue" : "主場地"}
                className="h-10 min-w-0 flex-1 rounded-xl bg-surface-container px-3 text-base text-foreground focus:outline-none focus:ring-2 focus:ring-tonal-primary md:text-sm"
              />
              {allDays.length > 1 && (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteDay(true)}
                  aria-label={isEn ? "Delete day" : "刪除這一天"}
                  title={isEn ? "Delete day" : "刪除這一天"}
                  className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-xl text-rose-600 transition-colors hover:bg-rose-500/10 dark:text-rose-400"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        </TonalCard>
      )}

      {/* Conflict Summary Banner */}
      {conflicts.length > 0 && (
        <div
          data-testid="schedule-conflict-summary"
          className="flex flex-wrap items-center gap-2 rounded-2xl bg-tonal-alert-soft px-4 py-2.5 text-xs font-medium text-tonal-on-alert-soft"
        >
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>
            {isEn
              ? `${conflicts.length} time warning(s) detected in this day.`
              : `這一天有 ${conflicts.length} 筆時間衝突／空檔提醒。`}
          </span>
        </div>
      )}

      {/* Desktop Inline Table Editor */}
      <TonalCard className="hidden overflow-hidden md:block">
        <div className="overflow-x-auto">
          <DragDropContext onDragEnd={handleDragEnd}>
            <table className="w-full min-w-[920px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-foreground/[0.08] bg-surface-container-high/65 text-xs font-semibold text-fg-secondary">
                  {!isLocked && <th className="w-9 px-2 py-3" aria-label="排序" />}
                  <th className="w-[152px] px-3 py-3">{isEn ? "Time" : "時間"}</th>
                  <th className="w-[116px] px-2 py-3">{isEn ? "Dur." : "時長"}</th>
                  <th className="min-w-[200px] px-3 py-3">{isEn ? "Item" : "項目"}</th>
                  <th className="w-[128px] px-2 py-3">{isEn ? "Location" : "地點"}</th>
                  <th className="w-[116px] px-2 py-3">{isEn ? "Assignee" : "負責人"}</th>
                  <th className="min-w-[140px] px-2 py-3">{isEn ? "Remarks" : "備註"}</th>
                  <th className="w-[136px] px-2 py-3">{isEn ? "Stations" : "闖關連結"}</th>
                  {!isLocked && <th className="w-[84px] px-2 py-3 text-right">{isEn ? "Act." : "操作"}</th>}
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
                      const slotConflicts = conflictsBySlot.get(slot.id) ?? [];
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
                                  "group transition-colors duration-150",
                                  snapshot.isDragging && "bg-surface-container shadow-xl",
                                  isActive
                                    ? "bg-tonal-primary-soft/55"
                                    : slotConflicts.some((c) => c.kind === "pinned_collision")
                                      ? "bg-tonal-alert-soft/45"
                                      : "hover:bg-surface-container/45",
                                  slot.color !== "none" && colorMeta.rowAccentClass,
                                )}
                              >
                                {!isLocked && (
                                  <td className="px-2 py-2 align-middle">
                                    <button
                                      type="button"
                                      {...dragProvided.dragHandleProps}
                                      aria-label={isEn ? "Drag to reorder" : "拖曳調整順序"}
                                      className="flex h-8 w-7 cursor-grab items-center justify-center rounded-lg text-muted-foreground hover:bg-surface-container-high hover:text-foreground active:cursor-grabbing"
                                    >
                                      <GripVertical className="h-4 w-4" aria-hidden="true" />
                                    </button>
                                  </td>
                                )}

                                {/* Time */}
                                <td className="px-3 py-2 align-middle">
                                  {isLocked ? (
                                    <div className="space-y-0.5">
                                      <span className="block font-semibold tabular-nums text-foreground">
                                        {formatSlotTimeRange(slot)}
                                      </span>
                                      {isActive && (
                                        <span className="inline-flex rounded-full bg-tonal-primary px-2 py-0.5 text-xs font-semibold text-tonal-on-primary">
                                          {isEn ? "Now" : "進行中"}
                                        </span>
                                      )}
                                    </div>
                                  ) : (
                                    <div className="flex items-center gap-1">
                                      <InlineTimeInput
                                        valueMinutes={slot.startMinutes}
                                        ariaLabel={isEn ? "Start time" : "開始時間"}
                                        onCommit={(parsed) => {
                                          commitSlotUpdate(
                                            slot.id,
                                            (cur) => ({
                                              ...cur,
                                              startMinutes: parsed.startMinutes,
                                              ...(parsed.durationMinutes !== null
                                                ? { durationMinutes: parsed.durationMinutes }
                                                : {}),
                                            }),
                                            index,
                                          );
                                        }}
                                      />
                                      <span className="text-xs tabular-nums text-muted-foreground">
                                        {slot.durationMinutes !== null
                                          ? `–${formatMinutes(slot.startMinutes + slot.durationMinutes)}`
                                          : "–"}
                                      </span>
                                      <button
                                        type="button"
                                        aria-pressed={Boolean(slot.isPinned)}
                                        aria-label={isEn ? "Pin anchor" : "固定錨點"}
                                        title={isEn ? "Pin anchor" : "固定時間錨點"}
                                        onClick={() =>
                                          commitSlotUpdate(slot.id, (cur) => ({
                                            ...cur,
                                            isPinned: !cur.isPinned,
                                          }))
                                        }
                                        className={cn(
                                          "flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-lg transition-colors",
                                          slot.isPinned
                                            ? "bg-amber-500/20 text-amber-800 dark:text-amber-200"
                                            : "text-muted-foreground/60 hover:bg-surface-container-high hover:text-foreground",
                                        )}
                                      >
                                        <Anchor className="h-3.5 w-3.5" aria-hidden="true" />
                                      </button>
                                    </div>
                                  )}
                                </td>

                                {/* Duration */}
                                <td className="px-2 py-2 align-middle">
                                  {isLocked ? (
                                    <div className="flex items-center gap-1 tabular-nums text-xs text-fg-secondary">
                                      <span>
                                        {slot.durationMinutes !== null
                                          ? `${slot.durationMinutes} 分`
                                          : "不限"}
                                      </span>
                                      {slot.isFlexible && (
                                        <Waves
                                          className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400"
                                          aria-label="彈性"
                                        />
                                      )}
                                    </div>
                                  ) : (
                                    <div className="flex items-center gap-0.5">
                                      <button
                                        type="button"
                                        aria-label={isEn ? "Minus 5 min" : "減 5 分"}
                                        onClick={() =>
                                          commitSlotUpdate(
                                            slot.id,
                                            (cur) => ({
                                              ...cur,
                                              durationMinutes: Math.max(
                                                5,
                                                (cur.durationMinutes ?? 10) - 5,
                                              ),
                                            }),
                                            index,
                                          )
                                        }
                                        className="flex h-7 w-6 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-surface-container-high hover:text-foreground"
                                      >
                                        <Minus className="h-3 w-3" aria-hidden="true" />
                                      </button>
                                      <span className="min-w-[32px] text-center text-xs font-medium tabular-nums text-foreground">
                                        {slot.durationMinutes !== null
                                          ? `${slot.durationMinutes}′`
                                          : "∞"}
                                      </span>
                                      <button
                                        type="button"
                                        aria-label={isEn ? "Plus 5 min" : "加 5 分"}
                                        onClick={() =>
                                          commitSlotUpdate(
                                            slot.id,
                                            (cur) => ({
                                              ...cur,
                                              durationMinutes: (cur.durationMinutes ?? 10) + 5,
                                            }),
                                            index,
                                          )
                                        }
                                        className="flex h-7 w-6 cursor-pointer items-center justify-center rounded-md text-muted-foreground hover:bg-surface-container-high hover:text-foreground"
                                      >
                                        <Plus className="h-3 w-3" aria-hidden="true" />
                                      </button>
                                      <button
                                        type="button"
                                        aria-pressed={Boolean(slot.isFlexible)}
                                        aria-label={isEn ? "Flexible" : "彈性緩衝"}
                                        title={isEn ? "Flexible buffer" : "彈性緩衝時段"}
                                        onClick={() =>
                                          commitSlotUpdate(slot.id, (cur) => ({
                                            ...cur,
                                            isFlexible: !cur.isFlexible,
                                          }))
                                        }
                                        className={cn(
                                          "flex h-7 w-6 cursor-pointer items-center justify-center rounded-md transition-colors",
                                          slot.isFlexible
                                            ? "bg-sky-500/20 text-sky-700 dark:text-sky-300"
                                            : "text-muted-foreground/50 hover:bg-surface-container-high hover:text-foreground",
                                        )}
                                      >
                                        <Waves className="h-3 w-3" aria-hidden="true" />
                                      </button>
                                    </div>
                                  )}
                                </td>

                                {/* Title + Color + Conflict */}
                                <td className="px-3 py-2 align-middle">
                                  <div className="space-y-1">
                                    <div className="flex items-center gap-1.5">
                                      {!isLocked ? (
                                        <select
                                          aria-label={isEn ? "Color tag" : "分類色標"}
                                          value={slot.color}
                                          onChange={(e) =>
                                            commitSlotUpdate(slot.id, (cur) => ({
                                              ...cur,
                                              color: e.target.value as ScheduleHighlightColor,
                                            }))
                                          }
                                          className="h-7 rounded-lg bg-transparent px-1 text-xs text-muted-foreground hover:bg-surface-container-high focus:outline-none focus:ring-2 focus:ring-tonal-primary"
                                        >
                                          {SCHEDULE_COLOR_OPTIONS.map((opt) => (
                                            <option key={opt.value} value={opt.value}>
                                              {isEn ? opt.labelEn : opt.labelZh}
                                            </option>
                                          ))}
                                        </select>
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

                                      {isLocked ? (
                                        <span className="font-medium text-foreground">
                                          {slot.title || (isEn ? "Untitled" : "未命名時段")}
                                        </span>
                                      ) : (
                                        <input
                                          type="text"
                                          data-schedule-title-row={index}
                                          value={slot.title}
                                          onChange={(e) =>
                                            commitSlotUpdate(slot.id, (cur) => ({
                                              ...cur,
                                              title: e.target.value,
                                            }))
                                          }
                                          onKeyDown={(e) => handleCellEnter(e, index)}
                                          placeholder={isEn ? "Title..." : "輸入項目名稱…"}
                                          className="h-8 min-w-0 flex-1 rounded-lg bg-transparent px-2 text-sm font-medium text-foreground placeholder:text-muted-foreground/60 hover:bg-surface-container/70 focus:bg-background focus:outline-none focus:ring-2 focus:ring-tonal-primary"
                                        />
                                      )}

                                      {hasSubs && (
                                        <button
                                          type="button"
                                          onClick={() => toggleSubExpand(slot.id)}
                                          className="inline-flex h-6 shrink-0 cursor-pointer items-center gap-0.5 rounded-full bg-surface-container-high px-2 text-xs tabular-nums text-fg-secondary hover:bg-surface-container-hover"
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

                                    {slotConflicts.map((conflict, cIdx) => (
                                      <p
                                        key={`${conflict.slotId}-${cIdx}`}
                                        className="flex items-center gap-1 text-xs text-tonal-on-alert-soft dark:text-rose-300"
                                      >
                                        <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />
                                        <span>{describeConflict(conflict, isEn)}</span>
                                      </p>
                                    ))}
                                  </div>
                                </td>

                                {/* Location */}
                                <td className="px-2 py-2 align-middle">
                                  {isLocked ? (
                                    <span className="text-xs text-fg-secondary">{slot.location}</span>
                                  ) : (
                                    <input
                                      type="text"
                                      value={slot.location}
                                      onChange={(e) =>
                                        commitSlotUpdate(slot.id, (cur) => ({
                                          ...cur,
                                          location: e.target.value,
                                        }))
                                      }
                                      placeholder="—"
                                      className="h-8 w-full rounded-lg bg-transparent px-2 text-xs text-foreground placeholder:text-muted-foreground/40 hover:bg-surface-container/70 focus:bg-background focus:outline-none focus:ring-2 focus:ring-tonal-primary"
                                    />
                                  )}
                                </td>

                                {/* Assignee */}
                                <td className="px-2 py-2 align-middle">
                                  {isLocked ? (
                                    <span className="text-xs text-fg-secondary">{slot.assignee}</span>
                                  ) : (
                                    <input
                                      type="text"
                                      value={slot.assignee}
                                      onChange={(e) =>
                                        commitSlotUpdate(slot.id, (cur) => ({
                                          ...cur,
                                          assignee: e.target.value,
                                        }))
                                      }
                                      placeholder="—"
                                      className="h-8 w-full rounded-lg bg-transparent px-2 text-xs text-foreground placeholder:text-muted-foreground/40 hover:bg-surface-container/70 focus:bg-background focus:outline-none focus:ring-2 focus:ring-tonal-primary"
                                    />
                                  )}
                                </td>

                                {/* Remarks */}
                                <td className="px-2 py-2 align-middle">
                                  {isLocked ? (
                                    <span className="line-clamp-2 text-xs text-fg-secondary">
                                      {slot.remarks}
                                    </span>
                                  ) : (
                                    <input
                                      type="text"
                                      value={slot.remarks}
                                      onChange={(e) =>
                                        commitSlotUpdate(slot.id, (cur) => ({
                                          ...cur,
                                          remarks: e.target.value,
                                        }))
                                      }
                                      placeholder="—"
                                      className="h-8 w-full rounded-lg bg-transparent px-2 text-xs text-foreground placeholder:text-muted-foreground/40 hover:bg-surface-container/70 focus:bg-background focus:outline-none focus:ring-2 focus:ring-tonal-primary"
                                    />
                                  )}
                                </td>

                                {/* Rotation link */}
                                <td className="px-2 py-2 align-middle">
                                  {matchedTable ? (
                                    <Link
                                      href="/admin?tab=tables"
                                      data-testid={`schedule-linked-badge-${slot.id}`}
                                      className="inline-flex max-w-[132px] items-center gap-1 rounded-full bg-tonal-ok-soft px-2.5 py-1 text-xs font-semibold text-tonal-on-ok-soft hover:opacity-90"
                                      title={`已連結：${matchedTable.title}`}
                                    >
                                      <Flag className="h-3 w-3 shrink-0" aria-hidden="true" />
                                      <span className="truncate">{matchedTable.title}</span>
                                    </Link>
                                  ) : isRotation ? (
                                    <Link
                                      href={`/admin?tab=tables&openWizard=1&slotId=${encodeURIComponent(slot.id)}&dayId=${encodeURIComponent(day.id)}`}
                                      data-testid={`schedule-wizard-link-${slot.id}`}
                                      className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-tonal-primary-soft px-2.5 py-1 text-xs font-semibold text-tonal-on-primary-soft hover:opacity-90"
                                    >
                                      <span>{isEn ? "Schedule" : "一鍵排關"}</span>
                                      <ArrowRight className="h-3 w-3 shrink-0" aria-hidden="true" />
                                    </Link>
                                  ) : null}
                                </td>

                                {/* Actions */}
                                {!isLocked && (
                                  <td className="px-2 py-2 text-right align-middle">
                                    <div className="inline-flex items-center gap-0.5">
                                      <button
                                        type="button"
                                        onClick={() => setEditingSlot(slot)}
                                        aria-label={isEn ? "Edit details" : "詳細編輯"}
                                        title={isEn ? "Edit details" : "詳細編輯"}
                                        className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-muted-foreground hover:bg-surface-container-high hover:text-foreground"
                                      >
                                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setDeleteSlotTarget(slot)}
                                        aria-label={isEn ? "Delete slot" : "刪除時段"}
                                        title={isEn ? "Delete slot" : "刪除時段"}
                                        className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-muted-foreground hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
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
                              <td colSpan={isLocked ? 7 : 9} className="px-6 py-3">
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
                                            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-rose-600 hover:bg-rose-500/10 dark:text-rose-400"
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
                                      className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-full bg-surface-container-high px-3 text-xs font-semibold text-foreground hover:bg-surface-container-hover"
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
            <TonalPillButton
              variant="tonal"
              size="sm"
              data-testid="schedule-add-slot-btn"
              onClick={handleAddSlot}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>{isEn ? "Add Slot" : "新增時段"}</span>
            </TonalPillButton>
          </div>
        )}
      </TonalCard>

      {/* Mobile Card Timeline */}
      <div className="space-y-2.5 md:hidden" data-testid="schedule-mobile-admin-list">
        {day.slots.map((slot) => {
          const isActive = isToday && live?.activeSlot?.id === slot.id;
          const isRotation = detectRotationSlot(slot);
          const matchedTable = isRotation ? matchRotationTable(slot, day, tables) : null;
          const slotConflicts = conflictsBySlot.get(slot.id) ?? [];
          const colorMeta =
            SCHEDULE_COLOR_MAP.get(slot.color) ?? SCHEDULE_COLOR_MAP.get("none")!;

          return (
            <div
              key={slot.id}
              role={isLocked ? undefined : "button"}
              tabIndex={isLocked ? undefined : 0}
              onClick={() => {
                if (!isLocked) setEditingSlot(slot);
              }}
              onKeyDown={(e) => {
                if (!isLocked && (e.key === "Enter" || e.key === " ")) {
                  e.preventDefault();
                  setEditingSlot(slot);
                }
              }}
              className={cn(
                "rounded-2xl bg-white p-4 ring-1 ring-foreground/[0.05] dark:bg-surface-container dark:ring-white/[0.06]",
                !isLocked && "cursor-pointer active:scale-[0.99] transition-transform",
                isActive && "bg-tonal-primary-soft/65 ring-tonal-primary/30",
                slot.color !== "none" && !isActive && colorMeta.rowAccentClass,
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold tabular-nums text-foreground">
                      {formatSlotTimeRange(slot)}
                    </span>
                    {slot.isPinned && (
                      <Anchor className="h-3.5 w-3.5 text-amber-700 dark:text-amber-300" aria-label="固定" />
                    )}
                    {slot.isFlexible && (
                      <Waves className="h-3.5 w-3.5 text-sky-700 dark:text-sky-300" aria-label="彈性" />
                    )}
                    {isActive && (
                      <span className="rounded-full bg-tonal-primary px-2 py-0.5 text-xs font-semibold text-tonal-on-primary">
                        {isEn ? "Now" : "進行中"}
                      </span>
                    )}
                  </div>
                  <p className="text-[15px] font-semibold leading-snug text-foreground">
                    {slot.title || (isEn ? "Untitled" : "未命名時段")}
                  </p>
                  {(slot.location || slot.assignee) && (
                    <p className="text-xs text-muted-foreground">
                      {[slot.location, slot.assignee].filter(Boolean).join(" · ")}
                    </p>
                  )}
                  {slot.remarks && (
                    <p className="text-xs leading-relaxed text-fg-secondary">{slot.remarks}</p>
                  )}
                </div>

                {!isLocked && (
                  <Pencil className="mt-1 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                )}
              </div>

              {(matchedTable || isRotation) && (
                <div className="mt-2.5" onClick={(e) => e.stopPropagation()}>
                  {matchedTable ? (
                    <Link
                      href="/admin?tab=tables"
                      className="inline-flex min-h-9 items-center gap-1 rounded-full bg-tonal-ok-soft px-3 text-xs font-semibold text-tonal-on-ok-soft"
                    >
                      <Flag className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{matchedTable.title}</span>
                    </Link>
                  ) : (
                    <Link
                      href={`/admin?tab=tables&openWizard=1&slotId=${encodeURIComponent(slot.id)}&dayId=${encodeURIComponent(day.id)}`}
                      className="inline-flex min-h-9 items-center gap-1 rounded-full bg-tonal-primary-soft px-3 text-xs font-semibold text-tonal-on-primary-soft"
                    >
                      <span>{isEn ? "Create Rotation Table" : "尚未排關 → 一鍵排關"}</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  )}
                </div>
              )}

              {slotConflicts.map((conflict, idx) => (
                <p
                  key={`${conflict.slotId}-m-${idx}`}
                  className="mt-2 flex items-center gap-1 text-xs text-tonal-on-alert-soft dark:text-rose-300"
                >
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{describeConflict(conflict, isEn)}</span>
                </p>
              ))}
            </div>
          );
        })}

        {!isLocked && (
          <TonalPillButton
            variant="tonal"
            size="md"
            onClick={handleAddSlot}
            className="min-h-11 w-full"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>{isEn ? "Add Slot" : "新增時段"}</span>
          </TonalPillButton>
        )}
      </div>

      {/* Slot Detail Sheet */}
      <ScheduleSlotSheet
        open={Boolean(editingSlot)}
        onOpenChange={(open) => {
          if (!open) setEditingSlot(null);
        }}
        slot={editingSlot}
        day={day}
        allDays={allDays}
        linkedTable={
          editingSlot && detectRotationSlot(editingSlot)
            ? matchRotationTable(editingSlot, day, tables)
            : null
        }
        isEn={isEn}
        onSave={(updated) => {
          const idx = day.slots.findIndex((s) => s.id === updated.id);
          commitSlotUpdate(updated.id, () => updated, idx >= 0 ? idx : undefined);
        }}
        onDuplicate={handleDuplicateSlot}
        onRequestDelete={(slot) => setDeleteSlotTarget(slot)}
        onRequestMoveDay={handleRequestMoveDay}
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
                onMoveSlotToDay(moveRequest.slot, day.id, moveRequest.targetDayId, null);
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
