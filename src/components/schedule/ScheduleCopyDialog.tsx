"use client";

import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Copy, Loader2 } from "lucide-react";
import type { Camp } from "@/types/plan";
import type { CampSchedule } from "@/types/schedule";
import { useFirestore } from "@/firebase";
import { loadCampScheduleOnce } from "@/hooks/use-schedule";
import { shiftScheduleDatesForCamp } from "@/lib/schedule-time";
import { dayDescription, dayShortName, formatDayDate } from "@/lib/schedule-days";
import {
  ResponsiveSheetDialog,
  TonalPillButton,
} from "@/components/ui/studio-primitives";
import { cn } from "@/lib/utils";

interface ScheduleCopyDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  camps: Camp[];
  targetCamp: Camp | null;
  isEn: boolean;
  onApplyCopy: (shifted: CampSchedule, mode: "overwrite" | "merge") => Promise<boolean>;
}

export function ScheduleCopyDialog({
  open,
  onOpenChange,
  camps,
  targetCamp,
  isEn,
  onApplyCopy,
}: ScheduleCopyDialogProps) {
  const firestore = useFirestore();
  const [sourceCampId, setSourceCampId] = useState("");
  const [sourceSchedule, setSourceSchedule] = useState<CampSchedule | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isApplying, setIsApplying] = useState(false);
  const sourceSelectId = useId();
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<"overwrite" | "merge">("merge");
  const applyRequestIdRef = useRef(0);
  const applyingRef = useRef(false);

  useLayoutEffect(() => {
    applyingRef.current = false;
    setIsApplying(false);

    return () => {
      applyRequestIdRef.current += 1;
      applyingRef.current = false;
    };
  }, [open, targetCamp?.id]);

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      applyRequestIdRef.current += 1;
      applyingRef.current = false;
      setIsApplying(false);
    }
    onOpenChange(nextOpen);
  };

  const candidateCamps = useMemo(
    () => camps.filter((camp) => camp.id !== targetCamp?.id),
    [camps, targetCamp?.id],
  );

  useEffect(() => {
    if (!open) {
      setSourceCampId("");
      setSourceSchedule(null);
      setError(null);
      return;
    }
    if (!sourceCampId && candidateCamps.length > 0) {
      setSourceCampId(candidateCamps[0].id);
    }
  }, [open, candidateCamps, sourceCampId]);

  useEffect(() => {
    if (!open || !sourceCampId) {
      setSourceSchedule(null);
      setIsLoading(false);
      return;
    }
    let cancelled = false;
    setSourceSchedule(null);
    setIsLoading(true);
    setError(null);
    loadCampScheduleOnce(firestore, sourceCampId)
      .then((loaded) => {
        if (cancelled) return;
        setSourceSchedule(loaded);
        if (!loaded || loaded.days.length === 0) {
          setError(
            isEn
              ? "The selected camp has no schedule yet."
              : "所選營隊目前尚未建立流程表。",
          );
        }
      })
      .catch(() => {
        if (cancelled) return;
        setSourceSchedule(null);
        setError(
          isEn
            ? "Failed to load source camp schedule."
            : "讀取來源營隊流程表失敗。",
        );
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, sourceCampId, firestore, isEn]);

  const preview = useMemo(() => {
    if (
      !open ||
      isLoading ||
      !sourceSchedule ||
      !targetCamp ||
      sourceSchedule.campId !== sourceCampId ||
      sourceCampId === targetCamp.id
    ) return null;

    return shiftScheduleDatesForCamp(sourceSchedule, targetCamp);
  }, [open, isLoading, sourceSchedule, sourceCampId, targetCamp]);

  const handleConfirm = async () => {
    if (
      !open ||
      !preview ||
      preview.days.length === 0 ||
      isLoading ||
      isApplying ||
      applyingRef.current
    ) return;

    const requestId = ++applyRequestIdRef.current;
    applyingRef.current = true;
    setIsApplying(true);

    try {
      const ok = await onApplyCopy(preview, mode);
      if (requestId !== applyRequestIdRef.current || !ok) return;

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
      title={isEn ? "Copy Schedule From Camp" : "從其他營隊複製流程"}
      description={
        isEn
          ? "Pick a source camp to copy its schedule and auto-shift dates."
          : "選擇來源營隊，系統會自動依目標營隊日期平移各日行程。"
      }
      maxWidthClass="max-w-lg"
    >
      <div className="space-y-4 pb-2" data-testid="schedule-copy-dialog">
        <div className="space-y-1.5">
          <label
            htmlFor={sourceSelectId}
            className="text-xs font-semibold text-muted-foreground"
          >
            {isEn ? "Source camp" : "來源營隊"}
          </label>
          {candidateCamps.length > 0 ? (
            <select
              id={sourceSelectId}
              value={sourceCampId}
              disabled={isApplying}
              onChange={(e) => {
                setSourceSchedule(null);
                setError(null);
                setSourceCampId(e.target.value);
              }}
              data-testid="schedule-copy-source-select"
              className="h-11 w-full rounded-xl bg-surface-container px-3 text-base text-foreground focus:outline-none focus:ring-2 focus:ring-tonal-primary md:text-sm"
            >
              {candidateCamps.map((camp) => (
                <option key={camp.id} value={camp.id}>
                  {camp.name}
                </option>
              ))}
            </select>
          ) : (
            <p className="rounded-xl bg-surface-container/60 px-3 py-2.5 text-sm text-muted-foreground">
              {isEn ? "No other camps available." : "目前沒有其他營隊可供複製。"}
            </p>
          )}
        </div>

        {isLoading && (
          <div
            role="status"
            className="flex items-center justify-center gap-2 py-6 text-sm text-muted-foreground"
          >
            <Loader2
              className="h-4 w-4 motion-safe:animate-spin motion-reduce:animate-none"
              aria-hidden="true"
            />
            <span>{isEn ? "Loading..." : "讀取中…"}</span>
          </div>
        )}

        {error && !isLoading && (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-2xl bg-amber-500/15 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {preview && !isLoading && preview.days.length > 0 && (
          <div
            className="camp-tab-panel space-y-3 motion-reduce:animate-none"
            data-state="active"
            data-testid="schedule-copy-preview"
          >
            <p className="text-xs font-semibold text-muted-foreground">
              {isEn ? "Preview shifted dates:" : "日期平移預覽："}
            </p>
            <div className="max-h-52 space-y-1.5 overflow-y-auto pr-1">
              {preview.days.map((day) => {
                const short = dayShortName(day, preview.days, isEn);
                const dateText = formatDayDate(day.date, isEn);
                const desc = dayDescription(day);
                return (
                  <div
                    key={day.id}
                    className="flex items-start justify-between gap-2 rounded-xl bg-surface-container/70 px-3 py-2 text-sm"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="font-semibold text-foreground">{short}</span>
                        {dateText && (
                          <span className="text-xs tabular-nums text-muted-foreground">
                            {dateText}
                          </span>
                        )}
                      </div>
                      {desc && desc !== short && (
                        <p className="break-words text-xs text-muted-foreground">{desc}</p>
                      )}
                    </div>
                    <span className="shrink-0 pt-0.5 text-xs tabular-nums text-muted-foreground">
                      {day.slots.length} {isEn ? "slots" : "筆"}
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {(
                [
                  { value: "merge", label: isEn ? "Append / merge days" : "合併加入目前流程" },
                  { value: "overwrite", label: isEn ? "Replace current schedule" : "覆蓋目前流程表" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  disabled={isApplying}
                  aria-pressed={mode === opt.value}
                  onClick={() => setMode(opt.value)}
                  className={cn(
                    "min-h-11 cursor-pointer rounded-xl px-3 text-xs font-semibold transition-[transform,opacity] duration-150 ease-camp-enter enabled:active:opacity-80 motion-safe:enabled:active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary disabled:cursor-not-allowed disabled:opacity-40 motion-reduce:transition-none md:min-h-10",
                    mode === opt.value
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
            data-testid="schedule-copy-confirm"
            aria-busy={isApplying}
            disabled={!preview || preview.days.length === 0 || isLoading || isApplying}
            onClick={() => void handleConfirm()}
            className="min-h-11"
          >
            {isApplying ? (
              <Loader2
                className="h-4 w-4 motion-safe:animate-spin motion-reduce:animate-none"
                aria-hidden="true"
              />
            ) : (
              <Copy className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{isEn ? "Copy Schedule" : "確認複製"}</span>
          </TonalPillButton>
        </div>
      </div>
    </ResponsiveSheetDialog>
  );
}
