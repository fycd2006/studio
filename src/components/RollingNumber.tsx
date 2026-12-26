"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

const DIGITS = Array.from({ length: 10 }, (_, digit) => digit);

/** 啟動畫面還蓋著時先不要動，不然動畫播完了使用者才看到數字。 */
function afterSplash(run: () => void): () => void {
  const root = document.documentElement;
  if (root.dataset.splash === "done") {
    const frame = requestAnimationFrame(run);
    return () => cancelAnimationFrame(frame);
  }
  const observer = new MutationObserver(() => {
    if (root.dataset.splash !== "done") return;
    stop();
    run();
  });
  // 萬一啟動畫面一直沒收掉，也不能讓數字停在 0
  const fallback = window.setTimeout(() => { stop(); run(); }, 3000);
  const stop = () => {
    observer.disconnect();
    window.clearTimeout(fallback);
  };
  observer.observe(root, { attributes: true, attributeFilter: ["data-splash"] });
  return stop;
}

/** 每一位數各自上下滾動的數字：第一次出現從 0 滾到定位，之後數值一變就滾到新的數字。 */
export function RollingNumber({ value, className, testId }: { value: number; className?: string; testId?: string }) {
  const [ready, setReady] = useState(false);
  useEffect(() => afterSplash(() => setReady(true)), []);

  const digits = String(Math.max(0, Math.round(value))).split("").map(Number);
  return (
    <span data-testid={testId} data-value={value} className={cn("inline-block leading-none tabular-nums", className)}>
      <span className="sr-only">{value}</span>
      <span aria-hidden="true">
        {digits.map((digit, index) => {
          // 從個位數起算，100 變 99 時留下來的位數才不會重新掛載
          const place = digits.length - index;
          return (
            <span key={place} className="relative inline-block [clip-path:inset(0)]">
              <span className="invisible">0</span>
              <span
                className="absolute inset-x-0 top-0 flex flex-col text-center transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
                style={{ transform: `translateY(-${(ready ? digit : 0) * 10}%)`, transitionDelay: `${(place - 1) * 70}ms` }}
              >
                {DIGITS.map((n) => <span key={n} className="block h-[1em]">{n}</span>)}
              </span>
            </span>
          );
        })}
      </span>
    </span>
  );
}
