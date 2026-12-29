"use client";

import { usePlans } from "@/hooks/use-plans";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { useTranslation } from "@/lib/i18n-context";
import { withPersonnelNames } from "@/lib/plan-personnel";
import { useMemo, useRef, useState } from "react";
import { format } from "date-fns";
import { LayoutGrid, List, History, ArrowLeft, Search, X } from "lucide-react";
import { PageHeader, TonalCard, TonalPillButton } from "@/components/ui/studio-primitives";
import { cn, stripHtml, getUnifiedGroupBadgeParams } from "@/lib/utils";
import { m, useReducedMotion } from "framer-motion";
import { M3_SPRING_FAST_SPATIAL } from "@/lib/m3-motion";
import type { LessonPlan } from "@/types/plan";

type PlanWithEditor = LessonPlan & {
  updatedByName?: unknown;
  lastEditedBy?: unknown;
};

function getLastEditorLabel(plan: LessonPlan): string | null {
  const candidate = plan as PlanWithEditor;
  if (typeof candidate.updatedByName === "string" && candidate.updatedByName.trim()) {
    return candidate.updatedByName.trim();
  }
  if (typeof candidate.lastEditedBy === "string" && candidate.lastEditedBy.trim()) {
    return candidate.lastEditedBy.trim();
  }
  return null;
}

export default function HistoryOverview() {
  const prefersReducedMotion = useReducedMotion();
  const { language } = useTranslation();
  const isEn = language === "en";
  const { memberNicknames, nicknameIndex } = useAuth();
  const { plans, groups, setActivePlanId } = usePlans();
  const router = useRouter();

  const [viewType, setViewType] = useState<"grid" | "list">("list");
  const [searchQuery, setSearchQuery] = useState("");
  const searchInputRef = useRef<HTMLInputElement>(null);

  const recentPlans = useMemo(() => {
    const now = Date.now();
    const oneMonthMs = 30 * 24 * 60 * 60 * 1000;
    return plans
      .filter((p) => p.updatedAt && now - p.updatedAt <= oneMonthMs)
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  }, [plans]);

  const enrichedRecentPlans = useMemo(() => {
    return recentPlans.map((plan) => {
      const matchedGroup = groups.find(
        (g) =>
          g.id === plan.groupId ||
          g.slug.toLowerCase() === (plan.groupId || "").toLowerCase() ||
          g.slug.toLowerCase() === (plan.category || "").toLowerCase(),
      );
      const label = matchedGroup
        ? (isEn ? matchedGroup.nameEn : matchedGroup.nameZh)
        : plan.category === "activity"
          ? (isEn ? "Activity Group" : "活動組")
          : plan.category === "teaching"
            ? (isEn ? "Teaching Group" : "教學組")
            : plan.category || (isEn ? "Uncategorized" : "未分類");
      const badge = getUnifiedGroupBadgeParams(matchedGroup?.slug || plan.category, label);
      const title = stripHtml(plan.activityName) || (isEn ? "Untitled Document" : "未命名文件");
      const category = plan.scheduledName || "";
      const members = withPersonnelNames(plan, memberNicknames, nicknameIndex).members;
      const lastEditor = getLastEditorLabel(plan);
      return {
        plan,
        matched: Boolean(matchedGroup || plan.category),
        label,
        badge,
        title,
        category,
        members,
        lastEditor,
      };
    });
  }, [recentPlans, groups, memberNicknames, nicknameIndex, isEn]);

  const filteredPlans = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return enrichedRecentPlans;
    return enrichedRecentPlans.filter((entry) => {
      return (
        entry.title.toLowerCase().includes(q) ||
        entry.category.toLowerCase().includes(q) ||
        entry.label.toLowerCase().includes(q) ||
        entry.members.toLowerCase().includes(q) ||
        (entry.lastEditor || "").toLowerCase().includes(q)
      );
    });
  }, [enrichedRecentPlans, searchQuery]);

  return (
    <div className="min-h-screen bg-background font-sans text-foreground">
      <div className="mx-auto max-w-[1060px] px-4 pb-[calc(7rem+env(safe-area-inset-bottom))] pt-20 sm:px-8 md:pb-28 md:pt-24">
        <div className="mb-6">
          <PageHeader
            title={isEn ? "Recent Activity" : "近期異動紀錄"}
            subtitle={isEn ? "Plans and activities updated in the last 30 days" : "僅顯示最近 30 天內有異動的教案與活動"}
            extra={
              <TonalPillButton
                variant="tonal"
                size="icon"
                aria-label={isEn ? "Back to Home" : "返回首頁"}
                title={isEn ? "Back to Home" : "返回首頁"}
                onClick={() => router.push("/")}
                className="order-first min-h-11 min-w-11 bg-surface-container hover:bg-surface-container-high md:min-h-9 md:min-w-9"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              </TonalPillButton>
            }
            actions={
              <div
                className="inline-flex items-center gap-0.5 rounded-full bg-surface-container p-1"
                role="group"
                aria-label={isEn ? "View layout" : "檢視版型"}
              >
                <button
                  type="button"
                  onClick={() => setViewType("list")}
                  aria-pressed={viewType === "list"}
                  aria-label={isEn ? "List view" : "清單視圖"}
                  title={isEn ? "List view" : "清單視圖"}
                  className={cn(
                    "relative inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-full transition-transform duration-150 ease-camp-enter motion-safe:active:scale-[0.96] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary md:h-8 md:w-8",
                    viewType === "list"
                      ? "text-tonal-on-primary"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {viewType === "list" && (
                    <m.span
                      layoutId="history-view-pill"
                      aria-hidden="true"
                      transition={
                        prefersReducedMotion
                          ? { duration: 0 }
                          : M3_SPRING_FAST_SPATIAL
                      }
                      className="pointer-events-none absolute inset-0 rounded-full bg-tonal-primary"
                    />
                  )}
                  <List className="relative z-10 h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewType("grid")}
                  aria-pressed={viewType === "grid"}
                  aria-label={isEn ? "Grid view" : "網格視圖"}
                  title={isEn ? "Grid view" : "網格視圖"}
                  className={cn(
                    "relative inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-full transition-transform duration-150 ease-camp-enter motion-safe:active:scale-[0.96] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary md:h-8 md:w-8",
                    viewType === "grid"
                      ? "text-tonal-on-primary"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {viewType === "grid" && (
                    <m.span
                      layoutId="history-view-pill"
                      aria-hidden="true"
                      transition={
                        prefersReducedMotion
                          ? { duration: 0 }
                          : M3_SPRING_FAST_SPATIAL
                      }
                      className="pointer-events-none absolute inset-0 rounded-full bg-tonal-primary"
                    />
                  )}
                  <LayoutGrid className="relative z-10 h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            }
          />
        </div>

        {recentPlans.length > 0 && (
          <div className="mb-5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative w-full sm:max-w-sm">
              <Search
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <input
                ref={searchInputRef}
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={isEn ? "Search title, type, group, or member…" : "搜尋標題、分類、組別或成員…"}
                aria-label={isEn ? "Search recent activity" : "搜尋近期異動紀錄"}
                className="h-11 w-full rounded-full bg-surface-container pl-10 pr-11 text-base text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary md:h-10 md:text-sm"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery("");
                    searchInputRef.current?.focus({ preventScroll: true });
                  }}
                  aria-label={isEn ? "Clear search" : "清除搜尋"}
                  className="absolute right-0 top-1/2 inline-flex h-11 w-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full text-muted-foreground transition-opacity duration-150 hover:text-foreground active:opacity-70 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary md:h-9 md:w-9"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>
            <p role="status" aria-atomic="true" className="text-xs tabular-nums text-muted-foreground">
              {searchQuery.trim()
                ? (isEn ? `${filteredPlans.length} / ${recentPlans.length} matched` : `符合 ${filteredPlans.length} / ${recentPlans.length} 筆`)
                : (isEn ? `${recentPlans.length} updates` : `共 ${recentPlans.length} 筆異動`)}
            </p>
          </div>
        )}

        {recentPlans.length === 0 ? (
          <TonalCard className="flex flex-col items-center justify-center px-6 py-16 text-center sm:py-20">
            <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-surface-container-high text-muted-foreground">
              <History className="h-6 w-6" aria-hidden="true" />
            </div>
            <h3 className="mb-1.5 text-lg font-medium text-foreground">{isEn ? "No Recent Activity" : "最近無異動紀錄"}</h3>
            <p className="max-w-sm text-sm leading-relaxed text-muted-foreground">
              {isEn ? "No plans have been added or modified in the past 30 days." : "過去 30 天內沒有任何教案被新增或修改。團隊的最新進度將會即時顯示於此。"}
            </p>
          </TonalCard>
        ) : filteredPlans.length === 0 ? (
          <TonalCard className="flex flex-col items-center justify-center px-6 py-14 text-center">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-surface-container-high text-muted-foreground">
              <Search className="h-5 w-5" aria-hidden="true" />
            </div>
            <h3 className="mb-1 text-base font-medium text-foreground">{isEn ? "No matching records" : "找不到符合條件的紀錄"}</h3>
            <p className="mb-4 max-w-sm text-sm text-muted-foreground">
              {isEn ? "Try another title, category, group, or member keyword." : "試試其他標題、分類、組別或成員關鍵字。"}
            </p>
            <TonalPillButton
              variant="tonal"
              size="sm"
              className="min-h-11 px-4 md:min-h-9"
              onClick={() => {
                setSearchQuery("");
                searchInputRef.current?.focus({ preventScroll: true });
              }}
            >
              {isEn ? "Clear search" : "清除搜尋"}
            </TonalPillButton>
          </TonalCard>
        ) : viewType === "grid" ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {filteredPlans.map(({ plan, label, badge, title, category, members, lastEditor }, i) => {
              return (
                <m.div
                  key={plan.id}
                  initial={prefersReducedMotion ? false : { opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={
                    prefersReducedMotion
                      ? { duration: 0 }
                      : {
                          delay: Math.min(i, 6) * 0.018,
                          duration: 0.16,
                          ease: [0.22, 1, 0.36, 1],
                        }
                  }
                >
                  <Link
                    href={`/plans/${encodeURIComponent(plan.id)}`}
                    onClick={() => setActivePlanId(plan.id)}
                    className="block h-full rounded-[24px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                  >
                    <TonalCard
                      as="article"
                      className="flex h-full flex-col justify-between gap-4 rounded-[24px] p-5 transition-transform duration-150 ease-camp-enter motion-safe:hover:-translate-y-0.5 hover:bg-surface-container-high motion-reduce:transition-none"
                    >
                      <span className="inline-flex items-center gap-2 text-[13px] font-medium text-foreground">
                        <span
                          className={cn("h-2 w-2 shrink-0 rounded-full", badge.colorDot)}
                          aria-hidden="true"
                        />
                        <span className="truncate">{label}</span>
                      </span>

                      <div className="min-w-0 flex-1">
                        <h3 className="line-clamp-2 text-base font-medium leading-snug text-foreground">
                          {title}
                        </h3>
                        <p className="mt-1 truncate text-[13px] text-muted-foreground">
                          {category || "未分類"}
                        </p>
                      </div>

                      <div className="space-y-1.5 border-t border-foreground/[0.08] pt-3 text-[12px] text-muted-foreground">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate">負責：{members || "未指派"}</span>
                          <span className="shrink-0 tabular-nums">
                            {plan.updatedAt ? format(new Date(plan.updatedAt), "MM/dd HH:mm") : "—"}
                          </span>
                        </div>
                        <p className="truncate">
                          最後編輯：{lastEditor ?? "未記錄編輯者"}
                        </p>
                      </div>
                    </TonalCard>
                  </Link>
                </m.div>
              );
            })}
          </div>
        ) : (
          /* List View: Light Mode divider-only; Dark Mode tonal container; zero mobile table overflow */
          <div className="overflow-hidden bg-transparent dark:rounded-[24px] dark:bg-surface-container md:dark:rounded-[28px]">
            <div className="hidden grid-cols-[28px_minmax(0,1.8fr)_104px_minmax(0,1fr)_164px] items-center gap-4 border-b border-foreground/[0.08] px-2 py-3 text-[13px] font-medium text-fg-secondary dark:px-6 md:grid">
              <div aria-hidden="true" />
              <div>{isEn ? "Plan Name" : "教案名稱"}</div>
              <div>{isEn ? "Group" : "組別"}</div>
              <div>{isEn ? "Owner" : "負責人"}</div>
              <div className="text-right">{isEn ? "Last Updated / Editor" : "最後修改 / 編輯者"}</div>
            </div>

            <div className="divide-y divide-foreground/[0.08]">
              {filteredPlans.map(({ plan, matched, label, badge, title, category, members, lastEditor }, index) => {
                const indexStr = String(index + 1).padStart(2, "0");
                const updatedLabel = plan.updatedAt
                  ? format(new Date(plan.updatedAt), "yyyy/MM/dd HH:mm")
                  : "—";
                const updatedShort = plan.updatedAt
                  ? format(new Date(plan.updatedAt), "MM/dd HH:mm")
                  : "—";

                return (
                  <Link
                    key={plan.id}
                    href={`/plans/${encodeURIComponent(plan.id)}`}
                    onClick={() => setActivePlanId(plan.id)}
                    className="block hover:bg-surface-container/60 active:bg-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary dark:hover:bg-tonal-primary/[0.06]"
                  >
                    {/* Desktop 5-col row */}
                    <div className="hidden grid-cols-[28px_minmax(0,1.8fr)_104px_minmax(0,1fr)_164px] items-center gap-4 px-2 py-4 dark:px-6 md:grid">
                      <span
                        className={cn(
                          "shrink-0 text-xs font-semibold tabular-nums",
                          matched ? badge.softText : "text-muted-foreground",
                        )}
                      >
                        {indexStr}
                      </span>
                      <div className="min-w-0">
                        <div className="truncate text-[15px] font-medium text-foreground">
                          {title}
                        </div>
                        <div className="mt-0.5 truncate text-[13px] text-muted-foreground">
                          {category || "—"}
                        </div>
                      </div>
                      <span className="inline-flex min-w-0 items-center gap-2 text-[13px] text-foreground">
                        <span
                          className={cn("h-2 w-2 shrink-0 rounded-full", badge.colorDot)}
                          aria-hidden="true"
                        />
                        <span className="truncate">{label}</span>
                      </span>
                      <span className="truncate text-[13px] text-muted-foreground">
                        {members || "未指派"}
                      </span>
                      <div className="min-w-0 text-right">
                        <div className="text-[13px] tabular-nums text-muted-foreground">
                          {updatedLabel}
                        </div>
                        <div className="mt-0.5 truncate text-xs text-muted-foreground">
                          {lastEditor ? `編輯者：${lastEditor}` : "未記錄編輯者"}
                        </div>
                      </div>
                    </div>

                    {/* Mobile row: colored index + title + group on Row 1; category + time on Row 2; assignee/editor on Row 3 */}
                    <div className="px-1 py-3.5 dark:px-4 md:hidden">
                      <div className="flex items-center justify-between gap-2.5">
                        <div className="flex min-w-0 flex-1 items-baseline gap-2">
                          <span
                            className={cn(
                              "shrink-0 text-xs font-semibold tabular-nums",
                              matched ? badge.softText : "text-muted-foreground",
                            )}
                          >
                            {indexStr}
                          </span>
                          <span className="min-w-0 truncate text-[15px] font-medium text-foreground">
                            {title}
                          </span>
                        </div>
                        <span className="shrink-0 text-xs text-muted-foreground">{label}</span>
                      </div>
                      <div className="mt-1 flex items-center justify-between gap-2 pl-6 text-xs text-muted-foreground">
                        <span className="min-w-0 truncate">{category || "未分類"}</span>
                        <span className="shrink-0 tabular-nums">{updatedShort}</span>
                      </div>
                      <div className="mt-1 flex items-center justify-between gap-2 pl-6 text-xs text-muted-foreground">
                        <span className="min-w-0 truncate">負責：{members || "未指派"}</span>
                        <span className="shrink-0 truncate">
                          {lastEditor ? `編輯：${lastEditor}` : "未記錄編輯者"}
                        </span>
                      </div>
                    </div>
                  </Link>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
