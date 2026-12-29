"use client";

import { useCallback, useLayoutEffect, useRef, useState, type ChangeEvent } from "react";
import { AlertTriangle, Copy, FileUp, Link2, Loader2 } from "lucide-react";
import type { ScheduleDay } from "@/types/schedule";
import type { ScheduleImportResult } from "@/lib/schedule-import";
import { dayDescription, dayShortName, formatDayDate } from "@/lib/schedule-days";
import {
  ResponsiveSheetDialog,
  TonalPillButton,
} from "@/components/ui/studio-primitives";
import { cn } from "@/lib/utils";

interface ScheduleImportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  isEn: boolean;
  referenceDate?: string;
  onApplyImport: (payload: {
    days: ScheduleDay[];
    campNotes: string;
    dayMode: "overwrite" | "merge";
    notesMode: "keep" | "append" | "overwrite";
  }) => Promise<boolean>;
  onCopyFromCamp?: () => void;
}

export function ScheduleImportDialog({
  open,
  onOpenChange,
  isEn,
  referenceDate,
  onApplyImport,
  onCopyFromCamp,
}: ScheduleImportDialogProps) {
  const [sourceMode, setSourceMode] = useState<"file" | "google">("file");
  const [googleUrl, setGoogleUrl] = useState("");
  const [isParsing, setIsParsing] = useState(false);
  const [isApplying, setIsApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [parsed, setParsed] = useState<ScheduleImportResult | null>(null);
  const [selectedDayIds, setSelectedDayIds] = useState<Set<string>>(() => new Set());
  const [dayMode, setDayMode] = useState<"overwrite" | "merge">("merge");
  const [notesMode, setNotesMode] = useState<"keep" | "append" | "overwrite">("append");

  const parseRequestIdRef = useRef(0);
  const googleAbortRef = useRef<AbortController | null>(null);
  const applyRequestIdRef = useRef(0);
  const applyingRef = useRef(false);

  const invalidateParsing = useCallback(() => {
    parseRequestIdRef.current += 1;
    googleAbortRef.current?.abort();
    googleAbortRef.current = null;
  }, []);

  const resetState = useCallback(() => {
    invalidateParsing();
    setIsParsing(false);
    setError(null);
    setParsed(null);
    setSelectedDayIds(new Set());
  }, [invalidateParsing]);

  const beginParsing = () => {
    resetState();
    setIsParsing(true);
    return parseRequestIdRef.current;
  };

  useLayoutEffect(() => {
    if (!open) {
      resetState();
      applyingRef.current = false;
      setIsApplying(false);
    }

    return () => {
      invalidateParsing();
      applyRequestIdRef.current += 1;
      applyingRef.current = false;
    };
  }, [open, invalidateParsing, resetState]);

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      resetState();
      applyRequestIdRef.current += 1;
      applyingRef.current = false;
      setIsApplying(false);
    }
    onOpenChange(nextOpen);
  };

  const handleSourceChange = (nextMode: "file" | "google") => {
    if (applyingRef.current || nextMode === sourceMode) return;
    resetState();
    setSourceMode(nextMode);
  };

  const applyParsedResult = (result: ScheduleImportResult) => {
    setParsed(result);
    setSelectedDayIds(new Set(result.days.map((day) => day.id)));
    if (result.campNotes?.trim()) {
      setNotesMode("append");
    } else {
      setNotesMode("keep");
    }
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || applyingRef.current || !open) return;

    const requestId = beginParsing();

    try {
      const { parseScheduleFile } = await import("@/lib/schedule-import");
      if (requestId !== parseRequestIdRef.current) return;

      const result = await parseScheduleFile(file, { referenceDate });
      if (requestId !== parseRequestIdRef.current) return;

      applyParsedResult(result);
    } catch (err) {
      if (requestId !== parseRequestIdRef.current) return;

      setError(
        err instanceof Error
          ? err.message
          : isEn
            ? "Failed to parse schedule file."
            : "無法解析此流程表檔案，請確認格式是否正確。",
      );
    } finally {
      if (requestId === parseRequestIdRef.current) {
        setIsParsing(false);
      }
    }
  };

  const handleGoogleImport = async () => {
    const trimmed = googleUrl.trim();
    if (!trimmed || applyingRef.current || !open) return;

    const requestId = beginParsing();
    const controller = new AbortController();
    googleAbortRef.current = controller;

    const isCurrent = () =>
      requestId === parseRequestIdRef.current && !controller.signal.aborted;

    try {
      const res = await fetch("/api/schedule/import-google", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: trimmed }),
        signal: controller.signal,
      });

      if (!isCurrent()) return;

      if (!res.ok) {
        let message = isEn ? "Failed to fetch Google file." : "無法讀取 Google 文件或試算表。";
        try {
          const body = (await res.json()) as { error?: string };
          if (body.error) message = body.error;
        } catch {
          // ignore json parse error
        }
        throw new Error(message);
      }

      const kind = (res.headers.get("X-Schedule-Source-Kind") || "").toLowerCase();
      const buffer = await res.arrayBuffer();
      if (!isCurrent()) return;

      const { parseScheduleDocx, parseScheduleXlsx } = await import(
        "@/lib/schedule-import"
      );
      if (!isCurrent()) return;

      const result =
        kind === "google-sheets" || kind === "sheet" || kind === "xlsx" || kind === "spreadsheet"
          ? await parseScheduleXlsx(buffer, { referenceDate })
          : await parseScheduleDocx(buffer, { referenceDate });

      if (!isCurrent()) return;
      applyParsedResult(result);
    } catch (err) {
      if (!isCurrent()) return;

      setError(
        err instanceof Error
          ? err.message
          : isEn
            ? "Google import failed."
            : "匯入 Google 連結失敗，請確認連結已開啟共用檢視權限。",
      );
    } finally {
      if (requestId === parseRequestIdRef.current) {
        if (googleAbortRef.current === controller) {
          googleAbortRef.current = null;
        }
        setIsParsing(false);
      }
    }
  };

  const toggleDay = (dayId: string) => {
    setSelectedDayIds((prev) => {
      const next = new Set(prev);
      if (next.has(dayId)) next.delete(dayId);
      else next.add(dayId);
      return next;
    });
  };

  const handleConfirm = async () => {
    if (!open || !parsed || isParsing || isApplying || applyingRef.current) return;

    const chosenDays = parsed.days.filter((day) => selectedDayIds.has(day.id));
    if (chosenDays.length === 0) return;

    const requestId = ++applyRequestIdRef.current;
    applyingRef.current = true;
    setIsApplying(true);

    try {
      const ok = await onApplyImport({
        days: chosenDays,
        campNotes: parsed.campNotes || "",
        dayMode,
        notesMode,
      });

      if (requestId !== applyRequestIdRef.current || !ok) return;

      setGoogleUrl("");
      handleOpenChange(false);
    } finally {
      if (requestId === applyRequestIdRef.current) {
        applyingRef.current = false;
        setIsApplying(false);
      }
    }
  };

  return (
    <ResponsiveSheetDialog
      open={open}
      onOpenChange={handleOpenChange}
      title={isEn ? "Import Schedule" : "匯入流程表"}
      description={
        isEn
          ? "Upload a Word/Excel/PDF schedule or paste a Google Docs/Sheets share link."
          : "上傳 Word / Excel / PDF 流程表，或貼上 Google 文件／試算表共用連結。"
      }
      maxWidthClass="max-w-2xl"
    >
      <div className="space-y-4 pb-2" data-testid="schedule-import-dialog">
        {onCopyFromCamp && !parsed && (
          <TonalPillButton
            variant="tonal"
            size="md"
            data-testid="schedule-import-copy-camp"
            disabled={isApplying}
            onClick={() => {
              if (applyingRef.current) return;
              resetState();
              onCopyFromCamp();
            }}
            className="min-h-11 w-full sm:hidden"
          >
            <Copy className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{isEn ? "Copy from another camp" : "從其他營隊複製"}</span>
          </TonalPillButton>
        )}

        {/* Source mode tabs */}
        <div className="inline-flex w-full rounded-full bg-surface-container p-1">
          <button
            type="button"
            disabled={isApplying}
            aria-pressed={sourceMode === "file"}
            onClick={() => handleSourceChange("file")}
            className={cn(
              "inline-flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-[transform,opacity] duration-150 ease-camp-enter enabled:active:opacity-80 motion-safe:enabled:active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none md:min-h-10",
              sourceMode === "file"
                ? "bg-white text-foreground shadow-sm dark:bg-surface-container-high"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <FileUp className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isEn ? "Upload File" : "上傳檔案"}</span>
          </button>
          <button
            type="button"
            disabled={isApplying}
            aria-pressed={sourceMode === "google"}
            onClick={() => handleSourceChange("google")}
            className={cn(
              "inline-flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-[transform,opacity] duration-150 ease-camp-enter enabled:active:opacity-80 motion-safe:enabled:active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none md:min-h-10",
              sourceMode === "google"
                ? "bg-white text-foreground shadow-sm dark:bg-surface-container-high"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isEn ? "Google Link" : "Google 連結"}</span>
          </button>
        </div>

        {/* Input area */}
        {sourceMode === "file" ? (
          <label
            aria-busy={isParsing}
            className={cn(
              "flex min-h-[120px] flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-foreground/20 bg-surface-container/60 px-4 py-6 text-center transition-opacity duration-150 focus-within:ring-2 focus-within:ring-tonal-primary motion-reduce:transition-none",
              isParsing || isApplying
                ? "cursor-not-allowed opacity-70"
                : "cursor-pointer hover:bg-surface-container active:opacity-80",
            )}
          >
            {isParsing ? (
              <Loader2 className="h-6 w-6 motion-safe:animate-spin motion-reduce:animate-none text-tonal-primary" aria-hidden="true" />
            ) : (
              <FileUp className="h-6 w-6 text-tonal-primary" aria-hidden="true" />
            )}
            <span className="text-sm font-medium text-foreground">
              {isParsing
                ? isEn
                  ? "Parsing file..."
                  : "正在解析檔案…"
                : isEn
                  ? "Click to pick .docx, .xlsx, or .pdf"
                  : "點擊選擇 .docx、.xlsx 或 .pdf 流程表"}
            </span>
            <span className="text-xs text-muted-foreground">
              {isEn
                ? "Supports multi-day tables & automatic duration correction"
                : "支援多日流程表格，並會自動修正時間長度誤差"}
            </span>
            <input
              type="file"
              accept=".docx,.xlsx,.xls,.pdf"
              disabled={isParsing || isApplying}
              onChange={(e) => void handleFileChange(e)}
              className="sr-only"
              data-testid="schedule-import-file-input"
            />
          </label>
        ) : (
          <div className="space-y-2.5">
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                type="url"
                aria-label={isEn ? "Google Link" : "Google 連結"}
                value={googleUrl}
                disabled={isApplying}
                onChange={(e) => {
                  resetState();
                  setGoogleUrl(e.target.value);
                }}
                data-testid="schedule-import-google-input"
                placeholder="https://docs.google.com/document/d/... 或 spreadsheets/d/..."
                className="h-11 min-h-11 min-w-0 flex-1 rounded-xl bg-surface-container px-3.5 text-base text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-tonal-primary md:text-sm"
              />
              <TonalPillButton
                variant="primary"
                size="md"
                aria-busy={isParsing}
                disabled={isParsing || isApplying || !googleUrl.trim()}
                onClick={() => void handleGoogleImport()}
                className="min-h-11 shrink-0"
              >
                {isParsing && <Loader2 className="h-4 w-4 motion-safe:animate-spin motion-reduce:animate-none" aria-hidden="true" />}
                <span>{isEn ? "Fetch" : "讀取解析"}</span>
              </TonalPillButton>
            </div>
            <p className="text-xs text-muted-foreground">
              {isEn
                ? "Make sure link sharing is set to 'Anyone with the link can view'."
                : "請先將 Google 文件／試算表權限設為「知道連結的任何人皆可檢視」。"}
            </p>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-2xl bg-tonal-alert-soft px-3.5 py-2.5 text-xs text-tonal-on-alert-soft"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {/* Preview */}
        {parsed && (
          <div
            className="camp-tab-panel space-y-3 motion-reduce:animate-none"
            data-state="active"
            data-testid="schedule-import-preview"
            inert={isApplying}
          >
            {parsed.warnings.length > 0 && (
              <div className="space-y-1 rounded-2xl bg-amber-500/15 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200">
                <p className="font-semibold">
                  {isEn ? "Parser warnings:" : "解析提醒："}
                </p>
                <ul className="list-inside list-disc space-y-0.5">
                  {parsed.warnings.slice(0, 5).map((warning, idx) => (
                    <li key={idx}>
                      {warning.dayLabel ? `[${warning.dayLabel}] ` : ""}
                      {warning.slotTitle ? `${warning.slotTitle}：` : ""}
                      {warning.message}
                    </li>
                  ))}
                  {parsed.warnings.length > 5 && (
                    <li>
                      {isEn
                        ? `...and ${parsed.warnings.length - 5} more.`
                        : `…以及其他 ${parsed.warnings.length - 5} 項提醒`}
                    </li>
                  )}
                </ul>
              </div>
            )}

            <div className="space-y-1.5">
              <p className="text-xs font-semibold text-muted-foreground">
                {isEn
                  ? `Select days to import (${selectedDayIds.size}/${parsed.days.length})`
                  : `勾選要匯入的日期（已選 ${selectedDayIds.size}/${parsed.days.length}）`}
              </p>
              <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
                {parsed.days.map((day) => {
                  const checked = selectedDayIds.has(day.id);
                  const short = dayShortName(day, parsed.days, isEn);
                  const dateText = formatDayDate(day.date, isEn);
                  const desc = dayDescription(day);
                  return (
                    <label
                      key={day.id}
                      className={cn(
                        "flex min-h-11 cursor-pointer items-start justify-between gap-2 rounded-xl px-3 py-2 text-sm transition-opacity duration-150 active:opacity-80 focus-within:ring-2 focus-within:ring-inset focus-within:ring-tonal-primary motion-reduce:transition-none",
                        checked
                          ? "bg-tonal-primary-soft/60 text-foreground"
                          : "bg-surface-container/60 text-fg-secondary hover:bg-surface-container",
                      )}
                    >
                      <span className="flex min-w-0 flex-1 items-start gap-2.5">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleDay(day.id)}
                          className="mt-1 h-4 w-4 shrink-0 accent-[hsl(var(--tonal-primary))]"
                        />
                        <span className="min-w-0 flex-1 space-y-0.5">
                          <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="font-semibold">{short}</span>
                            {dateText && (
                              <span className="text-xs tabular-nums text-muted-foreground">
                                {dateText}
                              </span>
                            )}
                          </span>
                          {desc && desc !== short && (
                            <span className="block break-words text-xs text-muted-foreground">
                              {desc}
                            </span>
                          )}
                        </span>
                      </span>
                      <span className="shrink-0 pt-0.5 text-xs tabular-nums text-muted-foreground">
                        {isEn ? `${day.slots.length} slots` : `${day.slots.length} 筆`}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>

            {/* Import mode */}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl bg-surface-container px-3 py-2.5 text-xs font-medium text-foreground focus-within:ring-2 focus-within:ring-tonal-primary">
                <input
                  type="radio"
                  name="import-day-mode"
                  checked={dayMode === "merge"}
                  onChange={() => setDayMode("merge")}
                  className="accent-[hsl(var(--tonal-primary))]"
                />
                <span>{isEn ? "Merge (keep unselected)" : "合併保留其他既有日期"}</span>
              </label>
              <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl bg-surface-container px-3 py-2.5 text-xs font-medium text-foreground focus-within:ring-2 focus-within:ring-tonal-primary">
                <input
                  type="radio"
                  name="import-day-mode"
                  checked={dayMode === "overwrite"}
                  onChange={() => setDayMode("overwrite")}
                  className="accent-[hsl(var(--tonal-primary))]"
                />
                <span>{isEn ? "Replace entire schedule" : "覆蓋整份流程表"}</span>
              </label>
            </div>

            {parsed.campNotes?.trim() && (
              <div className="space-y-1.5">
                <p className="text-xs font-semibold text-muted-foreground">
                  {isEn ? "Camp notes found:" : "偵測到營期備註："}
                </p>
                <p className="line-clamp-2 rounded-xl bg-surface-container/60 px-3 py-2 text-xs text-fg-secondary">
                  {parsed.campNotes.trim()}
                </p>
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      { value: "append", label: isEn ? "Append" : "附加至現有備註" },
                      { value: "overwrite", label: isEn ? "Overwrite" : "覆蓋備註" },
                      { value: "keep", label: isEn ? "Keep current" : "忽略不變更" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      aria-pressed={notesMode === opt.value}
                      onClick={() => setNotesMode(opt.value)}
                      className={cn(
                        "min-h-11 cursor-pointer rounded-full px-3 text-xs font-semibold transition-[transform,opacity] duration-150 active:opacity-80 motion-safe:active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary motion-reduce:transition-none md:min-h-9",
                        notesMode === opt.value
                          ? "bg-tonal-primary-soft text-tonal-on-primary-soft"
                          : "bg-surface-container text-fg-secondary hover:bg-surface-container-high",
                      )}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        <div className="flex items-center justify-end gap-2 border-t border-foreground/[0.08] pt-3">
          <TonalPillButton
            variant="tonal"
            size="md"
            onClick={() => handleOpenChange(false)}
            className="min-h-11"
          >
            {isEn ? "Cancel" : "取消"}
          </TonalPillButton>
          <TonalPillButton
            variant="primary"
            size="md"
            data-testid="schedule-import-confirm"
            aria-busy={isApplying}
            disabled={!parsed || selectedDayIds.size === 0 || isParsing || isApplying}
            onClick={() => void handleConfirm()}
            className="min-h-11"
          >
            {isApplying && <Loader2 className="h-4 w-4 motion-safe:animate-spin motion-reduce:animate-none" aria-hidden="true" />}
            <span>{isEn ? "Apply Import" : "套用匯入"}</span>
          </TonalPillButton>
        </div>
      </div>
    </ResponsiveSheetDialog>
  );
}
