"use client"

import { useEffect } from "react"
import { usePathname } from "next/navigation"
import { ThemeProvider as NextThemesProvider, useTheme } from "next-themes"

const THEME_COLOR_LIGHT = "#F7F4F0"
const THEME_COLOR_DARK = "#0B1012"

function ThemeColorSync() {
  const { resolvedTheme } = useTheme()
  const pathname = usePathname()

  useEffect(() => {
    if (!resolvedTheme) return
    const isLoginWall = pathname?.startsWith("/login")
    const isDark = isLoginWall || resolvedTheme === "dark"
    const color = isDark ? THEME_COLOR_DARK : THEME_COLOR_LIGHT

    // Update content on all existing theme-color meta tags in place without
    // removing React/Next.js-managed <head> nodes (removing breaks React 19
    // route transitions with `Cannot read properties of null (reading 'removeChild')`).
    const existing = document.querySelectorAll('meta[name="theme-color"]')
    if (existing.length === 0) {
      const meta = document.createElement("meta")
      meta.setAttribute("name", "theme-color")
      meta.setAttribute("content", color)
      document.head.appendChild(meta)
    } else {
      existing.forEach((meta) => {
        meta.setAttribute("content", color)
      })
    }

    document.documentElement.style.colorScheme = resolvedTheme === "dark" ? "dark" : "light"
  }, [resolvedTheme, pathname])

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
      {children}
    </NextThemesProvider>
  )
}
