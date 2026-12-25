"use client";

import { useEffect, useState } from "react";
import { RotationTableData, Station, TeamOrder } from "@/types/plan";
import {
  assignStationCell,
  assignTeam,
  editTeam,
  REST,
  rotationStop,
  stationForValue,
  teamInCell,
  teamKey,
} from "@/lib/rotation-itinerary";
import { Check, Coffee, Pencil, Plus, Settings2, Trash2 } from "lucide-react";
import { TonalCard, TonalPillButton } from "@/components/ui/studio-primitives";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn, stripHtml } from "@/lib/utils";
import { useAuth } from "@/lib/auth-context";
import { keepAssigneeBindings, resolveAssigneeWithNickname, splitPersonnel } from "@/lib/plan-personnel";
import { useTranslation } from "@/lib/i18n-context";

interface AdminRotationTableProps {
  table: RotationTableData;
  onUpdate: (updates: Partial<RotationTableData>) => void;
  onDelete: () => void;
  isReadOnly?: boolean;
  initialRoundIndex?: number;
}

function teamNumber(name: string) {
  const matched = name.normalize("NFKC").match(/\d+/);
  return matched ? matched[0] : name;
}

function shortTeamLabel(name: string) {
  const matched = name.normalize("NFKC").match(/\d+/);
  return matched ? `${matched[0]}隊` : name;
}

const DAY_OPTIONS = ["Day 1", "Day 2", "Day 3", "Day 4", "Day 5"];

export function AdminRotationTable({
  table,
  onUpdate,
  onDelete,
  isReadOnly = true,
  initialRoundIndex = 0,
}: AdminRotationTableProps) {
  const { t } = useTranslation();
  const { memberNicknames, nicknameIndex } = useAuth();

  const [mode, setMode] = useState<"station" | "team">("station");
  const [traceTeamId, setTraceTeamId] = useState<string | null>(null);
  const [focusedRound, setFocusedRound] = useState(Math.max(0, initialRoundIndex));

  const [editingStationIdx, setEditingStationIdx] = useState<number | null>(null);
  const [stationDraft, setStationDraft] = useState({ name: "", location: "", lead: "", assistant: "" });

  const [cellEditor, setCellEditor] = useState<{ roundIdx: number; colIdx: number } | null>(null);
  const [cellManualText, setCellManualText] = useState("");

  const [teamSlotEditor, setTeamSlotEditor] = useState<{ teamId: string; roundIdx: number } | null>(null);
  const [editingTeam, setEditingTeam] = useState<TeamOrder | null>(null);
  const [teamNameDraft, setTeamNameDraft] = useState("");

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [titleDraft, setTitleDraft] = useState(table.title);
  const [dayDraft, setDayDraft] = useState(table.day || "Day 1");

  useEffect(() => {
    setFocusedRound(Math.max(0, initialRoundIndex));
  }, [initialRoundIndex]);

  useEffect(() => {
    if (isReadOnly) {
      setEditingStationIdx(null);
      setCellEditor(null);
      setTeamSlotEditor(null);
      setEditingTeam(null);
      setSettingsOpen(false);
    }
  }, [isReadOnly]);

  const activeRoundIdx =
    table.rounds.length > 0 ? Math.max(0, Math.min(focusedRound, table.rounds.length - 1)) : 0;

  const traceTeam = traceTeamId ? table.teamOrders.find((team) => team.id === traceTeamId) : undefined;

  const addStation = () => {
    if (isReadOnly) return;
    const newStationId = Math.random().toString(36).slice(2, 11);
    const newStation: Station = {
      id: newStationId,
      name: `${t("STATION_LABEL")}${table.stations.length + 1}`,
      location: "",
      lead: "",
      assistant: "",
    };
    onUpdate({
      stations: [...table.stations, newStation],
      rounds: table.rounds.map((r) => ({ cells: [...r.cells, ""] })),
    });
    setEditingStationIdx(table.stations.length);
    setStationDraft({ name: newStation.name, location: "", lead: "", assistant: "" });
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
  };

  const updateStation = (idx: number, updates: Partial<Station>) => {
    if (isReadOnly) return;
    const newStations = [...table.stations];
    const current = newStations[idx];
    if (!current) return;
    const assignees = (value: string, role: "lead" | "assistant") => {
      const prior = role === "lead" ? current.leadAssignees : current.assistantAssignees;
      return keepAssigneeBindings(splitPersonnel(value), prior ?? []).map((entry) =>
        resolveAssigneeWithNickname(entry, memberNicknames, nicknameIndex),
      );
    };
    const nextLead = updates.lead !== undefined ? assignees(updates.lead, "lead") : undefined;
    const nextAssistant = updates.assistant !== undefined ? assignees(updates.assistant, "assistant") : undefined;
    newStations[idx] = {
      ...current,
      ...updates,
      ...(nextLead ? { lead: nextLead.map((entry) => entry.name).join("、"), leadAssignees: nextLead } : {}),
      ...(nextAssistant
        ? { assistant: nextAssistant.map((entry) => entry.name).join("、"), assistantAssignees: nextAssistant }
        : {}),
    };
    const teamOrders = table.teamOrders.map((team) => ({
      ...team,
      stations: (team.stations || []).map((value) => stationForValue(table.stations, value)?.id || value),
    }));
    onUpdate(updates.name !== undefined ? { stations: newStations, teamOrders } : { stations: newStations });
  };

  const saveStationDraft = () => {
    if (editingStationIdx === null) return;
    updateStation(editingStationIdx, {
      name: stationDraft.name.trim() || table.stations[editingStationIdx]?.name || "未命名關卡",
      location: stationDraft.location,
      lead: stationDraft.lead,
      assistant: stationDraft.assistant,
    });
    setEditingStationIdx(null);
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

  const openStationEditor = (idx: number) => {
    if (isReadOnly) return;
    const st = table.stations[idx];
    if (!st) return;
    setEditingStationIdx(idx);
    setStationDraft({
      name: st.name || "",
      location: stripHtml(st.location),
      lead: stripHtml(st.lead),
      assistant: stripHtml(st.assistant),
    });
  };

  const openCellEditor = (roundIdx: number, colIdx: number) => {
    if (isReadOnly) return;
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

  const slotTeam = teamSlotEditor ? table.teamOrders.find((item) => item.id === teamSlotEditor.teamId) : undefined;
  const slotStop = slotTeam && teamSlotEditor ? rotationStop(table, slotTeam, teamSlotEditor.roundIdx) : undefined;
  const slotSelected = slotStop
    ? slotStop.station?.id ?? (slotStop.label === "休息" ? REST : slotTeam?.stations?.[teamSlotEditor!.roundIdx] || "")
    : "";

  const editingStation = editingStationIdx !== null ? table.stations[editingStationIdx] : undefined;
  const cellStation = cellEditor ? table.stations[cellEditor.colIdx] : undefined;
  const cellRaw = cellEditor ? table.rounds[cellEditor.roundIdx]?.cells[cellEditor.colIdx] || "" : "";

  return (
    <div className="mx-auto w-full max-w-[960px] space-y-2.5">
      {/* Single Slim Control Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <div role="group" aria-label="總表檢視模式" className="inline-flex shrink-0 rounded-full bg-surface-container p-1 gap-0.5">
            <button
              type="button"
              aria-pressed={mode === "station"}
              onClick={() => setMode("station")}
              className={cn(
                "h-7 rounded-full px-3 text-xs font-medium transition-colors cursor-pointer",
                mode === "station"
                  ? "bg-tonal-primary-soft text-tonal-on-primary-soft font-semibold"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              依關卡
            </button>
            <button
              type="button"
              aria-pressed={mode === "team"}
              onClick={() => setMode("team")}
              className={cn(
                "h-7 rounded-full px-3 text-xs font-medium transition-colors cursor-pointer",
                mode === "team"
                  ? "bg-tonal-primary-soft text-tonal-on-primary-soft font-semibold"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              依小隊
            </button>
          </div>

          {mode === "station" && table.teamOrders.length > 0 && (
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar" aria-label="聚焦小隊動線">
              <button
                type="button"
                aria-pressed={!traceTeamId}
                onClick={() => setTraceTeamId(null)}
                className={cn(
                  "h-7 shrink-0 rounded-full px-2.5 text-xs font-medium transition-colors cursor-pointer",
                  !traceTeamId
                    ? "bg-tonal-primary text-tonal-on-primary"
                    : "bg-surface-container text-muted-foreground hover:bg-surface-container-high hover:text-foreground",
                )}
              >
                全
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
                      "h-7 min-w-[28px] shrink-0 rounded-full px-2 text-xs font-medium tabular-nums transition-colors cursor-pointer",
                      active
                        ? "bg-tonal-primary text-tonal-on-primary"
                        : "bg-surface-container text-muted-foreground hover:bg-surface-container-high hover:text-foreground",
                    )}
                  >
                    {teamNumber(team.name)}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {!isReadOnly && (
          <div className="flex items-center gap-1.5 shrink-0">
            <TonalPillButton
              variant="soft"
              size="sm"
              className="h-8 px-3"
              onClick={mode === "station" ? addStation : addTeam}
            >
              <Plus className="size-3.5" aria-hidden="true" />
              <span>{mode === "station" ? "關卡" : "小隊"}</span>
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
          </div>
        )}
      </div>

      {/* Borderless Tonal Matrix Card */}
      <TonalCard className="p-2 sm:p-3 overflow-hidden">
        <div className="overflow-x-auto no-scrollbar">
          {mode === "station" ? (
            <table className="w-full min-w-[620px] border-separate border-spacing-y-1">
              <thead>
                <tr>
                  <th className="sticky left-0 z-10 w-20 bg-surface-container px-2.5 py-2 text-left text-xs font-medium text-fg-secondary">
                    輪次
                  </th>
                  {table.stations.map((station, idx) => (
                    <th key={station.id} className="px-2.5 py-2 text-left align-bottom">
                      {!isReadOnly ? (
                        <button
                          type="button"
                          onClick={() => openStationEditor(idx)}
                          className="w-full rounded-xl p-1 -m-1 text-left hover:bg-surface-container-high transition-colors cursor-pointer"
                        >
                          <div className="flex items-center gap-1 text-xs sm:text-sm font-semibold text-foreground">
                            <span className="truncate">{station.name || "未命名關卡"}</span>
                            <Pencil className="size-3 shrink-0 text-tonal-primary" aria-hidden="true" />
                          </div>
                          <div className="truncate text-[11px] font-normal text-fg-secondary">
                            {stripHtml(station.location) || "地點待填"}
                          </div>
                        </button>
                      ) : (
                        <>
                          <div className="truncate text-xs sm:text-sm font-semibold text-foreground">
                            {station.name || "未命名關卡"}
                          </div>
                          <div className="truncate text-[11px] font-normal text-fg-secondary">
                            {stripHtml(station.location) || "地點待填"}
                          </div>
                        </>
                      )}
                    </th>
                  ))}
                  {!isReadOnly && table.rounds.length > 1 && <th className="w-8" />}
                </tr>
              </thead>
              <tbody>
                {table.rounds.map((round, rIdx) => {
                  const isNow = rIdx === activeRoundIdx;
                  const rowBg = isNow
                    ? "bg-tonal-primary-soft/55"
                    : rIdx % 2 === 0
                      ? "bg-background/70"
                      : "bg-transparent";

                  return (
                    <tr key={rIdx}>
                      <td className="sticky left-0 z-10 bg-surface-container px-2.5 py-2.5 rounded-l-xl whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setFocusedRound(rIdx)}
                          className={cn(
                            "text-xs font-semibold tabular-nums cursor-pointer",
                            isNow ? "text-tonal-primary" : "text-muted-foreground hover:text-foreground",
                          )}
                        >
                          第 {rIdx + 1} 輪
                        </button>
                      </td>
                      {table.stations.map((_, sIdx) => {
                        const raw = round.cells[sIdx]?.trim() || "";
                        const isRest = !raw || [REST, "休", "休息", "輪空"].includes(raw);
                        const assignedTeams = isRest
                          ? []
                          : table.teamOrders.filter((team) => teamInCell(raw, team));
                        const hasTrace = !!traceTeam && teamInCell(raw, traceTeam);
                        const dimmed = !!traceTeam && !hasTrace;
                        const labelText = isRest
                          ? "休"
                          : assignedTeams.length > 0
                            ? assignedTeams.map((team) => shortTeamLabel(team.name)).join(" vs ")
                            : raw;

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
                              disabled={isReadOnly}
                              onClick={() => openCellEditor(rIdx, sIdx)}
                              className={cn(
                                "w-full whitespace-nowrap rounded-xl px-2 py-2 text-center text-xs sm:px-2.5 sm:text-sm font-medium transition-colors",
                                !isReadOnly && "cursor-pointer hover:ring-1 hover:ring-tonal-primary/50",
                                dimmed && "opacity-25",
                                hasTrace
                                  ? "bg-tonal-primary text-tonal-on-primary"
                                  : isRest
                                    ? "text-muted-foreground/70 font-normal"
                                    : "bg-surface-container-high text-foreground",
                              )}
                            >
                              {labelText}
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
                            onClick={() =>
                              onUpdate({
                                rounds: table.rounds.filter((_, i) => i !== rIdx),
                                teamOrders: table.teamOrders.map((team) => ({
                                  ...team,
                                  stations: (team.stations || []).filter((_, i) => i !== rIdx),
                                })),
                              })
                            }
                            className="p-1 rounded-full text-muted-foreground hover:text-rose-500 transition-colors cursor-pointer"
                          >
                            <Trash2 className="size-3.5" aria-hidden="true" />
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          ) : (
            <table className="w-full min-w-[600px] border-separate border-spacing-y-1">
              <thead>
                <tr>
                  <th className="sticky left-0 z-10 w-24 bg-surface-container px-2.5 py-2 text-left text-xs font-medium text-fg-secondary">
                    小隊
                  </th>
                  {table.rounds.map((_, rIdx) => (
                    <th
                      key={rIdx}
                      className={cn(
                        "px-2 py-2 text-center text-xs font-medium tabular-nums",
                        rIdx === activeRoundIdx ? "text-tonal-primary" : "text-muted-foreground",
                      )}
                    >
                      第 {rIdx + 1} 輪
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {table.teamOrders.map((team, tIdx) => {
                  const rowBg = tIdx % 2 === 0 ? "bg-background/70" : "bg-transparent";
                  return (
                    <tr key={team.id}>
                      <td className="sticky left-0 z-10 bg-surface-container px-2.5 py-2.5 rounded-l-xl whitespace-nowrap">
                        {!isReadOnly ? (
                          <button
                            type="button"
                            onClick={() => openTeamEditor(team)}
                            className="inline-flex items-center gap-1 text-xs sm:text-sm font-semibold text-foreground hover:text-tonal-primary cursor-pointer"
                          >
                            <span>{team.name}</span>
                            <Pencil className="size-3 opacity-60" aria-hidden="true" />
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
                              disabled={isReadOnly}
                              onClick={() => setTeamSlotEditor({ teamId: team.id, roundIdx: rIdx })}
                              className={cn(
                                "w-full rounded-xl px-2 py-2 text-center transition-colors",
                                !isReadOnly && "cursor-pointer hover:ring-1 hover:ring-tonal-primary/50",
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
                                    <div className="text-[11px] tabular-nums text-muted-foreground">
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
        </div>

        {!isReadOnly && mode === "station" && (
          <div className="flex justify-end px-1.5 pt-2 pb-0.5">
            <TonalPillButton
              variant="tonal"
              size="sm"
              className="h-8 px-3"
              onClick={() =>
                onUpdate({
                  rounds: [...table.rounds, { cells: new Array(table.stations.length).fill("") }],
                  teamOrders: table.teamOrders.map((team) => ({
                    ...team,
                    stations: [...table.rounds.map((_, i) => team.stations?.[i] || ""), ""],
                  })),
                })
              }
            >
              <Plus className="size-3.5" aria-hidden="true" />
              <span>{t("ADD_ROUND")}</span>
            </TonalPillButton>
          </div>
        )}
      </TonalCard>

      {/* Station Editor Dialog */}
      <Dialog open={!!editingStation} onOpenChange={(open) => !open && setEditingStationIdx(null)}>
        <DialogContent className="max-w-sm rounded-[28px] border-none bg-surface-container shadow-2xl p-6">
          <DialogHeader className="text-left space-y-1">
            <DialogTitle className="text-base font-semibold">編輯關卡資訊</DialogTitle>
            <DialogDescription className="sr-only">修改關卡名稱、地點與主副關主</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-xs">
            {(
              [
                ["name", "關卡名稱"],
                ["location", t("LOCATION")],
                ["lead", t("LEAD")],
                ["assistant", t("ASSISTANT")],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="block space-y-1">
                <span className="text-muted-foreground font-medium">{label}</span>
                <input
                  type="text"
                  value={stationDraft[key]}
                  onChange={(e) => setStationDraft((prev) => ({ ...prev, [key]: e.target.value }))}
                  className="h-10 w-full rounded-full bg-surface-container-high px-4 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-tonal-primary"
                />
              </label>
            ))}
          </div>
          <div className="flex items-center justify-between pt-2">
            {editingStationIdx !== null && table.stations.length > 1 ? (
              <TonalPillButton
                variant="ghost"
                size="sm"
                className="text-rose-600 hover:bg-rose-500/10 hover:text-rose-600 dark:text-rose-400"
                onClick={() => removeStation(editingStationIdx)}
              >
                <Trash2 className="size-3.5" aria-hidden="true" />
                <span>移除</span>
              </TonalPillButton>
            ) : (
              <span />
            )}
            <TonalPillButton variant="primary" size="sm" className="px-5" onClick={saveStationDraft}>
              儲存
            </TonalPillButton>
          </div>
        </DialogContent>
      </Dialog>

      {/* Matchup Cell Editor Dialog */}
      <Dialog open={!!cellEditor && !!cellStation} onOpenChange={(open) => !open && setCellEditor(null)}>
        <DialogContent className="max-w-sm rounded-[28px] border-none bg-surface-container shadow-2xl p-6">
          <DialogHeader className="text-left space-y-1">
            <DialogTitle className="text-base font-semibold tabular-nums">
              第 {(cellEditor?.roundIdx ?? 0) + 1} 輪 · {cellStation?.name || "未命名關卡"}
            </DialogTitle>
            <DialogDescription className="sr-only">指派此輪此關卡的對戰小隊</DialogDescription>
          </DialogHeader>

          {cellEditor && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                {table.teamOrders.map((team) => {
                  const selected = teamInCell(cellRaw, team);
                  const otherCol = !selected
                    ? table.stations.findIndex(
                        (_, i) => i !== cellEditor.colIdx && teamInCell(table.rounds[cellEditor.roundIdx]?.cells[i] || "", team),
                      )
                    : -1;
                  return (
                    <button
                      key={team.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => toggleTeamInEditingCell(team)}
                      className={cn(
                        "rounded-2xl p-3 text-left transition-colors cursor-pointer",
                        selected
                          ? "bg-tonal-primary text-tonal-on-primary"
                          : "bg-surface-container-high text-foreground hover:bg-surface-container-hover",
                      )}
                    >
                      <div className="text-xs font-semibold">{team.name}</div>
                      <div className={cn("truncate text-[11px]", selected ? "opacity-85" : "text-muted-foreground")}>
                        {selected ? "已排入" : otherCol >= 0 ? `在${table.stations[otherCol].name}` : "休息"}
                      </div>
                    </button>
                  );
                })}
              </div>

              <label className="block space-y-1 text-xs">
                <span className="text-muted-foreground font-medium">自訂格位文字</span>
                <input
                  type="text"
                  value={cellManualText}
                  onChange={(e) => setCellManualText(e.target.value)}
                  onBlur={() => {
                    if (cellManualText !== cellRaw) {
                      onUpdate(assignStationCell(table, cellEditor.roundIdx, cellEditor.colIdx, cellManualText));
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      onUpdate(assignStationCell(table, cellEditor.roundIdx, cellEditor.colIdx, cellManualText));
                      setCellEditor(null);
                    }
                  }}
                  placeholder="例如：1 vs 2 或 —"
                  className="h-10 w-full rounded-full bg-surface-container-high px-4 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-tonal-primary"
                />
              </label>

              <div className="flex items-center justify-between pt-1">
                <TonalPillButton
                  variant="tonal"
                  size="sm"
                  onClick={() => {
                    onUpdate(assignStationCell(table, cellEditor.roundIdx, cellEditor.colIdx, REST));
                    setCellManualText(REST);
                    setCellEditor(null);
                  }}
                >
                  <Coffee className="size-3.5" aria-hidden="true" />
                  <span>設為休息</span>
                </TonalPillButton>
                <TonalPillButton variant="primary" size="sm" className="px-5" onClick={() => setCellEditor(null)}>
                  完成
                </TonalPillButton>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Team Stop Picker Dialog */}
      <Dialog open={!!teamSlotEditor && !!slotTeam} onOpenChange={(open) => !open && setTeamSlotEditor(null)}>
        <DialogContent className="max-w-xs rounded-[28px] border-none bg-surface-container shadow-2xl p-6">
          <DialogHeader className="text-left space-y-1">
            <DialogTitle className="text-sm font-semibold tabular-nums">
              第 {(teamSlotEditor?.roundIdx ?? 0) + 1} 輪 · {slotTeam?.name}
            </DialogTitle>
            <DialogDescription className="sr-only">設定此小隊本輪前往的關卡</DialogDescription>
          </DialogHeader>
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
                    }}
                    className={cn(
                      "flex h-10 w-full items-center justify-between rounded-full px-4 text-left text-xs font-medium cursor-pointer transition-colors",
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
                    }}
                    className={cn(
                      "flex h-10 w-full items-center justify-between rounded-full px-4 text-left text-xs font-medium cursor-pointer transition-colors",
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
        </DialogContent>
      </Dialog>

      {/* Team Rename / Delete Dialog */}
      <Dialog open={!!editingTeam} onOpenChange={(open) => !open && setEditingTeam(null)}>
        <DialogContent className="max-w-xs rounded-[28px] border-none bg-surface-container shadow-2xl p-6">
          <DialogHeader className="text-left space-y-1">
            <DialogTitle className="text-sm font-semibold">編輯小隊</DialogTitle>
            <DialogDescription className="sr-only">修改小隊名稱或刪除小隊</DialogDescription>
          </DialogHeader>
          <input
            type="text"
            value={teamNameDraft}
            onChange={(e) => setTeamNameDraft(e.target.value)}
            className="h-10 w-full rounded-full bg-surface-container-high px-4 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-tonal-primary"
          />
          <div className="flex items-center justify-between pt-1">
            <TonalPillButton
              variant="ghost"
              size="sm"
              className="text-rose-600 hover:bg-rose-500/10 hover:text-rose-600 dark:text-rose-400"
              onClick={() => {
                if (editingTeam) onUpdate(editTeam(table, editingTeam, null));
                setEditingTeam(null);
              }}
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
              <span>刪除</span>
            </TonalPillButton>
            <TonalPillButton
              variant="primary"
              size="sm"
              className="px-5"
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
        </DialogContent>
      </Dialog>

      {/* Table Settings / Rename / Day / Delete Dialog */}
      <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
        <DialogContent className="max-w-xs rounded-[28px] border-none bg-surface-container shadow-2xl p-6">
          <DialogHeader className="text-left space-y-1">
            <DialogTitle className="text-base font-semibold">表格設定</DialogTitle>
            <DialogDescription className="sr-only">修改闖關表標題、日期或刪除表格</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-xs">
            <label className="block space-y-1">
              <span className="text-muted-foreground font-medium">表格標題</span>
              <input
                type="text"
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                className="h-10 w-full rounded-full bg-surface-container-high px-4 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-tonal-primary"
              />
            </label>
            <div className="space-y-1.5">
              <span className="text-muted-foreground font-medium">所屬日期</span>
              <div className="flex flex-wrap gap-1.5">
                {DAY_OPTIONS.map((d) => (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={dayDraft === d}
                    onClick={() => setDayDraft(d)}
                    className={cn(
                      "h-8 rounded-full px-3 text-xs font-medium tabular-nums cursor-pointer transition-colors",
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
          <div className="flex items-center justify-between pt-2">
            <TonalPillButton
              variant="ghost"
              size="sm"
              className="text-rose-600 hover:bg-rose-500/10 hover:text-rose-600 dark:text-rose-400"
              onClick={() => {
                setSettingsOpen(false);
                onDelete();
              }}
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
              <span>{t("DELETE_TABLE")}</span>
            </TonalPillButton>
            <TonalPillButton
              variant="primary"
              size="sm"
              className="px-5"
              onClick={() => {
                onUpdate({ title: titleDraft.trim() || table.title, day: dayDraft });
                setSettingsOpen(false);
              }}
            >
              儲存
            </TonalPillButton>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
