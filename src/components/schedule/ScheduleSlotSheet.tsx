"use client";

import { useEffect, useId, useState } from "react";
import Link from "next/link";
import {
  Anchor,
  Copy,
  Flag,
  ListPlus,
  Minus,
  Plus,
  Trash2,
  Waves,
  ArrowRight,
  FolderOutput,
} from "lucide-react";
import type { RotationTableData } from "@/types/plan";
import type {
  ScheduleDay,
  ScheduleHighlightColor,
  ScheduleSlot,
  ScheduleSubItem,
} from "@/types/schedule";
import { formatMinutes } from "@/lib/schedule-time";
import { keepAcrossMidnight, parseTimeInput } from "@/lib/schedule-edit";
import {
  createScheduleId,
  SCHEDULE_COLOR_OPTIONS,
} from "./schedule-ui-helpers";
import {
  ResponsiveSheetDialog,
  TonalPillButton,
} from "@/components/ui/studio-primitives";
import { cn } from "@/lib/utils";

interface ScheduleSlotSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  slot: ScheduleSlot | null;
  day: ScheduleDay;
  allDays: ScheduleDay[];
  linkedTable: RotationTableData | null;
  isEn: boolean;
  /** 新增：按儲存才會插入，因此沒有複製、刪除、搬移 */
  isNew: boolean;
  onInsertAfter: (slot: ScheduleSlot) => void;
  onSave: (updated: ScheduleSlot) => void;
  onDuplicate: (slot: ScheduleSlot) => void;
  onRequestDelete: (slot: ScheduleSlot) => void;
  onRequestMoveDay: (slot: ScheduleSlot, targetDayId: string) => void;
}

export function ScheduleSlotSheet({
  open,
  onOpenChange,
  slot,
  day,
  allDays,
  linkedTable,
  isEn,
  isNew,
  onInsertAfter,
  onSave,
  onDuplicate,
  onRequestDelete,
  onRequestMoveDay,
}: ScheduleSlotSheetProps) {
  const idPrefix = useId();
  const [draft, setDraft] = useState<ScheduleSlot | null>(null);
  const [timeInput, setTimeInput] = useState("");
  const [timeInvalid, setTimeInvalid] = useState(false);
  const [moveTargetDayId, setMoveTargetDayId] = useState("");

  useEffect(() => {
    if (!open || !slot) return;
    setDraft({
      ...slot,
      subItems: slot.subItems ? slot.subItems.map((sub) => ({ ...sub })) : [],
      rotation: slot.rotation ? { ...slot.rotation } : undefined,
    });
    setTimeInput(formatMinutes(slot.startMinutes));
    setTimeInvalid(false);
    setMoveTargetDayId("");
  }, [open, slot]);

  if (!draft) return null;

  const otherDays = allDays.filter((item) => item.id !== day.id);

  const patchDraft = (partial: Partial<ScheduleSlot>) => {
    setDraft((prev) => (prev ? { ...prev, ...partial } : prev));
  };

  /** 離開欄位或儲存時才套用；看不懂就回傳 null，不讓使用者以為已經改好 */
  const applyTimeText = (): ScheduleSlot | null => {
    if (timeInput.trim() === formatMinutes(draft.startMinutes)) return draft;
    const parsed = parseTimeInput(timeInput);
    setTimeInvalid(!parsed);
    if (!parsed) return null;
    const next: ScheduleSlot = {
      ...draft,
      startMinutes: keepAcrossMidnight(parsed.startMinutes, draft.startMinutes),
      durationMinutes: parsed.durationMinutes ?? draft.durationMinutes,
    };
    setDraft(next);
    setTimeInput(formatMinutes(next.startMinutes));
    return next;
  };

  const adjustDuration = (delta: number) => {
    const base = draft.durationMinutes ?? 10;
    const next = Math.max(5, base + delta);
    patchDraft({ durationMinutes: next });
  };

  const addSubItem = () => {
    const next: ScheduleSubItem = {
      id: createScheduleId("sub"),
      title: "Walk",
      assignee: "",
      location: "",
      remarks: "",
    };
    patchDraft({ subItems: [...(draft.subItems ?? []), next] });
  };

  const updateSubItem = (subId: string, partial: Partial<ScheduleSubItem>) => {
    patchDraft({
      subItems: (draft.subItems ?? []).map((item) =>
        item.id === subId ? { ...item, ...partial } : item,
      ),
    });
  };

  const removeSubItem = (subId: string) => {
    patchDraft({
      subItems: (draft.subItems ?? []).filter((item) => item.id !== subId),
    });
  };

  const handleSave = () => {
    const next = applyTimeText();
    if (!next) return;
    onSave(next);
    onOpenChange(false);
  };

  const isRotation = Boolean(draft.rotation?.isRotation);

  return (
    <ResponsiveSheetDialog
      open={open}
      onOpenChange={onOpenChange}
      title={
        isNew
          ? isEn ? "New Schedule Slot" : "新增流程時段"
          : isEn ? "Edit Schedule Slot" : "編輯流程時段"
      }
      description={isEn ? "Update time, title, details, and rotation link." : "修改時間、標題、備註與闖關連結。"}
      maxWidthClass="max-w-lg"
      className="md:max-h-[92dvh] md:overflow-y-auto"
    >
      <div className="space-y-4 pb-2" data-testid="schedule-slot-sheet">
        {/* Title */}
        <div className="space-y-1.5">
          <label htmlFor={`${idPrefix}-title`} className="text-xs font-semibold text-muted-foreground">
            {isEn ? "Title" : "項目名稱"}
          </label>
          <input
            id={`${idPrefix}-title`}
            type="text"
            data-testid="schedule-sheet-title"
            value={draft.title}
            onChange={(e) => patchDraft({ title: e.target.value })}
            placeholder={isEn ? "e.g., Opening Ceremony" : "例如：始業式、科學闖關"}
            className="h-11 w-full rounded-xl bg-surface-container dark:bg-surface-container-high px-3.5 text-base text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-tonal-primary md:text-sm"
          />
        </div>

        {/* Start Time + Duration */}
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label htmlFor={`${idPrefix}-time`} className="text-xs font-semibold text-muted-foreground">
              {isEn ? "Start (or range)" : "開始時間（也可打範圍）"}
            </label>
            <input
              id={`${idPrefix}-time`}
              type="text"
              data-testid="schedule-sheet-time"
              value={timeInput}
              onChange={(e) => {
                setTimeInput(e.target.value);
                setTimeInvalid(false);
              }}
              onBlur={applyTimeText}
              aria-invalid={timeInvalid || undefined}
              aria-describedby={timeInvalid ? `${idPrefix}-time-error` : undefined}
              placeholder={isEn ? "930 or 9:30-10:30" : "930 或 9:30-10:30"}
              className="h-11 w-full rounded-xl bg-surface-container dark:bg-surface-container-high px-3.5 text-base tabular-nums text-foreground focus:outline-none focus:ring-2 focus:ring-tonal-primary md:text-sm"
            />
            {timeInvalid && (
              <span
                id={`${idPrefix}-time-error`}
                role="alert"
                className="block text-xs font-medium text-rose-600 dark:text-rose-400"
              >
                {isEn ? "Try 930 or 9:30" : "看不懂這個時間，試試 930 或 9:30"}
              </span>
            )}
          </div>

          <div className="space-y-1.5">
            <label htmlFor={`${idPrefix}-duration`} className="text-xs font-semibold text-muted-foreground">
              {isEn ? "Duration (min)" : "時長（分鐘）"}
            </label>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label={isEn ? "Subtract 5 minutes" : "減少 5 分鐘"}
                onClick={() => adjustDuration(-5)}
                className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl bg-surface-container-high text-foreground hover:bg-surface-container-hover active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
              >
                <Minus className="h-4 w-4" aria-hidden="true" />
              </button>
              <input
                id={`${idPrefix}-duration`}
                type="number"
                min={0}
                step={5}
                data-testid="schedule-sheet-duration"
                value={draft.durationMinutes ?? ""}
                onChange={(e) => {
                  const val = e.target.value.trim();
                  patchDraft({
                    durationMinutes: val === "" ? null : Math.max(0, Number(val) || 0),
                  });
                }}
                placeholder={isEn ? "Open" : "不限"}
                className="h-11 min-w-0 flex-1 rounded-xl bg-surface-container dark:bg-surface-container-high px-2 text-center text-base tabular-nums text-foreground focus:outline-none focus:ring-2 focus:ring-tonal-primary md:text-sm"
              />
              <button
                type="button"
                aria-label={isEn ? "Add 5 minutes" : "增加 5 分鐘"}
                onClick={() => adjustDuration(5)}
                className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl bg-surface-container-high text-foreground hover:bg-surface-container-hover active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>

        {/* Anchor & Flexible toggles */}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => patchDraft({ isPinned: !draft.isPinned })}
            aria-pressed={Boolean(draft.isPinned)}
            className={cn(
              "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary",
              draft.isPinned
                ? "bg-amber-500/20 text-amber-900 dark:text-amber-200"
                : "bg-surface-container text-fg-secondary hover:bg-surface-container-high",
            )}
          >
            <Anchor className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isEn ? "Pin Anchor" : "固定時間錨點"}</span>
          </button>

          <button
            type="button"
            onClick={() => patchDraft({ isFlexible: !draft.isFlexible })}
            aria-pressed={Boolean(draft.isFlexible)}
            className={cn(
              "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary",
              draft.isFlexible
                ? "bg-sky-500/20 text-sky-900 dark:text-sky-200"
                : "bg-surface-container text-fg-secondary hover:bg-surface-container-high",
            )}
          >
            <Waves className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isEn ? "Flexible Buffer" : "彈性緩衝時段"}</span>
          </button>
        </div>

        {/* Color tags */}
        <div className="space-y-1.5">
          <span id={`${idPrefix}-color`} className="block text-xs font-semibold text-muted-foreground">
            {isEn ? "Tag Color" : "分類標記"}
          </span>
          <div role="group" aria-labelledby={`${idPrefix}-color`} className="flex flex-wrap gap-1.5">
            {SCHEDULE_COLOR_OPTIONS.map((option) => {
              const selected = draft.color === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => patchDraft({ color: option.value as ScheduleHighlightColor })}
                  className={cn(
                    "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary md:min-h-10",
                    selected
                      ? cn(option.pillClass, "ring-2 ring-tonal-primary/60")
                      : "bg-surface-container text-fg-secondary hover:bg-surface-container-high",
                  )}
                >
                  <span className={cn("h-2 w-2 rounded-full", option.dotClass)} aria-hidden="true" />
                  <span>{isEn ? option.labelEn : option.labelZh}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Location & Assignee */}
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label htmlFor={`${idPrefix}-location`} className="text-xs font-semibold text-muted-foreground">
              {isEn ? "Location" : "地點"}
            </label>
            <input
              id={`${idPrefix}-location`}
              type="text"
              value={draft.location}
              onChange={(e) => patchDraft({ location: e.target.value })}
              className="h-11 w-full rounded-xl bg-surface-container dark:bg-surface-container-high px-3.5 text-base text-foreground focus:outline-none focus:ring-2 focus:ring-tonal-primary md:text-sm"
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor={`${idPrefix}-assignee`} className="text-xs font-semibold text-muted-foreground">
              {isEn ? "Assignee" : "負責人"}
            </label>
            <input
              id={`${idPrefix}-assignee`}
              type="text"
              value={draft.assignee}
              onChange={(e) => patchDraft({ assignee: e.target.value })}
              className="h-11 w-full rounded-xl bg-surface-container dark:bg-surface-container-high px-3.5 text-base text-foreground focus:outline-none focus:ring-2 focus:ring-tonal-primary md:text-sm"
            />
          </div>
        </div>

        {/* Remarks */}
        <div className="space-y-1.5">
          <label htmlFor={`${idPrefix}-remarks`} className="text-xs font-semibold text-muted-foreground">
            {isEn ? "Remarks" : "備註"}
          </label>
          <textarea
            id={`${idPrefix}-remarks`}
            rows={2}
            value={draft.remarks}
            onChange={(e) => patchDraft({ remarks: e.target.value })}
            className="w-full rounded-xl bg-surface-container dark:bg-surface-container-high px-3.5 py-2.5 text-base text-foreground focus:outline-none focus:ring-2 focus:ring-tonal-primary md:text-sm"
          />
        </div>

        {/* Rotation link controls */}
        <div className="space-y-2.5 rounded-2xl bg-surface-container/75 p-3.5">
          <div className="flex items-center justify-between gap-2">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-foreground">
              <input
                type="checkbox"
                checked={isRotation}
                onChange={(e) =>
                  patchDraft({
                    rotation: e.target.checked
                      ? {
                          isRotation: true,
                          linkedTableId: draft.rotation?.linkedTableId ?? null,
                          roundMinutes: draft.rotation?.roundMinutes ?? 10,
                          whistleRule: draft.rotation?.whistleRule ?? "",
                        }
                      : {
                          ...draft.rotation,
                          isRotation: false,
                        },
                  })
                }
                className="h-4 w-4 accent-[hsl(var(--tonal-primary))]"
              />
              <Flag className="h-3.5 w-3.5 text-tonal-primary" aria-hidden="true" />
              <span>{isEn ? "Rotation / Station Slot" : "標記為闖關時段"}</span>
            </label>

            {linkedTable ? (
              <Link
                href="/admin?tab=tables"
                className="inline-flex items-center gap-1 rounded-full bg-tonal-ok-soft px-2.5 py-1 text-xs font-semibold text-tonal-on-ok-soft"
              >
                <span>{linkedTable.title}</span>
                <ArrowRight className="h-3 w-3" aria-hidden="true" />
              </Link>
            ) : !isNew && isRotation ? (
              <Link
                href={`/admin?tab=tables&openWizard=1&slotId=${encodeURIComponent(draft.id)}&dayId=${encodeURIComponent(day.id)}`}
                className="inline-flex items-center gap-1 rounded-full bg-tonal-primary-soft px-2.5 py-1 text-xs font-semibold text-tonal-on-primary-soft"
              >
                <span>{isEn ? "Create Table" : "一鍵排關"}</span>
                <ArrowRight className="h-3 w-3" aria-hidden="true" />
              </Link>
            ) : null}
          </div>

          {isRotation && (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-round-minutes`} className="text-xs text-muted-foreground">
                  {isEn ? "Round (min)" : "每輪分鐘"}
                </label>
                <input
                  id={`${idPrefix}-round-minutes`}
                  type="number"
                  min={1}
                  value={draft.rotation?.roundMinutes ?? ""}
                  onChange={(e) => {
                    const val = e.target.value.trim();
                    patchDraft({
                      rotation: {
                        isRotation: true,
                        ...draft.rotation,
                        roundMinutes: val === "" ? null : Math.max(1, Number(val) || 1),
                      },
                    });
                  }}
                  placeholder="10"
                  className="h-10 w-full rounded-xl bg-background px-3 text-base tabular-nums text-foreground focus:outline-none focus:ring-2 focus:ring-tonal-primary md:text-sm"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor={`${idPrefix}-whistle-rule`} className="text-xs text-muted-foreground">
                  {isEn ? "Whistle rule" : "哨音規則"}
                </label>
                <input
                  id={`${idPrefix}-whistle-rule`}
                  type="text"
                  value={draft.rotation?.whistleRule ?? ""}
                  onChange={(e) =>
                    patchDraft({
                      rotation: {
                        isRotation: true,
                        ...draft.rotation,
                        whistleRule: e.target.value,
                      },
                    })
                  }
                  placeholder={isEn ? "e.g., 1 long whistle" : "例如：長哨 1 聲換關"}
                  className="h-10 w-full rounded-xl bg-background px-3 text-base text-foreground focus:outline-none focus:ring-2 focus:ring-tonal-primary md:text-sm"
                />
              </div>
            </div>
          )}
        </div>

        {/* Sub-items (Walk / parallel tasks) */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-muted-foreground">
              {isEn ? "Sub-items (e.g., Walk)" : "細項 / Walk 轉場"}
            </span>
            <button
              type="button"
              onClick={addSubItem}
              className="inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-full bg-surface-container-high px-3 text-xs font-semibold text-foreground hover:bg-surface-container-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary md:min-h-9"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isEn ? "Add" : "新增細項"}</span>
            </button>
          </div>

          {(draft.subItems ?? []).map((sub) => (
            <div key={sub.id} className="space-y-2 rounded-xl bg-surface-container/60 p-3">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  aria-label={isEn ? "Sub-item title" : "細項名稱"}
                  value={sub.title}
                  onChange={(e) => updateSubItem(sub.id, { title: e.target.value })}
                  placeholder={isEn ? "Sub-item title (e.g. Walk)" : "細項名稱（例如 Walk）"}
                  className="h-11 min-w-0 flex-1 rounded-lg bg-background px-2.5 text-base text-foreground focus:outline-none focus:ring-2 focus:ring-tonal-primary md:h-10 md:text-sm"
                />
                <button
                  type="button"
                  onClick={() => removeSubItem(sub.id)}
                  aria-label={isEn ? "Remove sub-item" : "刪除細項"}
                  className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-lg text-rose-600 hover:bg-rose-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary md:h-10 md:w-10 dark:text-rose-400"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  aria-label={isEn ? "Sub-item location" : "細項地點"}
                  value={sub.location}
                  onChange={(e) => updateSubItem(sub.id, { location: e.target.value })}
                  placeholder={isEn ? "Location" : "地點"}
                  className="h-11 rounded-lg bg-background px-2.5 text-base text-foreground focus:outline-none focus:ring-2 focus:ring-tonal-primary md:h-9 md:text-sm"
                />
                <input
                  type="text"
                  aria-label={isEn ? "Sub-item assignee" : "細項負責人"}
                  value={sub.assignee}
                  onChange={(e) => updateSubItem(sub.id, { assignee: e.target.value })}
                  placeholder={isEn ? "Assignee" : "負責人"}
                  className="h-11 rounded-lg bg-background px-2.5 text-base text-foreground focus:outline-none focus:ring-2 focus:ring-tonal-primary md:h-9 md:text-sm"
                />
              </div>
              <input
                type="text"
                aria-label={isEn ? "Sub-item remarks" : "細項備註"}
                value={sub.remarks}
                onChange={(e) => updateSubItem(sub.id, { remarks: e.target.value })}
                placeholder={isEn ? "Remarks / cue" : "備註 / 轉場提示"}
                className="h-11 w-full rounded-lg bg-background px-2.5 text-base text-foreground focus:outline-none focus:ring-2 focus:ring-tonal-primary md:h-9 md:text-sm"
              />
            </div>
          ))}
        </div>

        {/* Move to another day */}
        {!isNew && otherDays.length > 0 && (
          <div className="flex items-center gap-2 rounded-2xl bg-surface-container/60 p-3">
            <FolderOutput className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <select
              aria-label={isEn ? "Move to another day" : "移動到其他天"}
              value={moveTargetDayId}
              onChange={(e) => setMoveTargetDayId(e.target.value)}
              className="h-11 min-w-0 flex-1 rounded-xl bg-background px-2.5 text-base text-foreground focus:outline-none focus:ring-2 focus:ring-tonal-primary md:h-10 md:text-sm"
            >
              <option value="">{isEn ? "Move to another day..." : "移動到其他天…"}</option>
              {otherDays.map((target) => (
                <option key={target.id} value={target.id}>
                  {target.label}
                </option>
              ))}
            </select>
            <TonalPillButton
              variant="tonal"
              size="sm"
              disabled={!moveTargetDayId}
              onClick={() => {
                const next = applyTimeText();
                if (!moveTargetDayId || !next) return;
                onRequestMoveDay(next, moveTargetDayId);
                onOpenChange(false);
              }}
              className="min-h-11 shrink-0 md:min-h-10"
            >
              {isEn ? "Move" : "移動"}
            </TonalPillButton>
          </div>
        )}

        {/* 固定在底部：手機改完時間不用捲到底就能儲存 */}
        <div className="sticky -bottom-2 z-10 -mx-5 md:-bottom-6 flex items-center justify-between gap-2 bg-white px-5 py-3 dark:bg-surface-container">
          {isNew ? (
            <span />
          ) : (
            <div className="flex items-center">
              <button
                type="button"
                aria-label={isEn ? "Insert below" : "在下方插入"}
                title={isEn ? "Insert below" : "在下方插入"}
                data-testid="schedule-sheet-insert-below"
                onClick={() => {
                  const next = applyTimeText();
                  if (!next) return;
                  onSave(next);
                  onInsertAfter(next);
                }}
                className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-full text-fg-secondary transition-colors hover:bg-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
              >
                <ListPlus className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label={isEn ? "Duplicate" : "複製"}
                title={isEn ? "Duplicate" : "複製"}
                onClick={() => {
                  const next = applyTimeText();
                  if (!next) return;
                  onDuplicate(next);
                  onOpenChange(false);
                }}
                className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-full text-fg-secondary transition-colors hover:bg-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
              >
                <Copy className="h-4 w-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label={isEn ? "Delete" : "刪除"}
                title={isEn ? "Delete" : "刪除"}
                onClick={() => {
                  onRequestDelete(draft);
                  onOpenChange(false);
                }}
                className="flex h-11 w-11 cursor-pointer items-center justify-center rounded-full text-fg-secondary transition-colors hover:bg-surface-container-high hover:text-rose-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary dark:hover:text-rose-400"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          )}

          <div className="flex items-center gap-2">
            <TonalPillButton
              variant="tonal"
              size="md"
              onClick={() => onOpenChange(false)}
              className="min-h-11"
            >
              {isEn ? "Cancel" : "取消"}
            </TonalPillButton>
            <TonalPillButton
              variant="primary"
              size="md"
              data-testid="schedule-sheet-save"
              onClick={handleSave}
              className="min-h-11"
            >
              {isEn ? "Save" : "儲存"}
            </TonalPillButton>
          </div>
        </div>
      </div>
    </ResponsiveSheetDialog>
  );
}
