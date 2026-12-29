"use client";

import React, { useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";

export const panelClass =
  "rounded-xl border border-stone-200/90 bg-white text-foreground shadow-lg dark:border-white/15 dark:bg-[#14191C]";

/**
 * 貼著內文的小面板：預設放在目標下方，放不下就移到上方，永遠不超出看得見的範圍。
 * toolbar：放在目標上方；手機則固定在底部工具列上面，不會跟著內容跑。
 */
export function Floating({
  getRect,
  className,
  children,
  toolbar,
  avoid,
  ...props
}: { getRect: () => DOMRect | null; toolbar?: "start" | "center"; /** 不能蓋住的地方，例如正在打字的那一格 */ avoid?: () => DOMRect | null } & React.HTMLAttributes<HTMLDivElement>) {
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);

  // 目標會隨打字、捲動、手機鍵盤移動，所以每次 render 都重新量
  useLayoutEffect(() => {
    const place = () => {
      const target = getRect();
      const panel = ref.current;
      if (!target || !panel) return setPosition(null);
      const viewport = window.visualViewport;
      const mobile = window.innerWidth < 768;
      const offset = viewport?.offsetTop ?? 0;
      const minTop = offset + (mobile ? 56 : 100);
      const maxBottom = offset + (viewport?.height ?? window.innerHeight) - (mobile ? 64 : 72);
      if (target.bottom < minTop || target.top > maxBottom) return setPosition(null);
      const { offsetHeight: height, offsetWidth: width } = panel;
      let top = target.bottom + 8;
      if (top + height > maxBottom) top = target.top - height - 8 >= minTop ? target.top - height - 8 : maxBottom - height;
      let x = target.left;
      if (toolbar) {
        const above = target.top - height - 8;
        const keep = avoid?.();
        if (mobile) {
          top = maxBottom - height;
          x = (window.innerWidth - width) / 2;
        } else {
          if (toolbar === "center") x = (target.left + target.right - width) / 2;
          if (above >= minTop) top = above;
          // 目標比畫面高、上緣已經捲出去：貼在畫面上緣，會擋到正在編輯的那格就改貼下緣
          else top = keep && keep.top < minTop + height + 8 ? Math.min(target.bottom + 8, maxBottom - height) : minTop;
        }
      }
      const left = Math.max(8, Math.min(window.innerWidth - width - 8, x));
      setPosition((prev) => (prev?.top === top && prev.left === left ? prev : { top, left }));
    };
    place();
    const viewport = window.visualViewport;
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    viewport?.addEventListener("resize", place);
    viewport?.addEventListener("scroll", place);
    return () => {
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
      viewport?.removeEventListener("resize", place);
      viewport?.removeEventListener("scroll", place);
    };
  });

  return createPortal(
    <div
      ref={ref}
      data-editor-floating=""
      data-editor-format-control=""
      // 還沒定位時用透明而不是 visibility: hidden，否則裡面的 autoFocus 會失效
      style={position ?? { top: 0, left: 0, opacity: 0, pointerEvents: "none" }}
      // 工具列要在對話框下面，選單要在最上面
      className={cn(
  "fixed",
  toolbar ? "z-40" : "z-[110]",
  panelClass,
  position && "motion-safe:animate-in motion-safe:fade-in-0 motion-safe:duration-150 motion-safe:ease-camp-enter motion-reduce:animate-none",
  className,
)}
      {...props}
    >
      {children}
    </div>,
    document.body,
  );
}
