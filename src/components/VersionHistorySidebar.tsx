"use client";

import { useEffect, useRef, useState } from "react";
import { format, isToday, isYesterday } from "date-fns";
import { Check, ChevronRight, History, Pencil, Trash2, X } from "lucide-react";
import { m, useReducedMotion } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useVisualViewport } from "@/hooks/use-visual-viewport";
import { cn } from "@/lib/utils";
import { LEGACY_VERSION_AUTHOR, resolveMemberNickname } from "@/lib/member";
import type { PlanVersion } from "@/types/plan";

const autoSaveInterval = 10 * 60 * 1000;

function isAutoSave(version: PlanVersion) {
  return version.isAuto ?? (version.type === "patch" || /^Auto Save(?: - | \(Exit\)$)/.test(version.name));
}

function isNamed(version: PlanVersion) {
  return Boolean(version.versionName?.trim() || (!isAutoSave(version) && version.name.trim()));
}

interface VersionHistorySidebarProps {
  versions: PlanVersion[];
  onLoadMore?: () => void;
  loading: boolean;
  failed: boolean;
  selectedVersionId: string | null;
  memberNicknames: ReadonlyMap<string, string>;
  onSelectVersion: (version: PlanVersion) => void;
  onDelete?: (versionId: string) => void | Promise<void>;
  onBackToCurrent: () => void;
  onUpdateVersionName?: (versionId: string, name: string) => void | Promise<void>;
  onSaveVersion?: (name: string) => void | Promise<void>;
  onClose: () => void;
}

export function VersionHistorySidebar({
  versions, onLoadMore, loading, failed, selectedVersionId, memberNicknames, onSelectVersion, onDelete, onBackToCurrent,
  onUpdateVersionName, onSaveVersion, onClose,
}: VersionHistorySidebarProps) {
  const [namedOnly, setNamedOnly] = useState(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [saving, setSaving] = useState(false);
  const [nameError, setNameError] = useState(false);
  const prefersReducedMotion = useReducedMotion();
  const { keyboardOffset } = useVisualViewport();

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !editingId) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [editingId, onClose]);

  const sentinel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = sentinel.current;
    if (!element || !onLoadMore) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) onLoadMore();
    }, { root: element.parentElement, rootMargin: "100px" });
    observer.observe(element);
    return () => observer.disconnect();
  }, [onLoadMore, namedOnly, versions]);

  const days = new Map<string, PlanVersion[][]>();
  for (const version of versions) {
    if (namedOnly && !isNamed(version)) continue;
    const date = new Date(version.createdAt);
    const day = isToday(date) ? "今天" : isYesterday(date) ? "昨天" : "更早 · " + format(date, "yyyy/MM/dd");
    const groups = days.get(day) ?? [];
    const group = groups[groups.length - 1];
    if (group && isAutoSave(version) && !isNamed(version) && isAutoSave(group[0]) &&
        !isNamed(group[0]) && group[0].createdAt - version.createdAt <= autoSaveInterval) {
      group.push(version);
    } else {
      groups.push([version]);
    }
    days.set(day, groups);
  }

  const startEdit = (id: string, name: string) => {
    setEditingId(id);
    setEditName(name);
    setNameError(false);
  };

  const saveName = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!editingId || saving) return;
    const name = editName.trim();
    if (!name) {
      setEditingId(null);
      return;
    }
    setSaving(true);
    setNameError(false);
    try {
      if (editingId === "current") await onSaveVersion?.(name);
      else await onUpdateVersionName?.(editingId, name);
      setEditingId(null);
    } catch {
      setNameError(true);
    } finally {
      setSaving(false);
    }
  };

  const nameForm = (current: boolean) => (
    <form onSubmit={saveName} className="flex flex-wrap items-center gap-1 p-2">
      <Input
        data-testid={current ? "version-save-input" : undefined}
        aria-label="版本名稱"
        placeholder="版本名稱"
        value={editName}
        maxLength={120}
        onChange={(event) => setEditName(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape" && !saving) setEditingId(null);
        }}
        className="h-11 min-w-0 flex-1 text-base md:h-8 md:text-sm"
        autoFocus
      />
      <Button size="icon" variant="ghost" type="submit" disabled={saving}
        data-testid={current ? "version-save-confirm" : undefined}
        aria-label="儲存名稱" className="h-11 w-11 md:h-8 md:w-8"><Check className="h-4 w-4" /></Button>
      <Button size="icon" variant="ghost" type="button" disabled={saving}
        onClick={() => setEditingId(null)} aria-label="取消命名" className="h-11 w-11 md:h-8 md:w-8"><X className="h-4 w-4" /></Button>
      {nameError && <p role="alert" className="w-full text-xs text-destructive">儲存名稱失敗，請再試一次。</p>}
    </form>
  );

  const versionRow = (version: PlanVersion) => {
    const isSelected = selectedVersionId === version.id;
    return (
    <div key={version.id} className={cn("group/row rounded-xl", isSelected &&
      "bg-tonal-primary-soft/60")}>
      {editingId === version.id ? nameForm(false) : (
        <div className="flex items-center gap-0.5 pr-1">
          <button type="button" data-testid={`version-row-${version.id}`} onClick={() => onSelectVersion(version)}
            aria-pressed={isSelected}
            className="flex min-h-11 min-w-0 flex-1 items-start gap-2.5 rounded-lg p-2.5 text-left hover:bg-muted active:bg-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary">
            <span aria-hidden="true" className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full"
              style={{ backgroundColor: version.authorColor || "hsl(var(--tonal-primary))" }} />
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold">{version.versionName || version.name}</span>
              <span className="block truncate text-xs text-muted-foreground">
                {resolveMemberNickname(memberNicknames, version.authorId, version.authorName, LEGACY_VERSION_AUTHOR)} · <time dateTime={new Date(version.createdAt).toISOString()}>
                  {format(version.createdAt, "HH:mm:ss")}
                </time>
              </span>
            </span>
          </button>
          {onUpdateVersionName && (
            <Button size="icon" variant="ghost" className="h-11 w-11 md:h-8 md:w-8" aria-label="命名此版本"
              onClick={() => startEdit(version.id, isNamed(version) ? version.versionName || version.name : "")}>
              <Pencil className="h-4 w-4" />
            </Button>
          )}
          {onDelete && (
            <Button
              size="icon"
              variant="ghost"
              className={cn(
                "h-11 w-11 shrink-0 text-destructive md:h-8 md:w-8",
                isSelected
                  ? "inline-flex"
                  : "hidden group-hover/row:inline-flex group-focus-within/row:inline-flex",
              )}
              aria-label="刪除此版本"
              data-testid={`version-delete-${version.id}`}
              onClick={() => onDelete(version.id)}
            >
              <Trash2 className="h-4 w-4" />
            </Button>
          )}
        </div>
      )}
    </div>
    );
  };

  return (
    <m.aside data-testid="version-sidebar" aria-label="版本紀錄"
      initial={prefersReducedMotion ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
      style={{
        paddingBottom: keyboardOffset > 10
          ? `${keyboardOffset}px`
          : "env(safe-area-inset-bottom, 0px)",
      }}
      className="flex h-full min-h-0 flex-col bg-card text-card-foreground md:!pb-0">
      <div className="border-b px-4 py-3">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-base font-semibold leading-tight">
            <History className="h-4 w-4 text-orange-600 dark:text-amber-400" />
            版本紀錄
          </h2>
          <Button variant="ghost" size="icon" className="h-11 w-11 md:h-8 md:w-8" onClick={onClose}
            aria-label="收起版本紀錄" data-testid="version-sidebar-close"><X className="h-4 w-4" /></Button>
        </div>
        <label className="mt-1 flex min-h-11 items-center gap-2 text-sm text-muted-foreground md:mt-2 md:min-h-0">
          <input type="checkbox" checked={namedOnly} onChange={(event) => setNamedOnly(event.target.checked)} />
          僅顯示已命名版本
        </label>
      </div>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-3 py-3">
        <div className="rounded-2xl bg-surface-container-high/60">
          {editingId === "current" ? nameForm(true) : (
            <div className="flex items-center gap-1 p-1">
              <button type="button" data-testid="version-current-row" onClick={onBackToCurrent}
                aria-pressed={selectedVersionId === null}
                className={cn("min-h-11 min-w-0 flex-1 rounded-xl p-2 text-left text-sm font-semibold hover:bg-surface-container-hover active:bg-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary md:min-h-0",
                  selectedVersionId === null && "bg-tonal-primary-soft text-tonal-on-primary-soft")}>當前版本</button>
              {onSaveVersion && (
                <Button variant="ghost" size="icon" className="h-11 w-11 md:h-8 md:w-8" aria-label="儲存當前版本"
                  data-testid="version-save-trigger" onClick={() => startEdit("current", "")}>
                  <Pencil className="h-4 w-4" />
                </Button>
              )}
            </div>
          )}
        </div>
        {[...days].map(([day, groups]) => (
          <section key={day} className="space-y-1">
            <h3 className="px-2 text-xs font-semibold text-muted-foreground">{day}</h3>
            {groups.map((group) => {
              const newest = group[0];
              if (group.length === 1) return versionRow(newest);
              const open = expanded[newest.id] ?? group.some((version) => version.id === selectedVersionId);
              const oldest = group[group.length - 1];
              return (
                <div key={newest.id}>
                  <button type="button" aria-expanded={open} data-testid="version-auto-group"
                    onClick={() => setExpanded((previous) => ({ ...previous, [newest.id]: !open }))}
                    className="flex min-h-11 w-full items-center gap-2 rounded-lg p-2.5 text-left text-sm hover:bg-muted active:bg-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary md:min-h-0">
                    <ChevronRight
                      aria-hidden="true"
                      className={cn(
                        "h-4 w-4 shrink-0 transition-transform duration-150 motion-reduce:transition-none",
                        open && "rotate-90",
                      )}
                    />
                    <span>自動存檔 · {group.length} 筆</span>
                    <span className="ml-auto text-xs text-muted-foreground">
                      {format(oldest.createdAt, "HH:mm")}–{format(newest.createdAt, "HH:mm")}
                    </span>
                  </button>
                  {open && (
                    <m.div
                      key={`auto-group-${newest.id}`}
                      initial={prefersReducedMotion ? false : { opacity: 0, y: -4 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
                      className="ml-3 border-l pl-2"
                    >
                      {group.map(versionRow)}
                    </m.div>
                  )}
                </div>
              );
            })}
          </section>
        ))}
        <div ref={sentinel} className="h-px" aria-hidden="true" />
        {failed && <p role="alert" className="text-sm text-destructive">無法載入版本紀錄，請稍後再試或重新整理頁面。</p>}
        {!loading && !onLoadMore && !failed && days.size === 0 && (
          <p className="px-2 text-sm text-muted-foreground">{namedOnly ? "尚無已命名版本" : "尚無版本紀錄"}</p>
        )}
      </div>
    </m.aside>
  );
}
