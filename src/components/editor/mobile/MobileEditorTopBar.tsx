"use client";

import React from "react";
import {
  ArrowLeft,
  Check,
  Cloud,
  CloudOff,
  FileText,
  History,
  ListTree,
  Loader2,
  MoreVertical,
  Plus,
  Redo2,
  Smartphone,
  Undo2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";

export type MobileSheetType = "format" | "insert" | "table" | "outline" | null;
export type MobileSyncStatus = "saved" | "saving" | "slow" | "offline" | "error";

interface MobileEditorTopBarProps {
  title: string;
  groupDotClass: string;
  isEditingMode: boolean;
  isMobilePrintView: boolean;
  syncStatus: MobileSyncStatus;
  otherViewerCount?: number;
  canUndo: boolean;
  canRedo: boolean;
  activeSheet: MobileSheetType;
  onBack: () => void;
  onDoneEditing: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onToggleInsert: () => void;
  onOpenOutline: () => void;
  onTogglePrintView: () => void;
  onOpenHistory: () => void;
  onExportPdf: () => void;
  onExportWord: () => void;
}

const SYNC_STATUS: Record<MobileSyncStatus, { icon: typeof Cloud; text: string; className: string }> = {
  saved: { icon: Cloud, text: "已儲存", className: "text-emerald-600 dark:text-emerald-400" },
  saving: { icon: Loader2, text: "儲存中", className: "motion-safe:animate-spin motion-reduce:animate-none text-amber-600 dark:text-amber-400" },
  slow: { icon: CloudOff, text: "連線不穩", className: "text-amber-700 dark:text-amber-400" },
  offline: { icon: CloudOff, text: "離線中", className: "text-amber-700 dark:text-amber-400" },
  error: { icon: CloudOff, text: "儲存失敗", className: "text-rose-700 dark:text-rose-400" },
};

/** 平常只有圖示；需要留意的狀態才把字也寫出來。 */
function SyncIndicator({ status }: { status: MobileSyncStatus }) {
  const { icon: Icon, text, className } = SYNC_STATUS[status];
  const quiet = status === "saved" || status === "saving";
  return (
    <div role="status" data-testid="mobile-editor-save-status" title={text} className="flex shrink-0 items-center gap-1 pl-1">
      <Icon className={cn("h-3.5 w-3.5", className)} aria-hidden="true" />
      <span className={quiet ? "sr-only" : cn("whitespace-nowrap text-xs font-medium", className)}>{text}</span>
    </div>
  );
}

export function MobileEditorTopBar({
  title,
  groupDotClass,
  isEditingMode,
  isMobilePrintView,
  syncStatus,
  otherViewerCount = 0,
  canUndo,
  canRedo,
  activeSheet,
  onBack,
  onDoneEditing,
  onUndo,
  onRedo,
  onToggleInsert,
  onOpenOutline,
  onTogglePrintView,
  onOpenHistory,
  onExportPdf,
  onExportWord,
}: MobileEditorTopBarProps) {
  const preventFocusLoss = (event: React.PointerEvent) => {
    event.preventDefault();
  };

  const renderMoreMenu = () => (
    <DropdownMenu
      onOpenChange={(open) => {
        if (open && typeof document !== "undefined" && document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
      }}
    >
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          data-testid="mobile-editor-more"
          aria-label="更多選項"
          className="h-11 w-11 shrink-0 rounded-full text-stone-700 hover:bg-stone-200/70 dark:text-stone-200 dark:hover:bg-white/10"
        >
          <MoreVertical className="h-5 w-5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className="z-[90] w-52 rounded-2xl border border-stone-200/80 bg-white/95 p-1.5 shadow-2xl backdrop-blur-xl dark:border-white/15 dark:bg-[#14191C]/95"
      >
        <DropdownMenuItem
          onClick={onOpenOutline}
          className="flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm"
        >
          <ListTree className="h-4 w-4 text-orange-500" />
          <span>章節大綱</span>
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={onTogglePrintView}
          className="flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm"
        >
          {isMobilePrintView ? (
            <Smartphone className="h-4 w-4 text-orange-500" />
          ) : (
            <FileText className="h-4 w-4 text-orange-500" />
          )}
          <span>{isMobilePrintView ? "切換手機適應檢視" : "列印版面配置"}</span>
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={onOpenHistory}
          className="flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm"
        >
          <History className="h-4 w-4 text-orange-500" />
          <span>版本紀錄</span>
        </DropdownMenuItem>
        <DropdownMenuSeparator className="my-1" />
        <DropdownMenuItem
          onClick={onExportPdf}
          className="flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm"
        >
          <FileText className="h-4 w-4 text-rose-500" />
          <span>匯出 PDF (.pdf)</span>
        </DropdownMenuItem>
        <DropdownMenuItem
          onClick={onExportWord}
          className="flex cursor-pointer items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm"
        >
          <FileText className="h-4 w-4 text-orange-500" />
          <span>匯出 Word (.docx)</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  if (isEditingMode) {
    return (
      <div
        data-editor-format-control=""
        className="flex h-14 w-full items-center justify-between gap-2 px-3 md:hidden"
      >
        <button
          type="button"
          data-testid="mobile-editor-done"
          onClick={onDoneEditing}
          aria-label="完成編輯"
          className="inline-flex h-11 min-w-11 shrink-0 items-center justify-center rounded-full bg-orange-600 px-4 text-white shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background transition-[transform,opacity] duration-150 ease-camp-enter motion-safe:active:scale-[0.96] active:opacity-85 motion-reduce:transition-none dark:bg-amber-400 dark:text-[#0B1012]"
        >
          <Check className="h-5 w-5" strokeWidth={2.5} />
        </button>

        <div className="mr-auto flex items-center gap-1.5">
          <SyncIndicator status={syncStatus} />
          {otherViewerCount > 0 && (
            <span
              data-testid="mobile-editor-viewers"
              className="whitespace-nowrap rounded-full bg-stone-200/80 px-2 py-0.5 text-xs font-medium text-stone-700 dark:bg-white/10 dark:text-stone-200"
              aria-label={`另有 ${otherViewerCount} 人正在檢視`}
            >
              +{otherViewerCount}
            </span>
          )}
        </div>

        <div className="flex items-center gap-0.5">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            data-testid="mobile-editor-undo"
            onPointerDown={preventFocusLoss}
            onClick={onUndo}
            disabled={!canUndo}
            aria-label="復原"
            className="h-11 w-11 rounded-full text-stone-700 hover:bg-stone-200/70 disabled:opacity-35 dark:text-stone-200 dark:hover:bg-white/10"
          >
            <Undo2 className="h-5 w-5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            data-testid="mobile-editor-redo"
            onPointerDown={preventFocusLoss}
            onClick={onRedo}
            disabled={!canRedo}
            aria-label="重做"
            className="h-11 w-11 rounded-full text-stone-700 hover:bg-stone-200/70 disabled:opacity-35 dark:text-stone-200 dark:hover:bg-white/10"
          >
            <Redo2 className="h-5 w-5" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            data-testid="mobile-editor-insert"
            onClick={onToggleInsert}
            aria-label="插入內容"
            aria-pressed={activeSheet === "insert"}
            className={cn(
              "h-11 w-11 rounded-full",
              activeSheet === "insert"
                ? "bg-orange-600 text-white hover:bg-orange-600/90 dark:bg-amber-400 dark:text-[#0B1012] dark:hover:bg-amber-400/90"
                : "text-stone-700 hover:bg-stone-200/70 dark:text-stone-200 dark:hover:bg-white/10",
            )}
          >
            <Plus className="h-5 w-5" />
          </Button>
          {renderMoreMenu()}
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-14 w-full items-center justify-between gap-2 px-2 md:hidden">
      <div className="flex min-w-0 flex-1 items-center gap-1.5">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          data-testid="mobile-editor-back"
          onClick={onBack}
          aria-label="返回上一頁"
          className="h-11 w-11 shrink-0 rounded-full text-stone-700 hover:bg-stone-200/70 dark:text-stone-200 dark:hover:bg-white/10"
        >
          <ArrowLeft className="h-5 w-5 text-orange-600 dark:text-amber-400" />
        </Button>

        <span className={cn("h-2 w-2 shrink-0 rounded-full", groupDotClass)} aria-hidden="true" />
        <p className="min-w-0 flex-1 truncate text-sm font-bold tracking-tight text-foreground">
          {title || "未命名教案"}
        </p>

        <SyncIndicator status={syncStatus} />
        {otherViewerCount > 0 && (
          <span
            data-testid="mobile-editor-viewers"
            className="shrink-0 whitespace-nowrap rounded-full bg-stone-200/80 px-2 py-0.5 text-xs font-medium text-stone-700 dark:bg-white/10 dark:text-stone-200"
            aria-label={`另有 ${otherViewerCount} 人正在檢視`}
          >
            +{otherViewerCount}
          </span>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-0.5">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          data-testid="mobile-editor-outline"
          onClick={onOpenOutline}
          aria-label="章節大綱"
          className={cn(
            "h-11 w-11 rounded-full",
            activeSheet === "outline"
              ? "bg-orange-500/15 text-orange-700 dark:bg-amber-400/20 dark:text-amber-300"
              : "text-stone-700 hover:bg-stone-200/70 dark:text-stone-200 dark:hover:bg-white/10",
          )}
        >
          <ListTree className="h-5 w-5" />
        </Button>
        {renderMoreMenu()}
      </div>
    </div>
  );
}
