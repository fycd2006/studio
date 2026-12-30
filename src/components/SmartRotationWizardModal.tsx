"use client"

import React, { useEffect, useMemo, useRef, useState } from "react";
import { m, useReducedMotion } from "framer-motion";
import { attachRotationScrollCue } from "@/components/StationRotationView";
import type { LessonPlan, RotationTableData } from "@/types/plan";
import { generateRotationSchedule, type GeneratedSchedule } from "@/lib/rotation-scheduler";
import { previewRotationSummary } from "@/lib/rotation-health";
import { REST } from "@/lib/rotation-itinerary";
import { CAMP_DAYS } from "@/lib/camp-day";
import {
  MAX_TEAMS,
  MIN_TEAMS,
  defaultTeamCount,
  defaultUnscheduledStationIds,
  lastRotationSetup,
  scheduledStationUsageMap,
  sortCampDays,
  tablesUsingPlans,
} from "@/lib/rotation-setup";
import { ResponsiveSheetDialog, TonalPillButton } from "@/components/ui/studio-primitives";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { AlertTriangle, ArrowLeft, ArrowRight, Check, ChevronDown, Minus, Pencil, Plus, Zap } from "lucide-react";
import { cn, stripHtml } from "@/lib/utils";
import { triggerHaptic } from "@/lib/m3-motion";
import { useAuth } from "@/lib/auth-context";
import { resolveAssigneeWithNickname, splitPersonnel, withPersonnelNames } from "@/lib/plan-personnel";

export interface RotationWizardPreset {
  dayId: string;
  slotId: string;
  day: string;
  title: string;
}

interface SmartRotationWizardModalProps {
  isOpen: boolean;
  onClose: () => void;
  plans: LessonPlan[];
  tables: RotationTableData[];
  onGenerate: (
    schedule: GeneratedSchedule & { scheduleSlotId?: string },
    updatedPlans: Array<{ id: string; location: string; lead: string; assistant: string }>
  ) => Promise<boolean>;
  defaultDay?: string;
  presetFromSlot?: RotationWizardPreset | null;
}

function matchBestCategory(
  slotTitle: string,
  categories: Array<{ id: string; name: string }>,
): string | null {
  const normalized = slotTitle.trim();
  if (!normalized || categories.length === 0) return null;
  const real = categories.filter((c) => c.id !== ALL);
  if (real.length === 0) return null;

  const exact = real.find((c) => c.name === normalized);
  if (exact) return exact.id;

  const contained = real.find((c) => normalized.includes(c.name) || c.name.includes(normalized));
  if (contained) return contained.id;

  const keywordGroups = [
    ["科學闖關", "科學"],
    ["科學實驗", "實驗"],
    ["大地品格", "品格"],
    ["大地遊戲", "大地", "遊戲"],
    ["闖關"],
  ];
  for (const keywords of keywordGroups) {
    if (keywords.some((kw) => normalized.includes(kw))) {
      const hit = real.find((c) => keywords.some((kw) => c.name.includes(kw)));
      if (hit) return hit.id;
    }
  }
  return null;
}

type Step = 1 | 2 | 3;
type StationFields = { location: string; lead: string; assistant: string };

const ALL = "all";
const STEP_TITLES: Record<Step, string> = {
  1: "要排哪個活動？",
  2: "確認關卡和小隊",
  3: "這樣排可以嗎？",
};
const FIELDS = [
  ["location", "地點"],
  ["lead", "主關主"],
  ["assistant", "副關主"],
] as const;
const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary";

const categoryOf = (plan: LessonPlan) => stripHtml(plan.scheduledName) || "未分類";

function defaultTitle(day: string, category: string) {
  const label = category === ALL ? "大地遊戲" : category;
  return `${day} ${label}${/(闖關|遊戲|大賽)$/.test(label) ? "輪轉表" : "闖關表"}`;
}

/** 三步引導：選活動 → 確認關卡和小隊 → 看預覽。排過的活動直接從預覽開始。 */
export function SmartRotationWizardModal({
  isOpen,
  onClose,
  plans,
  tables,
  onGenerate,
  defaultDay = "Day 1",
  presetFromSlot = null,
}: SmartRotationWizardModalProps) {
  const { memberNicknames, nicknameIndex, memberDirectoryReady } = useAuth();

  // null 代表使用者還沒動過，沿用下面推算的預設值；教案晚到或被別人更新時就會自己跟上
  const [pickedStep, setPickedStep] = useState<Step | null>(null);
  const [pickedDay, setPickedDay] = useState<string | null>(null);
  const [pickedCategory, setPickedCategory] = useState<string | null>(null);
  const [pickedTeams, setPickedTeams] = useState<number | null>(null);
  const [pickedStations, setPickedStations] = useState<string[] | null>(null);
  const [pickedRest, setPickedRest] = useState<string[] | null>(null);
  const [pickedTitle, setPickedTitle] = useState("");
  const [edits, setEdits] = useState<Record<string, Partial<StationFields>>>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [syncToPlans, setSyncToPlans] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const bodyRef = useRef<HTMLDivElement>(null);

  const day = pickedDay ?? presetFromSlot?.day ?? defaultDay;
  const usageMap = useMemo(() => scheduledStationUsageMap(tables), [tables]);

  // 同時支援活動組與教學組教案（科學闖關／科學實驗／大地品格／大地遊戲）
  const categories = useMemo(() => {
    const map = new Map<
      string,
      { count: number; scheduledCount: number; days: Set<string>; groups: Set<LessonPlan["category"]> }
    >();
    const allDays = new Set<string>();
    let allScheduledCount = 0;

    for (const plan of plans) {
      const name = categoryOf(plan);
      const usage = usageMap.get(plan.id);
      if (usage) {
        allScheduledCount++;
        for (const d of usage.days) allDays.add(d);
      }
      const existing = map.get(name);
      if (existing) {
        existing.count++;
        if (usage) {
          existing.scheduledCount++;
          for (const d of usage.days) existing.days.add(d);
        }
        existing.groups.add(plan.category);
      } else {
        map.set(name, {
          count: 1,
          scheduledCount: usage ? 1 : 0,
          days: new Set(usage?.days ?? []),
          groups: new Set([plan.category]),
        });
      }
    }
    const list = Array.from(map, ([name, info]) => ({
      id: name,
      name,
      count: info.count,
      scheduledCount: info.scheduledCount,
      unscheduledCount: info.count - info.scheduledCount,
      scheduledDays: sortCampDays(info.days),
      groupLabel: info.groups.size > 1 ? "活動／教學" : info.groups.has("teaching") ? "教學" : "活動",
    }));
    return list.length > 1
      ? [
          ...list,
          {
            id: ALL,
            name: "全部活動",
            count: plans.length,
            scheduledCount: allScheduledCount,
            unscheduledCount: plans.length - allScheduledCount,
            scheduledDays: sortCampDays(allDays),
            groupLabel: "全部",
          },
        ]
      : list;
  }, [plans, usageMap]);

  const presetCategory = useMemo(
    () => (presetFromSlot?.title ? matchBestCategory(presetFromSlot.title, categories) : null),
    [presetFromSlot, categories],
  );
  const category =
    pickedCategory
    ?? presetCategory
    ?? categories.find((c) => c.id !== ALL && c.unscheduledCount > 0 && /闖關|遊戲/.test(c.name))?.id
    ?? categories.find((c) => c.id !== ALL && c.unscheduledCount > 0)?.id
    ?? categories.find((c) => c.id !== ALL && /闖關|遊戲/.test(c.name))?.id
    ?? categories[0]?.id
    ?? ALL;

  const categoryPlans = useMemo(
    () => (category === ALL ? plans : plans.filter((plan) => categoryOf(plan) === category)),
    [plans, category],
  );
  const planIds = useMemo(() => categoryPlans.map((plan) => plan.id), [categoryPlans]);
  const previous = useMemo(() => lastRotationSetup(tables, planIds), [tables, planIds]);
  const alreadyOnDay = useMemo(
    () => tablesUsingPlans(tables, planIds).some((table) => (table.day || "Day 1") === day),
    [tables, planIds, day],
  );

  // 永遠從第 1 步開始；只有從營期總表指定某時段進來時才直達第 2 步
  const step: Step = pickedStep ?? (presetFromSlot && presetCategory ? 2 : 1);
  const teamCount = pickedTeams ?? previous?.teamCount ?? defaultTeamCount(tables);
  const defaultStationIds = useMemo(
    () => defaultUnscheduledStationIds(planIds, usageMap),
    [planIds, usageMap],
  );
  const selectedIds = pickedStations ?? defaultStationIds;
  const fallbackTitle = presetFromSlot?.title?.trim() || defaultTitle(day, category);
  const title = pickedTitle.trim() || fallbackTitle;

  const stations = useMemo(
    () => categoryPlans.map((plan) => {
      const names = withPersonnelNames(plan, memberNicknames, nicknameIndex);
      const saved: StationFields = {
        location: stripHtml(plan.location),
        lead: names.leadMember,
        assistant: names.assistantMember,
      };
      const values = { ...saved, ...edits[plan.id] };
      const unmatched = memberDirectoryReady
        ? splitPersonnel(`${values.lead}、${values.assistant}`).filter(
            (name) => !resolveAssigneeWithNickname({ name, uid: null }, memberNicknames, nicknameIndex).uid,
          )
        : [];
      return {
        id: plan.id,
        category: plan.category,
        name: stripHtml(plan.activityName) || "未命名關卡",
        ...values,
        usage: usageMap.get(plan.id) ?? null,
        unmatched,
        changed: FIELDS.some(([field]) => values[field] !== saved[field]),
      };
    }),
    [categoryPlans, edits, memberDirectoryReady, memberNicknames, nicknameIndex, usageMap],
  );
  const unscheduledStations = useMemo(() => stations.filter((s) => !s.usage), [stations]);
  const scheduledStations = useMemo(() => stations.filter((s) => !!s.usage), [stations]);
  const hasSelectedScheduled = useMemo(
    () => scheduledStations.some((s) => selectedIds.includes(s.id)),
    [scheduledStations, selectedIds],
  );
  const joined = useMemo(() => stations.filter((s) => selectedIds.includes(s.id)), [stations, selectedIds]);

  const summary = previewRotationSummary(teamCount, joined.length);
  const restLimit = summary.restStationsR1;
  const restIds = useMemo(
    () => (pickedRest ?? [])
      .filter((id) => joined.some((s) => s.id === id))
      .slice(0, restLimit),
    [pickedRest, joined, restLimit],
  );

  // 預覽和送出用同一份結果，看到的就是會建立的
  const schedule = useMemo(
    () => (step === 3 && joined.length > 0
      ? generateRotationSchedule({
          tableTitle: title,
          day,
          teamCount,
          firstRoundRestStationIds: restIds,
          stations: joined.map((s) => ({
            planId: s.id, name: s.name, location: s.location, lead: s.lead, assistant: s.assistant,
          })),
        })
      : null),
    [step, title, day, teamCount, restIds, joined],
  );

  const changed = joined.filter((s) => s.changed);
  const reusedCount = joined.filter((s) => !!s.usage).length;
  const missingLocation = joined.filter((s) => !s.location.trim()).length;
  const unmatchedNames = Array.from(new Set(joined.flatMap((s) => s.unmatched)));
  const absent = stations.length - joined.length;

  const renderStationItem = (s: (typeof stations)[number]) => {
    const checked = selectedIds.includes(s.id);
    const editing = checked && editingId === s.id;
    const people = [s.lead, s.assistant].filter((name) => name.trim()).join("、");
    return (
      <li key={s.id} className={cn("rounded-2xl", editing && "bg-surface-container-high")}>
        <div className="flex items-center gap-1">
          <label
            htmlFor={`rotation-station-${s.id}`}
            className="flex min-h-14 min-w-0 flex-1 cursor-pointer items-center gap-3 pl-4 py-1.5"
          >
            <Checkbox
              id={`rotation-station-${s.id}`}
              data-testid={`rotation-station-${s.id}`}
              checked={checked}
              onCheckedChange={() => toggleStation(s.id)}
              className="data-[state=checked]:bg-tonal-primary data-[state=checked]:border-tonal-primary"
            />
            <span className={cn("min-w-0 flex-1", !checked && "opacity-65")}>
              <span className="flex flex-wrap items-center gap-1.5 min-w-0">
                <span className="truncate text-sm font-semibold text-foreground">{s.name}</span>
                <span
                  className={cn(
                    "shrink-0 rounded-full px-2 py-0.5 text-xs font-medium",
                    s.category === "teaching"
                      ? "bg-sky-500/15 text-sky-800 dark:text-sky-200"
                      : "bg-emerald-500/15 text-emerald-800 dark:text-emerald-200",
                  )}
                >
                  {s.category === "teaching" ? "教學" : "活動"}
                </span>
                {s.usage && (
                  <span
                    title={s.usage.tableTitles.join("、")}
                    className="shrink-0 rounded-full bg-surface-container-high px-2 py-0.5 text-xs font-medium tabular-nums text-fg-secondary"
                  >
                    已排 {s.usage.days.join("、")}
                  </span>
                )}
              </span>
              <span className="block truncate text-xs text-muted-foreground">
                {s.location.trim() || (
                  <span className="text-amber-700 dark:text-amber-300">地點待填</span>
                )}
                {" · "}
                {people || "關主待填"}
              </span>
            </span>
          </label>
          {checked && (
            <TonalPillButton
              variant="ghost"
              className="size-11 shrink-0 p-0"
              data-testid={`rotation-edit-${s.id}`}
              aria-expanded={editing}
              aria-label={editing ? `收合「${s.name}」` : `修改「${s.name}」的地點和關主`}
              title={editing ? "收合" : "修改地點和關主"}
              onClick={() => setEditingId(editing ? null : s.id)}
            >
              {editing
                ? <Check className="size-4" aria-hidden="true" />
                : <Pencil className="size-4" aria-hidden="true" />}
            </TonalPillButton>
          )}
        </div>
        {editing && (
          <div className="grid gap-2 px-4 pb-4 pt-1 sm:grid-cols-3">
            {FIELDS.map(([field, label]) => (
              <label key={field} className="space-y-1 text-xs text-muted-foreground">
                {label}
                <Input
                  data-testid={`rotation-${field}-${s.id}`}
                  value={s[field]}
                  onChange={(e) => {
                    const { value } = e.target;
                    setPickedStep(2);
                    setEdits((prev) => ({ ...prev, [s.id]: { ...prev[s.id], [field]: value } }));
                  }}
                  className="h-11 rounded-xl border-none bg-background px-3 text-base text-foreground md:h-10 md:text-sm"
                />
              </label>
            ))}
          </div>
        )}
      </li>
    );
  };

  const goTo = (next: Step) => {
    triggerHaptic();
    setEditingId(null);
    setPickedStep(next);
  };

  // 換步驟後焦點跟著過去，鍵盤和報讀軟體才不會停在已經消失的按鈕上
  const prefersReducedMotion = useReducedMotion();
  const shownStep = useRef(step);
  useEffect(() => {
    if (shownStep.current === step) return;
    shownStep.current = step;
    bodyRef.current?.focus({ preventScroll: true });
    bodyRef.current?.scrollIntoView({ block: "nearest" });
  }, [step]);

  const chooseCategory = (id: string) => {
    triggerHaptic();
    setPickedStep(1);
    if (id === category) return;
    setPickedCategory(id);
    setPickedTeams(null);
    setPickedStations(null);
    setPickedRest(null);
    setPickedTitle("");
  };

  const toggleStation = (id: string) => {
    triggerHaptic();
    setPickedStep(2);
    setPickedStations(selectedIds.includes(id) ? selectedIds.filter((other) => other !== id) : [...selectedIds, id]);
  };

  const toggleRest = (id: string) => {
    triggerHaptic();
    setPickedRest(restIds.includes(id) ? restIds.filter((other) => other !== id) : [...restIds, id]);
  };

  const handleGenerate = async () => {
    if (!schedule || isSubmitting) return;
    triggerHaptic(10);
    setIsSubmitting(true);
    try {
      const updatedPlans = syncToPlans
        ? changed.map(({ id, location, lead, assistant }) => ({ id, location, lead, assistant }))
        : [];
      const payload = presetFromSlot?.slotId
        ? { ...schedule, scheduleSlotId: presetFromSlot.slotId }
        : schedule;
      if (await onGenerate(payload, updatedPlans)) onClose();
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <ResponsiveSheetDialog
      open={isOpen}
      onOpenChange={(open) => !open && onClose()}
      title={STEP_TITLES[step]}
      description={`一鍵排關，第 ${step} 步，共 3 步`}
      maxWidthClass="max-w-lg"
    >
      <div className="flex gap-1.5" role="img" aria-label={`第 ${step} 步，共 3 步`}>
        {([1, 2, 3] as const).map((n) => (
          <span
            key={n}
            className={cn(
              "h-1 flex-1 rounded-full transition-colors duration-150 motion-reduce:transition-none",
              n <= step ? "bg-tonal-primary" : "bg-surface-container-high",
            )}
          />
        ))}
      </div>

      <m.div
        key={step}
        ref={bodyRef}
        tabIndex={-1}
        data-testid={`rotation-step-${step}`}
        initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={
          prefersReducedMotion
            ? { duration: 0 }
            : { duration: 0.16, ease: [0.22, 1, 0.36, 1] }
        }
        className="min-w-0 space-y-4 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary md:-mx-3 md:-my-1 md:max-h-[56vh] md:overflow-y-auto md:px-3 md:py-1"
      >
        {step === 1 && (
          <>
            <div className="grid grid-cols-5 gap-1.5">
              {CAMP_DAYS.map((d) => (
                <button
                  key={d}
                  type="button"
                  data-testid={`rotation-day-${d.replace("Day ", "")}`}
                  aria-pressed={d === day}
                  onClick={() => {
                    triggerHaptic();
                    setPickedStep(1);
                    setPickedDay(d);
                  }}
                  className={cn(
                    "h-11 rounded-2xl text-xs tabular-nums cursor-pointer transition-colors duration-150 motion-reduce:transition-none",
                    FOCUS_RING,
                    d === day
                      ? "bg-tonal-primary-soft font-semibold text-tonal-on-primary-soft"
                      : "bg-surface-container-high text-foreground hover:bg-surface-container-hover",
                  )}
                >
                  {d}
                </button>
              ))}
            </div>
            {categories.length === 0 ? (
              <div className="py-6 text-center text-sm text-muted-foreground">
                還沒有教案。先到教案庫新增教案，再回來排關。
              </div>
            ) : (
              <div className="space-y-1.5">
                {categories.map((c) => {
                  const active = c.id === category;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      data-testid={`rotation-category-${c.id}`}
                      aria-pressed={active}
                      onClick={() => chooseCategory(c.id)}
                      className={cn(
                        "flex min-h-12 w-full items-center gap-2 rounded-2xl px-4 text-left text-sm cursor-pointer transition-colors duration-150 motion-reduce:transition-none",
                        FOCUS_RING,
                        active
                          ? "bg-tonal-primary-soft font-semibold text-tonal-on-primary-soft"
                          : "bg-surface-container-high text-foreground hover:bg-surface-container-hover",
                      )}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate">{c.name}</span>
                        {c.scheduledCount > 0 && (
                          <span className="block truncate text-xs font-normal text-muted-foreground tabular-nums">
                            {c.unscheduledCount > 0
                              ? `共 ${c.count} 關 · 已排 ${c.scheduledDays.join("、")}`
                              : `已排 ${c.scheduledDays.join("、")}`}
                          </span>
                        )}
                      </span>
                      {c.id !== ALL && (
                        <span className="shrink-0 text-xs font-normal text-muted-foreground">{c.groupLabel}</span>
                      )}
                      {c.scheduledCount === 0 ? (
                        <span className="shrink-0 text-xs font-normal tabular-nums">{c.count} 關</span>
                      ) : c.unscheduledCount > 0 ? (
                        <span className="shrink-0 rounded-full bg-amber-500/15 px-2 py-0.5 text-xs font-medium tabular-nums text-amber-800 dark:text-amber-300">
                          剩 {c.unscheduledCount} 關未排
                        </span>
                      ) : (
                        <span className="shrink-0 rounded-full bg-tonal-ok-soft px-2 py-0.5 text-xs font-medium text-tonal-on-ok-soft">
                          已全排
                        </span>
                      )}
                      <Check className={cn("size-4 shrink-0", !active && "invisible")} aria-hidden="true" />
                    </button>
                  );
                })}
              </div>
            )}
          </>
        )}

        {step === 2 && (
          <>
            <div>
              <div className="flex items-center justify-between rounded-2xl bg-surface-container-high py-1.5 pl-4 pr-1.5">
                <span className="text-sm">小隊數</span>
                <div className="flex items-center gap-1">
                  <TonalPillButton
                    variant="ghost"
                    className="size-11 p-0"
                    disabled={teamCount <= MIN_TEAMS}
                    aria-label="減少小隊數"
                    onClick={() => {
                      setPickedStep(2);
                      setPickedTeams(teamCount - 2);
                    }}
                  >
                    <Minus className="size-4" aria-hidden="true" />
                  </TonalPillButton>
                  <span data-testid="rotation-team-count" aria-live="polite" className="w-7 text-center text-base font-semibold tabular-nums">
                    {teamCount}
                  </span>
                  <TonalPillButton
                    variant="ghost"
                    className="size-11 p-0"
                    disabled={teamCount >= MAX_TEAMS}
                    data-testid="rotation-team-more"
                    aria-label="增加小隊數"
                    onClick={() => {
                      setPickedStep(2);
                      setPickedTeams(teamCount + 2);
                    }}
                  >
                    <Plus className="size-4" aria-hidden="true" />
                  </TonalPillButton>
                </div>
              </div>
              <div className="mt-1.5 px-4 text-xs text-muted-foreground">兩隊一組對戰。奇數隊請多加 1 隊，當作輪空</div>
            </div>

            {scheduledStations.length > 0 && unscheduledStations.length === 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-tonal-primary-soft px-4 py-2.5 text-xs text-tonal-on-primary-soft">
                <span className="min-w-0 flex-1 leading-relaxed">
                  這個活動的 {stations.length} 個關卡都已排過。可手動勾選重排，或一次全選。
                </span>
                <TonalPillButton
                  variant="tonal"
                  size="sm"
                  data-testid="rotation-select-all-scheduled"
                  className="h-9 shrink-0 bg-white/80 text-foreground hover:bg-white dark:bg-surface-container dark:text-foreground dark:hover:bg-surface-container-high"
                  onClick={() => {
                    triggerHaptic();
                    setPickedStep(2);
                    setPickedStations(planIds);
                  }}
                >
                  全部勾選
                </TonalPillButton>
              </div>
            )}

            {unscheduledStations.length > 0 && (
              <ul className="space-y-0.5">{unscheduledStations.map(renderStationItem)}</ul>
            )}

            {scheduledStations.length > 0 && (
              <div className="space-y-1.5 pt-1">
                <div className="flex items-center justify-between gap-2 px-4">
                  <div className="min-w-0 text-xs text-muted-foreground tabular-nums">
                    <span className="font-medium text-fg-secondary">
                      已排過的關卡 ({scheduledStations.length})
                    </span>
                    <span className="ml-1.5">已自動略過，可手動勾選重排</span>
                  </div>
                  {hasSelectedScheduled && (
                    <button
                      type="button"
                      onClick={() => {
                        triggerHaptic();
                        setPickedStep(2);
                        setPickedStations(defaultStationIds);
                      }}
                      className={cn(
                        "shrink-0 rounded-full px-2.5 py-1 text-xs font-medium text-tonal-primary hover:bg-tonal-primary-soft cursor-pointer transition-colors motion-reduce:transition-none",
                        FOCUS_RING,
                      )}
                    >
                      略過已排
                    </button>
                  )}
                </div>
                <ul className="space-y-0.5">{scheduledStations.map(renderStationItem)}</ul>
              </div>
            )}
          </>
        )}

        {step === 3 && (
          <>
            <button
              type="button"
              data-testid="rotation-change-activity"
              onClick={() => goTo(1)}
              aria-label="換一個活動或日期"
              title="換一個活動或日期"
              className={cn(
                "-my-1 flex min-h-11 max-w-full items-center gap-2 rounded-full text-sm text-muted-foreground transition-transform duration-150 ease-camp-enter hover:text-foreground motion-safe:active:scale-[0.97] motion-reduce:transition-none cursor-pointer",
                FOCUS_RING,
              )}
            >
              <span className="truncate tabular-nums">
                {day} · {category === ALL ? "全部活動" : category} · {teamCount} 隊 · {joined.length} 關
              </span>
              <Pencil className="size-3.5 shrink-0" aria-hidden="true" />
            </button>

            {schedule ? (
              <>
                <div data-testid="rotation-summary" className="rounded-2xl bg-tonal-primary-soft px-4 py-2.5 text-sm text-tonal-on-primary-soft tabular-nums">
                  <div className="font-semibold">共 {summary.totalRounds} 輪，每隊都會走完 {joined.length} 關</div>
                  {(summary.restRoundsPerTeam > 0 || absent > 0) && (
                    <div className="text-xs">
                      {[
                        summary.restRoundsPerTeam > 0 ? `每隊會休息 ${summary.restRoundsPerTeam} 輪` : "",
                        absent > 0 ? `另有 ${absent} 關沒參加` : "",
                      ].filter(Boolean).join(" · ")}
                    </div>
                  )}
                </div>

                <div
                  ref={attachRotationScrollCue}
                  className="overflow-x-auto overscroll-x-contain rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary"
                  tabIndex={0}
                  role="region"
                  aria-label="闖關表預覽"
                >
                  <table data-testid="rotation-preview" className="w-full border-separate border-spacing-0 text-xs tabular-nums">
                    <thead>
                      <tr>
                        <th scope="col" className="sticky left-0 bg-white dark:bg-surface-container"><span className="sr-only">輪次</span></th>
                        {schedule.stations.map((s) => (
                          <th key={s.id} scope="col" className="min-w-[76px] max-w-[120px] px-2 pb-2 text-center font-semibold">
                            <span className="line-clamp-2">{s.name}</span>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {schedule.rounds.map((round, r) => (
                        <tr key={r} className={r % 2 === 0 ? "bg-surface-container-high" : "bg-white dark:bg-surface-container"}>
                          <th scope="row" className="sticky left-0 whitespace-nowrap bg-inherit px-3 py-2.5 text-left font-medium text-muted-foreground">
                            第 {r + 1} 輪
                          </th>
                          {round.cells.map((cell, i) => (
                            <td key={i} className={cn("whitespace-nowrap px-2 py-2.5 text-center", cell === REST && "text-muted-foreground")}>
                              {cell === REST ? "休息" : cell}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {(missingLocation > 0 ||
                  unmatchedNames.length > 0 ||
                  ((alreadyOnDay || reusedCount > 0) && !isSubmitting)) && (
                  <ul data-testid="rotation-notes" className="space-y-1 text-xs">
                    {[
                      alreadyOnDay && !isSubmitting
                        ? `${day} 已經有這個活動的闖關表。這次會多一張新的，原本的不會動。`
                        : reusedCount > 0 && !isSubmitting
                          ? `其中 ${reusedCount} 關已在其他闖關表排過。這次會建立新表，原本的不會動。`
                          : "",
                      missingLocation > 0 ? `${missingLocation} 關的地點還沒填，可以先排，之後再補。` : "",
                      unmatchedNames.length > 0 ? `成員名單裡找不到：${unmatchedNames.join("、")}。會照原本的文字顯示。` : "",
                    ].filter(Boolean).map((note) => (
                      <li key={note}>
                        <span className="flex gap-1.5 text-amber-700 dark:text-amber-300">
                          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                          {note}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}

                {changed.length > 0 && (
                  <label htmlFor="rotation-sync-plans" className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
                    <Checkbox
                      id="rotation-sync-plans"
                      data-testid="rotation-sync-plans"
                      checked={syncToPlans}
                      onCheckedChange={(value) => setSyncToPlans(value === true)}
                      className="data-[state=checked]:bg-tonal-primary data-[state=checked]:border-tonal-primary"
                    />
                    把 {changed.length} 關改過的地點和關主存回教案
                  </label>
                )}

                <details className="group text-sm">
                  <summary
                    data-testid="rotation-advanced"
                    className={cn(
                      "flex min-h-11 cursor-pointer list-none items-center gap-1.5 rounded-full text-muted-foreground hover:text-foreground [&::-webkit-details-marker]:hidden",
                      FOCUS_RING,
                    )}
                  >
                    進階設定
                    <ChevronDown className="size-4 transition-transform duration-150 group-open:rotate-180 motion-reduce:transition-none" aria-hidden="true" />
                  </summary>
                  <div className="space-y-4 pb-1 pt-1">
                    <label className="block space-y-1 text-xs text-muted-foreground">
                      表格名稱
                      <Input
                        data-testid="rotation-title"
                        value={pickedTitle}
                        placeholder={fallbackTitle}
                        onChange={(e) => setPickedTitle(e.target.value)}
                        className="h-11 rounded-xl border-none bg-surface-container-high px-3 text-base text-foreground md:h-10 md:text-sm"
                      />
                    </label>
                    {restLimit > 0 && (
                      <div className="space-y-2">
                        <div className="text-xs text-muted-foreground tabular-nums">
                          第一輪休息的關卡，最多選 {restLimit} 關，沒選的由系統安排
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {joined.map((s) => {
                            const resting = restIds.includes(s.id);
                            return (
                              <button
                                key={s.id}
                                type="button"
                                data-testid={`rotation-rest-${s.id}`}
                                aria-pressed={resting}
                                disabled={!resting && restIds.length >= restLimit}
                                onClick={() => toggleRest(s.id)}
                                className={cn(
                                  "inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-full px-3.5 text-xs cursor-pointer transition-transform duration-150 motion-safe:enabled:active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none md:min-h-9",
                                  FOCUS_RING,
                                  resting
                                    ? "bg-tonal-primary-soft font-semibold text-tonal-on-primary-soft"
                                    : "bg-surface-container-high text-foreground hover:bg-surface-container-hover",
                                )}
                              >
                                {resting && <Check className="size-3.5 shrink-0" aria-hidden="true" />}
                                <span className="truncate">{s.name}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                </details>
              </>
            ) : (
              <div className="py-6 text-center text-sm text-muted-foreground">還沒有選關卡，請回上一步勾選。</div>
            )}
          </>
        )}
      </m.div>

      <div className="sticky -bottom-2 z-10 flex gap-2 bg-white pb-2 pt-2 dark:bg-surface-container md:static md:pb-0">
        {step > 1 && (
          <TonalPillButton
            variant="tonal"
            className="size-12 shrink-0 p-0"
            data-testid="rotation-back"
            aria-label="上一步"
            title="上一步"
            disabled={isSubmitting}
            onClick={() => goTo((step - 1) as Step)}
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
          </TonalPillButton>
        )}
        {step < 3 ? (
          <TonalPillButton
            variant="primary"
            className="h-12 flex-1"
            data-testid="rotation-next"
            disabled={step === 1 ? categoryPlans.length === 0 : joined.length === 0}
            onClick={() => goTo((step + 1) as Step)}
          >
            <span>{step === 1 ? "下一步" : "看預覽"}</span>
            <ArrowRight className="size-4" aria-hidden="true" />
          </TonalPillButton>
        ) : (
          <TonalPillButton
            variant="primary"
            className="h-12 flex-1"
            data-testid="rotation-generate"
            disabled={isSubmitting || !schedule}
            onClick={handleGenerate}
          >
            <Zap className="size-4 fill-current" aria-hidden="true" />
            <span>{isSubmitting ? "排關中…" : "一鍵排關"}</span>
          </TonalPillButton>
        )}
      </div>
    </ResponsiveSheetDialog>
  );
}
