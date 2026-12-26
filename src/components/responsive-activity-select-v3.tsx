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

  const OptionList = () => (
    <div className="flex flex-col gap-1 w-full" role="listbox" aria-label="活動類型">
      {options.map((type) => {
        const isSelected = value === type
        return (
          <button
            key={type}
            role="option"
            aria-selected={isSelected}
            onClick={() => {
              if (disabled) return
              onValueChange(type)
              setOpen(false)
            }}
            onKeyDown={(e) => {
              if (disabled) return
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault()
                onValueChange(type)
                setOpen(false)
              }
            }}
            className={`
              relative flex w-full items-center justify-between rounded-lg px-4 py-4 text-left font-bold transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1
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
      <div className="relative w-full" ref={containerRef}>
        {/* 桌機與手機的觸發鈕共用同一個 testid：這兩個分支是 if/return 互斥的，
            不像本專案其他地方（hidden md:block + flex md:hidden）兩份都在 DOM 裡，
            所以不會撈到兩個。改成 RWD class 切換的話就必須拆成兩個 testid。 */}
        <Button 
          variant="ghost" 
          role="combobox"
          data-testid="activity-type-trigger"
          onClick={() => !disabled && setOpen(!open)}
          aria-expanded={open}
          disabled={disabled}
          className="w-full h-12 justify-between rounded-lg px-4 font-bold text-base bg-transparent dark:bg-transparent shadow-none hover:bg-stone-100/60 dark:hover:bg-white/10 border-none transition-colors"
        >
          {value || <span className="text-muted-foreground font-normal">-- 請選擇活動類型 --</span>}
          <ChevronDown className={`ml-2 h-5 w-5 shrink-0 transition-transform duration-200 ${open ? "rotate-180 opacity-100" : "opacity-50"}`} />
        </Button>
        
        {open && (
          <div 
            className="absolute top-full left-0 mt-2 z-[100] w-full p-1 rounded-lg shadow-xl border border-stone-200/80 dark:border-white/10 bg-white/95 dark:bg-[#14191C]/95 backdrop-blur-xl animate-in fade-in-0 zoom-in-95"
          >
            <div className="max-h-[300px] overflow-y-auto w-full custom-scrollbar pr-1">
               <OptionList />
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
        className="w-full h-14 justify-between rounded-lg px-4 font-bold text-base bg-stone-50/50 dark:bg-white/5 border border-stone-200/80 dark:border-white/10 shadow-sm active:scale-[0.98] transition-transform"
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
            <OptionList />
          </div>
        </SheetContent>
      </Sheet>
    </>
  )
}
