import { memo, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { lightFormat as format } from "date-fns/lightFormat";
import { m, useReducedMotion } from "framer-motion";
import { M3_SPRING_DEFAULT_SPATIAL } from "@/lib/m3-motion";
import { cn, getUnifiedGroupBadgeParams } from "@/lib/utils";
import type { LessonPlan, Group } from "@/types/plan";

export const planTableColumns =
  "grid-cols-[28px_minmax(0,1.9fr)_110px_minmax(0,1.1fr)_84px_44px] gap-4 px-2 md:px-4 dark:px-5 lg:dark:px-6";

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
  animateLayout?: boolean;
  handleOpenPlan: (id: string) => void;
  prefetchPlan: (id: string) => void;
  renderPlanLink: (plan: LessonPlan, className?: string) => ReactNode;
  renderPlanActions: (plan: LessonPlan) => ReactNode;
}

export const PlanListRow = memo(function PlanListRow({
  plan,
  group,
  category,
  members,
  index,
  language,
  desktop,
  animateLayout = false,
  handleOpenPlan,
  prefetchPlan,
  renderPlanLink,
  renderPlanActions,
}: RowProps) {
  // A filter can renumber the row without changing the plan or its actions.
  const actions = useMemo(() => renderPlanActions(plan), [renderPlanActions, plan]);
  const prefersReducedMotion = useReducedMotion();
  const groupBadge = getUnifiedGroupBadgeParams(group?.slug || plan.category, group?.nameZh || "");
  const indexStr = String(index + 1).padStart(2, "0");
  const isUncategorized = !category || category === "無分類";
  const groupLabel = group ? (language === "zh" ? group.nameZh : group.nameEn) : "未分類";
  const layoutTransition = animateLayout ? { layout: M3_SPRING_DEFAULT_SPATIAL } : undefined;

  return desktop ? (
    <m.div
      layout={animateLayout ? "position" : false}
      transition={layoutTransition}
      whileTap={prefersReducedMotion ? undefined : { scale: 0.992 }}
      data-testid={`plan-row-${plan.id}`}
      onClick={() => handleOpenPlan(plan.id)}
      onPointerEnter={() => prefetchPlan(plan.id)}
      onTouchStart={() => prefetchPlan(plan.id)}
      className={cn(
        "group grid cursor-pointer items-center py-4",
        "focus-within:bg-surface-container/60 hover:bg-surface-container/60 active:bg-surface-container-high",
        "dark:focus-within:bg-tonal-primary/[0.06] dark:hover:bg-tonal-primary/[0.06] dark:active:bg-tonal-primary/10",
        "last:dark:rounded-b-[28px]",
        planTableColumns,
      )}
    >
      {/* 1: Bare group-colored index */}
      <div
        className={cn(
          "shrink-0 text-xs font-semibold tabular-nums",
          group ? groupBadge.softText : "text-muted-foreground",
        )}
      >
        {indexStr}
      </div>

      {/* 2: Plan name & category */}
      <div className="min-w-0 pr-2">
        <div className="flex min-w-0 items-center gap-1.5">
          {renderPlanLink(
            plan,
            "truncate text-[15px] font-medium text-foreground group-hover:text-tonal-primary group-focus-within:text-tonal-primary",
          )}
          <ArrowRight
            aria-hidden="true"
            className="size-3.5 shrink-0 text-tonal-primary opacity-0 transition-opacity duration-150 group-focus-within:opacity-100 group-hover:opacity-100 motion-reduce:transition-none"
          />
        </div>
        <div
          className={cn(
            "mt-0.5 truncate text-[13px]",
            isUncategorized ? "text-muted-foreground/70" : "text-muted-foreground",
          )}
        >
          {category}
        </div>
      </div>

      {/* 2: Group dot + label */}
      <div className="inline-flex min-w-0 items-center gap-2 text-[13px] text-foreground">
        <span className={cn("h-2 w-2 shrink-0 rounded-full", groupBadge.colorDot)} aria-hidden="true" />
        <span className="truncate">{groupLabel}</span>
      </div>

      {/* 3: Collaborators / assignee */}
      <div className="truncate text-[13px] text-muted-foreground">
        {members ? <span title={members}>{members}</span> : <span className="opacity-50">—</span>}
      </div>

      {/* 4: Updated date */}
      <div className="text-[13px] tabular-nums text-muted-foreground">
        {plan.updatedAt ? format(new Date(plan.updatedAt), "MM/dd") : "—"}
      </div>

      {/* 5: Actions */}
      <div className="flex items-center justify-end" onClick={(e) => e.stopPropagation()}>
        {actions}
      </div>
    </m.div>
  ) : (
    <m.div
      layout={animateLayout ? "position" : false}
      transition={layoutTransition}
      whileTap={prefersReducedMotion ? undefined : { scale: 0.992 }}
      data-testid={`plan-card-mobile-${plan.id}`}
      onClick={() => handleOpenPlan(plan.id)}
      onPointerEnter={() => prefetchPlan(plan.id)}
      onTouchStart={() => prefetchPlan(plan.id)}
      className="cursor-pointer px-1 py-3.5 hover:bg-surface-container/60 focus-within:bg-surface-container/60 active:bg-surface-container-high dark:px-4 dark:hover:bg-tonal-primary/[0.06] dark:focus-within:bg-tonal-primary/[0.06] dark:active:bg-tonal-primary/10 first:dark:rounded-t-[24px] last:dark:rounded-b-[24px]"
    >
      {/* Row 1: Colored index + Plan name (full width) + Group dot & label */}
      <div className="flex items-center justify-between gap-2.5">
        <div className="flex min-w-0 flex-1 items-baseline gap-2">
          <span
            className={cn(
              "shrink-0 text-xs font-semibold tabular-nums",
              group ? groupBadge.softText : "text-muted-foreground",
            )}
          >
            {indexStr}
          </span>
          <h3 className="min-w-0 flex-1 truncate text-[15px] font-medium text-foreground">
            {renderPlanLink(plan, "block truncate")}
          </h3>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
          <span className={cn("h-2 w-2 shrink-0 rounded-full", groupBadge.colorDot)} aria-hidden="true" />
          <span>{groupLabel}</span>
        </span>
      </div>

      {/* Row 2: Category & assignee + Date & actions */}
      <div className="mt-1 flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 items-center gap-1.5 pl-6 text-xs text-muted-foreground">
          {!isUncategorized && category && (
            <span className="shrink-0 truncate max-w-[42%]">{category}</span>
          )}
          {!isUncategorized && category && members && (
            <span aria-hidden="true" className="shrink-0 opacity-50">·</span>
          )}
          {members && (
            <span title={members} className="min-w-0 truncate">
              {members}
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
          <span className="text-xs tabular-nums text-muted-foreground">
            {plan.updatedAt ? format(new Date(plan.updatedAt), "MM/dd") : "—"}
          </span>
          {actions}
        </div>
      </div>
    </m.div>
  );
});
