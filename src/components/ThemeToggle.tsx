"use client"

import { useTheme } from "next-themes"
import { useEffect, useState } from "react"
import { m, AnimatePresence, useReducedMotion } from "framer-motion"
import { M3_SPRING_FAST_SPATIAL, triggerHaptic } from "@/lib/m3-motion"
import { cn } from "@/lib/utils"

export function ThemeToggle({ className }: { className?: string }) {
 const { resolvedTheme, setTheme } = useTheme()
 const [mounted, setMounted] = useState(false)
 const prefersReducedMotion = useReducedMotion()
 const iconTransition = prefersReducedMotion
 ? { duration: 0 }
 : M3_SPRING_FAST_SPATIAL

 useEffect(() => setMounted(true), [])

 if (!mounted) {
 return (
 <div
 aria-hidden="true"
 className={cn(
 "h-11 w-11 shrink-0 rounded-full bg-secondary border-none md:h-9 md:w-9",
 className
 )}
 />
 )
 }

 const isDark = resolvedTheme === "dark"

 const toggle = () => {
 triggerHaptic(8)
 setTheme(isDark ? "light" : "dark")
 }

 return (
 <m.button
 type="button"
 onClick={toggle}
 className={cn(
 "relative flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full md:h-9 md:w-9",
 "bg-secondary hover:bg-tonal-primary/10 dark:bg-secondary dark:hover:bg-tonal-primary/15",
 "group overflow-hidden border-none",
 "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background",
 className
 )}
 whileHover={prefersReducedMotion ? undefined : { scale: 1.05 }}
 whileTap={prefersReducedMotion ? undefined : { scale: 0.95 }}
 transition={iconTransition}
 aria-label={isDark ? "切換為淺色模式" : "切換為深色模式"}
 >
 <AnimatePresence mode="wait" initial={false}>
 {isDark ? (
 <m.div
 key="moon"
 initial={prefersReducedMotion ? false : { rotate: -45, scale: 0.8, opacity: 0 }}
 animate={{ rotate: 0, scale: 1, opacity: 1 }}
 exit={prefersReducedMotion ? { opacity: 0 } : { rotate: 45, scale: 0.8, opacity: 0 }}
 transition={iconTransition}
 >
 <svg
 xmlns="http://www.w3.org/2000/svg"
 viewBox="0 0 24 24"
 fill="none"
 stroke="currentColor"
 strokeWidth={2}
 strokeLinecap="round"
 strokeLinejoin="round"
 className="h-4 w-4 text-tonal-primary"
 >
 <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
 </svg>
 </m.div>
 ) : (
 <m.div
 key="sun"
 initial={prefersReducedMotion ? false : { rotate: 45, scale: 0.8, opacity: 0 }}
 animate={{ rotate: 0, scale: 1, opacity: 1 }}
 exit={prefersReducedMotion ? { opacity: 0 } : { rotate: -45, scale: 0.8, opacity: 0 }}
 transition={iconTransition}
 >
 <svg
 xmlns="http://www.w3.org/2000/svg"
 viewBox="0 0 24 24"
 fill="none"
 stroke="currentColor"
 strokeWidth={2}
 strokeLinecap="round"
 strokeLinejoin="round"
 className="h-4 w-4 text-tonal-primary"
 >
 <circle cx="12" cy="12" r="5" />
 <line x1="12" y1="1" x2="12" y2="3" />
 <line x1="12" y1="21" x2="12" y2="23" />
 <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
 <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
 <line x1="1" y1="12" x2="3" y2="12" />
 <line x1="21" y1="12" x2="23" y2="12" />
 <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" />
 <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
 </svg>
 </m.div>
 )}
 </AnimatePresence>
 </m.button>
 )
}
