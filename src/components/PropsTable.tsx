"use client"

import { PropItem } from "@/types/plan";
import { Button } from "@/components/ui/button";
import { Plus, Trash2 } from "lucide-react";
import { useRef, useEffect, useState, useCallback } from "react";
import { m, useReducedMotion } from "framer-motion";
import { cn } from "@/lib/utils";
import { useTranslation } from "@/lib/i18n-context";
import { PinchZoomContainer } from "@/components/ui/PinchZoomContainer";

/* ─────────────────────────────────────────────
   Auto-expanding textarea — used for Name / Remarks
   ───────────────────────────────────────────── */
function CellTextarea({
  value,
  onChange,
  placeholder,
  ariaLabel,
  className,
  readOnly = false,
}: {
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
  readOnly?: boolean;
}) {
  const [localValue, setLocalValue] = useState(value || "");
  const [isFocused, setIsFocused] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!isFocused) setLocalValue(value || "");
  }, [value, isFocused]);

  const resize = useCallback(() => {
    const el = ref.current;
    if (el) {
      el.style.height = "auto";
      el.style.height = `${el.scrollHeight}px`;
    }
  }, []);

  useEffect(resize, [localValue, resize]);

  return (
    <textarea
      ref={ref}
      value={localValue}
      onFocus={() => setIsFocused(true)}
      onBlur={() => { setIsFocused(false); onChange(localValue); }}
      onChange={(e) => setLocalValue(e.target.value)}
      onInput={resize}
      readOnly={readOnly}
      disabled={readOnly}
      placeholder={placeholder}
      aria-label={ariaLabel}
      className={cn(
        "w-full resize-none bg-transparent py-2.5 px-3 text-[13px] text-foreground leading-relaxed",
        "placeholder:text-fg-muted/40",
        "focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary focus:bg-amber-500/5",
        "min-h-[40px] overflow-hidden transition-colors",
        className,
      )}
    />
  );
}

/* ─────────────────────────────────────────────
   Inline input — used for Qty / Unit
   ───────────────────────────────────────────── */
function CellInput({
  value,
  onChange,
  placeholder,
  ariaLabel,
  className,
  readOnly = false,
}: {
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  ariaLabel?: string;
  className?: string;
  readOnly?: boolean;
}) {
  const [localValue, setLocalValue] = useState(value || "");
  const [isFocused, setIsFocused] = useState(false);

  useEffect(() => {
    if (!isFocused) setLocalValue(value || "");
  }, [value, isFocused]);

  return (
    <input
      value={localValue}
      onFocus={() => setIsFocused(true)}
      onChange={(e) => setLocalValue(e.target.value)}
      onBlur={() => { setIsFocused(false); onChange(localValue); }}
      onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
      readOnly={readOnly}
      disabled={readOnly}
      placeholder={placeholder}
      aria-label={ariaLabel}
      className={cn(
        "w-full h-[40px] bg-transparent text-center text-[13px] text-foreground",
        "placeholder:text-fg-muted/40",
        "focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary focus:bg-amber-500/5",
        "transition-colors",
        className,
      )}
    />
  );
}

/* ─────────────────────────────────────────────
   Props Table – Google Sheets-style grid
   ───────────────────────────────────────────── */
interface PropsTableProps {
  label?: string;
  value: PropItem[];
  onChange: (value: PropItem[]) => void;
  onFocus?: () => void;
  onBlur?: () => void;
  readOnly?: boolean;
}

export function PropsTable({ label, value = [], onChange, onFocus, onBlur, readOnly = false }: PropsTableProps) {
  const { t, language } = useTranslation();
  const prefersReducedMotion = useReducedMotion();
  const scrollRef = useRef<HTMLDivElement>(null);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const hasMountedRef = useRef(false);

  useEffect(() => {
    hasMountedRef.current = true;
    return () => {
      hasMountedRef.current = false;
    };
  }, []);

  const updateScrollCue = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setCanScrollRight(el.scrollWidth - el.clientWidth - el.scrollLeft > 4);
  }, []);

  useEffect(() => {
    updateScrollCue();
    window.addEventListener("resize", updateScrollCue);
    return () => window.removeEventListener("resize", updateScrollCue);
  }, [updateScrollCue, value.length]);

  const handleAddRow = () => {
    if (readOnly) return;
    const newRow: PropItem = {
      id: Math.random().toString(36).substr(2, 9),
      name: "",
      quantity: "",
      unit: "",
      remarks: "",
    };
    onChange([...value, newRow]);
  };

  const handleUpdateRow = (id: string, field: keyof PropItem, val: string) => {
    if (readOnly) return;
    onChange(value.map((row) => (row.id === id ? { ...row, [field]: val } : row)));
  };

  const handleRemoveRow = (id: string) => {
    if (readOnly) return;
    onChange(value.filter((row) => row.id !== id));
  };

  /* ── border tokens ── */
  const borderCell = "border-r border-b border-foreground/[0.08]";
  const borderLast = "border-b border-foreground/[0.08]";

  return (
    <div className="space-y-3">
      {label && (
        <label className="text-xs font-semibold text-muted-foreground px-1">
          {label}
        </label>
      )}

      <div
        className={cn(
          "w-full rounded-2xl overflow-hidden transition-colors",
          "bg-surface-container",
          readOnly && "opacity-90",
        )}
        onFocus={onFocus}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) onBlur?.();
        }}
      >
        {/* ── Horizontal scroll & pinch-zoom wrapper ── */}
        <div className="px-2 pt-2">
          <PinchZoomContainer
            scrollRef={scrollRef}
            onScroll={updateScrollCue}
            isEn={language === "en"}
            className="w-full"
            headerLeft={
              canScrollRight ? (
                <p className="truncate text-xs text-muted-foreground select-none md:hidden">
                  {language === "en" ? "Swipe or pinch table →" : "可左右滑動或兩指縮放表格 →"}
                </p>
              ) : (
                <p className="truncate text-xs text-muted-foreground/80 select-none md:hidden">
                  {language === "en" ? "Pinch table to zoom" : "可兩指縮放表格"}
                </p>
              )
            }
          >
            <table className="w-full border-collapse" style={{ minWidth: 460, touchAction: 'manipulation' }}>
            {/* ──────── COLGROUP — controls column proportions ──────── */}
            <colgroup>
              <col style={{ width: "36%" }} />
              <col style={{ width: "10%", minWidth: 56 }} />
              <col style={{ width: "10%", minWidth: 56 }} />
              <col style={{ width: "36%" }} />
              <col className="no-print" style={{ width: "8%", minWidth: 44 }} />
            </colgroup>

            {/* ──────── HEADER ──────── */}
            <thead>
              <tr className="bg-surface-container-high/60">
                <th className={cn("text-left px-3 py-2.5 text-xs font-semibold text-muted-foreground", borderCell)}>
                  {t("PROP_NAME")}
                </th>
                <th className={cn("text-center px-1 py-2.5 text-xs font-semibold text-muted-foreground", borderCell)}>
                  {t("QUANTITY")}
                </th>
                <th className={cn("text-center px-1 py-2.5 text-xs font-semibold text-muted-foreground", borderCell)}>
                  {t("UNIT")}
                </th>
                <th className={cn("text-left px-3 py-2.5 text-xs font-semibold text-muted-foreground", borderCell)}>
                  {t("OP_REMARKS")}
                </th>
                <th className={cn("text-center px-1 py-2.5 text-xs font-semibold text-muted-foreground no-print", borderLast)} />
              </tr>
            </thead>

            {/* ──────── BODY ──────── */}
            <tbody>
              {value && value.length > 0 ? (
                value.map((row, idx) => (
                  <m.tr
                    key={row.id}
                    initial={hasMountedRef.current && !prefersReducedMotion ? { opacity: 0 } : false}
                    animate={{ opacity: 1 }}
                    transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.16, ease: "easeOut" }}
                    className={cn(
                      "group transition-colors",
                      "hover:bg-black/[0.02] dark:hover:bg-white/[0.03]",
                      idx % 2 === 1 && "bg-black/[0.01] dark:bg-white/[0.01]",
                    )}
                  >
                    {/* Name */}
                    <td className={cn("align-top p-0", borderCell)}>
                      <CellTextarea
                        value={row.name}
                        onChange={(v) => handleUpdateRow(row.id, "name", v)}
                        placeholder={t("PROP_NAME")}
                        ariaLabel={`第 ${idx + 1} 列${t("PROP_NAME")}`}
                        readOnly={readOnly}
                      />
                    </td>
                    {/* Qty */}
                    <td className={cn("align-top p-0", borderCell)}>
                      <CellInput
                        value={row.quantity}
                        onChange={(v) => handleUpdateRow(row.id, "quantity", v)}
                        placeholder="—"
                        ariaLabel={row.name?.trim() ? `${row.name.trim()} ${t("QUANTITY")}` : `第 ${idx + 1} 列${t("QUANTITY")}`}
                        readOnly={readOnly}
                      />
                    </td>
                    {/* Unit */}
                    <td className={cn("align-top p-0", borderCell)}>
                      <CellInput
                        value={row.unit}
                        onChange={(v) => handleUpdateRow(row.id, "unit", v)}
                        placeholder="—"
                        ariaLabel={row.name?.trim() ? `${row.name.trim()} ${t("UNIT")}` : `第 ${idx + 1} 列${t("UNIT")}`}
                        readOnly={readOnly}
                      />
                    </td>
                    {/* Remarks */}
                    <td className={cn("align-top p-0", borderCell)}>
                      <CellTextarea
                        value={row.remarks || ""}
                        onChange={(v) => handleUpdateRow(row.id, "remarks", v)}
                        placeholder={t("OP_REMARKS")}
                        ariaLabel={row.name?.trim() ? `${row.name.trim()} ${t("OP_REMARKS")}` : `第 ${idx + 1} 列${t("OP_REMARKS")}`}
                        readOnly={readOnly}
                      />
                    </td>
                    {/* Delete */}
                    <td className={cn("align-middle p-0 text-center no-print", borderLast)}>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        disabled={readOnly}
                        aria-label={row.name?.trim() ? `刪除 ${row.name.trim()}` : "刪除此列"}
                        title={row.name?.trim() ? `刪除 ${row.name.trim()}` : "刪除此列"}
                        className="h-9 w-9 text-muted-foreground sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100 hover:text-rose-500 dark:hover:text-rose-400 transition-[opacity,color]"
                        onClick={() => handleRemoveRow(row.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </Button>
                    </td>
                  </m.tr>
                ))
              ) : (
                <tr>
                  <td colSpan={5} className="text-center py-10 text-muted-foreground text-xs font-medium">
                    {t("EMPTY_SLOT")}
                  </td>
                </tr>
              )}
            </tbody>

            {/* ──────── FOOTER ──────── */}
            {!readOnly && (
              <tfoot className="no-print">
                <tr>
                  <td colSpan={5} className="p-0">
                    <button
                      type="button"
                      onClick={handleAddRow}
                      className={cn(
                        "w-full flex items-center justify-center gap-2 py-2.5",
                        "text-xs font-semibold",
                        "text-tonal-primary",
                        "hover:bg-surface-container-high/60",
                        "transition-colors cursor-pointer border-none bg-transparent",
                      )}
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      {language === "zh" ? "新增道具" : "Add Prop"}
                    </button>
                  </td>
                </tr>
              </tfoot>
            )}
            </table>
          </PinchZoomContainer>
        </div>
      </div>
    </div>
  );
}
