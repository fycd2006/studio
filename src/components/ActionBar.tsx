"use client";

import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";
import { actionBarTheme } from "@/lib/actionbar-theme";
import { usePathname } from "next/navigation";
import { useActionBarStore } from "@/store/action-bar-store";

interface ActionBarProps {
  children: React.ReactNode;
  title?: string;
  className?: string;
  /** plain：電腦版也是貼齊頁首的一整條，不是浮起來的卡片。 */
  tone?: "warm" | "plain";
  position?: "bottom" | "top";
}

export function ActionBar({ children, title, className, tone = "warm", position = "bottom" }: ActionBarProps) {
  const pathname = usePathname();
  const isNavbarVisible = useActionBarStore((s) => s.isNavbarVisible);
  const setIsNavbarVisible = useActionBarStore((s) => s.setIsNavbarVisible);
  const setHasActionBar = useActionBarStore((s) => s.setHasActionBar);

  const ref = useRef<HTMLDivElement>(null);

  // Register presence
  useEffect(() => {
    setHasActionBar(true);
    return () => {
      setHasActionBar(false);
      setIsNavbarVisible(true); // reset when ActionBar unmounts
    };
  }, [setHasActionBar, setIsNavbarVisible]);

  // Mobile keyboard visual viewport tracking (iOS Notes / Notion style) - only for bottom position
  useEffect(() => {
    if (position !== "bottom") return;

    const handleViewportChange = () => {
      if (typeof window !== "undefined" && window.visualViewport && ref.current) {
        if (window.innerWidth < 768) {
          const offset = window.innerHeight - (window.visualViewport.height + window.visualViewport.offsetTop);
          const keyboardOffset = Math.max(0, offset);
          ref.current.style.bottom = `${keyboardOffset}px`;
          if (keyboardOffset > 10) {
            ref.current.style.paddingBottom = "0px";
          } else {
            ref.current.style.paddingBottom = "max(0.25rem, env(safe-area-inset-bottom))";
          }
        } else {
          ref.current.style.bottom = "";
          ref.current.style.paddingBottom = "";
        }
      }
    };

    window.visualViewport?.addEventListener("resize", handleViewportChange);
    window.visualViewport?.addEventListener("scroll", handleViewportChange);
    handleViewportChange();

    return () => {
      window.visualViewport?.removeEventListener("resize", handleViewportChange);
      window.visualViewport?.removeEventListener("scroll", handleViewportChange);
    };
  }, [position]);

  const isPlain = tone === "plain";

  return (
    <div
      ref={ref}
      className={cn(
        position === "top"
          ? "max-md:sticky max-md:top-14 max-md:inset-x-0 max-md:z-[35] max-md:py-2 max-md:px-3 max-md:bg-[#FAF8F5]/90 max-md:dark:bg-[#0B1012]/90 max-md:backdrop-blur-xl max-md:border-b max-md:border-stone-200/80 max-md:dark:border-white/10 md:sticky md:z-[40] md:top-20 md:py-1.5 md:px-6 md:mb-6 transition-colors duration-300"
          : "max-md:fixed max-md:bottom-0 max-md:inset-x-0 max-md:top-auto max-md:z-[35] max-md:pb-[max(0.25rem,env(safe-area-inset-bottom))] max-md:pt-1 max-md:px-2 max-md:bg-white/95 max-md:dark:bg-[#0B1012]/95 max-md:backdrop-blur-2xl max-md:border-t max-md:border-stone-200/80 max-md:dark:border-white/10 max-md:shadow-[0_-4px_20px_rgba(0,0,0,0.06)] md:sticky md:z-[40] md:top-20 md:py-1.5 md:px-6 md:mb-6 transition-colors duration-300",
        isPlain && "bg-[#FAF8F5] dark:bg-[#0B1012] border-b border-stone-200/80 dark:border-white/10 max-md:bg-[#FAF8F5] max-md:dark:bg-[#0B1012] max-md:py-0 md:top-[3.75rem] md:z-[30] md:mb-0 md:px-0 md:py-0",
        className
      )}
    >
      <div
        className={cn(
          "mx-auto flex items-center justify-between gap-1 sm:gap-3 max-md:w-full",
          isPlain
            ? "max-w-[90rem] md:px-10"
            : "max-w-6xl md:bg-[#FAF8F5]/95 md:dark:bg-[#14191C]/95 md:backdrop-blur-xl rounded-xl px-1.5 sm:px-5 py-0.5 sm:py-1.5 md:shadow-lg md:border md:border-white/40 md:dark:border-white/10"
        )}
      >
        {/* Architectural Title Specification (Hidden on mobile, shown on desktop) */}
        {title && (
          <div className="hidden lg:flex items-center gap-2 text-xs font-medium text-fg-muted whitespace-nowrap pl-1">
            <span className="w-1.5 h-1.5 rounded-full bg-primary inline-block" />
            {title}
          </div>
        )}

        {/* Action Buttons - Responsive */}
        <div className="flex items-center gap-1 sm:gap-2 flex-nowrap overflow-x-auto scrollbar-hide justify-start sm:justify-center flex-1">
          {children}
        </div>
      </div>
    </div>
  );
}
