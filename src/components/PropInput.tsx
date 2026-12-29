"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";

/** 鎖定（div）與解鎖（textarea）共用同一套尺寸，切換時文字才不會移位。 */
const FIELD_CLASS =
  "block w-full min-h-9 md:min-h-10 py-2 md:py-2.5 text-left text-sm leading-5 whitespace-pre-wrap break-words";

interface PropInputProps {
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
  placeholder?: string;
  className?: string;
  /** 掛在實際承載值的那個元素上 —— 解鎖時是 textarea（值在 .value），
   *  鎖定時是 div（值在文字內容）。兩種狀態同一個 testid。 */
  testId?: string;
  ariaLabel?: string;
}

/** 道具頁的文字欄位：離開欄位才存檔。放在模組層級，父層重繪時不會重新掛載。 */
export function PropInput({ value, onChange, disabled, placeholder, className, testId, ariaLabel }: PropInputProps) {
  const [localValue, setLocalValue] = useState(value);
  const [isFocused, setIsFocused] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const focusValueRef = useRef(value);

  useEffect(() => {
    if (!isFocused) setLocalValue(value);
  }, [value, isFocused]);

  useEffect(() => {
    if (disabled) setIsFocused(false);
  }, [disabled]);

  const resize = useCallback(() => {
    const el = textareaRef.current;
    if (el) {
      el.style.height = "0px";
      el.style.height = `${el.scrollHeight}px`;
    }
  }, []);

  useLayoutEffect(() => {
    if (!disabled) resize();
  }, [localValue, disabled, resize]);

  // 縮放或轉向後欄寬會變，換行跟著變，高度要重算才不會切掉字
  useEffect(() => {
    const el = textareaRef.current;
    if (disabled || !el) return;
    let width = el.clientWidth;
    const observer = new ResizeObserver(() => {
      if (el.clientWidth === width) return;
      width = el.clientWidth;
      resize();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [disabled, resize]);

  if (disabled) {
    return (
      <div data-testid={testId} className={cn(FIELD_CLASS, className)}>
        {value || ""}
      </div>
    );
  }

  return (
    <textarea
      ref={textareaRef}
      data-testid={testId}
      value={localValue}
      placeholder={placeholder}
      aria-label={ariaLabel ?? placeholder}
      onFocus={(e) => {
        focusValueRef.current = e.currentTarget.value;
        setIsFocused(true);
      }}
      onChange={(e) => setLocalValue(e.target.value)}
      onBlur={(e) => {
        const next = e.currentTarget.value;
        setIsFocused(false);
        if (next !== focusValueRef.current && next !== value) {
          onChange(next);
        }
      }}
      rows={1}
      className={cn(
        FIELD_CLASS,
        "resize-none overflow-y-hidden rounded-none border-none bg-transparent placeholder:text-stone-400 dark:placeholder:text-stone-600 focus:outline-none focus:bg-blue-50/60 dark:focus:bg-blue-500/5 focus:ring-2 focus:ring-inset focus:ring-tonal-primary",
        className,
      )}
    />
  );
}
