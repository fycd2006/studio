"use client";

import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type KeyboardEvent,
} from "react";
import { createPortal } from "react-dom";
import { formatMinutes } from "@/lib/schedule-time";
import { parseClipboardTable, parseTimeInput, type ScheduleColumn } from "@/lib/schedule-edit";
import { cn } from "@/lib/utils";

const CELL_BASE =
  "rounded-lg text-foreground placeholder:text-muted-foreground hover:bg-surface-container focus:bg-background focus:outline-none focus:ring-2 focus:ring-tonal-primary";

/** 注音等輸入法選字時的 Enter 是在確認選字，不能當成換列。 */
export function isPickingCharacter(e: KeyboardEvent): boolean {
  return e.nativeEvent.isComposing || e.keyCode === 229;
}

export interface CellSuggestion {
  key: string;
  label: string;
  hint?: string;
}

export function focusScheduleCell(row: number, column: ScheduleColumn): boolean {
  const cell = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(
    `[data-schedule-cell="${row}:${column}"]`,
  );
  cell?.focus();
  return Boolean(cell);
}

interface CellPosition {
  row: number;
  column: ScheduleColumn;
  onPasteTable: (row: number, column: ScheduleColumn, table: string[][]) => void;
}

/** 多格內容整塊貼上；單一儲存格（含 Excel 引號多行格）則照純文字插在游標處。 */
function handleTablePaste(
  e: ClipboardEvent<HTMLInputElement | HTMLTextAreaElement>,
  { row, column, onPasteTable }: CellPosition,
  onInsertPlainText?: (value: string) => void,
): "table" | "plain" | "none" {
  const text = e.clipboardData.getData("text/plain");
  const multiLine = /[\r\n]/.test(text.trim());
  const hasTab = text.includes("\t");
  if (!hasTab && !multiLine) return "none";

  const table = parseClipboardTable(text);
  if (table.length === 0) return "none";

  if (table.length === 1 && table[0].length === 1) {
    if (!onInsertPlainText) return "none";
    e.preventDefault();
    const el = e.currentTarget;
    const start = el.selectionStart ?? el.value.length;
    const end = el.selectionEnd ?? el.value.length;
    el.setRangeText(table[0][0], start, end, "end");
    onInsertPlainText(el.value);
    return "plain";
  }

  if (!hasTab && column === "remarks") return "none";

  e.preventDefault();
  onPasteTable(row, column, table);
  return "table";
}

/** 文字格：內容多長就長多高，不會被截斷，也不會吃掉換行。 */
export function TextCell({
  value,
  onChange,
  onEnter,
  label,
  placeholder,
  className,
  getSuggestions,
  onSelectSuggestion,
  ...position
}: CellPosition & {
  value: string;
  onChange: (value: string) => void;
  onEnter: () => void;
  label: string;
  placeholder?: string;
  className?: string;
  getSuggestions?: () => CellSuggestion[];
  onSelectSuggestion?: (key: string) => void;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const suggestionListId = useId();
  const [typed, setTyped] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [menuPos, setMenuPos] = useState<{ top: number; left: number; width: number } | null>(null);

  const suggestions = typed && getSuggestions ? getSuggestions() : [];
  const menuOpen = typed && suggestions.length > 0;
  const safeActiveIndex = activeIndex >= suggestions.length ? -1 : activeIndex;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      el.style.height = "auto";
      el.style.height = `${el.scrollHeight}px`;
    };
    fit();
    let width = el.clientWidth;
    const observer = new ResizeObserver(() => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      fit();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [value]);

  useLayoutEffect(() => {
    if (!menuOpen || !ref.current) {
      setMenuPos(null);
      return;
    }
    const updatePos = () => {
      const rect = ref.current?.getBoundingClientRect();
      if (!rect) return;
      setMenuPos({
        top: rect.bottom + 4,
        left: rect.left,
        width: Math.max(rect.width, 180),
      });
    };
    updatePos();
    window.addEventListener("scroll", updatePos, true);
    window.addEventListener("resize", updatePos);
    return () => {
      window.removeEventListener("scroll", updatePos, true);
      window.removeEventListener("resize", updatePos);
    };
  }, [menuOpen, value]);

  const acceptSuggestion = (key: string) => {
    setTyped(false);
    setActiveIndex(-1);
    onSelectSuggestion?.(key);
  };

  return (
    <>
      <textarea
        ref={ref}
        rows={1}
        value={value}
        aria-label={label}
        placeholder={placeholder}
        aria-autocomplete={getSuggestions ? "list" : undefined}
        aria-controls={menuOpen && menuPos ? suggestionListId : undefined}
        aria-activedescendant={
          menuOpen && menuPos && safeActiveIndex >= 0
            ? `${suggestionListId}-option-${safeActiveIndex}`
            : undefined
        }
        data-schedule-cell={`${position.row}:${position.column}`}
        data-schedule-title-row={position.column === "title" ? position.row : undefined}
        onChange={(e) => {
          setTyped(true);
          setActiveIndex(-1);
          onChange(e.target.value);
        }}
        onBlur={() => {
          setTyped(false);
          setActiveIndex(-1);
        }}
        onPaste={(e) => {
          setTyped(false);
          setActiveIndex(-1);
          handleTablePaste(e, position, onChange);
        }}
        onKeyDown={(e) => {
          if (isPickingCharacter(e)) return;

          if (menuOpen) {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActiveIndex((prev) =>
                prev < 0 ? 0 : (prev + 1) % suggestions.length,
              );
              return;
            }
            if (e.key === "ArrowUp" && safeActiveIndex >= 0) {
              e.preventDefault();
              setActiveIndex((prev) => (prev <= 0 ? -1 : prev - 1));
              return;
            }
            if (e.key === "Escape") {
              e.preventDefault();
              setTyped(false);
              setActiveIndex(-1);
              return;
            }
            if (e.key === "Enter" && !e.shiftKey && !e.altKey && safeActiveIndex >= 0) {
              e.preventDefault();
              acceptSuggestion(suggestions[safeActiveIndex].key);
              return;
            }
          }

          if (e.key === "Enter" && !e.shiftKey && !e.altKey) {
            e.preventDefault();
            setTyped(false);
            setActiveIndex(-1);
            onEnter();
            return;
          }
          if (e.key === "Enter" && e.altKey) {
            // Excel 的習慣：Alt+Enter 在格內換行
            e.preventDefault();
            e.currentTarget.setRangeText(
              "\n",
              e.currentTarget.selectionStart,
              e.currentTarget.selectionEnd,
              "end",
            );
            onChange(e.currentTarget.value);
            return;
          }
          const oneLine = e.currentTarget.scrollHeight < 48;
          if (oneLine && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
            if (focusScheduleCell(position.row + (e.key === "ArrowUp" ? -1 : 1), position.column)) {
              e.preventDefault();
            }
          }
        }}
        className={cn(
          CELL_BASE,
          "block w-full resize-none overflow-hidden bg-transparent px-2 py-1.5 text-sm leading-5",
          className,
        )}
      />
      {menuOpen && menuPos && typeof document !== "undefined"
        ? createPortal(
            <div
              id={suggestionListId}
              role="listbox"
              aria-label={label}
              data-state="open"
              data-testid="schedule-cell-suggest"
              style={{
                top: `${menuPos.top}px`,
                left: `${menuPos.left}px`,
                minWidth: `${menuPos.width}px`,
                maxWidth: "320px",
              }}
              className="camp-floating fixed z-50 origin-top rounded-2xl bg-white p-1 shadow-xl motion-reduce:animate-none dark:bg-surface-container-high"
            >
              {suggestions.map((item, idx) => {
                const selected = idx === safeActiveIndex;
                return (
                  <button
                    key={item.key}
                    type="button"
                    id={`${suggestionListId}-option-${idx}`}
                    role="option"
                    tabIndex={-1}
                    aria-selected={selected}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => acceptSuggestion(item.key)}
                    className={cn(
                      "flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left text-xs transition-opacity duration-150 active:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary motion-reduce:transition-none md:min-h-9",
                      selected
                        ? "bg-tonal-primary-soft font-semibold text-tonal-on-primary-soft"
                        : "text-foreground hover:bg-surface-container",
                    )}
                  >
                    <span className="truncate font-medium">{item.label}</span>
                    {item.hint && (
                      <span className="shrink-0 truncate text-xs text-muted-foreground">
                        {item.hint}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

/** 時間格：930、9:30、9 都可以，離開或按 Enter 才套用；沒改就什麼都不動。 */
export function TimeCell({
  minutes,
  onCommit,
  label,
  emptyText = "",
  allowEmpty = false,
  allowEndOfDay = false,
  invalidHint,
  className,
  position,
}: {
  minutes: number | null;
  onCommit: (value: { startMinutes: number; durationMinutes: number | null } | null) => void;
  label: string;
  emptyText?: string;
  allowEmpty?: boolean;
  allowEndOfDay?: boolean;
  invalidHint: string;
  className?: string;
  position?: CellPosition;
}) {
  const formatted = minutes === null ? "" : formatMinutes(minutes);
  const [text, setText] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  const skipBlurRef = useRef(false);

  useEffect(() => {
    setText(null);
    setInvalid(false);
  }, [formatted]);

  const commit = (): boolean => {
    const raw = text?.trim();
    if (raw === undefined || raw === formatted) {
      setText(null);
      setInvalid(false);
      return true;
    }
    if (raw === "" && allowEmpty) {
      onCommit(null);
      setText(null);
      return true;
    }
    const parsed = parseTimeInput(raw, { allowEndOfDay });
    if (!parsed) {
      setInvalid(true);
      return false;
    }
    onCommit(parsed);
    setText(null);
    setInvalid(false);
    return true;
  };

  return (
    <span className="relative inline-flex">
      <input
        type="text"
        aria-label={label}
        aria-invalid={invalid || undefined}
        title={invalid ? undefined : label}
        value={text ?? formatted}
        placeholder={emptyText}
        autoComplete="off"
        data-local-edit={text !== null ? "true" : undefined}
        data-schedule-cell={
          position ? `${position.row}:${allowEndOfDay ? "end" : position.column}` : undefined
        }
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => {
          setText(e.target.value);
          setInvalid(false);
        }}
        onPaste={
          position
            ? (e) => {
                const handled = handleTablePaste(e, position, (next) => {
                  setText(next);
                  setInvalid(false);
                });
                if (handled === "table") {
                  setText(null);
                  setInvalid(false);
                }
              }
            : undefined
        }
        onBlur={() => {
          if (skipBlurRef.current) {
            skipBlurRef.current = false;
            return;
          }
          commit();
        }}
        onKeyDown={(e) => {
          if (isPickingCharacter(e)) return;
          if (e.key === "Enter") {
            e.preventDefault();
            if (commit()) {
              const input = e.currentTarget;
              if (position) {
                // 等 React 套用順延後的新時間再移動焦點，避免下一列全選被重繪取消
                const nextAttr = `${position.row + 1}:${allowEndOfDay ? "end" : position.column}`;
                requestAnimationFrame(() => {
                  skipBlurRef.current = true;
                  const nextCell = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(
                    `[data-schedule-cell="${nextAttr}"]`,
                  );
                  if (nextCell) nextCell.focus();
                  else input.blur();
                  skipBlurRef.current = false;
                });
              } else {
                skipBlurRef.current = true;
                input.blur();
                skipBlurRef.current = false;
              }
            }
          } else if (e.key === "Escape") {
            setText(null);
            setInvalid(false);
          }
        }}
        className={cn(
          CELL_BASE,
          "h-9 w-[52px] bg-transparent px-1 text-center text-sm font-semibold tabular-nums",
          invalid && "bg-tonal-alert-soft ring-2 ring-rose-500",
          className,
        )}
      />
      {invalid && (
        <span
          role="alert"
          className="absolute bottom-full left-0 z-20 mb-1 whitespace-nowrap rounded-lg bg-tonal-alert-soft px-2 py-1 text-xs font-medium text-tonal-on-alert-soft shadow-lg"
        >
          {invalidHint}
        </span>
      )}
    </span>
  );
}

/** 時長格：直接打分鐘數；清空代表不限時間。 */
export function DurationCell({
  minutes,
  onCommit,
  label,
  position,
}: {
  minutes: number | null;
  onCommit: (minutes: number | null) => void;
  label: string;
  position?: CellPosition;
}) {
  const formatted = minutes === null ? "" : String(minutes);
  const [text, setText] = useState<string | null>(null);

  useEffect(() => setText(null), [formatted]);

  const commit = () => {
    if (text === null) return;
    const normalized = text
      .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
      .trim();
    setText(null);
    if (normalized === formatted) return;
    if (normalized === "") onCommit(null);
    else if (/^\d{1,4}$/.test(normalized)) onCommit(Number(normalized));
  };

  return (
    <input
      type="text"
      inputMode="numeric"
      aria-label={label}
      title={label}
      value={text ?? formatted}
      placeholder="∞"
      autoComplete="off"
      data-local-edit={text !== null ? "true" : undefined}
      data-schedule-cell={position ? `${position.row}:${position.column}` : undefined}
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setText(e.target.value)}
      onPaste={
        position
          ? (e) => {
              const handled = handleTablePaste(e, position, (next) => setText(next));
              if (handled === "table") setText(null);
            }
          : undefined
      }
      onBlur={commit}
      onKeyDown={(e) => {
        if (isPickingCharacter(e)) return;
        if (e.key === "Enter") e.currentTarget.blur();
        else if (e.key === "Escape") setText(null);
      }}
      className={cn(
        CELL_BASE,
        "h-9 w-10 bg-transparent px-0.5 text-center text-sm font-medium tabular-nums",
      )}
    />
  );
}
