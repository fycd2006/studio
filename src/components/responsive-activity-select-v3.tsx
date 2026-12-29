"use client"

import * as React from "react"
import { Layout, Check, ChevronDown } from "lucide-react"
import { useMediaQuery } from "@/hooks/use-media-query"
import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet"

export function ResponsiveActivitySelectV3({ 
  value, 
  onValueChange, 
  options,
  disabled = false,
}: { 
  value: string, 
  onValueChange: (val: string) => void,
  options: string[],
  disabled?: boolean,
}) {
  const [open, setOpen] = React.useState(false)
  const isDesktop = useMediaQuery("(min-width: 768px)")
  const containerRef = React.useRef<HTMLDivElement>(null)
  const triggerRef = React.useRef<HTMLButtonElement>(null)
  const listboxRef = React.useRef<HTMLDivElement>(null)
  const listboxId = React.useId()

  const closeDesktopMenu = () => {
    setOpen(false)
    triggerRef.current?.focus({ preventScroll: true })
  }

  React.useEffect(() => {
    if (!open || !isDesktop || disabled) return

    const listbox = listboxRef.current
    const target =
      listbox?.querySelector<HTMLButtonElement>('[role="option"][aria-selected="true"]') ??
      listbox?.querySelector<HTMLButtonElement>('[role="option"]')

    target?.focus({ preventScroll: true })
    target?.scrollIntoView({ block: "nearest", behavior: "instant" })
  }, [open, isDesktop, disabled])

  React.useEffect(() => {
    if (disabled) setOpen(false)
  }, [disabled])

  // 點擊外面時自動關閉 (處理桌面版的 absolute 下拉)
  React.useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    if (open && isDesktop) {
      document.addEventListener("mousedown", handleClickOutside)
      return () => document.removeEventListener("mousedown", handleClickOutside)
    }
  }, [open, isDesktop])

  const renderOptionList = () => (
    <div
      ref={listboxRef}
      id={listboxId}
      className="flex flex-col gap-1 w-full"
      role="listbox"
      aria-label="活動類型"
      onKeyDown={(event) => {
        if (!isDesktop || disabled) return

        if (event.key === "Escape") {
          event.preventDefault()
          event.stopPropagation()
          closeDesktopMenu()
          return
        }

        if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return

        const items = Array.from(
          event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="option"]'),
        )
        if (!items.length) return

        event.preventDefault()
        const current = items.indexOf(document.activeElement as HTMLButtonElement)
        const next =
          event.key === "Home" ? 0 :
          event.key === "End" ? items.length - 1 :
          event.key === "ArrowDown" ? (current + 1) % items.length :
          (current - 1 + items.length) % items.length

        items[next]?.focus({ preventScroll: true })
        items[next]?.scrollIntoView({ block: "nearest", behavior: "instant" })
      }}
    >
      {options.map((type) => {
        const isSelected = value === type
        return (
          <button
            key={type}
            type="button"
            role="option"
            aria-selected={isSelected}
            tabIndex={isDesktop ? -1 : undefined}
            onClick={() => {
              if (disabled) return
              onValueChange(type)
              if (isDesktop) {
                closeDesktopMenu()
              } else {
                setOpen(false)
              }
            }}
            className={`
              relative flex w-full items-center justify-between rounded-lg px-4 py-4 text-left font-bold transition-transform duration-150 motion-safe:active:scale-[0.99] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1
              ${isSelected
                ? "bg-orange-100/50 text-orange-600 dark:bg-amber-900/40 dark:text-amber-400"
                : "hover:bg-stone-100/60 dark:hover:bg-white/10 active:bg-stone-100"}
            `}
          >
            <span className="text-base">{type}</span>
            {isSelected && <Check className="h-5 w-5 text-orange-500 dark:text-amber-400" strokeWidth={3} />}
          </button>
        )
      })}
    </div>
  )

  if (isDesktop) {
    // 桌面版：棄用 Popover 的 Floating Portal 算出位置的機制，
    // 改用「最傳統但最穩固」的 DOM relative > absolute 結構。
    // 這將 100% 絕對綁定在父元件內，不論是網頁縮放 transform: scale() 還是任意容器捲動，它永遠死死黏在按鈕下方！
    return (
      <div
        className="relative w-full"
        ref={containerRef}
        onBlur={(event) => {
          if (
            open &&
            event.relatedTarget instanceof Node &&
            !event.currentTarget.contains(event.relatedTarget)
          ) {
            setOpen(false)
          }
        }}
      >
        {/* 桌機與手機的觸發鈕共用同一個 testid：這兩個分支是 if/return 互斥的，
            不像本專案其他地方（hidden md:block + flex md:hidden）兩份都在 DOM 裡，
            所以不會撈到兩個。改成 RWD class 切換的話就必須拆成兩個 testid。 */}
        <Button
          ref={triggerRef}
          type="button"
          variant="ghost"
          role="combobox"
          data-testid="activity-type-trigger"
          onClick={() => !disabled && setOpen(!open)}
          onKeyDown={(event) => {
            if (disabled) return
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault()
              setOpen(true)
            } else if (event.key === "Escape" && open) {
              event.preventDefault()
              event.stopPropagation()
              closeDesktopMenu()
            }
          }}
          aria-haspopup="listbox"
          aria-controls={open ? listboxId : undefined}
          aria-expanded={open}
          disabled={disabled}
          className="w-full h-12 justify-between rounded-lg px-4 font-bold text-base bg-transparent dark:bg-transparent shadow-none hover:bg-stone-100/60 dark:hover:bg-white/10 border-none transition-colors"
        >
          {value || <span className="text-muted-foreground font-normal">-- 請選擇活動類型 --</span>}
          <ChevronDown className={`ml-2 h-5 w-5 shrink-0 transition-[transform,opacity] duration-150 motion-reduce:transition-none ${open ? "rotate-180 opacity-100" : "opacity-50"}`} />
        </Button>

        {open && (
          <div
            className="absolute top-full left-0 mt-2 z-[100] w-full p-1 rounded-lg shadow-xl border border-stone-200/80 dark:border-white/10 bg-white/95 dark:bg-[#14191C]/95 backdrop-blur-xl motion-safe:animate-in motion-safe:fade-in-0 motion-safe:zoom-in-95 motion-safe:duration-150 motion-reduce:animate-none"
          >
            <div className="max-h-[300px] overflow-y-auto w-full custom-scrollbar pr-1">
               {renderOptionList()}
            </div>
          </div>
        )}
      </div>
    )
  }

  return (
    <>
      <Button
        variant="ghost"
        data-testid="activity-type-trigger"
        onClick={() => !disabled && setOpen(true)}
        disabled={disabled}
        className="w-full h-14 justify-between rounded-lg px-4 font-bold text-base bg-stone-50/50 dark:bg-white/5 border border-stone-200/80 dark:border-white/10 shadow-sm motion-safe:active:scale-[0.98] transition-transform duration-150 motion-reduce:transition-none"
      >
        {value || <span className="text-muted-foreground font-normal">-- 請選擇活動類型 --</span>}
        <ChevronDown className="ml-2 h-5 w-5 shrink-0 opacity-50" />
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent side="bottom" className="rounded-t-xl pb-[max(1.5rem,calc(env(safe-area-inset-bottom)+1rem))] px-4 flex flex-col gap-3 bg-white/95 dark:bg-[#14191C]/95 backdrop-blur-xl border border-stone-200/80 dark:border-white/10 max-h-[85vh] z-[100]">
          <SheetHeader className="text-left pb-2 border-b border-stone-200/80 dark:border-white/10">
            <SheetTitle className="text-lg font-bold flex items-center gap-2 text-stone-700 dark:text-stone-300">
              <Layout className="w-5 h-5 text-orange-500" /> 選擇活動類型
            </SheetTitle>
          </SheetHeader>
          <div className="flex-1 w-full mt-2 max-h-[60vh] overflow-y-auto pr-1 pb-8 overscroll-contain">
            {renderOptionList()}
          </div>
        </SheetContent>
      </Sheet>
    </>
  )
}
