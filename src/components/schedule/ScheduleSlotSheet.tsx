"use client";

import { useId, useLayoutEffect, useMemo, useRef, useState, type SyntheticEvent } from "react";
import Link from "next/link";
import {
  Anchor,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Flag,
  FolderOutput,
  List,
  ListPlus,
  MapPin,
  Minus,
  Palette,
  Plus,
  SlidersHorizontal,
  StickyNote,
  Trash2,
  User,
  Waves,
} from "lucide-react";
import type { RotationTableData } from "@/types/plan";
import type {
  ScheduleDay,
  ScheduleHighlightColor,
  ScheduleSlot,
  ScheduleSubItem,
} from "@/types/schedule";
import { formatMinutes, formatSlotTimeRange } from "@/lib/schedule-time";
import { formatDayOptionLabel } from "@/lib/schedule-days";
import { keepAcrossMidnight, parseTimeInput } from "@/lib/schedule-edit";
import { sameValue } from "@/lib/plan-sync";
import {
  applyTitleSuggestion,
  describeSlotImpact,
  guessColor,
  parseQuickEntry,
  suggestTitles,
  suggestValues,
  type TitleSuggestion,
} from "@/lib/schedule-suggest";
import {
  createScheduleId,
  SCHEDULE_COLOR_MAP,
  SCHEDULE_COLOR_OPTIONS,
} from "./schedule-ui-helpers";
import { isPickingCharacter } from "./schedule-cells";
import {
  ResponsiveSheetDialog,
  TonalPillButton,
} from "@/components/ui/studio-primitives";
import { cn } from "@/lib/utils";

const DURATION_PRESETS = [10, 15, 30, 60, 90] as const;

type ExpandableField = "location" | "assignee" | "remarks" | "color" | "subitems";

export interface ResumedSlotDraft {
  draft: ScheduleSlot;
  timeInput: string;
}

interface ScheduleSlotSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  slot: ScheduleSlot | null;
  initialDraft?: ResumedSlotDraft | null;
  day: ScheduleDay;
  allDays: ScheduleDay[];
  linkedTable: RotationTableData | null;
  isEn: boolean;
  /** 新增：按儲存才會插入，因此沒有複製、刪除、搬移 */
  isNew: boolean;
  onInsertAfter: (updated: ScheduleSlot, opened: ScheduleSlot) => void;
  onSave: (updated: ScheduleSlot, opened: ScheduleSlot) => void;
  onSaveAndNext?: (created: ScheduleSlot) => void;
  onDuplicate: (updated: ScheduleSlot, opened: ScheduleSlot) => void;
  onRequestDelete: (slot: ScheduleSlot) => void;
  onRequestMoveDay: (
    updated: ScheduleSlot,
    targetDayId: string,
    opened: ScheduleSlot,
  ) => void;
  onDismissUnsaved?: (payload: {
    draft: ScheduleSlot;
    opened: ScheduleSlot;
    timeInput: string;
    isNew: boolean;
  }) => void;
}

function cloneSlotForDraft(source: ScheduleSlot): ScheduleSlot {
  return {
    ...source,
    subItems: source.subItems ? source.subItems.map((sub) => ({ ...sub })) : undefined,
    rotation: source.rotation ? { ...source.rotation } : undefined,
  };
}

function keepKeyboardOnTap(e: SyntheticEvent) {
  e.preventDefault();
}

function formatSuggestionHint(
  suggestion: TitleSuggestion,
  draft: ScheduleSlot,
  touched: ReadonlySet<string>,
  isEn: boolean,
): string {
  const parts: string[] = [];
  if (!touched.has("durationMinutes") && suggestion.durationMinutes !== null) {
    parts.push(isEn ? `${suggestion.durationMinutes}m` : `${suggestion.durationMinutes} 分`);
  }
  if (!draft.location.trim() && suggestion.location) {
    parts.push(suggestion.location);
  }
  if (!draft.assignee.trim() && suggestion.assignee) {
    parts.push(suggestion.assignee);
  }
  return parts.join(" · ");
}

function formatQuickEntryLabel(
  parsed: { startMinutes?: number; durationMinutes?: number },
  currentStart: number,
  isEn: boolean,
): string {
  const prefix = isEn ? "Use " : "套用 ";
  if (parsed.startMinutes !== undefined && parsed.durationMinutes !== undefined) {
    const start = keepAcrossMidnight(parsed.startMinutes, currentStart);
    return `${prefix}${formatMinutes(start)}–${formatMinutes(start + parsed.durationMinutes)}`;
  }
  if (parsed.startMinutes !== undefined) {
    const start = keepAcrossMidnight(parsed.startMinutes, currentStart);
    return `${prefix}${formatMinutes(start)}`;
  }
  return isEn
    ? `${prefix}${parsed.durationMinutes}m`
    : `${prefix}${parsed.durationMinutes} 分`;
}

export function ScheduleSlotSheet({
  open,
  onOpenChange,
  slot,
  initialDraft,
  day,
  allDays,
  linkedTable,
  isEn,
  isNew,
  onInsertAfter,
  onSave,
  onSaveAndNext,
  onDuplicate,
  onRequestDelete,
  onRequestMoveDay,
  onDismissUnsaved,
}: ScheduleSlotSheetProps) {
  const idPrefix = useId();
  const activeSlot = open ? slot : null;
  const activeInitialDraft = open ? (initialDraft ?? null) : null;

  const [syncedSlot, setSyncedSlot] = useState<ScheduleSlot | null>(activeSlot);
  const [syncedInitial, setSyncedInitial] = useState<ResumedSlotDraft | null>(activeInitialDraft);
  const [draft, setDraft] = useState<ScheduleSlot | null>(() =>
    activeInitialDraft
      ? cloneSlotForDraft(activeInitialDraft.draft)
      : activeSlot
        ? cloneSlotForDraft(activeSlot)
        : null,
  );
  const [timeInput, setTimeInput] = useState(() =>
    activeInitialDraft
      ? activeInitialDraft.timeInput
      : activeSlot
        ? formatMinutes(activeSlot.startMinutes)
        : "",
  );
  const [timeInvalid, setTimeInvalid] = useState(false);
  const [moveTargetDayId, setMoveTargetDayId] = useState("");
  const [expandedField, setExpandedField] = useState<ExpandableField | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [titleFocused, setTitleFocused] = useState(false);
  const [timeFocused, setTimeFocused] = useState(false);
  const [touchedFields, setTouchedFields] = useState<Set<string>>(() => new Set());

  const titleInputRef = useRef<HTMLInputElement>(null);
  const timeInputRef = useRef<HTMLInputElement>(null);
  const locationInputRef = useRef<HTMLInputElement>(null);
  const assigneeInputRef = useRef<HTMLInputElement>(null);
  const remarksInputRef = useRef<HTMLTextAreaElement>(null);

  // 在 render 階段同步切換草稿，避免打開別的時段時閃現上一筆內容一幀
  if (syncedSlot !== activeSlot || syncedInitial !== activeInitialDraft) {
    setSyncedSlot(activeSlot);
    setSyncedInitial(activeInitialDraft);
    if (activeSlot) {
      const nextDraft = activeInitialDraft
        ? cloneSlotForDraft(activeInitialDraft.draft)
        : cloneSlotForDraft(activeSlot);
      setDraft(nextDraft);
      setTimeInput(
        activeInitialDraft
          ? activeInitialDraft.timeInput
          : formatMinutes(activeSlot.startMinutes),
      );
      setTimeInvalid(false);
      setMoveTargetDayId("");
      setExpandedField(null);
      setMoreOpen(false);
      setTitleFocused(false);
      setTimeFocused(false);
      setTouchedFields(new Set());
    }
  }

  // 新時段在點擊當下同步聚焦標題（iOS 僅接受使用者手勢同步執行的 focus 喚起鍵盤），
  // 並在每次切換草稿後（包含「再加一段」維持同一個 input 焦點時）同步 titleFocused 狀態
  useLayoutEffect(() => {
    if (!open || !activeSlot) return;
    const input = titleInputRef.current;
    if (isNew) {
      if (input) {
        if (document.activeElement !== input) {
          input.focus({ preventScroll: true });
        }
        setTitleFocused(document.activeElement === input);
        return;
      }
      // 桌機 Radix Dialog 首次開啟時 portal 內容可能尚未掛載，保留下一幀 fallback
      const raf = requestAnimationFrame(() => {
        const el = titleInputRef.current;
        if (!el) return;
        if (document.activeElement !== el) {
          el.focus({ preventScroll: true });
        }
        setTitleFocused(document.activeElement === el);
      });
      return () => cancelAnimationFrame(raf);
    }
    setTitleFocused(Boolean(input && document.activeElement === input));
  }, [open, isNew, activeSlot]);

  // 隨使用者輸入的時間即時預覽結束時間與順延影響，不必等到失焦
  const liveDraft = useMemo(() => {
    if (!draft) return null;
    if (timeInput.trim() === formatMinutes(draft.startMinutes)) return draft;
    const parsed = parseTimeInput(timeInput);
    if (!parsed) return draft;
    return {
      ...draft,
      startMinutes: keepAcrossMidnight(parsed.startMinutes, draft.startMinutes),
      durationMinutes: parsed.durationMinutes ?? draft.durationMinutes,
    };
  }, [draft, timeInput]);

  const quickEntry = useMemo(
    () => (draft ? parseQuickEntry(draft.title) : null),
    [draft],
  );

  const titleSuggestions = useMemo(() => {
    if (!liveDraft) return [];
    return suggestTitles(allDays, {
      query: liveDraft.title,
      day,
      slot: liveDraft,
      limit: 4,
    });
  }, [allDays, day, liveDraft]);

  const locationSuggestions = useMemo(() => {
    if (!draft || expandedField !== "location") return [];
    return suggestValues(allDays, "location", {
      query: draft.location,
      title: draft.title,
      dayId: day.id,
      slotId: draft.id,
      limit: 4,
    });
  }, [allDays, day.id, draft, expandedField]);

  const assigneeSuggestions = useMemo(() => {
    if (!draft || expandedField !== "assignee") return [];
    return suggestValues(allDays, "assignee", {
      query: draft.assignee,
      title: draft.title,
      dayId: day.id,
      slotId: draft.id,
      limit: 4,
    });
  }, [allDays, day.id, draft, expandedField]);

  // 既有時段已有決定好的時長，套用標題建議時不覆蓋時長
  const effectiveTouched = useMemo(() => {
    if (isNew) return touchedFields;
    const next = new Set(touchedFields);
    next.add("durationMinutes");
    return next;
  }, [isNew, touchedFields]);

  const impact = useMemo(() => {
    if (!liveDraft) return null;
    return describeSlotImpact(day.slots, syncedSlot, liveDraft, isNew);
  }, [day.slots, syncedSlot, liveDraft, isNew]);

  // 預先掛載關閉中的 ResponsiveSheetDialog，讓手機 BottomSheet 在第一次點＋時已就緒、能同步 focus
  if (!draft || !liveDraft) {
    return (
      <ResponsiveSheetDialog
        open={false}
        onOpenChange={onOpenChange}
        title=""
        avoidKeyboard
      >
        {null}
      </ResponsiveSheetDialog>
    );
  }

  const otherDays = allDays.filter((item) => item.id !== day.id);
  const isRotation = Boolean(draft.rotation?.isRotation);
  const colorMeta = SCHEDULE_COLOR_MAP.get(draft.color) ?? SCHEDULE_COLOR_MAP.get("none")!;

  const markTouched = (field: string) => {
    setTouchedFields((prev) => {
      if (prev.has(field)) return prev;
      const next = new Set(prev);
      next.add(field);
      return next;
    });
  };

  const patchDraft = (partial: Partial<ScheduleSlot>) => {
    setDraft((prev) => (prev ? { ...prev, ...partial } : prev));
  };

  const handleTitleChange = (nextTitle: string) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const next: ScheduleSlot = { ...prev, title: nextTitle };
      if (isNew && !touchedFields.has("color")) {
        next.color = guessColor(nextTitle, allDays);
      }
      return next;
    });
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
    if (parsed.durationMinutes !== null) {
      markTouched("durationMinutes");
    }
    setDraft(next);
    setTimeInput(formatMinutes(next.startMinutes));
    return next;
  };

  const adjustDuration = (delta: number) => {
    const baseSlot = applyTimeText() ?? draft;
    const baseDuration = baseSlot.durationMinutes ?? 10;
    const nextDuration = Math.max(5, baseDuration + delta);
    markTouched("durationMinutes");
    setDraft({ ...baseSlot, durationMinutes: nextDuration });
  };

  const setPresetDuration = (mins: number) => {
    const baseSlot = applyTimeText() ?? draft;
    markTouched("durationMinutes");
    setDraft({ ...baseSlot, durationMinutes: mins });
  };

  const handleApplyQuickEntry = () => {
    if (!quickEntry) return;
    const nextStart =
      quickEntry.startMinutes !== undefined
        ? keepAcrossMidnight(quickEntry.startMinutes, draft.startMinutes)
        : draft.startMinutes;
    const nextDuration =
      quickEntry.durationMinutes !== undefined
        ? quickEntry.durationMinutes
        : draft.durationMinutes;

    if (quickEntry.durationMinutes !== undefined) {
      markTouched("durationMinutes");
    }
    setDraft((prev) => {
      if (!prev) return prev;
      const next: ScheduleSlot = {
        ...prev,
        title: quickEntry.title,
        startMinutes: nextStart,
        durationMinutes: nextDuration,
      };
      if (isNew && !touchedFields.has("color")) {
        next.color = guessColor(quickEntry.title, allDays);
      }
      return next;
    });
    if (quickEntry.startMinutes !== undefined) {
      setTimeInput(formatMinutes(nextStart));
      setTimeInvalid(false);
    }
  };

  const handleSelectTitleSuggestion = (suggestion: TitleSuggestion) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const applied = applyTitleSuggestion(prev, suggestion, effectiveTouched);
      if (isNew && !touchedFields.has("color") && applied.color === "none") {
        applied.color = guessColor(applied.title, allDays);
      }
      return applied;
    });
  };

  const openAndFocusField = (field: ExpandableField) => {
    setExpandedField(field);
    requestAnimationFrame(() => {
      const target =
        field === "location"
          ? locationInputRef.current
          : field === "assignee"
            ? assigneeInputRef.current
            : field === "remarks"
              ? remarksInputRef.current
              : null;
      if (target) {
        target.focus();
        const len = target.value.length;
        try {
          target.setSelectionRange(len, len);
        } catch {
          // ignore inputs that do not support selection range
        }
      }
    });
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
    onSave(next, syncedSlot ?? next);
    onOpenChange(false);
  };

  const handleSaveAndNext = () => {
    const next = applyTimeText();
    if (!next || !next.title.trim()) return;
    onSaveAndNext?.(next);
  };

  const handleDialogOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      const opened = syncedSlot ?? draft;
      const hasChanges =
        !sameValue(draft, opened) ||
        timeInput.trim() !== formatMinutes(opened.startMinutes);
      if (hasChanges && onDismissUnsaved) {
        onDismissUnsaved({
          draft,
          opened,
          timeInput,
          isNew,
        });
      }
    }
    onOpenChange(nextOpen);
  };

  const hasLocation = Boolean(draft.location.trim());
  const hasAssignee = Boolean(draft.assignee.trim());
  const hasRemarks = Boolean(draft.remarks.trim());
  const hasColor = draft.color !== "none";
  const subItems = draft.subItems ?? [];
  const hasSubItems = subItems.length > 0;
  const showLocationSummary = hasLocation && expandedField !== "location";
  const showAssigneeSummary = hasAssignee && expandedField !== "assignee";
  const showColorSummary = hasColor && expandedField !== "color";
  const hasInlineSummary = showLocationSummary || showAssigneeSummary || showColorSummary;

  const endTimeText =
    liveDraft.durationMinutes === null
      ? isEn
        ? "Open"
        : "不限"
      : formatMinutes(liveDraft.startMinutes + liveDraft.durationMinutes);

  const showTitleSuggestions =
    titleFocused && (Boolean(quickEntry) || titleSuggestions.length > 0);

  return (
    <ResponsiveSheetDialog
      open={open}
      onOpenChange={handleDialogOpenChange}
      avoidKeyboard
      onOpenAutoFocus={(event) => {
        const isCoarsePointer =
          typeof window !== "undefined" &&
          window.matchMedia("(pointer: coarse)").matches;
        if (!isNew && isCoarsePointer) {
          // 觸控平板或橫向手機編輯既有時段時，聚焦於對話框本身而不叫出鍵盤
          event.preventDefault();
          const target = (event.currentTarget ?? event.target) as HTMLElement | null;
          target?.focus({ preventScroll: true });
          return;
        }
        // 滑鼠使用者或新增時段：聚焦標題並把游標移到字尾，避免全選整段標題被誤蓋
        const input = titleInputRef.current;
        if (input) {
          event.preventDefault();
          input.focus({ preventScroll: true });
          const end = input.value.length;
          try {
            input.setSelectionRange(end, end);
          } catch {
            // ignore inputs that do not support selection range
          }
          setTitleFocused(document.activeElement === input);
        }
      }}
      title={
        isNew
          ? isEn
            ? "New slot"
            : "新增時段"
          : isEn
            ? "Edit slot"
            : "編輯時段"
      }
      description={
        isEn
          ? "Update time, title, details, and rotation link."
          : "修改時間、標題、備註與闖關連結。"
      }
      maxWidthClass="max-w-lg"
      className="md:max-h-[92dvh] md:overflow-y-auto"
    >
      {/* 點按鈕時不在 mousedown 先觸發輸入框失焦，避免欄位在 mouseup 前收合讓按鈕移位 */}
      <div
        className="space-y-3 pb-2"
        data-testid="schedule-slot-sheet"
        onMouseDown={(e) => {
          if ((e.target as HTMLElement | null)?.closest("button")) {
            e.preventDefault();
          }
        }}
      >
        {/* 1. 標題：大字安靜輸入框 + 單行建議膠囊 */}
        <div>
          <label htmlFor={`${idPrefix}-title`} className="sr-only">
            {isEn ? "Title" : "項目名稱"}
          </label>
          <input
            ref={titleInputRef}
            id={`${idPrefix}-title`}
            type="text"
            enterKeyHint="next"
            data-testid="schedule-sheet-title"
            value={draft.title}
            onFocus={() => {
              setTitleFocused(true);
              setExpandedField(null);
            }}
            onBlur={() => setTitleFocused(false)}
            onChange={(e) => handleTitleChange(e.target.value)}
            onKeyDown={(e) => {
              if (isPickingCharacter(e)) return;
              if (e.key === "Enter") {
                e.preventDefault();
                timeInputRef.current?.focus();
              }
            }}
            placeholder={isEn ? "What's happening?" : "這段要做什麼？"}
            className="min-h-12 w-full scroll-mb-24 rounded-2xl bg-transparent px-2 text-xl font-semibold text-foreground placeholder:text-muted-foreground/70 focus:bg-surface-container/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary dark:focus:bg-surface-container-high/75"
          />

          {showTitleSuggestions && (
            <div
              data-testid="schedule-suggest-title"
              className="no-scrollbar mt-1.5 flex items-center gap-1.5 overflow-x-auto"
            >
              {quickEntry && (
                <button
                  type="button"
                  data-testid="schedule-quick-entry-chip"
                  onPointerDown={keepKeyboardOnTap}
                  onClick={handleApplyQuickEntry}
                  className="inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full bg-tonal-primary-soft px-3 text-xs font-semibold text-tonal-on-primary-soft transition-colors duration-150 hover:opacity-90 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary md:min-h-9"
                >
                  <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{formatQuickEntryLabel(quickEntry, draft.startMinutes, isEn)}</span>
                </button>
              )}

              {titleSuggestions.map((suggestion) => {
                const hint = formatSuggestionHint(suggestion, draft, effectiveTouched, isEn);
                return (
                  <button
                    key={suggestion.title}
                    type="button"
                    data-testid="schedule-suggest-title-chip"
                    onPointerDown={keepKeyboardOnTap}
                    onClick={() => handleSelectTitleSuggestion(suggestion)}
                    className="inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-full bg-surface-container px-3 text-xs text-foreground transition-colors duration-150 hover:bg-surface-container-high motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary md:min-h-9"
                  >
                    <span className="font-semibold">{suggestion.title}</span>
                    {hint && (
                      <span className="text-xs text-muted-foreground">· {hint}</span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* 2. 單行時間列：開始時間膠囊 – 結束時間 + 時長步進（大字體放不下時自動換行） */}
        <div
          onFocus={() => {
            setTimeFocused(true);
            setExpandedField(null);
          }}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
              setTimeFocused(false);
            }
          }}
          className="space-y-1.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <label htmlFor={`${idPrefix}-time`} className="sr-only">
                {isEn ? "Start" : "開始時間"}
              </label>
              <input
                ref={timeInputRef}
                id={`${idPrefix}-time`}
                type="text"
                inputMode="numeric"
                enterKeyHint="next"
                data-testid="schedule-sheet-time"
                value={timeInput}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => {
                  setTimeInput(e.target.value);
                  setTimeInvalid(false);
                }}
                onBlur={applyTimeText}
                onKeyDown={(e) => {
                  if (isPickingCharacter(e)) return;
                  if (e.key === "Enter") {
                    e.preventDefault();
                    applyTimeText();
                    openAndFocusField("location");
                  }
                }}
                aria-label={isEn ? "Start" : "開始時間"}
                aria-invalid={timeInvalid || undefined}
                aria-describedby={timeInvalid ? `${idPrefix}-time-error` : undefined}
                placeholder="09:00"
                className="h-11 w-[5.25rem] scroll-mb-24 rounded-full bg-surface-container px-2.5 text-center text-base font-semibold tabular-nums text-foreground focus:outline-none focus:ring-2 focus:ring-tonal-primary md:text-sm dark:bg-surface-container-high"
              />
              <span className="text-sm text-muted-foreground" aria-hidden="true">
                –
              </span>
              <span className="whitespace-nowrap text-sm font-medium tabular-nums text-fg-secondary">
                {endTimeText}
              </span>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label={isEn ? "Subtract 5 minutes" : "減少 5 分鐘"}
                onPointerDown={keepKeyboardOnTap}
                onClick={() => adjustDuration(-5)}
                className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full bg-surface-container-high text-foreground transition-colors duration-150 hover:bg-surface-container-hover motion-safe:active:scale-95 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
              >
                <Minus className="h-4 w-4" aria-hidden="true" />
              </button>
              <div className="flex h-11 items-center rounded-full bg-surface-container px-2 dark:bg-surface-container-high">
                <label htmlFor={`${idPrefix}-duration`} className="sr-only">
                  {isEn ? "Duration (min)" : "時長（分鐘）"}
                </label>
                <input
                  id={`${idPrefix}-duration`}
                  type="number"
                  inputMode="numeric"
                  min={0}
                  step={5}
                  data-testid="schedule-sheet-duration"
                  value={draft.durationMinutes ?? ""}
                  onFocus={(e) => e.currentTarget.select()}
                  onChange={(e) => {
                    const val = e.target.value.trim();
                    markTouched("durationMinutes");
                    patchDraft({
                      durationMinutes: val === "" ? null : Math.max(0, Number(val) || 0),
                    });
                  }}
                  placeholder={isEn ? "∞" : "不限"}
                  className="h-full w-[2.75rem] scroll-mb-24 rounded-lg bg-transparent text-center text-base font-semibold tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary md:text-sm"
                />
                {draft.durationMinutes !== null && (
                  <span className="pr-0.5 text-xs text-muted-foreground">
                    {isEn ? "m" : "分"}
                  </span>
                )}
              </div>
              <button
                type="button"
                aria-label={isEn ? "Add 5 minutes" : "增加 5 分鐘"}
                onPointerDown={keepKeyboardOnTap}
                onClick={() => adjustDuration(5)}
                className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full bg-surface-container-high text-foreground transition-colors duration-150 hover:bg-surface-container-hover motion-safe:active:scale-95 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {timeInvalid && (
            <span
              id={`${idPrefix}-time-error`}
              role="alert"
              className="block px-1 text-xs font-medium text-rose-600 dark:text-rose-400"
            >
              {isEn ? "Try 930 or 9:30" : "看不懂這個時間，試試 930 或 9:30"}
            </span>
          )}

          {timeFocused && (
            <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pt-0.5">
              {DURATION_PRESETS.map((mins) => {
                const selected = liveDraft.durationMinutes === mins;
                return (
                  <button
                    key={mins}
                    type="button"
                    data-testid={`schedule-duration-chip-${mins}`}
                    aria-pressed={selected}
                    onPointerDown={keepKeyboardOnTap}
                    onClick={() => setPresetDuration(mins)}
                    className={cn(
                      "inline-flex min-h-11 shrink-0 cursor-pointer items-center rounded-full px-3 text-xs font-semibold tabular-nums transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary md:min-h-9",
                      selected
                        ? "bg-tonal-primary-soft text-tonal-on-primary-soft"
                        : "bg-surface-container text-fg-secondary hover:bg-surface-container-high",
                    )}
                  >
                    {isEn ? `${mins}m` : `${mins} 分`}
                  </button>
                );
              })}
            </div>
          )}

          {impact && (
            <p
              data-testid="schedule-sheet-impact"
              aria-live="polite"
              className="px-1 text-xs tabular-nums text-muted-foreground"
            >
              {isEn
                ? `${formatSlotTimeRange(liveDraft)} · ${impact.count} later slot${impact.count === 1 ? "" : "s"} shift ${Math.abs(impact.minutes)}m ${impact.minutes > 0 ? "later" : "earlier"}`
                : `${formatSlotTimeRange(liveDraft)}，後面 ${impact.count} 段會${impact.minutes > 0 ? "順延" : "提前"} ${Math.abs(impact.minutes)} 分鐘`}
            </p>
          )}
        </div>

        {/* 3. 已填寫欄位的安靜列 & 原地展開輸入框 */}
        <div className="space-y-1.5">
          {/* 地點、負責人、分類共用單一自動換行摘要列 */}
          {hasInlineSummary && (
            <div className="flex flex-wrap items-center gap-1.5">
              {showLocationSummary && (
                <button
                  type="button"
                  data-testid="schedule-row-location"
                  onClick={() => openAndFocusField("location")}
                  className="inline-flex min-h-11 max-w-full cursor-pointer items-center gap-1.5 rounded-xl bg-surface-container/60 px-3 text-sm text-foreground transition-colors duration-150 hover:bg-surface-container motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
                >
                  <MapPin className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <span className="truncate">{draft.location}</span>
                </button>
              )}
              {showAssigneeSummary && (
                <button
                  type="button"
                  data-testid="schedule-row-assignee"
                  onClick={() => openAndFocusField("assignee")}
                  className="inline-flex min-h-11 max-w-full cursor-pointer items-center gap-1.5 rounded-xl bg-surface-container/60 px-3 text-sm text-foreground transition-colors duration-150 hover:bg-surface-container motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
                >
                  <User className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                  <span className="truncate">{draft.assignee}</span>
                </button>
              )}
              {showColorSummary && (
                <button
                  type="button"
                  data-testid="schedule-row-color"
                  onClick={() => setExpandedField("color")}
                  className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl bg-surface-container/60 px-3 text-sm font-medium text-foreground transition-colors duration-150 hover:bg-surface-container motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
                >
                  <span className={cn("h-2.5 w-2.5 shrink-0 rounded-full", colorMeta.dotClass)} aria-hidden="true" />
                  <span className="whitespace-nowrap">{isEn ? colorMeta.labelEn : colorMeta.labelZh}</span>
                </button>
              )}
            </div>
          )}

          {/* 展開中的地點 */}
          {expandedField === "location" && (
            <div
              onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                  setExpandedField((cur) => (cur === "location" ? null : cur));
                }
              }}
            >
              <div className="flex items-center gap-2 rounded-xl bg-surface-container px-3 dark:bg-surface-container-high">
                <MapPin className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <input
                  ref={locationInputRef}
                  type="text"
                  enterKeyHint="next"
                  aria-label={isEn ? "Location" : "地點"}
                  placeholder={isEn ? "Location" : "地點"}
                  value={draft.location}
                  onChange={(e) => patchDraft({ location: e.target.value })}
                  onKeyDown={(e) => {
                    if (isPickingCharacter(e)) return;
                    if (e.key === "Enter") {
                      e.preventDefault();
                      openAndFocusField("assignee");
                    }
                  }}
                  className="h-11 min-w-0 flex-1 scroll-mb-24 rounded-lg bg-transparent text-base text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary md:text-sm"
                />
              </div>
              {locationSuggestions.length > 0 && (
                <div
                  data-testid="schedule-suggest-location"
                  className="no-scrollbar mt-1.5 flex items-center gap-1.5 overflow-x-auto"
                >
                  {locationSuggestions.map((val) => (
                    <button
                      key={val}
                      type="button"
                      onPointerDown={keepKeyboardOnTap}
                      onClick={() => patchDraft({ location: val })}
                      className="inline-flex min-h-11 shrink-0 cursor-pointer items-center whitespace-nowrap rounded-full bg-surface-container px-3 text-xs font-medium text-foreground transition-colors duration-150 hover:bg-surface-container-high motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary md:min-h-9"
                    >
                      {val}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* 展開中的負責人 */}
          {expandedField === "assignee" && (
            <div
              onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                  setExpandedField((cur) => (cur === "assignee" ? null : cur));
                }
              }}
            >
              <div className="flex items-center gap-2 rounded-xl bg-surface-container px-3 dark:bg-surface-container-high">
                <User className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <input
                  ref={assigneeInputRef}
                  type="text"
                  enterKeyHint="next"
                  aria-label={isEn ? "Assignee" : "負責人"}
                  placeholder={isEn ? "Assignee" : "負責人"}
                  value={draft.assignee}
                  onChange={(e) => patchDraft({ assignee: e.target.value })}
                  onKeyDown={(e) => {
                    if (isPickingCharacter(e)) return;
                    if (e.key === "Enter") {
                      e.preventDefault();
                      openAndFocusField("remarks");
                    }
                  }}
                  className="h-11 min-w-0 flex-1 scroll-mb-24 rounded-lg bg-transparent text-base text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary md:text-sm"
                />
              </div>
              {assigneeSuggestions.length > 0 && (
                <div
                  data-testid="schedule-suggest-assignee"
                  className="no-scrollbar mt-1.5 flex items-center gap-1.5 overflow-x-auto"
                >
                  {assigneeSuggestions.map((val) => (
                    <button
                      key={val}
                      type="button"
                      onPointerDown={keepKeyboardOnTap}
                      onClick={() => patchDraft({ assignee: val })}
                      className="inline-flex min-h-11 shrink-0 cursor-pointer items-center whitespace-nowrap rounded-full bg-surface-container px-3 text-xs font-medium text-foreground transition-colors duration-150 hover:bg-surface-container-high motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary md:min-h-9"
                    >
                      {val}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* 備註 */}
          {expandedField === "remarks" ? (
            <div
              onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                  setExpandedField((cur) => (cur === "remarks" ? null : cur));
                }
              }}
              className="rounded-xl bg-surface-container px-3 py-2 dark:bg-surface-container-high"
            >
              <label htmlFor={`${idPrefix}-remarks`} className="sr-only">
                {isEn ? "Remarks" : "備註"}
              </label>
              <textarea
                ref={remarksInputRef}
                id={`${idPrefix}-remarks`}
                rows={3}
                value={draft.remarks}
                placeholder={isEn ? "Remarks" : "備註"}
                onChange={(e) => patchDraft({ remarks: e.target.value })}
                className="w-full scroll-mb-24 resize-none rounded-lg bg-transparent text-base text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary md:text-sm"
              />
            </div>
          ) : hasRemarks ? (
            <button
              type="button"
              data-testid="schedule-row-remarks"
              onClick={() => openAndFocusField("remarks")}
              className="flex min-h-11 w-full cursor-pointer items-start gap-2 rounded-xl bg-surface-container/60 px-3 py-2.5 text-left text-sm text-fg-secondary transition-colors duration-150 hover:bg-surface-container motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
            >
              <StickyNote className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="line-clamp-2 whitespace-pre-line leading-snug">{draft.remarks}</span>
            </button>
          ) : null}

          {/* 展開中的分類 */}
          {expandedField === "color" && (
            <div
              role="group"
              aria-label={isEn ? "Tag Color" : "分類標記"}
              className="no-scrollbar flex items-center gap-1.5 overflow-x-auto py-0.5"
            >
              {SCHEDULE_COLOR_OPTIONS.map((option) => {
                const selected = draft.color === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    aria-pressed={selected}
                    onPointerDown={keepKeyboardOnTap}
                    onClick={() => {
                      markTouched("color");
                      patchDraft({ color: option.value as ScheduleHighlightColor });
                      setExpandedField(null);
                    }}
                    className={cn(
                      "inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-xs font-semibold transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary md:min-h-9",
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
          )}

          {/* 細項 */}
          {expandedField === "subitems" ? (
            <div className="space-y-2 rounded-2xl bg-surface-container/50 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-muted-foreground">
                  {isEn ? "Sub-items" : "細項 / Walk 轉場"}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={addSubItem}
                    className="inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-full bg-surface-container-high px-3 text-xs font-semibold text-foreground transition-opacity duration-150 hover:bg-surface-container-hover active:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary motion-reduce:transition-none md:min-h-9"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{isEn ? "Add" : "新增"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setExpandedField(null)}
                    className="inline-flex min-h-11 cursor-pointer items-center rounded-full bg-surface-container px-3 text-xs font-semibold text-muted-foreground transition-opacity duration-150 hover:bg-surface-container-high active:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary motion-reduce:transition-none md:min-h-9"
                  >
                    {isEn ? "Done" : "收合"}
                  </button>
                </div>
              </div>

              {subItems.map((sub) => (
                <div key={sub.id} className="space-y-2 rounded-xl bg-background/70 p-2.5">
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      aria-label={isEn ? "Sub-item title" : "細項名稱"}
                      value={sub.title}
                      onChange={(e) => updateSubItem(sub.id, { title: e.target.value })}
                      placeholder={isEn ? "Sub-item title (e.g. Walk)" : "細項名稱（例如 Walk）"}
                      className="h-11 min-w-0 flex-1 scroll-mb-24 rounded-lg bg-surface-container px-2.5 text-base text-foreground focus:outline-none focus:ring-2 focus:ring-tonal-primary md:h-9 md:text-sm dark:bg-surface-container-high"
                    />
                    <button
                      type="button"
                      onClick={() => removeSubItem(sub.id)}
                      aria-label={isEn ? "Remove sub-item" : "刪除細項"}
                      className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-lg text-rose-600 transition-opacity duration-150 hover:bg-rose-500/10 active:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary motion-reduce:transition-none md:h-9 md:w-9 dark:text-rose-400"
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
                      className="h-11 scroll-mb-24 rounded-lg bg-surface-container px-2.5 text-base text-foreground focus:outline-none focus:ring-2 focus:ring-tonal-primary md:h-9 md:text-sm dark:bg-surface-container-high"
                    />
                    <input
                      type="text"
                      aria-label={isEn ? "Sub-item assignee" : "細項負責人"}
                      value={sub.assignee}
                      onChange={(e) => updateSubItem(sub.id, { assignee: e.target.value })}
                      placeholder={isEn ? "Assignee" : "負責人"}
                      className="h-11 scroll-mb-24 rounded-lg bg-surface-container px-2.5 text-base text-foreground focus:outline-none focus:ring-2 focus:ring-tonal-primary md:h-9 md:text-sm dark:bg-surface-container-high"
                    />
                  </div>
                  <input
                    type="text"
                    aria-label={isEn ? "Sub-item remarks" : "細項備註"}
                    value={sub.remarks}
                    onChange={(e) => updateSubItem(sub.id, { remarks: e.target.value })}
                    placeholder={isEn ? "Remarks / cue" : "備註 / 轉場提示"}
                    className="h-11 w-full scroll-mb-24 rounded-lg bg-surface-container px-2.5 text-base text-foreground focus:outline-none focus:ring-2 focus:ring-tonal-primary md:h-9 md:text-sm dark:bg-surface-container-high"
                  />
                </div>
              ))}
            </div>
          ) : hasSubItems ? (
            <button
              type="button"
              data-testid="schedule-row-subitems"
              onClick={() => setExpandedField("subitems")}
              className="flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-xl bg-surface-container/60 px-3 text-left text-sm text-foreground transition-colors duration-150 hover:bg-surface-container motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
            >
              <List className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              <span className="truncate">
                {isEn
                  ? `${subItems.length} sub-item${subItems.length === 1 ? "" : "s"} · ${subItems[0].title || "Sub-item"}`
                  : `細項 ${subItems.length} 筆 · ${subItems[0].title || "未命名"}`}
              </span>
            </button>
          ) : null}

          {/* 已開啟的進階設定與闖關連結：留在第一屏可見，不默默隱藏 */}
          {(draft.isPinned || draft.isFlexible || isRotation || linkedTable) && (
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              {draft.isPinned && (
                <button
                  type="button"
                  onClick={() => {
                    setExpandedField(null);
                    setMoreOpen(true);
                  }}
                  className="inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-full bg-amber-500/15 px-3 text-xs font-semibold text-amber-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary md:min-h-9 dark:text-amber-200"
                >
                  <Anchor className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{isEn ? "Fixed time" : "時間固定不動"}</span>
                </button>
              )}
              {draft.isFlexible && (
                <button
                  type="button"
                  onClick={() => {
                    setExpandedField(null);
                    setMoreOpen(true);
                  }}
                  className="inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-full bg-sky-500/15 px-3 text-xs font-semibold text-sky-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary md:min-h-9 dark:text-sky-200"
                >
                  <Waves className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{isEn ? "Flexible time" : "可以縮短的彈性時間"}</span>
                </button>
              )}
              {linkedTable ? (
                <Link
                  href="/admin?tab=tables"
                  className="inline-flex min-h-11 items-center gap-1 rounded-full bg-tonal-ok-soft px-3 text-xs font-semibold text-tonal-on-ok-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary md:min-h-9"
                >
                  <Flag className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{linkedTable.title}</span>
                  <ArrowRight className="h-3 w-3 shrink-0" aria-hidden="true" />
                </Link>
              ) : isRotation ? (
                !isNew ? (
                  <Link
                    href={`/admin?tab=tables&openWizard=1&slotId=${encodeURIComponent(draft.id)}&dayId=${encodeURIComponent(day.id)}`}
                    className="inline-flex min-h-11 items-center gap-1 rounded-full bg-tonal-primary-soft px-3 text-xs font-semibold text-tonal-on-primary-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary md:min-h-9"
                  >
                    <Flag className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{isEn ? "Create Table" : "一鍵排關"}</span>
                    <ArrowRight className="h-3 w-3 shrink-0" aria-hidden="true" />
                  </Link>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setExpandedField(null);
                      setMoreOpen(true);
                    }}
                    className="inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-full bg-tonal-primary-soft px-3 text-xs font-semibold text-tonal-on-primary-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary md:min-h-9"
                  >
                    <Flag className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{isEn ? "Rotation slot" : "闖關時段"}</span>
                  </button>
                )
              ) : null}
            </div>
          )}
        </div>

        {/* 未填欄位的新增膠囊 + 更多 */}
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          {!hasLocation && expandedField !== "location" && (
            <button
              type="button"
              data-testid="schedule-add-location"
              onClick={() => openAndFocusField("location")}
              className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full bg-surface-container px-3 text-xs font-medium text-fg-secondary transition-colors duration-150 hover:bg-surface-container-high motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary md:min-h-9"
            >
              <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{isEn ? "Location" : "地點"}</span>
            </button>
          )}
          {!hasAssignee && expandedField !== "assignee" && (
            <button
              type="button"
              data-testid="schedule-add-assignee"
              onClick={() => openAndFocusField("assignee")}
              className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full bg-surface-container px-3 text-xs font-medium text-fg-secondary transition-colors duration-150 hover:bg-surface-container-high motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary md:min-h-9"
            >
              <User className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{isEn ? "Assignee" : "負責人"}</span>
            </button>
          )}
          {!hasRemarks && expandedField !== "remarks" && (
            <button
              type="button"
              data-testid="schedule-add-remarks"
              onClick={() => openAndFocusField("remarks")}
              className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full bg-surface-container px-3 text-xs font-medium text-fg-secondary transition-colors duration-150 hover:bg-surface-container-high motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary md:min-h-9"
            >
              <StickyNote className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{isEn ? "Remarks" : "備註"}</span>
            </button>
          )}
          {!hasColor && expandedField !== "color" && (
            <button
              type="button"
              data-testid="schedule-add-color"
              onClick={() => setExpandedField("color")}
              className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full bg-surface-container px-3 text-xs font-medium text-fg-secondary transition-colors duration-150 hover:bg-surface-container-high motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary md:min-h-9"
            >
              <Palette className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{isEn ? "Tag" : "分類"}</span>
            </button>
          )}
          {!hasSubItems && expandedField !== "subitems" && (
            <button
              type="button"
              data-testid="schedule-add-subitems"
              onClick={() => {
                addSubItem();
                setExpandedField("subitems");
              }}
              className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full bg-surface-container px-3 text-xs font-medium text-fg-secondary transition-colors duration-150 hover:bg-surface-container-high motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary md:min-h-9"
            >
              <List className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{isEn ? "Sub-items" : "細項"}</span>
            </button>
          )}
          <button
            type="button"
            data-testid="schedule-add-more"
            aria-expanded={moreOpen}
            onClick={() => {
              setExpandedField(null);
              setMoreOpen((prev) => !prev);
            }}
            className={cn(
              "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary md:min-h-9",
              moreOpen
                ? "bg-surface-container-high text-foreground"
                : "bg-surface-container text-fg-secondary hover:bg-surface-container-high",
            )}
          >
            <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{isEn ? "More" : "更多"}</span>
            {moreOpen ? (
              <ChevronUp className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            )}
          </button>
        </div>

        {/* 更多（預設收合）：時間固定、彈性時間、闖關設定、搬移到其他天 */}
        {moreOpen && (
          <div className="space-y-3 rounded-2xl bg-surface-container/60 p-3.5">
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => patchDraft({ isPinned: !draft.isPinned })}
                aria-pressed={Boolean(draft.isPinned)}
                className={cn(
                  "flex min-h-11 w-full cursor-pointer items-start gap-2.5 rounded-xl px-3 py-2 text-left transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary",
                  draft.isPinned
                    ? "bg-amber-500/20 text-amber-900 dark:text-amber-200"
                    : "bg-background/70 text-foreground hover:bg-surface-container-high",
                )}
              >
                <Anchor className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-semibold">
                    {isEn ? "Fixed time" : "時間固定不動"}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {isEn
                      ? "Won't shift when earlier slots run long or short."
                      : "前面延後或縮短時，這段時間也不會跟著移動。"}
                  </span>
                </span>
              </button>

              <button
                type="button"
                onClick={() => patchDraft({ isFlexible: !draft.isFlexible })}
                aria-pressed={Boolean(draft.isFlexible)}
                className={cn(
                  "flex min-h-11 w-full cursor-pointer items-start gap-2.5 rounded-xl px-3 py-2 text-left transition-colors duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary",
                  draft.isFlexible
                    ? "bg-sky-500/20 text-sky-900 dark:text-sky-200"
                    : "bg-background/70 text-foreground hover:bg-surface-container-high",
                )}
              >
                <Waves className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-semibold">
                    {isEn ? "Flexible time" : "可以縮短的彈性時間"}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {isEn
                      ? "Suggested first to shorten if the schedule runs into a fixed slot."
                      : "時間不夠撞到固定時段時，系統會提醒優先縮短這段。"}
                  </span>
                </span>
              </button>
            </div>

            {/* 闖關設定 */}
            <div className="space-y-2.5 rounded-xl bg-background/70 p-3">
              <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-lg px-1 text-xs font-semibold text-foreground focus-within:ring-2 focus-within:ring-tonal-primary md:min-h-9">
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

              {isRotation && (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div className="space-y-1">
                    <label
                      htmlFor={`${idPrefix}-round-minutes`}
                      className="text-xs text-muted-foreground"
                    >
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
                            roundMinutes:
                              val === "" ? null : Math.max(1, Number(val) || 1),
                          },
                        });
                      }}
                      placeholder="10"
                      className="h-11 w-full scroll-mb-24 rounded-xl md:h-10 bg-surface-container px-3 text-base tabular-nums text-foreground focus:outline-none focus:ring-2 focus:ring-tonal-primary md:text-sm dark:bg-surface-container-high"
                    />
                  </div>
                  <div className="space-y-1">
                    <label
                      htmlFor={`${idPrefix}-whistle-rule`}
                      className="text-xs text-muted-foreground"
                    >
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
                      className="h-11 w-full scroll-mb-24 rounded-xl md:h-10 bg-surface-container px-3 text-base text-foreground focus:outline-none focus:ring-2 focus:ring-tonal-primary md:text-sm dark:bg-surface-container-high"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* 搬移到其他天 */}
            {!isNew && otherDays.length > 0 && (
              <div className="flex items-center gap-2 rounded-xl bg-background/70 p-2.5">
                <FolderOutput
                  className="h-4 w-4 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
                <select
                  aria-label={isEn ? "Move to another day" : "移動到其他天"}
                  value={moveTargetDayId}
                  onChange={(e) => setMoveTargetDayId(e.target.value)}
                  className="h-11 min-w-0 flex-1 scroll-mb-24 rounded-xl bg-surface-container px-2.5 text-base text-foreground focus:outline-none focus:ring-2 focus:ring-tonal-primary md:h-10 md:text-sm dark:bg-surface-container-high"
                >
                  <option value="">
                    {isEn ? "Move to another day..." : "移動到其他天…"}
                  </option>
                  {otherDays.map((target) => (
                    <option key={target.id} value={target.id}>
                      {formatDayOptionLabel(target, allDays, isEn)}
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
                    onRequestMoveDay(next, moveTargetDayId, syncedSlot ?? next);
                    onOpenChange(false);
                  }}
                  className="min-h-11 shrink-0 md:min-h-10"
                >
                  {isEn ? "Move" : "移動"}
                </TonalPillButton>
              </div>
            )}
          </div>
        )}

        {/* 固定在底部：手機隱藏取消按鈕、保留主要動作；桌機保留取消 */}
        <div className="sticky -bottom-2 z-10 -mx-5 flex flex-wrap items-center justify-between gap-2 bg-white px-5 py-3 md:-bottom-6 dark:bg-surface-container">
          {isNew ? (
            <TonalPillButton
              variant="tonal"
              size="md"
              data-testid="schedule-sheet-save-next"
              disabled={!draft.title.trim()}
              onClick={handleSaveAndNext}
              className="min-h-11"
            >
              <ListPlus className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{isEn ? "Add another" : "再加一段"}</span>
            </TonalPillButton>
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
                  const opened = syncedSlot ?? next;
                  onSave(next, opened);
                  onInsertAfter(next, opened);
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
                  onDuplicate(next, syncedSlot ?? next);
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
              className="hidden min-h-11 md:inline-flex"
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
