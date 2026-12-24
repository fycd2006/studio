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
          <div role="group" aria-label="總表檢視模式" className="inline-flex shrink-0 rounded-lg bg-stone-900/[0.05] dark:bg-white/[0.06] p-0.5">
            <button
              type="button"
              aria-pressed={mode === "station"}
              onClick={() => setMode("station")}
              className={cn(
                "h-7 rounded-md px-3 text-xs font-medium transition-all cursor-pointer",
                mode === "station"
                  ? "bg-white dark:bg-[#1E252A] text-foreground shadow-xs"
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
                "h-7 rounded-md px-3 text-xs font-medium transition-all cursor-pointer",
                mode === "team"
                  ? "bg-white dark:bg-[#1E252A] text-foreground shadow-xs"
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
                  "h-7 shrink-0 rounded-md px-2.5 font-mono text-xs font-medium transition-colors cursor-pointer",
                  !traceTeamId
                    ? "bg-stone-900 text-[#FAF8F5] dark:bg-[#F8FAFC] dark:text-[#0B1012]"
                    : "bg-stone-900/[0.05] dark:bg-white/[0.06] text-muted-foreground hover:text-foreground",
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
                      "h-7 min-w-[28px] shrink-0 rounded-md px-2 font-mono text-xs font-medium transition-colors cursor-pointer",
                      active
                        ? "bg-orange-500 text-white"
                        : "bg-stone-900/[0.05] dark:bg-white/[0.06] text-muted-foreground hover:text-foreground",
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
            <button
              type="button"
              onClick={mode === "station" ? addStation : addTeam}
              className="inline-flex h-7 items-center gap-1 rounded-md bg-orange-500/12 dark:bg-orange-500/20 px-3 font-mono text-xs font-medium text-orange-600 dark:text-orange-400 hover:bg-orange-500/20 transition-colors cursor-pointer"
            >
              <Plus className="size-3.5" />
              <span>{mode === "station" ? "關卡" : "小隊"}</span>
            </button>
            <button
              type="button"
              onClick={openSettings}
              aria-label="表格設定"
              title="表格設定與重新命名"
              className="flex size-7 items-center justify-center rounded-md bg-stone-900/[0.05] dark:bg-white/[0.06] text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
            >
              <Settings2 className="size-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Borderless Matrix Card */}
      <div className="rounded-xl border-none bg-white dark:bg-[#14191C] shadow-sm dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_14px_36px_rgba(0,0,0,0.45)] p-2 sm:p-3 overflow-hidden">
        <div className="overflow-x-auto no-scrollbar">
          {mode === "station" ? (
            <table className="w-full min-w-[620px] border-separate border-spacing-y-1">
              <thead>
                <tr>
                  <th className="sticky left-0 z-10 w-20 bg-white dark:bg-[#14191C] px-2.5 py-2 text-left font-mono text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                    ROUND
                  </th>
                  {table.stations.map((station, idx) => (
                    <th key={station.id} className="px-2.5 py-2 text-left align-bottom">
                      {!isReadOnly ? (
                        <button
                          type="button"
                          onClick={() => openStationEditor(idx)}
                          className="w-full rounded-md p-1 -m-1 text-left hover:bg-stone-500/[0.05] dark:hover:bg-white/[0.05] transition-colors cursor-pointer"
                        >
                          <div className="flex items-center gap-1 text-xs sm:text-sm font-semibold text-foreground">
                            <span className="truncate">{station.name || "未命名關卡"}</span>
                            <Pencil className="size-3 shrink-0 text-orange-500" />
                          </div>
                          <div className="truncate text-[11px] font-normal text-muted-foreground">
                            {stripHtml(station.location) || "地點待填"}
                          </div>
                        </button>
                      ) : (
                        <>
                          <div className="truncate text-xs sm:text-sm font-semibold text-foreground">
                            {station.name || "未命名關卡"}
                          </div>
                          <div className="truncate text-[11px] font-normal text-muted-foreground">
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
                    ? "bg-orange-500/[0.06] dark:bg-orange-500/10"
                    : rIdx % 2 === 0
                      ? "bg-[#F2EFE9]/70 dark:bg-[#0D1214]"
                      : "bg-transparent";

                  return (
                    <tr key={rIdx}>
                      <td className="sticky left-0 z-10 bg-white dark:bg-[#14191C] px-2.5 py-2.5 rounded-l-lg whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setFocusedRound(rIdx)}
                          className={cn(
                            "font-mono text-xs font-semibold cursor-pointer",
                            isNow ? "text-orange-600 dark:text-orange-400" : "text-muted-foreground hover:text-foreground",
                          )}
                        >
                          第 {rIdx + 1} 輪
                        </button>
                      </td>
                      {table.stations.map((_, sIdx) => {
                        const raw = round.cells[sIdx]?.trim() || "";
                        const isRest = !raw || [REST, "休息", "輪空"].includes(raw);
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
                              sIdx === table.stations.length - 1 && !(!isReadOnly && table.rounds.length > 1) && "rounded-r-lg",
                            )}
                          >
                            <button
                              type="button"
                              disabled={isReadOnly}
                              onClick={() => openCellEditor(rIdx, sIdx)}
                              className={cn(
                                "w-full rounded-md px-2.5 py-2 text-center text-xs sm:text-sm font-medium transition-all",
                                !isReadOnly && "cursor-pointer hover:ring-1 hover:ring-orange-500/40",
                                dimmed && "opacity-25",
                                hasTrace
                                  ? "bg-orange-500 text-white"
                                  : isRest
                                    ? "text-muted-foreground/70 font-normal"
                                    : "bg-white dark:bg-[#1E252A] text-foreground shadow-xs",
                              )}
                            >
                              {labelText}
                            </button>
                          </td>
                        );
                      })}
                      {!isReadOnly && table.rounds.length > 1 && (
                        <td className={cn("px-0.5 rounded-r-lg text-center", rowBg)}>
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
                            className="p-1 rounded-md text-muted-foreground hover:text-rose-500 transition-colors cursor-pointer"
                          >
                            <Trash2 className="size-3.5" />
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
                  <th className="sticky left-0 z-10 w-24 bg-white dark:bg-[#14191C] px-2.5 py-2 text-left font-mono text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                    TEAM
                  </th>
                  {table.rounds.map((_, rIdx) => (
                    <th
                      key={rIdx}
                      className={cn(
                        "px-2 py-2 text-center font-mono text-xs font-medium",
                        rIdx === activeRoundIdx ? "text-orange-600 dark:text-orange-400" : "text-muted-foreground",
                      )}
                    >
                      第 {rIdx + 1} 輪
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {table.teamOrders.map((team, tIdx) => {
                  const rowBg = tIdx % 2 === 0 ? "bg-[#F2EFE9]/70 dark:bg-[#0D1214]" : "bg-transparent";
                  return (
                    <tr key={team.id}>
                      <td className="sticky left-0 z-10 bg-white dark:bg-[#14191C] px-2.5 py-2.5 rounded-l-lg whitespace-nowrap">
                        {!isReadOnly ? (
                          <button
                            type="button"
                            onClick={() => openTeamEditor(team)}
                            className="inline-flex items-center gap-1 text-xs sm:text-sm font-semibold text-foreground hover:text-orange-600 dark:hover:text-orange-400 cursor-pointer"
                          >
                            <span>{team.name}</span>
                            <Pencil className="size-3 opacity-60" />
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
                              isNow ? "bg-orange-500/[0.06] dark:bg-orange-500/10" : rowBg,
                              rIdx === table.rounds.length - 1 && "rounded-r-lg",
                            )}
                          >
                            <button
                              type="button"
                              disabled={isReadOnly}
                              onClick={() => setTeamSlotEditor({ teamId: team.id, roundIdx: rIdx })}
                              className={cn(
                                "w-full rounded-md px-2 py-2 text-center transition-all",
                                !isReadOnly && "cursor-pointer hover:ring-1 hover:ring-orange-500/40",
                                stop.station
                                  ? !isReadOnly
                                    ? "bg-white dark:bg-[#1E252A] shadow-xs"
                                    : ""
                                  : "text-muted-foreground",
                              )}
                            >
                              {stop.station ? (
                                <>
                                  <div className="truncate text-xs font-semibold text-foreground">{stop.label}</div>
                                  {oppText && (
                                    <div className="font-mono text-[11px] text-muted-foreground">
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
            <button
              type="button"
              onClick={() =>
                onUpdate({
                  rounds: [...table.rounds, { cells: new Array(table.stations.length).fill("") }],
                  teamOrders: table.teamOrders.map((team) => ({
                    ...team,
                    stations: [...table.rounds.map((_, i) => team.stations?.[i] || ""), ""],
                  })),
                })
              }
              className="inline-flex h-7 items-center gap-1 rounded-md bg-stone-900/[0.05] dark:bg-white/[0.06] px-3 font-mono text-xs font-medium text-foreground hover:bg-orange-500/10 hover:text-orange-600 dark:hover:text-orange-400 transition-colors cursor-pointer"
            >
              <Plus className="size-3.5" />
              <span>{t("ADD_ROUND")}</span>
            </button>
          </div>
        )}
      </div>

      {/* Station Editor Dialog */}
      <Dialog open={!!editingStation} onOpenChange={(open) => !open && setEditingStationIdx(null)}>
        <DialogContent className="max-w-sm rounded-xl border-none bg-white dark:bg-[#14191C] shadow-2xl p-5">
          <DialogHeader className="text-left space-y-1">
            <div className="inline-flex items-center gap-1.5 font-mono text-[11px] tracking-widest uppercase text-muted-foreground">
              <span className="inline-block size-1.5 rotate-45 bg-orange-500" aria-hidden="true" />
              <span>STATION</span>
            </div>
            <DialogTitle className="text-base font-semibold">編輯關卡資訊</DialogTitle>
            <DialogDescription className="sr-only">修改關卡名稱、地點與主副關主</DialogDescription>
          </DialogHeader>
          <div className="space-y-2.5 text-xs">
            {(
              [
                ["name", "關卡名稱"],
                ["location", t("LOCATION")],
                ["lead", t("LEAD")],
                ["assistant", t("ASSISTANT")],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="block space-y-1">
                <span className="font-mono text-muted-foreground">{label}</span>
                <input
                  type="text"
                  value={stationDraft[key]}
                  onChange={(e) => setStationDraft((prev) => ({ ...prev, [key]: e.target.value }))}
                  className="h-9 w-full rounded-lg bg-[#F2EFE9] dark:bg-[#0D1214] px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </label>
            ))}
          </div>
          <div className="flex items-center justify-between pt-1">
            {editingStationIdx !== null && table.stations.length > 1 ? (
              <button
                type="button"
                onClick={() => removeStation(editingStationIdx)}
                className="inline-flex h-9 items-center gap-1 rounded-md bg-rose-500/10 px-3 font-mono text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/20 cursor-pointer"
              >
                <Trash2 className="size-3.5" />
                <span>移除</span>
              </button>
            ) : (
              <span />
            )}
            <button
              type="button"
              onClick={saveStationDraft}
              className="h-9 rounded-md bg-stone-900 px-5 font-mono text-xs font-semibold text-[#FAF8F5] hover:opacity-90 dark:bg-[#F8FAFC] dark:text-[#0B1012] cursor-pointer"
            >
              儲存
            </button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Matchup Cell Editor Dialog */}
      <Dialog open={!!cellEditor && !!cellStation} onOpenChange={(open) => !open && setCellEditor(null)}>
        <DialogContent className="max-w-sm rounded-xl border-none bg-white dark:bg-[#14191C] shadow-2xl p-5">
          <DialogHeader className="text-left space-y-1">
            <div className="inline-flex items-center gap-1.5 font-mono text-[11px] tracking-widest uppercase text-orange-600 dark:text-orange-400">
              <span className="inline-block size-1.5 rotate-45 bg-orange-500" aria-hidden="true" />
              <span>ROUND {String((cellEditor?.roundIdx ?? 0) + 1).padStart(2, "0")}</span>
            </div>
            <DialogTitle className="text-base font-semibold">
              {cellStation?.name || "未命名關卡"} · 指派小隊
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
                        "rounded-md p-2.5 text-left transition-colors cursor-pointer",
                        selected
                          ? "bg-orange-500 text-white"
                          : "bg-[#F2EFE9] dark:bg-[#0D1214] text-foreground hover:bg-orange-500/10",
                      )}
                    >
                      <div className="text-xs font-semibold">{team.name}</div>
                      <div className={cn("truncate text-[11px]", selected ? "text-white/85" : "text-muted-foreground")}>
                        {selected ? "已排入" : otherCol >= 0 ? `在${table.stations[otherCol].name}` : "休息"}
                      </div>
                    </button>
                  );
                })}
              </div>

              <label className="block space-y-1 text-xs">
                <span className="font-mono text-muted-foreground">自訂格位文字</span>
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
                  className="h-9 w-full rounded-lg bg-[#F2EFE9] dark:bg-[#0D1214] px-3 text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
                />
              </label>

              <div className="flex items-center justify-between pt-1">
                <button
                  type="button"
                  onClick={() => {
                    onUpdate(assignStationCell(table, cellEditor.roundIdx, cellEditor.colIdx, REST));
                    setCellManualText(REST);
                    setCellEditor(null);
                  }}
                  className="inline-flex h-9 items-center gap-1 rounded-md bg-stone-900/[0.05] dark:bg-white/[0.06] px-3.5 text-xs font-medium text-muted-foreground hover:text-foreground cursor-pointer"
                >
                  <Coffee className="size-3.5" />
                  <span>設為休息</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCellEditor(null)}
                  className="h-9 rounded-md bg-stone-900 px-5 font-mono text-xs font-semibold text-[#FAF8F5] hover:opacity-90 dark:bg-[#F8FAFC] dark:text-[#0B1012] cursor-pointer"
                >
                  完成
                </button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Team Stop Picker Dialog (replaces 24 native <select> boxes) */}
      <Dialog open={!!teamSlotEditor && !!slotTeam} onOpenChange={(open) => !open && setTeamSlotEditor(null)}>
        <DialogContent className="max-w-xs rounded-xl border-none bg-white dark:bg-[#14191C] shadow-2xl p-5">
          <DialogHeader className="text-left space-y-1">
            <div className="inline-flex items-center gap-1.5 font-mono text-[11px] tracking-widest uppercase text-orange-600 dark:text-orange-400">
              <span className="inline-block size-1.5 rotate-45 bg-orange-500" aria-hidden="true" />
              <span>ROUND {String((teamSlotEditor?.roundIdx ?? 0) + 1).padStart(2, "0")}</span>
            </div>
            <DialogTitle className="text-sm font-semibold">{slotTeam?.name} 前往關卡</DialogTitle>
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
                      "flex h-9 w-full items-center justify-between rounded-md px-3 text-left text-xs font-medium cursor-pointer",
                      active
                        ? "bg-stone-900 text-[#FAF8F5] dark:bg-[#F8FAFC] dark:text-[#0B1012]"
                        : "bg-[#F2EFE9] dark:bg-[#0D1214] text-foreground hover:bg-orange-500/10",
                    )}
                  >
                    <span>{opt.label}</span>
                    {active && <Check className="size-3.5" />}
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
                      "flex h-9 w-full items-center justify-between rounded-md px-3 text-left text-xs font-medium cursor-pointer",
                      active
                        ? "bg-orange-500 text-white"
                        : "bg-[#F2EFE9] dark:bg-[#0D1214] text-foreground hover:bg-orange-500/10",
                    )}
                  >
                    <span className="truncate">
                      {station.name || "未命名關卡"}
                      {duplicate ? `（第 ${i + 1} 關）` : ""}
                    </span>
                    {active && <Check className="size-3.5 shrink-0" />}
                  </button>
                );
              })}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Team Rename / Delete Dialog */}
      <Dialog open={!!editingTeam} onOpenChange={(open) => !open && setEditingTeam(null)}>
        <DialogContent className="max-w-xs rounded-xl border-none bg-white dark:bg-[#14191C] shadow-2xl p-5">
          <DialogHeader className="text-left space-y-1">
            <div className="inline-flex items-center gap-1.5 font-mono text-[11px] tracking-widest uppercase text-muted-foreground">
              <span className="inline-block size-1.5 rotate-45 bg-orange-500" aria-hidden="true" />
              <span>TEAM</span>
            </div>
            <DialogTitle className="text-sm font-semibold">編輯小隊</DialogTitle>
            <DialogDescription className="sr-only">修改小隊名稱或刪除小隊</DialogDescription>
          </DialogHeader>
          <input
            type="text"
            value={teamNameDraft}
            onChange={(e) => setTeamNameDraft(e.target.value)}
            className="h-9 w-full rounded-lg bg-[#F2EFE9] dark:bg-[#0D1214] px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
          />
          <div className="flex items-center justify-between pt-1">
            <button
              type="button"
              onClick={() => {
                if (editingTeam) onUpdate(editTeam(table, editingTeam, null));
                setEditingTeam(null);
              }}
              className="inline-flex h-9 items-center gap-1 rounded-md bg-rose-500/10 px-3 font-mono text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/20 cursor-pointer"
            >
              <Trash2 className="size-3.5" />
              <span>刪除</span>
            </button>
            <button
              type="button"
              onClick={() => {
                if (editingTeam && teamNameDraft.trim()) {
                  onUpdate(editTeam(table, editingTeam, teamNameDraft.trim()));
                }
                setEditingTeam(null);
              }}
              className="h-9 rounded-md bg-stone-900 px-5 font-mono text-xs font-semibold text-[#FAF8F5] hover:opacity-90 dark:bg-[#F8FAFC] dark:text-[#0B1012] cursor-pointer"
            >
              儲存
            </button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Table Settings / Rename / Day / Delete Dialog */}
      <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}>
        <DialogContent className="max-w-xs rounded-xl border-none bg-white dark:bg-[#14191C] shadow-2xl p-5">
          <DialogHeader className="text-left space-y-1">
            <div className="inline-flex items-center gap-1.5 font-mono text-[11px] tracking-widest uppercase text-muted-foreground">
              <span className="inline-block size-1.5 rotate-45 bg-orange-500" aria-hidden="true" />
              <span>TABLE SETTINGS</span>
            </div>
            <DialogTitle className="text-base font-semibold">表格設定</DialogTitle>
            <DialogDescription className="sr-only">修改闖關表標題、日期或刪除表格</DialogDescription>
          </DialogHeader>
          <div className="space-y-2.5 text-xs">
            <label className="block space-y-1">
              <span className="font-mono text-muted-foreground">表格標題</span>
              <input
                type="text"
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                className="h-9 w-full rounded-lg bg-[#F2EFE9] dark:bg-[#0D1214] px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </label>
            <div className="space-y-1">
              <span className="font-mono text-muted-foreground">所屬日期</span>
              <div className="flex flex-wrap gap-1.5">
                {DAY_OPTIONS.map((d) => (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={dayDraft === d}
                    onClick={() => setDayDraft(d)}
                    className={cn(
                      "h-8 rounded-md px-2.5 font-mono text-xs font-medium cursor-pointer",
                      dayDraft === d
                        ? "bg-orange-500 text-white"
                        : "bg-[#F2EFE9] dark:bg-[#0D1214] text-foreground",
                    )}
                  >
                    {d}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <div className="flex items-center justify-between pt-1">
            <button
              type="button"
              onClick={() => {
                setSettingsOpen(false);
                onDelete();
              }}
              className="inline-flex h-9 items-center gap-1 rounded-md bg-rose-500/10 px-3 font-mono text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/20 cursor-pointer"
            >
              <Trash2 className="size-3.5" />
              <span>{t("DELETE_TABLE")}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onUpdate({ title: titleDraft.trim() || table.title, day: dayDraft });
                setSettingsOpen(false);
              }}
              className="h-9 rounded-md bg-stone-900 px-5 font-mono text-xs font-semibold text-[#FAF8F5] hover:opacity-90 dark:bg-[#F8FAFC] dark:text-[#0B1012] cursor-pointer"
            >
              儲存
            </button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
