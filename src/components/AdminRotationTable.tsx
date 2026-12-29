"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { m, useReducedMotion } from "framer-motion";
import type { LessonPlan, PlanAssignee, RotationTableData, Station, TeamOrder } from "@/types/plan";
import {
  assignStationCell,
  assignTeam,
  editTeam,
  REST,
  rotationStop,
  shortTeamLabel,
  stationForValue,
  swapRounds,
  swapStationCells,
  teamInCell,
  teamKey,
  teamNumberLabel,
} from "@/lib/rotation-itinerary";
import { analyzeRotationHealth, pairKey } from "@/lib/rotation-health";
import {
  AlertTriangle,
  ArrowLeftRight,
  Check,
  Coffee,
  Film,
  Pencil,
  Plus,
  Settings2,
  Trash2,
} from "lucide-react";
import { ResponsiveSheetDialog, TonalCard, TonalPillButton } from "@/components/ui/studio-primitives";
import { PinchZoomContainer } from "@/components/ui/PinchZoomContainer";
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
import { PlanAssigneeInput } from "@/components/PlanAssigneeInput";
import { resolveStationMatchup } from "@/components/StationRotationView";
import { cn, stripHtml } from "@/lib/utils";
import { useAuth } from "@/lib/auth-context";
import {
  keepAssigneeBindings,
  resolveAssigneeWithNickname,
  splitPersonnel,
  withPersonnelNames,
} from "@/lib/plan-personnel";
import { useTranslation } from "@/lib/i18n-context";
import { useToast } from "@/hooks/use-toast";
import { ToastAction } from "@/components/ui/toast";
import { M3_SPRING_FAST_SPATIAL, triggerHaptic } from "@/lib/m3-motion";

interface AdminRotationTableProps {
  table: RotationTableData;
  plans?: LessonPlan[];
  onUpdate: (updates: Partial<RotationTableData>) => Promise<string | null>;
  onUndo?: (entryId: string) => void;
  onDelete: () => Promise<void>;
  isReadOnly?: boolean;
  canUnlock?: boolean;
  initialRoundIndex?: number;
}

interface StationDraft {
  name: string;
  location: string;
  leadAssignees: PlanAssignee[];
  assistantAssignees: PlanAssignee[];
  linkedPlanId?: string;
}

type SwapPick =
  | { type: "round"; roundIdx: number }
  | { type: "cell"; roundIdx: number; colIdx: number };

type PendingDelete =
  | { kind: "table" }
  | { kind: "station"; idx: number; name: string }
  | { kind: "round"; idx: number }
  | { kind: "team"; team: TeamOrder };

function stationShortLabel(stations: Station[], idx: number): string {
  const raw = (stations[idx]?.name || "他關").trim();
  const base2 = raw.slice(0, 2);
  const collides2 = stations.some((s, i) => i !== idx && (s.name || "他關").trim().slice(0, 2) === base2);
  if (!collides2) return base2;
  const base3 = raw.slice(0, 3);
  const collides3 = stations.some((s, i) => i !== idx && (s.name || "他關").trim().slice(0, 3) === base3);
  if (!collides3) return base3;
  return `${base2}${idx + 1}`;
}

const EMPTY_PLANS: LessonPlan[] = [];
const DAY_OPTIONS = ["Day 1", "Day 2", "Day 3", "Day 4", "Day 5"];
const AUTO_PLACEHOLDER_RE = /^(?:關卡|station)\s*\d+$/i;

function isImeConfirm(event: React.KeyboardEvent<HTMLInputElement>) {
  return event.nativeEvent.isComposing || event.keyCode === 229;
}

export function AdminRotationTable({
  table,
  plans = EMPTY_PLANS,
  onUpdate,
  onUndo,
  onDelete,
  isReadOnly = true,
  canUnlock = false,
  initialRoundIndex = 0,
}: AdminRotationTableProps) {
  const { t, language } = useTranslation();
  const isEn = language === "en";
  const { toast } = useToast();
  const prefersReducedMotion = useReducedMotion();
  const { memberNicknames, memberRealNames, nicknameIndex, accountHints, memberDirectoryReady } = useAuth();

  const [mode, setMode] = useState<"station" | "team">("station");
  const [mobileView, setMobileView] = useState<"cards" | "grid">("cards");
  const [traceTeamId, setTraceTeamId] = useState<string | null>(null);
  const [focusedRound, setFocusedRound] = useState(Math.max(0, initialRoundIndex));

  const [swapMode, setSwapMode] = useState(false);
  const [swapPick, setSwapPick] = useState<SwapPick | null>(null);
  const [issuesOpen, setIssuesOpen] = useState(false);
  const [highlightCell, setHighlightCell] = useState<{ roundIdx: number; colIdx: number } | null>(null);
  const highlightTimerRef = useRef<number | null>(null);

  const [editingStationIdx, setEditingStationIdx] = useState<number | "new" | null>(null);
  const [stationDraft, setStationDraft] = useState<StationDraft>({
    name: "",
    location: "",
    leadAssignees: [],
    assistantAssignees: [],
  });
  const [stationSuggestionsOpen, setStationSuggestionsOpen] = useState(false);

  const [cellEditor, setCellEditor] = useState<{ roundIdx: number; colIdx: number } | null>(null);
  const [cellManualText, setCellManualText] = useState("");

  const [teamSlotEditor, setTeamSlotEditor] = useState<{ teamId: string; roundIdx: number } | null>(null);
  const [editingTeam, setEditingTeam] = useState<TeamOrder | null>(null);
  const [teamNameDraft, setTeamNameDraft] = useState("");

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [titleDraft, setTitleDraft] = useState(table.title);
  const [dayDraft, setDayDraft] = useState(table.day || "Day 1");
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);
  const [isExportingGif, setIsExportingGif] = useState(false);
  const matrixScrollRef = useRef<HTMLDivElement>(null);
  const mobileToolbarScrollRef = useRef<HTMLDivElement>(null);
  const mobileRoundsScrollRef = useRef<HTMLDivElement>(null);
  const desktopTeamsScrollRef = useRef<HTMLDivElement>(null);

  const [matrixScroll, setMatrixScroll] = useState({ canLeft: false, canRight: false, hasOverflow: false });
  const [mobileToolbarScroll, setMobileToolbarScroll] = useState({ canLeft: false, canRight: false });
  const [mobileRoundsScroll, setMobileRoundsScroll] = useState({ canLeft: false, canRight: false });
  const [desktopTeamsScroll, setDesktopTeamsScroll] = useState({ canLeft: false, canRight: false });

  const updateMatrixScrollCue = useCallback(() => {
    const el = matrixScrollRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    const hasOverflow = maxScroll > 4;
    const canLeft = el.scrollLeft > 4;
    const canRight = maxScroll - el.scrollLeft > 4;
    setMatrixScroll((prev) =>
      prev.canLeft === canLeft && prev.canRight === canRight && prev.hasOverflow === hasOverflow
        ? prev
        : { canLeft, canRight, hasOverflow },
    );
  }, []);

  const updateMobileToolbarCue = useCallback(() => {
    const el = mobileToolbarScrollRef.current;
    if (!el) return;
    const canLeft = el.scrollLeft > 4;
    const canRight = el.scrollWidth - el.clientWidth - el.scrollLeft > 4;
    setMobileToolbarScroll((prev) =>
      prev.canLeft === canLeft && prev.canRight === canRight ? prev : { canLeft, canRight },
    );
  }, []);

  const updateMobileRoundsCue = useCallback(() => {
    const el = mobileRoundsScrollRef.current;
    if (!el) return;
    const canLeft = el.scrollLeft > 4;
    const canRight = el.scrollWidth - el.clientWidth - el.scrollLeft > 4;
    setMobileRoundsScroll((prev) =>
      prev.canLeft === canLeft && prev.canRight === canRight ? prev : { canLeft, canRight },
    );
  }, []);

  const updateDesktopTeamsCue = useCallback(() => {
    const el = desktopTeamsScrollRef.current;
    if (!el) return;
    const canLeft = el.scrollLeft > 4;
    const canRight = el.scrollWidth - el.clientWidth - el.scrollLeft > 4;
    setDesktopTeamsScroll((prev) =>
      prev.canLeft === canLeft && prev.canRight === canRight ? prev : { canLeft, canRight },
    );
  }, []);

  const traceTeam = traceTeamId ? table.teamOrders.find((team) => team.id === traceTeamId) : undefined;
  const health = useMemo(() => analyzeRotationHealth(table), [table]);
  const hasErrorIssue = health.issues.some((i) => i.severity === "error");

  useEffect(() => {
    const updateAll = () => {
      updateMatrixScrollCue();
      updateMobileToolbarCue();
      updateMobileRoundsCue();
      updateDesktopTeamsCue();
    };
    const raf = window.requestAnimationFrame(updateAll);
    window.addEventListener("resize", updateAll);
    return () => {
      window.cancelAnimationFrame(raf);
      window.removeEventListener("resize", updateAll);
    };
  }, [
    updateMatrixScrollCue,
    updateMobileToolbarCue,
    updateMobileRoundsCue,
    updateDesktopTeamsCue,
    mode,
    mobileView,
    isReadOnly,
    swapMode,
    swapPick,
    table.stations.length,
    table.rounds.length,
    table.teamOrders.length,
    health.issues.length,
  ]);

  useEffect(() => {
    setFocusedRound(Math.max(0, initialRoundIndex));
  }, [initialRoundIndex]);

  useEffect(() => {
    if (isReadOnly) {
      setEditingStationIdx(null);
      setStationSuggestionsOpen(false);
      setCellEditor(null);
      setTeamSlotEditor(null);
      setEditingTeam(null);
      setSettingsOpen(false);
      setSwapMode(false);
      setSwapPick(null);
      setPendingDelete(null);
    }
  }, [isReadOnly]);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current);
    };
  }, []);

  const activeRoundIdx =
    table.rounds.length > 0 ? Math.max(0, Math.min(focusedRound, table.rounds.length - 1)) : 0;

  useEffect(() => {
    if (mobileView !== "cards") return;
    const container = mobileRoundsScrollRef.current;
    if (!container) return;
    const activeChip = container.querySelector<HTMLButtonElement>(`[data-round-idx="${activeRoundIdx}"]`);
    if (activeChip && container.scrollWidth > container.clientWidth + 4) {
      activeChip.scrollIntoView({
        inline: "center",
        block: "nearest",
        behavior: prefersReducedMotion ? "auto" : "smooth",
      });
    }
  }, [activeRoundIdx, mobileView, prefersReducedMotion]);

  const stationCandidates = useMemo(() => {
    if (editingStationIdx === null || !plans.length) return [];
    const rawQuery = stationDraft.name.trim();
    const ignoreQuery = !rawQuery || AUTO_PLACEHOLDER_RE.test(rawQuery);
    const query = rawQuery.toLowerCase();

    const otherStations =
      editingStationIdx === "new"
        ? table.stations
        : table.stations.filter((_, i) => i !== editingStationIdx);
    const usedIds = new Set(otherStations.map((s) => s.id));
    const usedNames = new Set(otherStations.map((s) => s.name.trim().toLowerCase()).filter(Boolean));

    return plans
      .map((plan) => {
        const name = stripHtml(plan.activityName).trim();
        const scheduled = stripHtml(plan.scheduledName).trim();
        const location = stripHtml(plan.location).trim();
        const nameLower = name.toLowerCase();
        const schedLower = scheduled.toLowerCase();
        const matches =
          ignoreQuery ||
          nameLower.includes(query) ||
          schedLower.includes(query);
        if (!name || !matches) return null;

        const alreadyUsed = usedIds.has(plan.id) || usedNames.has(nameLower);
        const isPreferredActivity = plan.category === "activity" && /闖關|遊戲/.test(scheduled);
        const isActivity = plan.category === "activity";
        const matchRank = ignoreQuery
          ? 0
          : nameLower === query
            ? 0
            : nameLower.startsWith(query)
              ? 1
              : nameLower.includes(query)
                ? 2
                : 3;

        return {
          plan,
          name,
          scheduled,
          location,
          alreadyUsed,
          score:
            (alreadyUsed ? 100 : 0) +
            (isPreferredActivity ? 0 : isActivity ? 10 : 20) +
            matchRank * 2,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null)
      .sort((a, b) => a.score - b.score || a.name.localeCompare(b.name, "zh-Hant"))
      .slice(0, 8);
  }, [editingStationIdx, plans, stationDraft.name, table.stations]);

  const toDraftAssignees = (rawText: string, prior?: PlanAssignee[] | null) =>
    keepAssigneeBindings(splitPersonnel(stripHtml(rawText)), prior ?? []).map((entry) =>
      resolveAssigneeWithNickname(entry, memberNicknames, nicknameIndex),
    );

  const openStationEditor = (idx: number) => {
    if (isReadOnly) return;
    const st = table.stations[idx];
    if (!st) return;
    setEditingStationIdx(idx);
    setStationDraft({
      name: st.name || "",
      location: stripHtml(st.location),
      leadAssignees: toDraftAssignees(st.lead, st.leadAssignees),
      assistantAssignees: toDraftAssignees(st.assistant, st.assistantAssignees),
      linkedPlanId: plans.some((p) => p.id === st.id) ? st.id : undefined,
    });
    const isPlaceholder = !st.name?.trim() || AUTO_PLACEHOLDER_RE.test(st.name.trim());
    setStationSuggestionsOpen(isPlaceholder && plans.length > 0);
  };

  const applyStationCandidate = (plan: LessonPlan) => {
    const resolved = withPersonnelNames(plan, memberNicknames, nicknameIndex);
    setStationDraft({
      name: stripHtml(plan.activityName).trim(),
      location: stripHtml(plan.location).trim(),
      leadAssignees: toDraftAssignees(resolved.leadMember, plan.leadAssignees),
      assistantAssignees: toDraftAssignees(resolved.assistantMember, plan.assistantAssignees),
      linkedPlanId: plan.id,
    });
    setStationSuggestionsOpen(false);
    triggerHaptic(6);
  };

  const addStation = () => {
    if (isReadOnly) return;
    setEditingStationIdx("new");
    setStationDraft({
      name: "",
      location: "",
      leadAssignees: [],
      assistantAssignees: [],
      linkedPlanId: undefined,
    });
    setStationSuggestionsOpen(plans.length > 0);
    triggerHaptic(6);
  };

  const removeStation = (idx: number) => {
    if (isReadOnly || table.stations.length <= 1) return;
    onUpdate({
      stations: table.stations.filter((_, i) => i !== idx),
      rounds: table.rounds.map((r) => ({ cells: r.cells.filter((_, i) => i !== idx) })),
      teamOrders: table.teamOrders.map((team) => ({
        ...team,
        stations: (team.stations || []).map((value) =>
          stationForValue(table.stations, value)?.id === table.stations[idx].id ? "" : value,
        ),
      })),
    });
    setEditingStationIdx(null);
    setStationSuggestionsOpen(false);
  };

  const saveStationDraft = () => {
    if (editingStationIdx === null) return;

    const leadAssignees = stationDraft.leadAssignees.map((entry) =>
      resolveAssigneeWithNickname(entry, memberNicknames, nicknameIndex),
    );
    const assistantAssignees = stationDraft.assistantAssignees.map((entry) =>
      resolveAssigneeWithNickname(entry, memberNicknames, nicknameIndex),
    );

    if (editingStationIdx === "new") {
      const canLink =
        !!stationDraft.linkedPlanId &&
        !table.stations.some((s) => s.id === stationDraft.linkedPlanId);
      const newId = canLink
        ? stationDraft.linkedPlanId!
        : Math.random().toString(36).slice(2, 11);
      const fallbackName = `${t("STATION_LABEL")}${table.stations.length + 1}`;
      const newStation: Station = {
        id: newId,
        name: stationDraft.name.trim() || fallbackName,
        location: stationDraft.location.trim(),
        lead: leadAssignees.map((entry) => entry.name).join("、"),
        leadAssignees,
        assistant: assistantAssignees.map((entry) => entry.name).join("、"),
        assistantAssignees,
      };
      onUpdate({
        stations: [...table.stations, newStation],
        rounds: table.rounds.map((r) => ({ cells: [...r.cells, ""] })),
      });
      setEditingStationIdx(null);
      setStationSuggestionsOpen(false);
      triggerHaptic(8);
      return;
    }

    const current = table.stations[editingStationIdx];
    if (!current) return;

    const canRelink =
      !!stationDraft.linkedPlanId &&
      stationDraft.linkedPlanId !== current.id &&
      !table.stations.some((s, i) => i !== editingStationIdx && s.id === stationDraft.linkedPlanId);
    const nextId = canRelink ? stationDraft.linkedPlanId! : current.id;

    const newStations = table.stations.map((st, idx) =>
      idx === editingStationIdx
        ? {
            ...st,
            id: nextId,
            name: stationDraft.name.trim() || st.name || "未命名關卡",
            location: stationDraft.location.trim(),
            lead: leadAssignees.map((entry) => entry.name).join("、"),
            leadAssignees,
            assistant: assistantAssignees.map((entry) => entry.name).join("、"),
            assistantAssignees,
          }
        : st,
    );

    const teamOrders = table.teamOrders.map((team) => ({
      ...team,
      stations: (team.stations || []).map((value) => {
        const matchedId = stationForValue(table.stations, value)?.id;
        if (matchedId === current.id) return nextId;
        return matchedId || value;
      }),
    }));

    onUpdate({ stations: newStations, teamOrders });
    setEditingStationIdx(null);
    setStationSuggestionsOpen(false);
  };

  const addTeam = () => {
    if (isReadOnly) return;
    const existingNames = new Set(table.teamOrders.map((team) => teamKey(team.name)));
    let number = 1;
    while (existingNames.has(String(number))) number++;
    const team = {
      id: Math.random().toString(36).slice(2, 11),
      name: `第 ${number} 小隊`,
      stations: table.rounds.map(() => ""),
    };
    onUpdate({ teamOrders: [...table.teamOrders, team] });
  };

  const jumpToIssue = (roundIdx: number, stationIdx: number | null) => {
    setIssuesOpen(false);
    setFocusedRound(roundIdx);
    if (stationIdx !== null) {
      setHighlightCell({ roundIdx, colIdx: stationIdx });
      if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current);
      highlightTimerRef.current = window.setTimeout(() => setHighlightCell(null), 1800);
    }
    triggerHaptic(6);
  };

  const toggleSwapMode = () => {
    if (isReadOnly) return;
    setSwapMode((prev) => !prev);
    setSwapPick(null);
    triggerHaptic(6);
  };

  const notifySwap = async (updates: Partial<RotationTableData>, title: string) => {
    const entryId = await onUpdate(updates);
    if (entryId === null) return;
    toast({
      title,
      action: onUndo ? (
        <ToastAction
          altText={isEn ? "Undo" : "復原"}
          onClick={() => {
            onUndo(entryId);
            triggerHaptic(6);
          }}
          className="rounded-full bg-tonal-primary-soft px-3 text-xs font-semibold text-tonal-on-primary-soft hover:bg-tonal-primary-soft/80"
        >
          {isEn ? "Undo" : "復原"}
        </ToastAction>
      ) : undefined,
    });
  };

  const handleRoundTap = (roundIdx: number) => {
    if (swapMode && !isReadOnly) {
      if (!swapPick || swapPick.type !== "round") {
        setSwapPick({ type: "round", roundIdx });
        triggerHaptic(6);
        return;
      }
      if (swapPick.roundIdx === roundIdx) {
        setSwapPick(null);
        return;
      }
      void notifySwap(
        swapRounds(table, swapPick.roundIdx, roundIdx),
        isEn
          ? `Swapped R${swapPick.roundIdx + 1} ⇄ R${roundIdx + 1}`
          : `已互換 R${swapPick.roundIdx + 1} ⇄ R${roundIdx + 1}`,
      );
      setFocusedRound(roundIdx);
      setSwapPick(null);
      setSwapMode(false);
      triggerHaptic(10);
      return;
    }
    setFocusedRound(roundIdx);
    triggerHaptic(6);
  };

  const notifyLockedIfAdmin = () => {
    if (!isReadOnly || !canUnlock) return;
    triggerHaptic(6);
    toast({
      title: isEn ? "Locked" : "目前是鎖定狀態",
      description: isEn ? "Tap the lock button in the top right to unlock editing." : "按右上角的鎖頭，解鎖後就能編輯。",
    });
  };

  const handleCellTap = (roundIdx: number, colIdx: number) => {
    if (isReadOnly) {
      notifyLockedIfAdmin();
      return;
    }
    if (swapMode) {
      if (!swapPick || swapPick.type !== "cell") {
        setSwapPick({ type: "cell", roundIdx, colIdx });
        triggerHaptic(6);
        return;
      }
      if (swapPick.roundIdx === roundIdx && swapPick.colIdx === colIdx) {
        setSwapPick(null);
        return;
      }
      void notifySwap(
        swapStationCells(
          table,
          { round: swapPick.roundIdx, column: swapPick.colIdx },
          { round: roundIdx, column: colIdx },
        ),
        isEn ? "Matchups swapped" : "已互換對戰組",
      );
      setSwapPick(null);
      setSwapMode(false);
      triggerHaptic(10);
      return;
    }
    const raw = table.rounds[roundIdx]?.cells[colIdx] || "";
    setCellEditor({ roundIdx, colIdx });
    setCellManualText(raw);
  };

  const toggleTeamInEditingCell = (team: TeamOrder) => {
    if (!cellEditor) return;
    const { roundIdx, colIdx } = cellEditor;
    const currentRaw = table.rounds[roundIdx]?.cells[colIdx] || "";
    const currentAssigned = table.teamOrders.filter((item) => teamInCell(currentRaw, item));
    const isSelected = currentAssigned.some((item) => item.id === team.id);
    const nextTeams = isSelected
      ? currentAssigned.filter((item) => item.id !== team.id)
      : [...currentAssigned, team];
    const nextValue = nextTeams.map((item) => item.name).join(" vs ");
    setCellManualText(nextValue);
    onUpdate(assignStationCell(table, roundIdx, colIdx, nextValue));
    triggerHaptic(6);
  };

  const openTeamEditor = (team: TeamOrder) => {
    if (isReadOnly) return;
    setEditingTeam(team);
    setTeamNameDraft(team.name);
  };

  const openSettings = () => {
    if (isReadOnly) return;
    setTitleDraft(table.title || "");
    setDayDraft(table.day || "Day 1");
    setSettingsOpen(true);
  };

  const addRound = () => {
    onUpdate({
      rounds: [...table.rounds, { cells: new Array(table.stations.length).fill("") }],
      teamOrders: table.teamOrders.map((team) => ({
        ...team,
        stations: [...table.rounds.map((_, i) => team.stations?.[i] || ""), ""],
      })),
    });
    triggerHaptic(6);
  };

  const slotTeam = teamSlotEditor ? table.teamOrders.find((item) => item.id === teamSlotEditor.teamId) : undefined;
  const slotStop = slotTeam && teamSlotEditor ? rotationStop(table, slotTeam, teamSlotEditor.roundIdx) : undefined;
  const slotSelected = slotStop
    ? slotStop.station?.id ?? (slotStop.label === "休息" ? REST : slotTeam?.stations?.[teamSlotEditor!.roundIdx] || "")
    : "";

  const isNewStation = editingStationIdx === "new";
  const editingStation = typeof editingStationIdx === "number" ? table.stations[editingStationIdx] : undefined;
  const cellStation = cellEditor ? table.stations[cellEditor.colIdx] : undefined;
  const cellRaw = cellEditor ? table.rounds[cellEditor.roundIdx]?.cells[cellEditor.colIdx] || "" : "";
  const cellAssignedTeams = cellEditor
    ? table.teamOrders.filter((team) => teamInCell(cellRaw, team))
    : [];
  const prevRoundPairs = cellEditor && cellEditor.roundIdx > 0
    ? health.roundPairs[cellEditor.roundIdx - 1]
    : undefined;

  const handleExportGif = async () => {
    if (isExportingGif || table.rounds.length === 0) return;
    setIsExportingGif(true);
    triggerHaptic(6);
    try {
      const { exportRotationTableGif } = await import("@/lib/export-gif");
      await exportRotationTableGif(table);
      toast({
        title: "已匯出跑關 GIF",
        description: `${table.title || "輪站跑關表"}（共 ${table.rounds.length} 輪）已下載完成。`,
      });
    } catch (error) {
      toast({
        title: "匯出跑關 GIF 失敗",
        description: error instanceof Error ? error.message : "請稍後再試一次。",
        variant: "destructive",
      });
    } finally {
      setIsExportingGif(false);
    }
  };

  const gifPill = (
    <TonalPillButton
      variant="tonal"
      size="sm"
      disabled={table.rounds.length === 0 || isExportingGif}
      onClick={() => void handleExportGif()}
      aria-label={isExportingGif ? (isEn ? "Generating rotation GIF" : "正在產生跑關 GIF") : (isEn ? "Export rotation GIF" : "匯出跑關 GIF")}
      title={isEn ? "Export animated rotation GIF (ready to share in LINE)" : "匯出各輪跑關動畫 GIF（適合分享至 LINE 群組）"}
      className="no-print h-10 md:h-8 shrink-0 whitespace-nowrap bg-surface-container hover:bg-surface-container-high px-3 text-xs font-semibold"
    >
      <Film className="size-3.5 shrink-0" aria-hidden="true" />
      <span>{isExportingGif ? (isEn ? "Exporting…" : "產生中…") : (isEn ? "GIF" : "跑關 GIF")}</span>
    </TonalPillButton>
  );

  const issuePill = health.issues.length > 0 ? (
    <button
      type="button"
      onClick={() => setIssuesOpen(true)}
      aria-label={`待確認 ${health.issues.length} 項`}
      className={cn(
        "relative inline-flex h-10 md:h-8 shrink-0 items-center gap-1 rounded-full px-3 text-xs font-semibold tabular-nums whitespace-nowrap select-none cursor-pointer transition-[transform,background-color,filter] duration-150 ease-out active:scale-[0.96] active:brightness-95 dark:active:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary motion-reduce:transition-none after:absolute after:-inset-y-0.5 after:inset-x-0 after:content-[''] md:after:hidden",
        hasErrorIssue
          ? "bg-rose-500/15 text-rose-700 dark:text-rose-300"
          : "bg-amber-500/15 text-amber-800 dark:text-amber-300",
      )}
    >
      <AlertTriangle className="size-3.5 shrink-0" aria-hidden="true" />
      <span>{health.issues.length}</span>
    </button>
  ) : null;

  const swapPill = !isReadOnly ? (
    <button
      type="button"
      aria-pressed={swapMode}
      onClick={toggleSwapMode}
      className={cn(
        "relative inline-flex h-10 md:h-8 shrink-0 items-center gap-1 rounded-full px-3 text-xs font-semibold whitespace-nowrap select-none cursor-pointer transition-[transform,background-color,color,filter] duration-150 ease-out active:scale-[0.96] active:brightness-95 dark:active:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary motion-reduce:transition-none after:absolute after:-inset-y-0.5 after:inset-x-0 after:content-[''] md:after:hidden",
        swapMode
          ? "bg-tonal-primary text-tonal-on-primary"
          : "bg-surface-container text-foreground hover:bg-surface-container-high",
      )}
    >
      <ArrowLeftRight className="size-3.5 shrink-0" aria-hidden="true" />
      <span>
        {swapMode
          ? swapPick
            ? (isEn ? "Pick 2nd" : "選第 2 個")
            : (isEn ? "Swapping" : "互換中")
          : (isEn ? "Swap" : "互換")}
      </span>
    </button>
  ) : null;

  const renderIssueTag = (roundIdx: number, colIdx: number) => {
    const issue = health.issues.find((item) => item.roundIdx === roundIdx && item.stationIdx === colIdx);
    if (!issue) return null;
    return (
      <span
        className={cn(
          "shrink-0 rounded-full px-1.5 py-0.5 text-xs font-semibold leading-none",
          issue.severity === "error"
            ? "bg-rose-500/15 text-rose-700 dark:text-rose-300"
            : "bg-amber-500/15 text-amber-800 dark:text-amber-300",
        )}
      >
        {issue.tag}
      </span>
    );
  };

  return (
    <div className="mx-auto w-full max-w-[960px] space-y-2.5">
      {/* Control Strip — Mobile (Unified 40px height, single-row horizontal scroll with edge fades) */}
      <div className="no-print relative md:hidden">
        <div
          ref={mobileToolbarScrollRef}
          onScroll={updateMobileToolbarCue}
          className="flex items-center justify-between gap-2 overflow-x-auto no-scrollbar overscroll-x-contain py-0.5 px-0.5"
        >
          <div role="group" aria-label="手機總表檢視" className="inline-flex h-10 shrink-0 items-center rounded-full bg-surface-container p-1 gap-0.5">
            {(
              [
                { value: "cards", label: isEn ? "Cards" : "卡片" },
                { value: "grid", label: isEn ? "Matrix" : "矩陣" },
              ] as const
            ).map(({ value, label }) => {
              const active = mobileView === value;
              return (
                <button
                  key={value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setMobileView(value);
                    triggerHaptic(6);
                  }}
                  className={cn(
                    "relative h-8 rounded-full px-3 text-xs whitespace-nowrap select-none cursor-pointer transition-[color,transform,opacity] duration-150 ease-out active:scale-[0.96] active:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary motion-reduce:transition-none",
                    active ? "text-tonal-on-primary-soft font-semibold" : "text-fg-secondary font-medium",
                  )}
                >
                  {active && (
                    <m.span
                      layoutId="rotation-mobile-view-pill"
                      transition={prefersReducedMotion ? { duration: 0 } : M3_SPRING_FAST_SPATIAL}
                      aria-hidden="true"
                      className="absolute inset-0 rounded-full bg-tonal-primary-soft"
                    />
                  )}
                  <span className="relative z-10">{label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {issuePill}
            {gifPill}
            {swapPill}
            {!isReadOnly && (
              <>
                <TonalPillButton
                  variant="tonal"
                  size="icon"
                  className="h-10 w-10 shrink-0 bg-surface-container hover:bg-surface-container-high"
                  onClick={openSettings}
                  aria-label="表格設定"
                  title="表格設定與重新命名"
                >
                  <Settings2 className="size-4" aria-hidden="true" />
                </TonalPillButton>
                <span aria-hidden="true" className="mx-0.5 h-4 w-px shrink-0 bg-foreground/10" />
                <TonalPillButton
                  variant="tonal"
                  size="icon"
                  data-testid="rotation-delete-table-mobile"
                  className="h-10 w-10 shrink-0 bg-surface-container text-muted-foreground hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
                  onClick={() => setPendingDelete({ kind: "table" })}
                  aria-label={t("DELETE_TABLE")}
                  title={t("DELETE_TABLE")}
                >
                  <Trash2 className="size-4" aria-hidden="true" />
                </TonalPillButton>
              </>
            )}
          </div>
        </div>
        {mobileToolbarScroll.canLeft && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-0 w-5 bg-gradient-to-r from-background to-transparent"
          />
        )}
        {mobileToolbarScroll.canRight && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 w-5 bg-gradient-to-l from-background to-transparent"
          />
        )}
      </div>

      {/* Control Strip — Desktop (Unified 32px height across all controls) */}
      <div className="no-print hidden md:flex flex-wrap items-center justify-between gap-2 px-0.5">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <div role="group" aria-label="總表檢視模式" className="inline-flex h-8 shrink-0 items-center rounded-full bg-surface-container p-0.5 gap-0.5">
            {(
              [
                { value: "station", label: isEn ? "By Station" : "依關卡" },
                { value: "team", label: isEn ? "By Team" : "依小隊" },
              ] as const
            ).map(({ value, label }) => {
              const active = mode === value;
              return (
                <button
                  key={value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setMode(value)}
                  className={cn(
                    "relative h-7 rounded-full px-3 text-xs whitespace-nowrap select-none cursor-pointer transition-[color,transform,opacity] duration-150 ease-out active:scale-[0.96] active:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary motion-reduce:transition-none",
                    active ? "text-tonal-on-primary-soft font-semibold" : "text-muted-foreground hover:text-foreground font-medium",
                  )}
                >
                  {active && (
                    <m.span
                      layoutId="rotation-desktop-mode-pill"
                      transition={prefersReducedMotion ? { duration: 0 } : M3_SPRING_FAST_SPATIAL}
                      aria-hidden="true"
                      className="absolute inset-0 rounded-full bg-tonal-primary-soft"
                    />
                  )}
                  <span className="relative z-10">{label}</span>
                </button>
              );
            })}
          </div>

          {mode === "station" && table.teamOrders.length > 0 && (
            <div className="relative min-w-0 max-w-full">
              <div
                ref={desktopTeamsScrollRef}
                onScroll={updateDesktopTeamsCue}
                className="flex items-center gap-1 overflow-x-auto no-scrollbar overscroll-x-contain py-0.5"
                aria-label="聚焦小隊動線"
              >
                <button
                  type="button"
                  aria-pressed={!traceTeamId}
                  onClick={() => setTraceTeamId(null)}
                  className={cn(
                    "h-8 shrink-0 rounded-full px-3 text-xs font-medium select-none cursor-pointer transition-[transform,background-color,color,filter] duration-150 ease-out active:scale-[0.96] active:brightness-95 dark:active:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary motion-reduce:transition-none",
                    !traceTeamId
                      ? "bg-tonal-primary text-tonal-on-primary"
                      : "bg-surface-container text-muted-foreground hover:bg-surface-container-high hover:text-foreground",
                  )}
                >
                  {isEn ? "All" : "全"}
                </button>
                {table.teamOrders.map((team) => {
                  const active = traceTeamId === team.id;
                  return (
                    <button
                      key={team.id}
                      type="button"
                      title={team.name}
                      aria-pressed={active}
                      onClick={() => setTraceTeamId(active ? null : team.id)}
                      className={cn(
                        "h-8 min-w-[32px] shrink-0 rounded-full px-2.5 text-xs font-medium tabular-nums select-none cursor-pointer transition-[transform,background-color,color,filter] duration-150 ease-out active:scale-[0.96] active:brightness-95 dark:active:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary motion-reduce:transition-none",
                        active
                          ? "bg-tonal-primary text-tonal-on-primary"
                          : "bg-surface-container text-muted-foreground hover:bg-surface-container-high hover:text-foreground",
                      )}
                    >
                      {teamNumberLabel(team.name)}
                    </button>
                  );
                })}
              </div>
              {desktopTeamsScroll.canLeft && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 left-0 w-4 bg-gradient-to-r from-background to-transparent"
                />
              )}
              {desktopTeamsScroll.canRight && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 right-0 w-4 bg-gradient-to-l from-background to-transparent"
                />
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {issuePill}
          {gifPill}
          {swapPill}
          {!isReadOnly && (
            <>
              <TonalPillButton
                variant="soft"
                size="sm"
                className="h-8 px-3"
                onClick={mode === "station" ? addStation : addTeam}
              >
                <Plus className="size-3.5" aria-hidden="true" />
                <span>{mode === "station" ? (isEn ? "Station" : "關卡") : (isEn ? "Team" : "小隊")}</span>
              </TonalPillButton>
              <TonalPillButton
                variant="tonal"
                size="icon"
                className="h-8 w-8 bg-surface-container hover:bg-surface-container-high"
                onClick={openSettings}
                aria-label="表格設定"
                title="表格設定與重新命名"
              >
                <Settings2 className="size-3.5" aria-hidden="true" />
              </TonalPillButton>
              <span aria-hidden="true" className="mx-0.5 h-4 w-px shrink-0 bg-foreground/10" />
              <TonalPillButton
                variant="tonal"
                size="icon"
                data-testid="rotation-delete-table"
                className="h-8 w-8 bg-surface-container text-muted-foreground hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400"
                onClick={() => setPendingDelete({ kind: "table" })}
                aria-label={t("DELETE_TABLE")}
                title={t("DELETE_TABLE")}
              >
                <Trash2 className="size-3.5" aria-hidden="true" />
              </TonalPillButton>
            </>
          )}
        </div>
      </div>

      {/* Mobile Default: Per-Round Card View (zero horizontal scrolling) */}
      {mobileView === "cards" && (
        <div className="no-print md:hidden space-y-2.5">
          {table.rounds.length > 0 && (
            <div className="relative">
              <div
                ref={mobileRoundsScrollRef}
                onScroll={updateMobileRoundsCue}
                className="flex items-center gap-2 overflow-x-auto no-scrollbar overscroll-x-contain py-0.5 px-0.5"
              >
                {table.rounds.map((_, rIdx) => {
                  const isNow = rIdx === activeRoundIdx;
                  const isPicked = swapMode && swapPick?.type === "round" && swapPick.roundIdx === rIdx;
                  const roundHasIssue = health.issues.some((item) => item.roundIdx === rIdx);
                  return (
                    <button
                      key={rIdx}
                      type="button"
                      data-round-idx={rIdx}
                      aria-pressed={swapMode ? isPicked : isNow}
                      aria-current={isNow ? "step" : undefined}
                      onClick={() => handleRoundTap(rIdx)}
                      className={cn(
                        "relative inline-flex h-10 min-w-[52px] shrink-0 items-center justify-center gap-1.5 rounded-full px-3.5 text-xs font-semibold tabular-nums select-none cursor-pointer transition-[transform,background-color,color,box-shadow,filter] duration-150 ease-out active:scale-[0.96] active:brightness-95 dark:active:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary motion-reduce:transition-none after:absolute after:-inset-y-0.5 after:inset-x-0 after:content-['']",
                        isNow
                          ? "bg-tonal-primary text-tonal-on-primary"
                          : "bg-surface-container text-foreground",
                        isPicked && "ring-2 ring-tonal-primary ring-offset-2 ring-offset-background",
                      )}
                    >
                      <span>R{rIdx + 1}</span>
                      {roundHasIssue && (
                        <span
                          aria-hidden="true"
                          className={cn(
                            "size-1.5 rounded-full",
                            isNow ? "bg-white ring-1 ring-black/10" : "bg-rose-500",
                          )}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
              {mobileRoundsScroll.canLeft && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 left-0 w-5 bg-gradient-to-r from-background to-transparent"
                />
              )}
              {mobileRoundsScroll.canRight && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 right-0 w-5 bg-gradient-to-l from-background to-transparent"
                />
              )}
            </div>
          )}

          <div className="space-y-2.5">
            {table.stations.map((station, sIdx) => {
              const matchup = resolveStationMatchup(table, activeRoundIdx, sIdx, isEn ? "Rest" : "休");
              const isRest = matchup.isRest;
              const labelText = matchup.label;
              const isPicked =
                swapMode &&
                swapPick?.type === "cell" &&
                swapPick.roundIdx === activeRoundIdx &&
                swapPick.colIdx === sIdx;
              const isHighlighted =
                highlightCell?.roundIdx === activeRoundIdx && highlightCell?.colIdx === sIdx;
              const loc = stripHtml(station.location);
              const lead = stripHtml(station.lead);
              const assistant = stripHtml(station.assistant);
              const meta = [loc || (isEn ? "Location TBD" : "地點待填"), [lead, assistant].filter(Boolean).join("/")].filter(Boolean).join(" · ");

              return (
                <TonalCard
                  key={station.id}
                  className={cn(
                    "p-4 space-y-2.5",
                    isPicked && "ring-2 ring-tonal-primary ring-offset-2 ring-offset-background",
                    !isPicked && isHighlighted && "ring-2 ring-tonal-primary",
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-foreground">
                        {station.name || "未命名關卡"}
                      </div>
                      <div className="truncate text-xs text-fg-secondary">{meta}</div>
                    </div>
                    {!isReadOnly && (
                      <button
                        type="button"
                        aria-label={`編輯${station.name || "關卡"}`}
                        onClick={() => openStationEditor(sIdx)}
                        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-surface-container-high text-fg-secondary hover:text-foreground select-none cursor-pointer transition-[transform,background-color,color,filter] duration-150 ease-out active:scale-[0.94] active:brightness-95 dark:active:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary motion-reduce:transition-none"
                      >
                        <Pencil className="size-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={isReadOnly && !canUnlock}
                    aria-pressed={swapMode && !isReadOnly ? isPicked : undefined}
                    onClick={() => handleCellTap(activeRoundIdx, sIdx)}
                    className={cn(
                      "flex min-h-[48px] w-full items-center justify-between gap-2 rounded-2xl px-4 text-left select-none transition-[transform,background-color,color,filter] duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary motion-reduce:transition-none",
                      !isReadOnly
                        ? "cursor-pointer active:scale-[0.985] active:brightness-95 dark:active:brightness-110"
                        : canUnlock
                          ? "cursor-pointer active:opacity-85"
                          : "cursor-default",
                      isRest
                        ? "bg-surface-container-high/70 text-fg-secondary font-medium"
                        : "bg-tonal-primary-soft text-tonal-on-primary-soft font-semibold",
                    )}
                  >
                    <span className="text-sm tabular-nums truncate">{labelText}</span>
                    {renderIssueTag(activeRoundIdx, sIdx)}
                  </button>
                </TonalCard>
              );
            })}
          </div>

          {!isReadOnly && (
            <div className="flex items-center justify-end gap-2 pt-0.5">
              <TonalPillButton
                variant="soft"
                size="sm"
                className="h-10 px-4"
                onClick={addStation}
                aria-label="新增關卡"
              >
                <Plus className="size-3.5" aria-hidden="true" />
                <span>{isEn ? "Station" : "關卡"}</span>
              </TonalPillButton>
              <TonalPillButton variant="tonal" size="sm" className="h-10 px-4" onClick={addRound}>
                <Plus className="size-3.5" aria-hidden="true" />
                <span>{t("ADD_ROUND")}</span>
              </TonalPillButton>
            </div>
          )}
        </div>
      )}

      {/* Matrix Card (Always on Desktop; toggleable on Mobile)
          紙張寬度比 md 窄，會套到手機版；卡片只有一輪，所以列印一律用矩陣 */}
      <TonalCard className={cn("p-2 sm:p-3 overflow-hidden print:overflow-visible", mobileView === "cards" && "hidden md:block print:block")}>
        <div className="relative">
          <PinchZoomContainer
            scrollRef={matrixScrollRef}
            onScroll={updateMatrixScrollCue}
            isEn={isEn}
            headerLeft={
              matrixScroll.hasOverflow ? (
                <p className="truncate text-xs text-muted-foreground select-none">
                  {matrixScroll.canLeft && matrixScroll.canRight
                    ? (isEn ? "← Swipe or pinch table →" : "← 左右滑動或兩指縮放表格 →")
                    : matrixScroll.canLeft
                      ? (isEn ? "← Swipe left for earlier columns" : "← 往左滑動檢視前面欄位")
                      : (isEn ? "Swipe or pinch to zoom →" : "可左右滑動或兩指縮放表格 →")}
                </p>
              ) : (
                <p className="truncate text-xs text-muted-foreground select-none md:hidden">
                  {isEn ? "Pinch table to zoom" : "可兩指縮放表格"}
                </p>
              )
            }
          >
          {mode === "station" ? (
            <table className="w-full min-w-[620px] border-separate border-spacing-x-0 border-spacing-y-1">
              <thead>
                <tr>
                  <th className="w-20 whitespace-nowrap px-2.5 py-2 text-left text-xs font-medium text-fg-secondary">
                    {isEn ? "Round" : "輪次"}
                  </th>
                  {table.stations.map((station, idx) => (
                    <th key={station.id} className="px-2.5 py-2 text-left align-bottom">
                      {!isReadOnly ? (
                        <button
                          type="button"
                          onClick={() => openStationEditor(idx)}
                          className="w-full rounded-xl p-1 -m-1 text-left hover:bg-surface-container-high transition-[background-color,transform] duration-150 active:scale-[0.98] motion-reduce:transition-none cursor-pointer"
                        >
                          <div className="flex items-center gap-1 text-xs sm:text-sm font-semibold text-foreground">
                            <span className="truncate">{station.name || "未命名關卡"}</span>
                            <Pencil className="no-print size-3 shrink-0 text-tonal-primary" aria-hidden="true" />
                          </div>
                          <div className="truncate text-xs font-normal text-fg-secondary">
                            {stripHtml(station.location) || "地點待填"}
                          </div>
                        </button>
                      ) : (
                        <>
                          <div className="truncate text-xs sm:text-sm font-semibold text-foreground">
                            {station.name || "未命名關卡"}
                          </div>
                          <div className="truncate text-xs font-normal text-fg-secondary">
                            {stripHtml(station.location) || "地點待填"}
                          </div>
                        </>
                      )}
                    </th>
                  ))}
                  {!isReadOnly && table.rounds.length > 1 && <th className="w-10" />}
                </tr>
              </thead>
              <tbody>
                {table.rounds.map((round, rIdx) => {
                  const isNow = rIdx === activeRoundIdx;
                  const isRoundPicked = swapMode && swapPick?.type === "round" && swapPick.roundIdx === rIdx;
                  const rowBg = isNow
                    ? "bg-tonal-primary-soft/55"
                    : rIdx % 2 === 0
                      ? "bg-background/70"
                      : "bg-transparent";

                  return (
                    <tr key={rIdx}>
                      <td className={cn("px-2 py-1.5 rounded-l-xl whitespace-nowrap", rowBg)}>
                        <button
                          type="button"
                          aria-pressed={swapMode ? isRoundPicked : isNow}
                          onClick={() => handleRoundTap(rIdx)}
                          className={cn(
                            "inline-flex min-h-[36px] items-center rounded-full px-2.5 text-xs font-semibold tabular-nums select-none cursor-pointer transition-[transform,background-color,color,box-shadow,filter] duration-150 ease-out active:scale-[0.96] active:brightness-95 dark:active:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary motion-reduce:transition-none",
                            isNow ? "bg-tonal-primary-soft text-tonal-on-primary-soft" : "text-fg-secondary hover:bg-surface-container-high hover:text-foreground",
                            isRoundPicked && "ring-2 ring-tonal-primary",
                          )}
                        >
                          {isEn ? `Round ${rIdx + 1}` : `第 ${rIdx + 1} 輪`}
                        </button>
                      </td>
                      {table.stations.map((_, sIdx) => {
                        const matchup = resolveStationMatchup(table, rIdx, sIdx, isEn ? "Rest" : "休");
                        const raw = matchup.rawCell;
                        const isRest = matchup.isRest;
                        const hasTrace = !!traceTeam && teamInCell(raw, traceTeam);
                        const dimmed = !!traceTeam && !hasTrace;
                        const isPicked =
                          swapMode &&
                          swapPick?.type === "cell" &&
                          swapPick.roundIdx === rIdx &&
                          swapPick.colIdx === sIdx;
                        const isHighlighted =
                          highlightCell?.roundIdx === rIdx && highlightCell?.colIdx === sIdx;
                        const labelText = matchup.label;

                        return (
                          <td
                            key={sIdx}
                            className={cn(
                              "px-1.5 py-1.5",
                              rowBg,
                              sIdx === table.stations.length - 1 && !(!isReadOnly && table.rounds.length > 1) && "rounded-r-xl",
                            )}
                          >
                            <button
                              type="button"
                              disabled={isReadOnly && !canUnlock}
                              aria-pressed={swapMode && !isReadOnly ? isPicked : undefined}
                              onClick={() => handleCellTap(rIdx, sIdx)}
                              className={cn(
                                "relative flex min-h-[44px] w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-2.5 text-center text-xs sm:text-sm font-medium select-none transition-[transform,opacity] duration-150 ease-camp-enter focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary motion-reduce:transition-none",
                                !isReadOnly
                                  ? "cursor-pointer hover:ring-1 hover:ring-tonal-primary/50 motion-safe:active:scale-[0.97] active:opacity-90"
                                  : canUnlock
                                    ? "cursor-pointer active:opacity-85"
                                    : "cursor-default",
                                dimmed && !isPicked && !isHighlighted && "opacity-50 focus-visible:opacity-100",
                                isPicked && "z-10 ring-2 ring-tonal-primary ring-offset-2 ring-offset-background",
                                !isPicked && isHighlighted && "ring-2 ring-tonal-primary",
                                hasTrace
                                  ? "bg-tonal-primary text-tonal-on-primary focus-visible:ring-tonal-on-primary"
                                  : isPicked
                                    ? "bg-tonal-primary-soft text-tonal-on-primary-soft"
                                    : isRest
                                      ? "text-muted-foreground font-normal"
                                      : "bg-surface-container-high text-foreground",
                              )}
                            >
                              <span>{labelText}</span>
                              {renderIssueTag(rIdx, sIdx)}
                            </button>
                          </td>
                        );
                      })}
                      {!isReadOnly && table.rounds.length > 1 && (
                        <td className={cn("px-0.5 rounded-r-xl text-center", rowBg)}>
                          <button
                            type="button"
                            title="刪除輪次"
                            aria-label={`刪除第 ${rIdx + 1} 輪`}
                            onClick={() => setPendingDelete({ kind: "round", idx: rIdx })}
                            className="no-print inline-flex h-10 w-10 md:h-9 md:w-9 items-center justify-center rounded-full text-muted-foreground hover:bg-rose-500/10 hover:text-rose-500 active:scale-[0.94] active:bg-rose-500/15 transition-[background-color,color,transform] duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 motion-reduce:transition-none cursor-pointer"
                          >
                            <Trash2 className="size-4 md:size-3.5" aria-hidden="true" />
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <table className="w-full min-w-[600px] border-separate border-spacing-x-0 border-spacing-y-1">
              <thead>
                <tr>
                  <th className="w-24 whitespace-nowrap px-2.5 py-2 text-left text-xs font-medium text-fg-secondary">
                    {isEn ? "Team" : "小隊"}
                  </th>
                  {table.rounds.map((_, rIdx) => (
                    <th
                      key={rIdx}
                      className={cn(
                        "px-2 py-2 text-center text-xs font-medium tabular-nums",
                        rIdx === activeRoundIdx ? "text-tonal-primary" : "text-muted-foreground",
                      )}
                    >
                      {isEn ? `Round ${rIdx + 1}` : `第 ${rIdx + 1} 輪`}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {table.teamOrders.map((team, tIdx) => {
                  const rowBg = tIdx % 2 === 0 ? "bg-background/70" : "bg-transparent";
                  return (
                    <tr key={team.id}>
                      <td className={cn("px-2.5 py-2.5 rounded-l-xl whitespace-nowrap", rowBg)}>
                        {!isReadOnly ? (
                          <button
                            type="button"
                            onClick={() => openTeamEditor(team)}
                            className="inline-flex items-center gap-1 rounded-lg text-xs sm:text-sm font-semibold text-foreground hover:text-tonal-primary cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
                          >
                            <span>{team.name}</span>
                            <Pencil className="no-print size-3 opacity-60" aria-hidden="true" />
                          </button>
                        ) : (
                          <span className="text-xs sm:text-sm font-semibold text-foreground">{team.name}</span>
                        )}
                      </td>
                      {table.rounds.map((_, rIdx) => {
                        const stop = rotationStop(table, team, rIdx);
                        const isNow = rIdx === activeRoundIdx;
                        const oppText = stop.detail ? stop.detail.replace(/^vs\.?\s*/i, "") : "";
                        return (
                          <td
                            key={rIdx}
                            className={cn(
                              "px-1.5 py-1.5 text-center",
                              isNow ? "bg-tonal-primary-soft/55" : rowBg,
                              rIdx === table.rounds.length - 1 && "rounded-r-xl",
                            )}
                          >
                            <button
                              type="button"
                              disabled={isReadOnly && !canUnlock}
                              onClick={() => {
                                if (isReadOnly) {
                                  notifyLockedIfAdmin();
                                  return;
                                }
                                setTeamSlotEditor({ teamId: team.id, roundIdx: rIdx });
                              }}
                              className={cn(
                                "min-h-[44px] w-full rounded-xl px-2 py-2 text-center select-none transition-[transform,background-color,box-shadow,filter] duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary motion-reduce:transition-none",
                                !isReadOnly
                                  ? "cursor-pointer hover:ring-1 hover:ring-tonal-primary/50 active:scale-[0.97] active:brightness-95 dark:active:brightness-110"
                                  : canUnlock
                                    ? "cursor-pointer active:opacity-85"
                                    : "cursor-default",
                                stop.station
                                  ? !isReadOnly
                                    ? "bg-surface-container-high"
                                    : ""
                                  : "text-muted-foreground",
                              )}
                            >
                              {stop.station ? (
                                <>
                                  <div className="truncate text-xs font-semibold text-foreground">{stop.label}</div>
                                  {oppText && (
                                    <div className="text-xs tabular-nums text-muted-foreground">
                                      vs {shortTeamLabel(oppText)}
                                    </div>
                                  )}
                                </>
                              ) : (
                                <span className="text-xs">{stop.label}</span>
                              )}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          </PinchZoomContainer>
          {matrixScroll.canLeft && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-9 bottom-0 left-0 w-6 bg-gradient-to-r from-white dark:from-surface-container to-transparent print:hidden"
            />
          )}
          {matrixScroll.canRight && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-9 bottom-0 right-0 w-6 bg-gradient-to-l from-white dark:from-surface-container to-transparent print:hidden"
            />
          )}
        </div>

        {!isReadOnly && mode === "station" && (
          <div className="no-print flex items-center justify-end gap-2 px-1.5 pt-2 pb-0.5">
            <TonalPillButton
              variant="soft"
              size="sm"
              className="md:hidden h-10 px-4"
              onClick={addStation}
              aria-label="新增關卡"
            >
              <Plus className="size-3.5" aria-hidden="true" />
              <span>{isEn ? "Station" : "關卡"}</span>
            </TonalPillButton>
            <TonalPillButton variant="tonal" size="sm" className="h-10 md:h-8 px-4 md:px-3" onClick={addRound}>
              <Plus className="size-3.5" aria-hidden="true" />
              <span>{t("ADD_ROUND")}</span>
            </TonalPillButton>
          </div>
        )}
      </TonalCard>

      {/* Quiet Issue List Sheet / Dialog */}
      <ResponsiveSheetDialog
        open={issuesOpen && health.issues.length > 0}
        onOpenChange={setIssuesOpen}
        title={`待確認 (${health.issues.length})`}
        description="排程異常清單"
      >
        <div className="space-y-1.5">
          {health.issues.map((issue, idx) => (
            <button
              key={`${issue.type}-${issue.roundIdx}-${issue.stationIdx ?? "x"}-${idx}`}
              type="button"
              onClick={() => jumpToIssue(issue.roundIdx, issue.stationIdx)}
              className="flex min-h-[46px] w-full items-center justify-between gap-2 rounded-2xl bg-surface-container-high px-3.5 py-2 text-left select-none cursor-pointer transition-[transform,background-color,filter] duration-150 ease-out hover:bg-surface-container-hover active:scale-[0.985] active:brightness-95 dark:active:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary motion-reduce:transition-none"
            >
              <span className="min-w-0 truncate text-xs font-semibold text-foreground">{issue.label}</span>
              <span
                className={cn(
                  "shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold",
                  issue.severity === "error"
                    ? "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                    : "bg-amber-500/15 text-amber-800 dark:text-amber-300",
                )}
              >
                {issue.tag}
              </span>
            </button>
          ))}
        </div>
      </ResponsiveSheetDialog>

      {/* Station Editor Sheet / Dialog (with Lesson Plan Candidate Autocomplete + PlanAssigneeInput) */}
      <ResponsiveSheetDialog
        open={isNewStation || !!editingStation}
        onOpenChange={(open) => {
          if (!open) {
            setEditingStationIdx(null);
            setStationSuggestionsOpen(false);
          }
        }}
        title={isNewStation ? "新增關卡" : "編輯關卡資訊"}
        description={isNewStation ? "選擇既有教案或手動輸入新關卡" : "修改關卡名稱、地點與主副關主"}
      >
        <div className="space-y-3 text-xs">
          <div className="relative space-y-1">
            <label htmlFor="rotation-station-name" className="text-muted-foreground font-medium block">
              關卡名稱
            </label>
            <input
              id="rotation-station-name"
              type="text"
              autoComplete="off"
              placeholder={isNewStation ? `${t("STATION_LABEL")}${table.stations.length + 1}` : "未命名關卡"}
              value={stationDraft.name}
              onFocus={() => setStationSuggestionsOpen(true)}
              onChange={(e) => {
                setStationDraft((prev) => ({
                  ...prev,
                  name: e.target.value,
                  linkedPlanId: undefined,
                }));
                setStationSuggestionsOpen(true);
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape" && stationSuggestionsOpen && stationCandidates.length > 0) {
                  e.stopPropagation();
                  setStationSuggestionsOpen(false);
                  return;
                }
                if (e.key === "Enter") {
                  if (isImeConfirm(e)) return;
                  e.preventDefault();
                  saveStationDraft();
                }
              }}
              className="h-11 md:h-10 w-full rounded-full bg-surface-container-high px-4 text-base md:text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
            />
            {stationSuggestionsOpen && stationCandidates.length > 0 && (
              <div
                role="listbox"
                aria-label="關卡教案候選"
                className="mt-1.5 max-h-48 overflow-y-auto rounded-2xl bg-surface-container-high p-1.5 space-y-0.5 ring-1 ring-foreground/[0.06]"
              >
                {stationCandidates.map(({ plan, name, scheduled, location, alreadyUsed }) => (
                  <button
                    key={plan.id}
                    type="button"
                    role="option"
                    aria-selected={stationDraft.linkedPlanId === plan.id}
                    onClick={() => applyStationCandidate(plan)}
                    className={cn(
                      "flex min-h-[44px] md:min-h-[38px] w-full items-center justify-between gap-2 rounded-xl px-3 py-1.5 text-left cursor-pointer transition-[transform,background-color] duration-150 hover:bg-background/80 active:scale-[0.98] motion-reduce:transition-none",
                      alreadyUsed && "opacity-60",
                    )}
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold text-foreground">{name}</div>
                      {(scheduled || location) && (
                        <div className="truncate text-xs text-fg-secondary">
                          {[scheduled, location].filter(Boolean).join(" · ")}
                        </div>
                      )}
                    </div>
                    {alreadyUsed && (
                      <span className="shrink-0 rounded-full bg-foreground/[0.08] px-2 py-0.5 text-xs font-medium text-fg-secondary">
                        已在表中
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>

          <label className="block space-y-1">
            <span className="text-muted-foreground font-medium">{t("LOCATION")}</span>
            <input
              type="text"
              value={stationDraft.location}
              onChange={(e) => setStationDraft((prev) => ({ ...prev, location: e.target.value }))}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  if (isImeConfirm(e)) return;
                  e.preventDefault();
                  saveStationDraft();
                }
              }}
              className="h-11 md:h-10 w-full rounded-full bg-surface-container-high px-4 text-base md:text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
            />
          </label>

          <div className="space-y-1">
            <span className="text-muted-foreground font-medium block">{t("LEAD")}</span>
            <PlanAssigneeInput
              label={t("LEAD")}
              value={stationDraft.leadAssignees}
              nicknames={memberNicknames}
              realNames={memberRealNames}
              byName={nicknameIndex}
              accountHints={accountHints}
              directoryReady={memberDirectoryReady}
              disabled={false}
              inlineSuggestions
              inputClassName="h-11 md:h-10 rounded-full border-none bg-surface-container-high px-4 text-sm shadow-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
              onUpdate={(assignees) => setStationDraft((prev) => ({ ...prev, leadAssignees: assignees }))}
              onFocus={() => setStationSuggestionsOpen(false)}
              onBlur={() => {}}
            />
          </div>

          <div className="space-y-1">
            <span className="text-muted-foreground font-medium block">{t("ASSISTANT")}</span>
            <PlanAssigneeInput
              label={t("ASSISTANT")}
              value={stationDraft.assistantAssignees}
              nicknames={memberNicknames}
              realNames={memberRealNames}
              byName={nicknameIndex}
              accountHints={accountHints}
              directoryReady={memberDirectoryReady}
              disabled={false}
              inlineSuggestions
              inputClassName="h-11 md:h-10 rounded-full border-none bg-surface-container-high px-4 text-sm shadow-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
              onUpdate={(assignees) => setStationDraft((prev) => ({ ...prev, assistantAssignees: assignees }))}
              onFocus={() => setStationSuggestionsOpen(false)}
              onBlur={() => {}}
            />
          </div>
        </div>

        <div className="flex items-center justify-between pt-3">
          {typeof editingStationIdx === "number" && table.stations.length > 1 ? (
            <TonalPillButton
              variant="ghost"
              size="sm"
              className="h-10 text-rose-600 hover:bg-rose-500/10 hover:text-rose-600 dark:text-rose-400"
              onClick={() => {
                const targetIdx = editingStationIdx;
                const targetName = table.stations[targetIdx]?.name || "未命名關卡";
                setEditingStationIdx(null);
                setPendingDelete({
                  kind: "station",
                  idx: targetIdx,
                  name: targetName,
                });
              }}
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
              <span>移除</span>
            </TonalPillButton>
          ) : (
            <span />
          )}
          <TonalPillButton variant="primary" size="sm" className="h-10 px-5" onClick={saveStationDraft}>
            {isNewStation ? "新增" : "儲存"}
          </TonalPillButton>
        </div>
      </ResponsiveSheetDialog>

      {/* Smart Matchup Cell Editor Sheet / Dialog */}
      <ResponsiveSheetDialog
        open={!!cellEditor && !!cellStation}
        onOpenChange={(open) => !open && setCellEditor(null)}
        title={`R${(cellEditor?.roundIdx ?? 0) + 1} · ${cellStation?.name || "未命名關卡"}`}
        description="指派此輪此關卡的對戰小隊"
      >
        {cellEditor && (
          <div className="space-y-3.5">
            <div className="grid grid-cols-2 gap-2">
              {table.teamOrders.map((team) => {
                const selected = teamInCell(cellRaw, team);
                const otherCol = !selected
                  ? table.stations.findIndex(
                      (_, i) =>
                        i !== cellEditor.colIdx &&
                        teamInCell(table.rounds[cellEditor.roundIdx]?.cells[i] || "", team),
                    )
                  : -1;
                const visitedRounds = health.teamStationVisits.get(team.id)?.get(cellEditor.colIdx) ?? [];
                const alreadyVisited = visitedRounds.some((r) => r !== cellEditor.roundIdx);
                const backToBack =
                  !selected &&
                  !!prevRoundPairs &&
                  cellAssignedTeams.some((opp) => prevRoundPairs.has(pairKey(team.id, opp.id)));

                const badges: Array<{ text: string; tone: "err" | "warn" }> = [];
                if (alreadyVisited) badges.push({ text: "已玩", tone: "err" });
                else if (backToBack) badges.push({ text: "連遇", tone: "warn" });
                const currentStationLabel =
                  !selected && otherCol >= 0
                    ? `在${stationShortLabel(table.stations, otherCol)}`
                    : null;

                return (
                  <div
                    key={team.id}
                    className={cn(
                      "flex items-stretch overflow-hidden rounded-2xl",
                      selected
                        ? "bg-tonal-primary text-tonal-on-primary"
                        : "bg-surface-container-high text-foreground",
                    )}
                  >
                    <button
                      type="button"
                      aria-pressed={selected}
                      onClick={() => toggleTeamInEditingCell(team)}
                      className="flex min-h-[54px] flex-1 min-w-0 flex-col justify-center gap-0.5 px-3.5 text-left cursor-pointer transition-[transform,opacity] duration-150 motion-safe:active:scale-[0.96] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary"
                    >
                      <div className="flex items-center gap-1.5 text-xs font-semibold">
                        <span className="truncate">{shortTeamLabel(team.name)}</span>
                        {selected && <Check className="size-3.5 shrink-0" aria-hidden="true" />}
                      </div>
                      {(badges.length > 0 || currentStationLabel) && (
                        <div className="flex flex-wrap items-center gap-1">
                          {badges.map((badge) => (
                            <span
                              key={badge.text}
                              className={cn(
                                "rounded-full px-1.5 py-0.5 text-xs font-semibold leading-none",
                                selected
                                  ? "bg-tonal-on-primary/10 text-tonal-on-primary"
                                  : badge.tone === "err"
                                    ? "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                                    : "bg-amber-500/15 text-amber-800 dark:text-amber-300",
                              )}
                            >
                              {badge.text}
                            </span>
                          ))}
                          {currentStationLabel && (
                            <span
                              className={cn(
                                "text-xs font-medium leading-none",
                                selected ? "text-tonal-on-primary" : "text-fg-secondary",
                              )}
                            >
                              {currentStationLabel}
                            </span>
                          )}
                        </div>
                      )}
                    </button>
                    {otherCol >= 0 && (
                      <button
                        type="button"
                        aria-label={`與${table.stations[otherCol].name || "該關"}互換`}
                        title={`與「${table.stations[otherCol].name || "該關"}」互換`}
                        onClick={() => {
                          void notifySwap(
                            swapStationCells(
                              table,
                              { round: cellEditor.roundIdx, column: cellEditor.colIdx },
                              { round: cellEditor.roundIdx, column: otherCol },
                            ),
                            isEn
                              ? `Swapped with "${table.stations[otherCol].name || "that station"}"`
                              : `已與「${table.stations[otherCol].name || "該關"}」互換`,
                          );
                          setCellEditor(null);
                          triggerHaptic(10);
                        }}
                        className="flex w-11 shrink-0 items-center justify-center border-l border-foreground/[0.08] text-tonal-primary hover:bg-tonal-primary-soft/60 cursor-pointer transition-[transform,background-color] duration-150 active:scale-[0.92] motion-reduce:transition-none"
                      >
                        <ArrowLeftRight className="size-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            <input
              type="text"
              aria-label="自訂格位文字"
              value={cellManualText}
              onChange={(e) => setCellManualText(e.target.value)}
              onBlur={() => {
                if (cellManualText !== cellRaw) {
                  onUpdate(assignStationCell(table, cellEditor.roundIdx, cellEditor.colIdx, cellManualText));
                }
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  if (isImeConfirm(e)) return;
                  e.preventDefault();
                  onUpdate(assignStationCell(table, cellEditor.roundIdx, cellEditor.colIdx, cellManualText));
                  setCellEditor(null);
                }
              }}
              placeholder="自訂文字"
              className="h-11 md:h-10 w-full rounded-full bg-surface-container-high px-4 text-base md:text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
            />

            <div className="flex items-center justify-between pt-1">
              <TonalPillButton
                variant="tonal"
                size="sm"
                className="h-11 md:h-9 px-4"
                onClick={() => {
                  onUpdate(assignStationCell(table, cellEditor.roundIdx, cellEditor.colIdx, REST));
                  setCellManualText(REST);
                  setCellEditor(null);
                }}
              >
                <Coffee className="size-3.5" aria-hidden="true" />
                <span>休息</span>
              </TonalPillButton>
              <TonalPillButton
                variant="primary"
                size="sm"
                className="h-11 md:h-9 px-6"
                onClick={() => setCellEditor(null)}
              >
                完成
              </TonalPillButton>
            </div>
          </div>
        )}
      </ResponsiveSheetDialog>

      {/* Team Stop Picker Sheet / Dialog */}
      <ResponsiveSheetDialog
        open={!!teamSlotEditor && !!slotTeam}
        onOpenChange={(open) => !open && setTeamSlotEditor(null)}
        title={`R${(teamSlotEditor?.roundIdx ?? 0) + 1} · ${slotTeam?.name || ""}`}
        description="設定此小隊本輪前往的關卡"
        maxWidthClass="max-w-xs"
      >
        {teamSlotEditor && slotTeam && (
          <div className="space-y-1.5 pt-1">
            {[
              { value: "", label: "待安排" },
              { value: REST, label: "休息" },
            ].map((opt) => {
              const active = slotSelected === opt.value;
              return (
                <button
                  key={opt.label}
                  type="button"
                  onClick={() => {
                    onUpdate(assignTeam(table, slotTeam, teamSlotEditor.roundIdx, opt.value));
                    setTeamSlotEditor(null);
                    triggerHaptic(6);
                  }}
                  className={cn(
                    "flex h-11 w-full items-center justify-between rounded-full px-4 text-left text-xs font-medium select-none cursor-pointer transition-[transform,background-color,color,filter] duration-150 ease-out active:scale-[0.98] active:brightness-95 dark:active:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary motion-reduce:transition-none",
                    active
                      ? "bg-tonal-primary-soft text-tonal-on-primary-soft font-semibold"
                      : "bg-surface-container-high text-foreground hover:bg-surface-container-hover",
                  )}
                >
                  <span>{opt.label}</span>
                  {active && <Check className="size-3.5" aria-hidden="true" />}
                </button>
              );
            })}
            {table.stations.map((station, i) => {
              const active = slotSelected === station.id;
              const duplicate = table.stations.filter((item) => item.name === station.name).length > 1;
              return (
                <button
                  key={station.id}
                  type="button"
                  onClick={() => {
                    onUpdate(assignTeam(table, slotTeam, teamSlotEditor.roundIdx, station.id));
                    setTeamSlotEditor(null);
                    triggerHaptic(6);
                  }}
                  className={cn(
                    "flex h-11 w-full items-center justify-between rounded-full px-4 text-left text-xs font-medium select-none cursor-pointer transition-[transform,background-color,color,filter] duration-150 ease-out active:scale-[0.98] active:brightness-95 dark:active:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary motion-reduce:transition-none",
                    active
                      ? "bg-tonal-primary text-tonal-on-primary"
                      : "bg-surface-container-high text-foreground hover:bg-surface-container-hover",
                  )}
                >
                  <span className="truncate">
                    {station.name || "未命名關卡"}
                    {duplicate ? `（第 ${i + 1} 關）` : ""}
                  </span>
                  {active && <Check className="size-3.5 shrink-0" aria-hidden="true" />}
                </button>
              );
            })}
          </div>
        )}
      </ResponsiveSheetDialog>

      {/* Team Rename / Delete Sheet / Dialog */}
      <ResponsiveSheetDialog
        open={!!editingTeam}
        onOpenChange={(open) => !open && setEditingTeam(null)}
        title="編輯小隊"
        description="修改小隊名稱或刪除小隊"
        maxWidthClass="max-w-xs"
      >
        <input
          type="text"
          value={teamNameDraft}
          onChange={(e) => setTeamNameDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              if (isImeConfirm(e)) return;
              e.preventDefault();
              if (editingTeam && teamNameDraft.trim()) {
                onUpdate(editTeam(table, editingTeam, teamNameDraft.trim()));
              }
              setEditingTeam(null);
            }
          }}
          className="h-11 md:h-10 w-full rounded-full bg-surface-container-high px-4 text-base md:text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
        />
        <div className="flex items-center justify-between pt-3">
          <TonalPillButton
            variant="ghost"
            size="sm"
            className="h-10 text-rose-600 hover:bg-rose-500/10 hover:text-rose-600 dark:text-rose-400"
            onClick={() => {
              if (editingTeam) {
                const targetTeam = editingTeam;
                setEditingTeam(null);
                setPendingDelete({ kind: "team", team: targetTeam });
              }
            }}
          >
            <Trash2 className="size-3.5" aria-hidden="true" />
            <span>刪除</span>
          </TonalPillButton>
          <TonalPillButton
            variant="primary"
            size="sm"
            className="h-10 px-5"
            onClick={() => {
              if (editingTeam && teamNameDraft.trim()) {
                onUpdate(editTeam(table, editingTeam, teamNameDraft.trim()));
              }
              setEditingTeam(null);
            }}
          >
            儲存
          </TonalPillButton>
        </div>
      </ResponsiveSheetDialog>

      {/* Table Settings / Rename / Day / Delete Sheet / Dialog */}
      <ResponsiveSheetDialog
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        title="表格設定"
        description="修改闖關表標題、日期或刪除表格"
        maxWidthClass="max-w-xs"
      >
        <div className="space-y-3 text-xs">
          <label className="block space-y-1">
            <span className="text-muted-foreground font-medium">表格標題</span>
            <input
              type="text"
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  if (isImeConfirm(e)) return;
                  e.preventDefault();
                  onUpdate({ title: titleDraft.trim() || table.title, day: dayDraft });
                  setSettingsOpen(false);
                }
              }}
              className="h-11 md:h-10 w-full rounded-full bg-surface-container-high px-4 text-base md:text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
            />
          </label>
          <div className="space-y-1.5">
            <span className="text-muted-foreground font-medium">所屬日期</span>
            <div className="grid grid-cols-5 gap-1.5">
              {DAY_OPTIONS.map((d) => (
                <button
                  key={d}
                  type="button"
                  aria-pressed={dayDraft === d}
                  onClick={() => setDayDraft(d)}
                  className={cn(
                    "min-h-10 md:min-h-9 w-full rounded-full px-1.5 text-center text-xs font-medium tabular-nums cursor-pointer select-none transition-transform duration-150 motion-safe:active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary motion-reduce:transition-none",
                    dayDraft === d
                      ? "bg-tonal-primary text-tonal-on-primary"
                      : "bg-surface-container-high text-foreground hover:bg-surface-container-hover",
                  )}
                >
                  {d}
                </button>
              ))}
            </div>
          </div>
        </div>
        <div className="flex items-center justify-between pt-3">
          <TonalPillButton
            variant="ghost"
            size="sm"
            className="h-10 text-rose-600 hover:bg-rose-500/10 hover:text-rose-600 dark:text-rose-400"
            onClick={() => {
              setSettingsOpen(false);
              setPendingDelete({ kind: "table" });
            }}
          >
            <Trash2 className="size-3.5" aria-hidden="true" />
            <span>{t("DELETE_TABLE")}</span>
          </TonalPillButton>
          <TonalPillButton
            variant="primary"
            size="sm"
            className="h-10 px-5"
            onClick={() => {
              onUpdate({ title: titleDraft.trim() || table.title, day: dayDraft });
              setSettingsOpen(false);
            }}
          >
            儲存
          </TonalPillButton>
        </div>
      </ResponsiveSheetDialog>

      <AlertDialog
        open={!!pendingDelete && !isReadOnly}
        onOpenChange={(open) => {
          if (!open) setPendingDelete(null);
        }}
      >
        <AlertDialogContent className="rounded-2xl bg-surface-container">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {pendingDelete?.kind === "table" && "刪除這張闖關表？"}
              {pendingDelete?.kind === "station" && `移除關卡「${pendingDelete.name}」？`}
              {pendingDelete?.kind === "round" && `刪除第 ${pendingDelete.idx + 1} 輪？`}
              {pendingDelete?.kind === "team" && `刪除小隊「${pendingDelete.team.name}」？`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {pendingDelete?.kind === "table" &&
                `確定要永久刪除「${table.title || "未命名闖關表"}」嗎？此操作將清除所有輪次、關卡與小隊配對。`}
              {pendingDelete?.kind === "station" &&
                "移除後，所有輪次中此關卡的對戰紀錄與小隊指派將一併清除。"}
              {pendingDelete?.kind === "round" &&
                "刪除後，此輪所有關卡的對戰配對與小隊行程將一併移除。"}
              {pendingDelete?.kind === "team" &&
                "刪除後，此小隊在各輪次中的對戰紀錄將一併清除。"}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-full">取消</AlertDialogCancel>
            <AlertDialogAction
              className="rounded-full bg-rose-600 text-white hover:bg-rose-700"
              onClick={() => {
                if (!pendingDelete) return;
                const target = pendingDelete;
                setPendingDelete(null);
                if (target.kind === "table") {
                  void onDelete();
                } else if (target.kind === "station") {
                  removeStation(target.idx);
                } else if (target.kind === "round") {
                  onUpdate({
                    rounds: table.rounds.filter((_, i) => i !== target.idx),
                    teamOrders: table.teamOrders.map((team) => ({
                      ...team,
                      stations: (team.stations || []).filter((_, i) => i !== target.idx),
                    })),
                  });
                } else if (target.kind === "team") {
                  onUpdate(editTeam(table, target.team, null));
                  setEditingTeam(null);
                }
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
