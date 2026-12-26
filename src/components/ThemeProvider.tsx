"use client"

import { useEffect } from "react"
import { usePathname } from "next/navigation"
import { ThemeProvider as NextThemesProvider, useTheme } from "next-themes"
import {
  THEME_COLOR_DARK,
  THEME_COLOR_LIGHT,
  resyncThemeChrome,
  setBaseThemeChrome,
} from "@/lib/theme-color"
import { registerNativeBackHandler } from "@/lib/capacitor-bridge"

function ThemeColorSync() {
  const { resolvedTheme } = useTheme()
  const pathname = usePathname()

  useEffect(() => {
    if (!resolvedTheme) return
    const isLoginWall = pathname?.startsWith("/login")
    const isDark = isLoginWall || resolvedTheme === "dark"
    setBaseThemeChrome(
      isDark ? THEME_COLOR_DARK : THEME_COLOR_LIGHT,
      isDark ? "dark" : "light",
    )
    // <html> 的 dark class 這時還沒換；底部面板的顏色要等換完才讀得到
    const frame = requestAnimationFrame(resyncThemeChrome)
    return () => cancelAnimationFrame(frame)
  }, [resolvedTheme, pathname])

  useEffect(() => {
    const handleResume = () => {
      if (document.visibilityState === "visible") {
        resyncThemeChrome()
      }
    }
    const handlePageShow = () => {
      resyncThemeChrome()
    }
    document.addEventListener("visibilitychange", handleResume)
    window.addEventListener("pageshow", handlePageShow)
    return () => {
      document.removeEventListener("visibilitychange", handleResume)
      window.removeEventListener("pageshow", handlePageShow)
    }
  }, [])

  return null
}

/**
 * Locks outer page shell against mobile pinch-zoom (including iOS Safari
 * gesture events) while letting dedicated inner containers (`[data-zoomable-container]`,
 * FabricCanvas `[data-drawing]`, and TipTap `.tableWrapper`) handle their own zoom.
 */
function ViewportZoomGuard() {
  useEffect(() => {
    const preventSafariGesture = (event: Event) => {
      event.preventDefault()
    }

    // Delegated 2-finger pinch-zoom for TipTap rich-text `.tableWrapper` tables
    let tablePinch: {
      wrapper: HTMLElement
      table: HTMLTableElement
      startDist: number
      startScale: number
    } | null = null

    const getDist = (touches: TouchList) =>
      Math.hypot(
        touches[0].clientX - touches[1].clientX,
        touches[0].clientY - touches[1].clientY,
      ) || 1

    const onTouchStart = (event: TouchEvent) => {
      if (event.touches.length !== 2) {
        tablePinch = null
        return
      }
      const target = event.target instanceof Element ? event.target : null
      if (target?.closest('[data-zoomable-container="true"], [data-drawing]')) {
        return
      }
      const wrapper = target?.closest<HTMLElement>(".tiptap .tableWrapper")
      const table = wrapper?.querySelector<HTMLTableElement>("table")
      if (wrapper && table) {
        event.preventDefault()
        const cur = Number.parseFloat(table.dataset.zoomScale || "1") || 1
        tablePinch = {
          wrapper,
          table,
          startDist: getDist(event.touches),
          startScale: cur,
        }
      }
    }

    const onTouchMove = (event: TouchEvent) => {
      if (event.touches.length <= 1) return
      const target = event.target instanceof Element ? event.target : null
      if (target?.closest('[data-zoomable-container="true"], [data-drawing]')) {
        return
      }
      // Block outer viewport pinch-zoom everywhere outside zoomable containers
      event.preventDefault()

      if (tablePinch && event.touches.length === 2) {
        const ratio = getDist(event.touches) / tablePinch.startDist
        const next = Math.max(
          0.55,
          Math.min(1.8, Math.round(tablePinch.startScale * ratio * 100) / 100),
        )
        const snapped = Math.abs(next - 1) < 0.03 ? 1 : next
        tablePinch.table.dataset.zoomScale = String(snapped)
        tablePinch.table.style.zoom = snapped === 1 ? "" : String(snapped)
      }
    }

    const onTouchEnd = (event: TouchEvent) => {
      if (event.touches.length < 2) {
        tablePinch = null
      }
    }

    document.addEventListener("gesturestart", preventSafariGesture, { passive: false })
    document.addEventListener("gesturechange", preventSafariGesture, { passive: false })
    document.addEventListener("gestureend", preventSafariGesture, { passive: false })
    document.addEventListener("touchstart", onTouchStart, { passive: false })
    document.addEventListener("touchmove", onTouchMove, { passive: false })
    document.addEventListener("touchend", onTouchEnd, { passive: true })
    document.addEventListener("touchcancel", onTouchEnd, { passive: true })

    return () => {
      document.removeEventListener("gesturestart", preventSafariGesture)
      document.removeEventListener("gesturechange", preventSafariGesture)
      document.removeEventListener("gestureend", preventSafariGesture)
      document.removeEventListener("touchstart", onTouchStart)
      document.removeEventListener("touchmove", onTouchMove)
      document.removeEventListener("touchend", onTouchEnd)
      document.removeEventListener("touchcancel", onTouchEnd)
    }
  }, [])

  return null
}

function CapacitorAppBridge() {
  useEffect(() => registerNativeBackHandler(), [])
  return null
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  return (
    <NextThemesProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange
    >
      <ThemeColorSync />
      <ViewportZoomGuard />
      <CapacitorAppBridge />
      {children}
    </NextThemesProvider>
  )
}
