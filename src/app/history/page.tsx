"use client";

import { usePlans } from "@/hooks/use-plans";
import { useRouter } from "next/navigation";
import { useAuth } from "@/lib/auth-context";
import { withPersonnelNames } from "@/lib/plan-personnel";
import { useMemo, useState } from "react";
import { format } from "date-fns";
import { LayoutGrid, List, History, ArrowLeft } from "lucide-react";
import { PageHeader, TonalCard, TonalPillButton } from "@/components/ui/studio-primitives";
import { cn, stripHtml, getUnifiedGroupBadgeParams } from "@/lib/utils";
import { motion } from "framer-motion";
import type { LessonPlan } from "@/types/plan";

export default function HistoryOverview() {
  const { memberNicknames, nicknameIndex } = useAuth();
  const { plans, groups, setActivePlanId } = usePlans();
  const router = useRouter();

  const [viewType, setViewType] = useState<"grid" | "list">("list");

  const recentPlans = useMemo(() => {
    const now = Date.now();
    const oneMonthMs = 30 * 24 * 60 * 60 * 1000;
    return plans
      .filter((p) => p.updatedAt && now - p.updatedAt <= oneMonthMs)
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  }, [plans]);

  const resolveGroupMeta = (plan: LessonPlan) => {
    const matched = groups.find(
      (g) =>
        g.id === plan.groupId ||
        g.slug.toLowerCase() === (plan.groupId || "").toLowerCase() ||
        g.slug.toLowerCase() === (plan.category || "").toLowerCase(),
    );
    const label = matched
      ? matched.nameZh
      : plan.category === "activity"
        ? "活動組"
        : plan.category === "teaching"
          ? "教學組"
          : plan.category || "未分類";
    const badge = getUnifiedGroupBadgeParams(matched?.slug || plan.category, label);
    return { matched: Boolean(matched || plan.category), label, badge };
  };

  const handleOpenPlan = (id: string) => {
    setActivePlanId(id);
    router.push(`/plans/${encodeURIComponent(id)}`);
  };

  return (
    <div className="min-h-screen bg-background font-sans text-foreground transition-colors">
      <div className="mx-auto max-w-[1060px] px-4 pb-28 pt-20 sm:px-8 md:pt-24">
        <div className="mb-6">
          <PageHeader
            title="近期修改紀錄"
            subtitle="僅顯示最近 30 天內有異動的教案與活動"
            extra={
              <TonalPillButton
                variant="tonal"
                size="icon"
                aria-label="返回首頁"
                title="返回首頁"
                onClick={() => router.push("/")}
                className="order-first bg-surface-container hover:bg-surface-container-high"
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              </TonalPillButton>
            }
            actions={
              <div
                className="inline-flex items-center gap-0.5 rounded-full bg-surface-container p-1"
                role="group"
                aria-label="檢視版型"
              >
                <button
                  type="button"
                  onClick={() => setViewType("list")}
                  aria-pressed={viewType === "list"}
                  aria-label="清單視圖"
                  title="清單視圖"
                  className={cn(
                    "inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary",
                    viewType === "list"
                      ? "bg-tonal-primary text-tonal-on-primary"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <List className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewType("grid")}
                  aria-pressed={viewType === "grid"}
                  aria-label="網格視圖"
                  title="網格視圖"
                  className={cn(
                    "inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary",
                    viewType === "grid"
                      ? "bg-tonal-primary text-tonal-on-primary"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <LayoutGrid className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            }
          />
        </div>

        {recentPlans.length === 0 ? (
          <TonalCard className="flex flex-col items-center justify-center px-6 py-16 text-center sm:py-20">
            <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-surface-container-high text-muted-foreground">
              <History className="h-6 w-6" aria-hidden="true" />
            </div>
            <h3 className="mb-1.5 text-lg font-medium text-foreground">最近無修改紀錄</h3>
            <p className="max-w-sm text-sm leading-relaxed text-muted-foreground">
              過去 30 天內沒有任何教案被新增或修改。團隊的最新進度將會即時顯示於此。
            </p>
          </TonalCard>
        ) : viewType === "grid" ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {recentPlans.map((plan, i) => {
              const { label, badge } = resolveGroupMeta(plan);
              const members = withPersonnelNames(plan, memberNicknames, nicknameIndex).members;
              return (
                <motion.div
                  key={plan.id}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{
                    delay: Math.min(i, 6) * 0.018,
                    duration: 0.16,
                    ease: [0.22, 1, 0.36, 1],
                  }}
                >
                  <TonalCard
                    as="article"
                    onClick={() => handleOpenPlan(plan.id)}
                    className="flex h-full cursor-pointer flex-col justify-between gap-4 rounded-[24px] p-5 transition-colors duration-150 hover:bg-surface-container-high motion-reduce:transition-none"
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
                        {stripHtml(plan.activityName) || "未命名文件"}
                      </h3>
                      <p className="mt-1 truncate text-[13px] text-muted-foreground">
                        {plan.scheduledName || "未分類"}
                      </p>
                    </div>

                    <div className="flex items-center justify-between gap-2 border-t border-foreground/[0.08] pt-3 text-[13px] text-muted-foreground">
                      <span className="truncate">{members || "—"}</span>
                      <span className="shrink-0 tabular-nums">
                        {plan.updatedAt ? format(new Date(plan.updatedAt), "MM/dd HH:mm") : "—"}
                      </span>
                    </div>
                  </TonalCard>
                </motion.div>
              );
            })}
          </div>
        ) : (
          /* List View: Light Mode divider-only; Dark Mode tonal container; zero mobile table overflow */
          <div className="overflow-hidden bg-transparent dark:rounded-[24px] dark:bg-surface-container md:dark:rounded-[28px]">
            <div className="hidden grid-cols-[28px_minmax(0,1.9fr)_104px_minmax(0,1.1fr)_136px] items-center gap-4 border-b border-foreground/[0.08] px-2 py-3 text-[13px] font-medium text-fg-secondary dark:px-6 md:grid">
              <div aria-hidden="true" />
              <div>檔案名稱</div>
              <div>組別</div>
              <div>協作者</div>
              <div className="text-right">最後修改</div>
            </div>

            <div className="divide-y divide-foreground/[0.08]">
              {recentPlans.map((plan, index) => {
                const { matched, label, badge } = resolveGroupMeta(plan);
                const members = withPersonnelNames(plan, memberNicknames, nicknameIndex).members;
                const title = stripHtml(plan.activityName) || "未命名文件";
                const category = plan.scheduledName || "";
                const indexStr = String(index + 1).padStart(2, "0");
                const updatedLabel = plan.updatedAt
                  ? format(new Date(plan.updatedAt), "yyyy/MM/dd HH:mm")
                  : "—";
                const updatedShort = plan.updatedAt
                  ? format(new Date(plan.updatedAt), "MM/dd HH:mm")
                  : "—";

                return (
                  <div
                    key={plan.id}
                    onClick={() => handleOpenPlan(plan.id)}
                    className="cursor-pointer transition-colors duration-150 hover:bg-surface-container/60 dark:hover:bg-tonal-primary/[0.06] motion-reduce:transition-none"
                  >
                    {/* Desktop 5-col row */}
                    <div className="hidden grid-cols-[28px_minmax(0,1.9fr)_104px_minmax(0,1.1fr)_136px] items-center gap-4 px-2 py-4 dark:px-6 md:grid">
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
                        {members || "—"}
                      </span>
                      <span className="text-right text-[13px] tabular-nums text-muted-foreground">
                        {updatedLabel}
                      </span>
                    </div>

                    {/* Mobile row: colored index + title + assignee on Row 1; category alone on Row 2 */}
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
                          {members && (
                            <span className="max-w-[32%] shrink-0 truncate text-xs text-muted-foreground">
                              {members}
                            </span>
                          )}
                        </div>
                        <span className="shrink-0 text-xs text-muted-foreground">{label}</span>
                      </div>
                      <div className="mt-1 flex items-center justify-between gap-2 pl-6 text-xs text-muted-foreground">
                        <span className="min-w-0 truncate">{category}</span>
                        <span className="shrink-0 tabular-nums">{updatedShort}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
