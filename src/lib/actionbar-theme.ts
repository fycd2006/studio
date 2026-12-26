export const actionBarTheme = {
  shell:
    "bg-transparent",
  cluster:
    "bg-transparent p-0.5 sm:p-1.5 rounded-xl",
  clusterInset:
    "bg-transparent p-0.5 sm:p-1.5 rounded-xl",
  control:
    "h-11 sm:h-9 rounded-lg bg-transparent border border-transparent text-stone-600 dark:text-foreground/80 hover:bg-stone-200/70 dark:hover:bg-white/10 active:bg-stone-300/70 dark:active:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background transition-colors",
  controlGhost:
    "h-11 sm:h-9 rounded-lg bg-transparent border border-transparent text-stone-600 dark:text-foreground/80 hover:bg-stone-200/70 dark:hover:bg-white/10 active:bg-stone-300/70 dark:active:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background transition-colors",
  controlPrimary:
    "h-11 sm:h-9 rounded-lg bg-foreground hover:opacity-90 text-background dark:bg-amber-500 dark:hover:bg-amber-600 dark:text-[#0B1012] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background transition-all",
  controlAccent:
    "h-11 sm:h-9 rounded-lg bg-transparent text-orange-700 border border-orange-300/70 hover:bg-orange-100/70 dark:text-amber-400 dark:border-amber-500/40 dark:hover:bg-amber-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background transition-colors",
  controlIcon: "h-11 w-11 sm:h-9 sm:w-9",
  controlElevated: "shadow-none",
  separator: "w-px h-6 bg-stone-300/80 dark:bg-white/10",
  tabTrigger:
    "rounded-lg font-mono font-bold text-xs gap-1.5 px-2.5 md:px-5 tracking-wider uppercase h-11 md:h-9 transition-all data-[state=active]:bg-white dark:data-[state=active]:bg-white/10 data-[state=active]:text-foreground data-[state=active]:shadow-sm data-[state=inactive]:text-fg-muted data-[state=inactive]:hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background",
  segmented:
    "px-3 sm:px-4 py-1.5 max-md:min-h-11 rounded-lg text-xs font-mono font-bold uppercase tracking-wider transition-all whitespace-nowrap inline-flex items-center gap-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background",
  segmentedActive:
    "bg-white dark:bg-white/10 text-foreground shadow-sm",
  segmentedIdle:
    "text-fg-muted hover:text-foreground hover:bg-stone-200/50 dark:hover:bg-white/5",
} as const;
