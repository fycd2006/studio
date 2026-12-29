"use client";

import { useId, useLayoutEffect, useRef } from "react";
import { logoLoaderHtml, SLOW_HTML } from "@/lib/logo-loader";
import { cn } from "@/lib/utils";

const useIsomorphicLayoutEffect = typeof window === "undefined" ? () => {} : useLayoutEffect;

let loopStart: number | undefined;
let mounted = 0;
let releasedAt = 0;

/**
 * 連續出現的載入畫面（啟動動畫 → 確認登入 → 載入資料）是不同的元件，
 * 各播各的就會每換一段重頭播一次。讓它們共用同一個開始時間，看起來就是同一段動畫。
 */
function joinLoop(element: HTMLElement) {
  if (typeof element.getAnimations !== "function") return;

  try {
    const now = Number(
      document.timeline?.currentTime ?? performance.now(),
    );
    const animations = element.getAnimations({ subtree: true });

    if (loopStart === undefined) {
      const running =
        document
          .getElementById("app-splash")
          ?.getAnimations?.({ subtree: true })[0] ?? animations[0];

      const start = Number(running?.startTime ?? now);
      loopStart = Number.isFinite(start) ? start : now;
    } else if (!mounted && now - releasedAt > 500) {
      loopStart = now;
    }

    for (const animation of animations) {
      try {
        animation.startTime = loopStart;
      } catch {
        // 個別動畫無法同步時，保留瀏覽器原生時間軸。
      }
    }
  } catch {
    // 動畫同步失敗不應阻斷載入畫面。
  }
}

/**
 * LOGO 載入動畫，用在整頁或整塊的載入。按鈕裡的小轉圈不用這個。
 * fill：頁面內容整頁還沒好時用，啟動畫面會等它結束才收掉。
 * page：蓋滿畫面，位置和啟動動畫一致，等太久會出現「重新整理」。
 */
export function LogoLoader({ page = false, fill = false, showSlow = page, label, className }: { page?: boolean; fill?: boolean; showSlow?: boolean; label?: string; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const id = `ll${useId().replace(/\W/g, "")}`;

  useIsomorphicLayoutEffect(() => {
    if (ref.current) joinLoop(ref.current);
    mounted += 1;
    return () => {
      mounted -= 1;
      releasedAt = Number(
        document.timeline?.currentTime ?? performance.now(),
      );
    };
  }, []);

  return (
    <div
      ref={ref}
      role="status"
      aria-live="polite"
      data-testid="logo-loader"
      data-loader={fill ? "fill" : undefined}
      className={cn(page ? "ll-page" : "flex flex-col items-center justify-center gap-4", fill && "min-h-[100dvh] bg-[#FAF8F5] dark:bg-[#0B1012] text-foreground", className)}
    >
      <div className="ll-mark" dangerouslySetInnerHTML={{ __html: logoLoaderHtml(id) }} />
      {label ? <p className={page ? "ll-label" : "text-sm text-fg-muted"}>{label}</p> : <span className="sr-only">載入中</span>}
      {showSlow && <div className="ll-slow" dangerouslySetInnerHTML={{ __html: SLOW_HTML }} />}
    </div>
  );
}
