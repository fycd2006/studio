import { memo, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { ArrowRight, Clock, Users } from "lucide-react";
import { lightFormat as format } from "date-fns/lightFormat";
import { cn, getUnifiedGroupBadgeParams } from "@/lib/utils";
import type { LessonPlan, Group } from "@/types/plan";

export const planTableColumns = "grid-cols-[28px_minmax(0,1.6fr)_minmax(72px,.75fr)_minmax(0,1.1fr)_70px_36px] gap-3 px-4 lg:grid-cols-[40px_minmax(0,1.75fr)_minmax(94px,.75fr)_minmax(0,1.1fr)_90px_44px] lg:gap-5 lg:px-6 xl:gap-8";

// Match the existing Tailwind md breakpoint, including resize and device rotation.
const desktop = "(min-width: 768px)";
function subscribe(listener: () => void) {
  const query = window.matchMedia(desktop);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}
const isDesktop = () => window.matchMedia(desktop).matches;
export function useDesktopList() {
  return useSyncExternalStore(subscribe, isDesktop, () => true);
}

interface RowProps {
  plan: LessonPlan;
  group: Group | null;
  category: string;
  members: string;
  index: number;
  language: string;
  desktop: boolean;
  handleOpenPlan: (id: string) => void;
  prefetchPlan: (id: string) => void;
  renderPlanLink: (plan: LessonPlan, className?: string) => ReactNode;
  renderPlanActions: (plan: LessonPlan) => ReactNode;
}

export const PlanListRow = memo(function PlanListRow({
  plan, group, category, members, index, language, desktop,
  handleOpenPlan, prefetchPlan, renderPlanLink, renderPlanActions,
}: RowProps) {
  // A filter can renumber the row without changing the plan or its actions.
  const actions = useMemo(() => renderPlanActions(plan), [renderPlanActions, plan]);
  const groupBadge = getUnifiedGroupBadgeParams(group?.slug || plan.category, group?.nameZh || "");
  const indexStr = String(index + 1).padStart(2, "0");
  const isUncategorized = !category || category === "無分類";
  return desktop ? (
    <div
      data-testid={`plan-row-${plan.id}`}
      onClick={() => handleOpenPlan(plan.id)}
      onPointerEnter={() => prefetchPlan(plan.id)}
      onTouchStart={() => prefetchPlan(plan.id)}
      className={cn("group grid cursor-pointer items-center py-5 transition-colors focus-within:bg-primary/5 hover:bg-primary/5", planTableColumns)}
    >
      {/* 01: Monospace index */}
      <div
        className="font-mono text-xs font-semibold transition-colors shrink-0"
        style={{ color: group ? groupBadge.uiBg : undefined }}
      >
        {indexStr}
      </div>

      {/* 02: Plan name & category */}
      <div className="pr-4 min-w-0">
        <div className="flex min-w-0 items-center gap-1.5">
          {renderPlanLink(plan, "truncate text-base font-normal text-foreground transition-colors group-hover:text-orange-700 dark:group-hover:text-orange-400")}
          <ArrowRight aria-hidden className="size-3.5 shrink-0 text-orange-500 opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100" />
        </div>
        <div className={cn(
          "mt-1.5 truncate text-[12px] tracking-normal transition-colors",
          isUncategorized ? "text-stone-400 dark:text-stone-500" : "text-fg-muted"
        )}>
          {category}
        </div>
      </div>

      {/* 03: Division */}
      <div className="min-w-0">
        <span className={cn(
          "inline-flex max-w-full items-center gap-1.5 rounded-sm border px-2 py-1 font-mono text-[11px] font-medium uppercase tracking-wide xl:px-3.5",
          groupBadge.softBg,
          groupBadge.softText,
          groupBadge.softBorder
        )}>
          <span className={cn("w-1.5 h-1.5 rounded-full shrink-0 shadow-xs", groupBadge.colorDot)} />
          <span className="truncate">{group ? (language === 'zh' ? group.nameZh : group.nameEn) : '未分類'}</span>
        </span>
      </div>

      {/* 04: Collaborators */}
      <div className="text-xs text-fg-secondary flex items-center gap-2 truncate font-sans">
        {members ? (
          <>
            <Users className="w-3.5 h-3.5 text-stone-400 dark:text-stone-500 shrink-0" />
            <span className="truncate" title={members}>{members}</span>
          </>
        ) : (
          <span className="text-stone-300 dark:text-stone-600 font-mono text-xs">—</span>
        )}
      </div>

      {/* 05: Modified time */}
      <div className="text-xs font-mono text-fg-muted flex items-center gap-1.5">
        <Clock className="w-3.5 h-3.5 text-stone-400 dark:text-stone-500 shrink-0" />
        <span>{plan.updatedAt ? format(new Date(plan.updatedAt), "MM/dd") : "—"}</span>
      </div>

      {/* 06: Actions */}
      <div className="flex items-center justify-end" onClick={(e) => e.stopPropagation()}>
        {actions}
      </div>
    </div>
  ) : (
    <div
      data-testid={`plan-card-mobile-${plan.id}`}
      onClick={() => handleOpenPlan(plan.id)}
      onPointerEnter={() => prefetchPlan(plan.id)}
      onTouchStart={() => prefetchPlan(plan.id)}
      className="py-3.5 px-4 hover:bg-orange-500/[0.02] dark:hover:bg-orange-500/[0.04] transition-colors cursor-pointer"
    >
      {/* Row 1: Index + Plan Name + Division Badge */}
      <div className="flex items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <span
            className="font-mono text-xs font-bold shrink-0"
            style={{ color: group ? groupBadge.uiBg : 'var(--fg-muted)' }}
          >
            {indexStr}
          </span>
          <h3 className="min-w-0 text-[15px] font-medium text-foreground">
            {renderPlanLink(plan, "block truncate")}
          </h3>
        </div>
        <span className={cn(
          "inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-sm text-[10px] font-mono font-medium tracking-wider uppercase border shrink-0",
          groupBadge.softBg,
          groupBadge.softText,
          groupBadge.softBorder
        )}>
          <span className={cn("w-1.5 h-1.5 rounded-full shrink-0 shadow-xs", groupBadge.colorDot)} />
          <span>{group ? (language === 'zh' ? group.nameZh : group.nameEn) : '未分類'}</span>
        </span>
      </div>

      {/* Row 2: Category & Members + Timestamp & Actions */}
      <div className="flex items-center justify-between gap-2 mt-1.5 text-xs">
        <div className="flex items-center gap-2 min-w-0 text-fg-muted font-mono text-[11px] truncate">
          {!isUncategorized && category && (
            <span className="truncate max-w-[130px] text-fg-secondary">
              {category}
            </span>
          )}
          {!isUncategorized && category && members && (
            <span className="text-stone-300 dark:text-stone-600 shrink-0">·</span>
          )}
          {members && (
            <div className="flex items-center gap-1 truncate text-fg-secondary">
              <Users className="w-3 h-3 text-stone-400 shrink-0" />
              <span className="truncate max-w-[130px]">{members}</span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
          <div className="flex items-center gap-1 text-[11px] font-mono text-fg-muted">
            <Clock className="w-3 h-3 text-stone-400 shrink-0" />
            <span>{plan.updatedAt ? format(new Date(plan.updatedAt), "MM/dd") : "—"}</span>
          </div>
          {actions}
        </div>
      </div>
    </div>
  );
});
