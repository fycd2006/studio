"use client"

import React, { useState, useMemo, useEffect, useRef } from "react";
import { LessonPlan } from "@/types/plan";
import { generateRotationSchedule, GeneratedSchedule } from "@/lib/rotation-scheduler";
import { previewRotationSummary } from "@/lib/rotation-health";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { TonalPillButton } from "@/components/ui/studio-primitives";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { 
  Zap, 
  MapPin, 
  User, 
  UserPlus, 
  Plus, 
  Minus, 
  Coffee
} from "lucide-react";
import { cn, stripHtml } from "@/lib/utils";
import { useAuth } from "@/lib/auth-context";
import { resolveAssigneeWithNickname, splitPersonnel, withPersonnelNames } from "@/lib/plan-personnel";
import { useTranslation } from "@/lib/i18n-context";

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
  onGenerate: (
    schedule: GeneratedSchedule & { scheduleSlotId?: string },
    updatedPlans: Array<{ id: string; location: string; lead: string; assistant: string }>
  ) => Promise<boolean>;
  defaultDay?: string;
  presetFromSlot?: RotationWizardPreset | null;
}

function matchBestCategory(
  slotTitle: string,
  categories: Array<{ name: string; count: number }>,
): string | null {
  const normalized = slotTitle.trim();
  if (!normalized || categories.length === 0) return null;

  const exact = categories.find((c) => c.name === normalized);
  if (exact) return exact.name;

  const contained = categories.find((c) => normalized.includes(c.name) || c.name.includes(normalized));
  if (contained) return contained.name;

  const keywordGroups = [
    ["科學闖關", "科學"],
    ["科學實驗", "實驗"],
    ["大地品格", "品格"],
    ["大地遊戲", "大地", "遊戲"],
    ["闖關"],
  ];
  for (const keywords of keywordGroups) {
    if (keywords.some((kw) => normalized.includes(kw))) {
      const hit = categories.find((c) => keywords.some((kw) => c.name.includes(kw)));
      if (hit) return hit.name;
    }
  }
  return null;
}

interface StationItemState {
  planId: string;
  category: LessonPlan["category"];
  checked: boolean;
  name: string;
  location: string;
  lead: string;
  assistant: string;
  originalLocation: string;
  originalLead: string;
  originalAssistant: string;
}

export function SmartRotationWizardModal({
  isOpen,
  onClose,
  plans,
  onGenerate,
  defaultDay = "Day 1",
  presetFromSlot = null,
}: SmartRotationWizardModalProps) {
  const { t } = useTranslation();
  const { memberNicknames, nicknameIndex, memberDirectoryReady } = useAuth();
  const [day, setDay] = useState(presetFromSlot?.day || defaultDay);
  const [teamCount, setTeamCount] = useState(4);
  const [targetStationCount, setTargetStationCount] = useState(3);
  const [firstRoundRestPlanIds, setFirstRoundRestPlanIds] = useState<string[]>([]);
  const [syncToPlans, setSyncToPlans] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Category stats (include BOTH activity and teaching plans)
  const categoryStats = useMemo(() => {
    const map = new Map<string, { count: number; groups: Set<LessonPlan["category"]> }>();
    let totalCount = 0;
    plans.forEach((p) => {
      totalCount++;
      const cat = stripHtml(p.scheduledName) || "未分類";
      const existing = map.get(cat);
      if (existing) {
        existing.count++;
        existing.groups.add(p.category);
      } else {
        map.set(cat, { count: 1, groups: new Set([p.category]) });
      }
    });
    return {
      totalCount,
      categories: Array.from(map.entries()).map(([name, info]) => ({
        name,
        count: info.count,
        groupLabel: info.groups.size > 1 ? "活動／教學" : info.groups.has("teaching") ? "教學" : "活動",
      })),
    };
  }, [plans]);

  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const hasInitializedCategory = useRef(false);
  const [tableTitle, setTableTitle] = useState(presetFromSlot?.title || `${day} 大地遊戲闖關表`);
  const [titleTouched, setTitleTouched] = useState(Boolean(presetFromSlot?.title));

  useEffect(() => {
    if (!isOpen) {
      hasInitializedCategory.current = false;
      return;
    }
    if (!hasInitializedCategory.current) {
      setDay(presetFromSlot?.day || defaultDay);
      if (presetFromSlot?.title?.trim()) {
        setTableTitle(presetFromSlot.title.trim());
        setTitleTouched(true);
      } else {
        setTitleTouched(false);
      }
      if (categoryStats.categories.length > 0) {
        const matched = presetFromSlot?.title
          ? matchBestCategory(presetFromSlot.title, categoryStats.categories)
          : null;
        const preferred =
          matched
            ? categoryStats.categories.find((c) => c.name === matched)
            : categoryStats.categories.find((c) => c.name.includes("闖關") || c.name.includes("遊戲")) ||
              categoryStats.categories[0];
        if (preferred) setSelectedCategory(preferred.name);
        hasInitializedCategory.current = true;
      }
    }
  }, [categoryStats.categories, isOpen, presetFromSlot, defaultDay]);

  useEffect(() => {
    if (!isOpen) {
      setTitleTouched(false);
      return;
    }
    if (titleTouched) return;
    const catLabel = selectedCategory === "all" ? "大地遊戲" : selectedCategory;
    const suffix = catLabel.endsWith("闖關") || catLabel.endsWith("遊戲") || catLabel.endsWith("大賽") ? "輪轉表" : "闖關表";
    setTableTitle(`${day} ${catLabel}${suffix}`);
  }, [day, selectedCategory, isOpen, titleTouched]);

  const filteredPlans = useMemo(() => {
    if (selectedCategory === "all") return plans;
    return plans.filter((p) => (stripHtml(p.scheduledName) || "未分類") === selectedCategory);
  }, [plans, selectedCategory]);

  const [stationItems, setStationItems] = useState<StationItemState[]>([]);
  const initializedCategoryRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      initializedCategoryRef.current = null;
      setSyncToPlans(true);
      return;
    }

    const buildItem = (p: LessonPlan, idx: number): StationItemState => {
      const { leadMember: lead, assistantMember: assistant } = withPersonnelNames(p, memberNicknames, nicknameIndex);
      const loc = stripHtml(p.location);
      return {
        planId: p.id,
        category: p.category,
        checked: idx < 3,
        name: stripHtml(p.activityName) || "未命名關卡",
        location: loc,
        lead,
        assistant,
        originalLocation: loc,
        originalLead: lead,
        originalAssistant: assistant,
      };
    };

    if (initializedCategoryRef.current !== selectedCategory) {
      setStationItems(filteredPlans.map(buildItem));
      setTargetStationCount(Math.min(3, Math.max(1, filteredPlans.length)));
      initializedCategoryRef.current = selectedCategory;
      return;
    }

    // Preserve already-typed wizard inputs when the member directory finishes loading or plans refresh.
    const plansById = new Map(filteredPlans.map((p) => [p.id, p]));
    setStationItems((prev) => {
      const existingIds = new Set(prev.map((item) => item.planId));
      const merged = prev
        .filter((item) => plansById.has(item.planId))
        .map((item) => {
          const plan = plansById.get(item.planId)!;
          const { leadMember: nextLead, assistantMember: nextAssistant } = withPersonnelNames(
            plan,
            memberNicknames,
            nicknameIndex,
          );
          const nextLoc = stripHtml(plan.location);
          const locDirty = item.location !== item.originalLocation;
          const leadDirty = item.lead !== item.originalLead;
          const assistantDirty = item.assistant !== item.originalAssistant;
          return {
            ...item,
            name: stripHtml(plan.activityName) || "未命名關卡",
            location: locDirty ? item.location : nextLoc,
            lead: leadDirty ? item.lead : nextLead,
            assistant: assistantDirty ? item.assistant : nextAssistant,
            originalLocation: nextLoc,
            originalLead: nextLead,
            originalAssistant: nextAssistant,
          };
        });
      const added = filteredPlans
        .filter((p) => !existingIds.has(p.id))
        .map((p) => ({ ...buildItem(p, merged.length), checked: false }));
      return [...merged, ...added];
    });
  }, [filteredPlans, isOpen, selectedCategory, memberNicknames, nicknameIndex]);

  const getUnmatchedNames = (raw: string): string[] => {
    if (!memberDirectoryReady || !raw.trim()) return [];
    return splitPersonnel(raw).filter((name) => {
      const resolved = resolveAssigneeWithNickname({ name, uid: null }, memberNicknames, nicknameIndex);
      return !resolved.uid;
    });
  };

  const checkedStations = useMemo(() => stationItems.filter((s) => s.checked), [stationItems]);
  const checkedCount = checkedStations.length;
  const summary = useMemo(
    () => previewRotationSummary(teamCount, checkedCount),
    [teamCount, checkedCount],
  );
  const maxRestCount = summary.restStationsR1;

  // Sync and limit firstRoundRestPlanIds
  useEffect(() => {
    setFirstRoundRestPlanIds((prev) => {
      const validCheckedIds = new Set(stationItems.filter((s) => s.checked).map((s) => s.planId));
      const filtered = prev.filter((id) => validCheckedIds.has(id));
      if (filtered.length > maxRestCount) {
        return filtered.slice(0, maxRestCount);
      }
      return filtered;
    });
  }, [stationItems, maxRestCount]);

  const handleToggleRestStation = (planId: string) => {
    setFirstRoundRestPlanIds((prev) => {
      if (prev.includes(planId)) {
        return prev.filter((id) => id !== planId);
      }
      if (prev.length >= maxRestCount) {
        return prev;
      }
      return [...prev, planId];
    });
  };

  const handleStationCountChange = (count: number) => {
    setTargetStationCount(count);
    setStationItems((prev) => {
      const currentChecked = prev.filter((item) => item.checked).length;
      if (count === currentChecked) return prev;
      if (count > currentChecked) {
        let need = count - currentChecked;
        return prev.map((item) => {
          if (!item.checked && need > 0) {
            need--;
            return { ...item, checked: true };
          }
          return item;
        });
      }
      let toUncheck = currentChecked - count;
      const next = [...prev];
      for (let i = next.length - 1; i >= 0 && toUncheck > 0; i--) {
        if (next[i].checked) {
          next[i] = { ...next[i], checked: false };
          toUncheck--;
        }
      }
      return next;
    });
  };

  const handleStationFieldChange = (index: number, field: "name" | "location" | "lead" | "assistant", value: string) => {
    setStationItems((prev) => {
      const next = [...prev];
      next[index] = { ...next[index], [field]: value };
      return next;
    });
  };

  const handleToggleCheck = (index: number) => {
    setStationItems((prev) => {
      const next = [...prev];
      next[index] = { ...next[index], checked: !next[index].checked };
      setTargetStationCount(next.filter((s) => s.checked).length);
      return next;
    });
  };

  const handleGenerate = async () => {
    const checked = stationItems.filter((s) => s.checked);
    if (checked.length === 0) return;
    setIsSubmitting(true);
    try {
      const baseSchedule = generateRotationSchedule({
        tableTitle,
        day,
        teamCount,
        firstRoundRestStationIds: firstRoundRestPlanIds,
        stations: checked.map((s) => ({
          planId: s.planId, name: s.name, location: s.location, lead: s.lead, assistant: s.assistant,
        })),
      });
      const schedule = presetFromSlot?.slotId
        ? { ...baseSchedule, scheduleSlotId: presetFromSlot.slotId }
        : baseSchedule;
      const updatedPlans = syncToPlans
        ? checked
            .filter((s) => s.location !== s.originalLocation || s.lead !== s.originalLead || s.assistant !== s.originalAssistant)
            .map((s) => ({ id: s.planId, location: s.location, lead: s.lead, assistant: s.assistant }))
        : [];
      if (await onGenerate(schedule, updatedPlans)) onClose();
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-xl max-h-[85vh] flex flex-col p-0 overflow-hidden rounded-[28px] border-none bg-surface-container shadow-2xl">
        {/* ── Header ── */}
        <DialogHeader className="px-6 pt-5 pb-3">
          <DialogTitle className="text-base font-semibold text-foreground flex items-center gap-2">
            <Zap className="w-4 h-4 text-tonal-primary" aria-hidden="true" />
            <span>智能排關</span>
            <span className="text-xs text-muted-foreground font-normal tabular-nums">
              {checkedCount} 關 · {teamCount} 隊
            </span>
          </DialogTitle>
          <DialogDescription className="sr-only">
            自動排定闖關輪轉表
          </DialogDescription>
        </DialogHeader>

        <div className="border-t border-foreground/[0.08]" />

        {/* ── Body ── */}
        <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4 no-scrollbar">

          {/* Parameters Row */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {/* Day */}
            <div className="space-y-1">
              <span className="text-xs font-medium text-muted-foreground">天數</span>
              <Select value={day} onValueChange={setDay}>
                <SelectTrigger className="h-9 rounded-full text-xs bg-surface-container-high border-none text-foreground cursor-pointer">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {["Day 1", "Day 2", "Day 3", "Day 4", "Day 5"].map((d) => (
                    <SelectItem key={d} value={d} className="text-xs">{d}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Category */}
            <div className="space-y-1">
              <span className="text-xs font-medium text-muted-foreground">教案類型</span>
              <Select value={selectedCategory} onValueChange={setSelectedCategory}>
                <SelectTrigger className="h-9 rounded-full text-xs bg-surface-container-high border-none text-foreground cursor-pointer">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all" className="text-xs">全部 ({categoryStats.totalCount})</SelectItem>
                  {categoryStats.categories.map((c) => (
                    <SelectItem key={c.name} value={c.name} className="text-xs">
                      {c.name}（{c.groupLabel} · {c.count}）
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* Team Count */}
            <div className="space-y-1">
              <span className="text-xs font-medium text-muted-foreground">小隊數</span>
              <div className="flex items-center gap-1">
                <TonalPillButton
                  variant="tonal"
                  size="icon"
                  className="h-9 w-8 shrink-0"
                  disabled={teamCount <= 2}
                  aria-label="減少小隊數"
                  onClick={() => setTeamCount((prev) => Math.max(2, prev - 2))}
                >
                  <Minus className="w-3.5 h-3.5" aria-hidden="true" />
                </TonalPillButton>
                <div className="flex-1 text-center text-xs font-semibold tabular-nums py-2 bg-surface-container-high rounded-full text-foreground">
                  {teamCount}
                </div>
                <TonalPillButton
                  variant="tonal"
                  size="icon"
                  className="h-9 w-8 shrink-0"
                  disabled={teamCount >= 16}
                  aria-label="增加小隊數"
                  onClick={() => setTeamCount((prev) => prev + 2)}
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                </TonalPillButton>
              </div>
            </div>

            {/* Station Count */}
            <div className="space-y-1">
              <span className="text-xs font-medium text-muted-foreground">關卡數</span>
              <Select
                value={String(checkedCount || targetStationCount)}
                onValueChange={(val) => handleStationCountChange(parseInt(val, 10))}
              >
                <SelectTrigger className="h-9 rounded-full text-xs bg-surface-container-high border-none text-foreground cursor-pointer">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Array.from({ length: 12 }, (_, i) => i + 1).map((num) => (
                    <SelectItem key={num} value={String(num)} disabled={num > stationItems.length} className="text-xs">
                      {num} 關
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <p className="text-xs text-muted-foreground -mt-2">
            奇數小隊請多加 1 隊當輪空隊
          </p>

          {/* Quiet Live Preview Summary */}
          {summary.totalRounds > 0 && (
            <div className="rounded-2xl bg-surface-container-high/70 px-4 py-2.5 text-center text-xs font-semibold tabular-nums text-foreground">
              {summary.totalRounds} 輪 · 每輪開 {summary.openPerRound} 關（{summary.openPerRound * 2} 隊對抗）·{" "}
              {summary.restRoundsPerTeam > 0 ? `每隊休 ${summary.restRoundsPerTeam} 輪` : "無輪休"}
              {summary.restTeamsPerRound > 0 ? ` · 每輪 ${summary.restTeamsPerRound} 隊輪空` : ""}
            </div>
          )}

          {/* Table Title */}
          <Input
            value={tableTitle}
            onChange={(e) => {
              setTitleTouched(true);
              setTableTitle(e.target.value);
            }}
            className="h-9 rounded-full text-xs bg-surface-container-high border-none text-foreground px-4"
            placeholder="闖關表標題"
          />

          {/* ── 第一輪輪空選擇 ── */}
          {maxRestCount > 0 && (
            <div className="rounded-2xl bg-surface-container-high/70 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <Coffee className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                  <span className="text-xs font-semibold text-foreground">第一輪輪空關卡</span>
                  <span className="text-xs text-muted-foreground">
                    自由指定第 1 輪休息關卡
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {firstRoundRestPlanIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setFirstRoundRestPlanIds([])}
                      className="min-h-9 px-2 text-xs text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                    >
                      清空
                    </button>
                  )}
                  <span
                    className={cn(
                      "text-xs px-2.5 py-0.5 rounded-full font-medium tabular-nums transition-colors",
                      firstRoundRestPlanIds.length >= maxRestCount
                        ? "bg-amber-500/15 text-amber-800 dark:text-amber-200"
                        : "bg-surface-container text-muted-foreground",
                    )}
                  >
                    已選 {firstRoundRestPlanIds.length} / 上限 {maxRestCount} 關
                    {firstRoundRestPlanIds.length >= maxRestCount && " (已達上限)"}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5 pt-0.5">
                {checkedStations.map((item, idx) => {
                  const isResting = firstRoundRestPlanIds.includes(item.planId);
                  const isLimitReached = firstRoundRestPlanIds.length >= maxRestCount;
                  const isDisabled = !isResting && isLimitReached;

                  return (
                    <button
                      key={item.planId}
                      type="button"
                      disabled={isDisabled}
                      onClick={() => handleToggleRestStation(item.planId)}
                      className={cn(
                        "min-h-10 text-xs px-3 py-2 rounded-full transition-colors flex items-center gap-1.5 text-left",
                        isResting
                          ? "bg-amber-500/20 text-amber-900 dark:text-amber-100 font-medium cursor-pointer"
                          : isDisabled
                            ? "opacity-40 bg-surface-container text-muted-foreground cursor-not-allowed"
                            : "bg-surface-container hover:bg-surface-container-hover text-foreground cursor-pointer",
                      )}
                      title={isDisabled ? `已達第一輪輪空上限 (${maxRestCount} 關)` : undefined}
                    >
                      <span className="tabular-nums font-semibold opacity-70">{idx + 1}</span>
                      <span className="truncate max-w-[130px]">{item.name}</span>
                      <span className={cn("text-xs shrink-0", isResting ? "font-semibold" : "text-muted-foreground")}>
                        {isResting ? "輪空" : "出賽"}
                      </span>
                    </button>
                  );
                })}
              </div>
              <p className="text-xs text-muted-foreground">
                {firstRoundRestPlanIds.length === 0
                  ? `* 未選取時，系統將自動指定後續 ${maxRestCount} 關輪休。`
                  : firstRoundRestPlanIds.length < maxRestCount
                    ? `* 尚可指定 ${maxRestCount - firstRoundRestPlanIds.length} 關，未指定名額由系統自動指派。`
                    : `* 已選滿 ${maxRestCount} 關，第一輪由上述標記關卡輪空休息。`}
              </p>
            </div>
          )}

          {/* ── Stations Checklist ── */}
          <div className="space-y-2">
            {stationItems.length === 0 ? (
              <div className="p-6 text-center rounded-2xl bg-surface-container-high/60">
                <p className="text-xs text-muted-foreground">此分類無教案</p>
              </div>
            ) : (
              stationItems.map((item, idx) => {
                const hasChanges =
                  item.location !== item.originalLocation ||
                  item.lead !== item.originalLead ||
                  item.assistant !== item.originalAssistant;

                return (
                  <div
                    key={item.planId}
                    className={cn(
                      "rounded-2xl p-3.5 transition-opacity duration-150 motion-reduce:transition-none",
                      item.checked
                        ? "bg-surface-container-high"
                        : "opacity-45 bg-surface-container-high/50",
                    )}
                  >
                    <div className="flex items-center gap-2.5">
                      <Checkbox
                        id={`s-${item.planId}`}
                        checked={item.checked}
                        onCheckedChange={() => handleToggleCheck(idx)}
                        className="rounded-md data-[state=checked]:bg-tonal-primary data-[state=checked]:border-tonal-primary"
                      />
                      <label htmlFor={`s-${item.planId}`} className="text-xs font-semibold text-foreground cursor-pointer truncate flex-1">
                        {item.name}
                      </label>
                      <span
                        className={cn(
                          "shrink-0 rounded-full px-2 py-0.5 text-xs font-medium",
                          item.category === "teaching"
                            ? "bg-sky-500/15 text-sky-800 dark:text-sky-200"
                            : "bg-emerald-500/15 text-emerald-800 dark:text-emerald-200",
                        )}
                      >
                        {item.category === "teaching" ? "教學" : "活動"}
                      </span>
                      {item.checked && firstRoundRestPlanIds.includes(item.planId) && (
                        <span className="text-xs px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-800 dark:text-amber-200 font-semibold">
                          第 1 輪輪空
                        </span>
                      )}
                      {hasChanges && item.checked && (
                        <span className="text-xs text-emerald-700 dark:text-emerald-300 font-medium">已修改</span>
                      )}
                    </div>

                    {item.checked && (() => {
                      const unmatchedLead = getUnmatchedNames(item.lead);
                      const unmatchedAssistant = getUnmatchedNames(item.assistant);
                      return (
                        <div className="space-y-1.5 mt-2.5 pt-2.5 border-t border-foreground/[0.08]">
                          <div className="grid grid-cols-3 gap-2">
                            <div className="space-y-1">
                              <span className="text-xs text-muted-foreground flex items-center gap-1">
                                <MapPin className="w-3 h-3" aria-hidden="true" />地點
                              </span>
                              <Input
                                data-testid={`rotation-location-${item.planId}`}
                                value={item.location}
                                onChange={(e) => handleStationFieldChange(idx, "location", e.target.value)}
                                placeholder="地點"
                                className={cn(
                                  "h-8 text-xs rounded-full bg-background border-none px-3",
                                  item.location !== item.originalLocation && "ring-1 ring-emerald-500/60",
                                )}
                              />
                            </div>
                            <div className="space-y-1">
                              <span className="text-xs text-tonal-primary flex items-center gap-1">
                                <User className="w-3 h-3" aria-hidden="true" />主關主
                              </span>
                              <Input
                                value={item.lead}
                                onChange={(e) => handleStationFieldChange(idx, "lead", e.target.value)}
                                placeholder="負責人"
                                className={cn(
                                  "h-8 text-xs rounded-full bg-background border-none px-3",
                                  item.lead !== item.originalLead && "ring-1 ring-emerald-500/60",
                                )}
                              />
                            </div>
                            <div className="space-y-1">
                              <span className="text-xs text-muted-foreground flex items-center gap-1">
                                <UserPlus className="w-3 h-3" aria-hidden="true" />副關主
                              </span>
                              <Input
                                value={item.assistant}
                                onChange={(e) => handleStationFieldChange(idx, "assistant", e.target.value)}
                                placeholder="副手"
                                className={cn(
                                  "h-8 text-xs rounded-full bg-background border-none px-3",
                                  item.assistant !== item.originalAssistant && "ring-1 ring-emerald-500/60",
                                )}
                              />
                            </div>
                          </div>
                          {(unmatchedLead.length > 0 || unmatchedAssistant.length > 0) && (
                            <p className="text-xs leading-snug text-amber-700 dark:text-amber-300">
                              未配對到成員：
                              {[
                                unmatchedLead.length > 0 ? `主關主 ${unmatchedLead.join("、")}` : "",
                                unmatchedAssistant.length > 0 ? `副關主 ${unmatchedAssistant.join("、")}` : "",
                              ].filter(Boolean).join(" / ")}
                              （仍會以純文字保留）
                            </p>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* ── Footer ── */}
        <div className="border-t border-foreground/[0.08]" />
        <div className="px-6 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <label
            htmlFor="rotation-sync-plans"
            className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer select-none"
          >
            <Checkbox
              id="rotation-sync-plans"
              data-testid="rotation-sync-plans"
              checked={syncToPlans}
              onCheckedChange={(checked) => setSyncToPlans(checked === true)}
              className="rounded-md data-[state=checked]:bg-tonal-primary data-[state=checked]:border-tonal-primary"
            />
            <span>同步更新地點與關主至教案庫</span>
          </label>
          <div className="flex items-center gap-2 ml-auto">
            <TonalPillButton
              variant="ghost"
              size="sm"
              onClick={onClose}
              disabled={isSubmitting}
            >
              取消
            </TonalPillButton>
            <TonalPillButton
              data-testid="rotation-generate"
              variant="primary"
              size="sm"
              onClick={handleGenerate}
              disabled={isSubmitting || checkedCount === 0}
              className="px-5"
            >
              <Zap className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{isSubmitting ? "生成中..." : "生成"}</span>
            </TonalPillButton>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
