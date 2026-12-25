"use client";

import { useEffect, useState, type ReactNode } from "react";
import * as CheckboxPrimitive from "@radix-ui/react-checkbox";
import { Check, CheckCheck, Pencil, Plus, ShoppingCart, Trash2, Warehouse, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PropInput } from "@/components/PropInput";
import { useToast } from "@/hooks/use-toast";
import { UNASSIGNED_USAGE_LABEL, type CampItemBlock, type CampItemEdit } from "@/lib/camp-items";
import { useTranslation } from "@/lib/i18n-context";
import { cn, getUnifiedGroupBadgeParams, stripHtml } from "@/lib/utils";
import type { LessonPlan, PropItem } from "@/types/plan";

/**
 * 道具頁的兩種清單，手機和電腦共用。兩種的勾選意思不一樣：
 *
 * - 活動道具、教學道具（PropsPurchaseList）給採買的人用：先清點社團有的，再看要不要買。
 * - 全營期道具（PropsConfirmList）是出發前核對用：每一項要確認兩次。
 *
 * 顏色的意思一致：橘色＝還有事要做，綠色＝處理好了，灰色＝還沒開始。
 */

type PropsGroup = "activity" | "teaching";
type Tone = "none" | "todo" | "done";
type MarkTone = "todo" | "done";
type PlanGroups = Record<string, LessonPlan[]>;

/** 要買的優先：社團有一部分、還要補買時兩格都會勾。 */
const purchaseTone = (prop: PropItem): Tone =>
  prop.isToPurchase ? "todo" : prop.isFromClub ? "done" : "none";

const confirmTone = (first?: boolean, second?: boolean): Tone =>
  first && second ? "done" : first || second ? "todo" : "none";

const count = <T,>(list: readonly T[], test: (item: T) => unknown) => list.filter(test).length;

const PAGE_BG = "bg-[#FAF8F5] dark:bg-[#0B1012]";
const LINE = "border-stone-200 dark:border-white/[0.08]";
const MUTED = "text-stone-600 dark:text-stone-400";
const ACCENT = "text-orange-800 dark:text-orange-400";
/** 右邊兩顆勾選鈕的寬度；分類列的欄名用同一個寬度才對得齊。 */
const CHECK_COLS = "grid grid-cols-2 gap-0.5 w-[5.75rem] md:w-32";

const SEGMENT_COLOR: Record<Tone, string> = {
  none: "bg-stone-300 dark:bg-[#364247]",
  todo: "bg-[#D9650B] dark:bg-[#FF8A33]",
  done: "bg-[#12805C] dark:bg-[#3CCB97]",
};
const CHECKED_COLOR: Record<MarkTone, string> = {
  todo: "data-[state=checked]:bg-[#F8D0AC] data-[state=checked]:text-[#8A3203] dark:data-[state=checked]:bg-[#5A3312] dark:data-[state=checked]:text-[#FFAE70]",
  done: "data-[state=checked]:bg-[#B4DECB] data-[state=checked]:text-[#0A5239] dark:data-[state=checked]:bg-[#1A5240] dark:data-[state=checked]:text-[#7BE8BF]",
};
const ICON_COLOR: Record<MarkTone, string> = {
  todo: "text-[#B4500A] dark:text-[#FF8A33]",
  done: "text-[#12805C] dark:text-[#3CCB97]",
};
interface Mark {
  icon: LucideIcon;
  tone: MarkTone;
  label: string;
  short: string;
}

/** 這一頁的兩個勾選各是什麼意思。 */
function useMarks(): { purchase: [Mark, Mark]; confirm: [Mark, Mark] } {
  const { t } = useTranslation();
  return {
    purchase: [
      { icon: Warehouse, tone: "done", label: t("PROP_FROM_CLUB"), short: t("PROP_FROM_CLUB") },
      { icon: ShoppingCart, tone: "todo", label: t("PROP_TO_PURCHASE"), short: t("PROP_TO_PURCHASE") },
    ],
    confirm: [
      { icon: Check, tone: "todo", label: t("PROP_CONFIRM_1"), short: t("PROP_CONFIRM_1_SHORT") },
      { icon: CheckCheck, tone: "done", label: t("PROP_CONFIRM_2"), short: t("PROP_CONFIRM_2_SHORT") },
    ],
  };
}

/**
 * 一顆勾選鈕。資料要寫進去、整頁重畫後才會回來，等它才變色會像沒按到，
 * 所以先用自己的狀態顯示；資料回來（或三秒後還沒變）就以資料為準。
 */
function CheckCell({ mark: { icon: Icon, tone, label }, name, value, disabled, first, onChange }: {
  mark: Mark;
  name: string;
  value: boolean;
  disabled: boolean;
  first: boolean;
  onChange: (checked: boolean) => void;
}) {
  const [tapped, setTapped] = useState<boolean | null>(null);
  useEffect(() => setTapped(null), [value]);
  useEffect(() => {
    if (tapped === null) return;
    const timer = setTimeout(() => setTapped(null), 3000);
    return () => clearTimeout(timer);
  }, [tapped]);

  return (
    <CheckboxPrimitive.Root
      checked={tapped ?? value}
      disabled={disabled}
      onCheckedChange={(next) => {
        setTapped(next === true);
        // 讓瀏覽器先畫出變色，再做比較重的存檔與整頁更新
        setTimeout(() => onChange(next === true), 0);
      }}
      aria-label={`${name} ${label}`}
      title={label}
      className={cn(
        "group grid h-9 w-full touch-manipulation select-none place-items-center rounded-[2px]",
        first ? "rounded-l-[10px]" : "rounded-r-[10px]",
        "bg-surface-container text-fg-secondary dark:bg-white/[0.11] dark:text-fg-secondary",
        "transition-[filter,background-color,color] duration-150 active:duration-0 motion-reduce:transition-none",
        "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
        "enabled:cursor-pointer enabled:hover:brightness-95 enabled:active:brightness-[0.85] dark:enabled:hover:brightness-125 dark:enabled:active:brightness-150",
        // 鎖定時讓點擊落到外層，才能提示要先解鎖
        "disabled:pointer-events-none disabled:data-[state=unchecked]:opacity-85",
        CHECKED_COLOR[tone],
      )}
    >
      <Icon
        aria-hidden
        className="size-[1.125rem] transition-transform duration-200 ease-[cubic-bezier(0.34,1.56,0.64,1)] group-enabled:group-active:scale-75 group-data-[state=checked]:scale-110 motion-reduce:transition-none"
        strokeWidth={2.1}
      />
    </CheckboxPrimitive.Root>
  );
}

/** 併在一起的兩顆勾選鈕。 */
function CheckPair({ name, marks, values, disabled, onChange, className }: {
  name: string;
  marks: [Mark, Mark];
  values: [boolean | undefined, boolean | undefined];
  disabled: boolean;
  onChange: (index: 0 | 1, checked: boolean) => void;
  className?: string;
}) {
  const { toast } = useToast();
  return (
    <div
      className={cn(CHECK_COLS, "min-h-[2.4375rem] items-center md:min-h-10", className)}
      onClick={disabled ? () => toast({ title: "目前是鎖定狀態", description: "按左上角的鎖頭，解鎖後就能勾選。" }) : undefined}
    >
      {marks.map((mark, index) => (
        <CheckCell
          key={mark.label}
          mark={mark}
          name={name}
          value={values[index] || false}
          disabled={disabled}
          first={index === 0}
          onChange={(checked) => onChange(index as 0 | 1, checked)}
        />
      ))}
    </div>
  );
}

/** 最上面的總進度：兩個數字、還剩幾項，和一項一格的進度條。 */
function ProgressStrip({ marks, values, remaining, groups }: {
  marks: [Mark, Mark];
  values: [string, string];
  remaining: ReactNode;
  groups: Tone[][];
}) {
  const filled = groups.filter((group) => group.length > 0);
  const total = filled.reduce((sum, group) => sum + group.length, 0);
  if (total === 0) return null;
  // 項目很多時每格只剩幾 px，格線會比顏色還搶眼，就讓同一類連成一條
  const dense = total > 40;
  return (
    <div data-testid="props-progress" className="px-4 pb-2.5 pt-2 md:px-0 md:pb-3 md:pt-4">
      <div className="flex items-center gap-x-4 text-xs">
        {marks.map(({ icon: Icon, tone, label }, index) => (
          <span key={label} className="flex items-center gap-1.5 whitespace-nowrap">
            <Icon aria-hidden className={cn("size-4 shrink-0", ICON_COLOR[tone])} strokeWidth={2.1} />
            <span className={MUTED}>{label}</span>
            <span className="text-base font-semibold leading-5 tabular-nums text-foreground">{values[index]}</span>
          </span>
        ))}
        <span className={cn("ml-auto whitespace-nowrap tabular-nums", MUTED)}>{remaining}</span>
      </div>
      <div aria-hidden className="mt-2 flex h-1.5 gap-1.5">
        {filled.map((group, index) => (
          <div key={index} className={cn("flex min-w-0", !dense && "gap-0.5")} style={{ flex: `${group.length} 1 0` }}>
            {group.map((tone, i) => (
              <span
                key={i}
                className={cn("min-w-0 flex-1 transition-colors", SEGMENT_COLOR[tone], dense ? "first:rounded-l-sm last:rounded-r-sm" : "rounded-sm")}
              />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/** 分類列：固定在操作列下面，捲到哪裡都看得到分類和兩顆勾選鈕的意思。 */
function Band({ children, group, marks, progress }: {
  children: ReactNode;
  /** 標記用這個組別的顏色（和教案庫同一套）；不屬於任何組別就用灰色。 */
  group?: PropsGroup;
  marks: [Mark, Mark];
  progress: string | null;
}) {
  const marker = group ? getUnifiedGroupBadgeParams(group, "").colorDot : "bg-stone-400 dark:bg-stone-500";
  return (
    <div data-testid="props-band" className={cn("sticky top-[6.5rem] z-10 md:top-[7.25rem]", PAGE_BG)}>
      <div className="flex min-h-10 items-center gap-2 bg-[#E4DCD2] pl-4 pr-2 md:rounded-lg md:pr-3 dark:bg-[#27333A]">
        <span aria-hidden data-testid="props-band-marker" className={cn("h-5 w-1 shrink-0 rounded-full", marker)} />
        <div className="flex min-w-0 flex-1 items-center text-[1.0625rem] font-bold leading-6 text-foreground">{children}</div>
        {progress && <span className={cn("shrink-0 whitespace-nowrap text-xs tabular-nums", MUTED)}>{progress}</span>}
        <div className={cn(CHECK_COLS, "shrink-0")}>
          {marks.map(({ label, short }) => (
            <span key={label} className={cn("whitespace-nowrap text-center text-[11px] font-medium md:text-xs", MUTED)}>{short}</span>
          ))}
        </div>
      </div>
    </div>
  );
}

const BOARD = "w-full pb-4 font-headline md:mx-auto md:max-w-[90rem] md:px-10";
const EMPTY = cn("px-4 py-3 text-xs md:text-sm", MUTED);

interface PropsPurchaseListProps {
  group: PropsGroup;
  groups: PlanGroups;
  locked: boolean;
  resolveMembers: (plan: LessonPlan) => string;
  renderPlanName: (plan: LessonPlan) => ReactNode;
  onUpdatePlan: (id: string, updates: Partial<LessonPlan>) => void;
  onUpdateProp: (planId: string, propId: string, updates: Partial<PropItem>) => void;
  onAddProp: (planId: string) => void;
  onDeleteProp: (planId: string, propId: string) => void;
}

/** 活動道具、教學道具：採買清點用。解鎖後文字留在原位直接能改。 */
export function PropsPurchaseList({
  group, groups, locked, resolveMembers, renderPlanName, onUpdatePlan, onUpdateProp, onAddProp, onDeleteProp,
}: PropsPurchaseListProps) {
  const { t } = useTranslation();
  const marks = useMarks().purchase;
  const categories = Object.entries(groups).map(([category, plans]) => ({
    category,
    plans,
    items: plans.flatMap((plan) => plan.props ?? []),
  }));
  const all = categories.flatMap(({ items }) => items);
  const unset = count(all, (prop) => purchaseTone(prop) === "none");

  const renderItem = (plan: LessonPlan, prop: PropItem) => {
    // 手機上沒寫備註的道具只佔一行；解鎖後才多一行讓人補寫
    const showRemarks = !locked || Boolean(prop.remarks);
    const span = showRemarks ? "row-span-2 md:row-span-1" : undefined;
    const color = purchaseTone(prop) === "done" ? MUTED : "text-foreground";
    const update = (updates: Partial<PropItem>) => onUpdateProp(plan.id, prop.id, updates);
    return (
      <div
        key={prop.id}
        data-testid={`prop-row-${prop.id}`}
        data-state={purchaseTone(prop)}
        className="grid grid-cols-[2.75rem_1.875rem_minmax(0,1fr)_2rem_auto] items-center pr-2 md:grid-cols-[3.5rem_2.75rem_minmax(0,1fr)_minmax(0,1fr)_2.5rem_auto] md:items-start md:pr-3"
      >
        <PropInput
          value={prop.quantity || ""}
          placeholder="1"
          ariaLabel={t("QUANTITY")}
          onChange={(quantity) => update({ quantity })}
          disabled={locked}
          className={cn("px-0.5 text-right text-[1.0625rem] font-bold leading-5 tabular-nums sm:text-[1.0625rem]", color, span)}
        />
        <PropInput
          value={prop.unit === "custom" ? "" : prop.unit || ""}
          placeholder="個"
          ariaLabel={t("UNIT")}
          onChange={(unit) => update({ unit })}
          disabled={locked}
          className={cn("px-0.5 text-xs md:text-sm", MUTED, span)}
        />
        <PropInput
          value={prop.name}
          placeholder="輸入道具名稱..."
          onChange={(name) => update({ name })}
          disabled={locked}
          className={cn("px-1.5 text-[0.9375rem] font-semibold leading-5", color, showRemarks && "max-md:min-h-0 max-md:pb-0")}
        />
        {/* 電腦版的備註自己一欄，沒寫也要留位置 */}
        <PropInput
          value={prop.remarks || ""}
          placeholder="加備註"
          ariaLabel={t("OP_REMARKS")}
          onChange={(remarks) => update({ remarks })}
          disabled={locked}
          className={cn(
            "col-start-3 row-start-2 px-1.5 text-xs max-md:min-h-0 max-md:pt-0 md:col-start-4 md:row-start-1 md:text-sm",
            MUTED,
            !showRemarks && "max-md:hidden",
          )}
        />
        <div className={cn("col-start-4 row-start-1 grid min-h-9 place-items-center md:col-start-5 md:min-h-10", span)}>
          {!locked && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => onDeleteProp(plan.id, prop.id)}
              className={cn("size-8 rounded-md hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400", MUTED)}
              aria-label={`刪除 ${prop.name}`}
              title="刪除此道具"
            >
              <Trash2 aria-hidden className="size-4" />
            </Button>
          )}
        </div>
        <CheckPair
          name={prop.name}
          marks={marks}
          values={[prop.isFromClub, prop.isToPurchase]}
          disabled={locked}
          onChange={(index, checked) => update(index === 0 ? { isFromClub: checked } : { isToPurchase: checked })}
          className={cn("col-start-5 row-start-1 md:col-start-6", span)}
        />
      </div>
    );
  };

  if (categories.length === 0) {
    return <p className={cn("py-12 text-center text-sm", MUTED)}>目前沒有任何道具資料</p>;
  }

  return (
    <div data-testid="props-list" className={BOARD}>
      <ProgressStrip
        marks={marks}
        values={[String(count(all, (p) => p.isFromClub)), String(count(all, (p) => p.isToPurchase))]}
        remaining={unset > 0 ? <>還有 <b className="font-semibold text-foreground">{unset}</b> 項沒清點</> : "全部清點完了"}
        groups={categories.map(({ items }) => items.map(purchaseTone))}
      />
      {categories.map(({ category, plans, items }) => (
        // key 用教案 id：改分類名稱時整群不重新掛載，手機鍵盤不會被收掉
        <section key={plans[0].id} className="mb-3 md:mb-4">
          <Band
            group={group}
            marks={marks}
            progress={items.length > 0 ? `清點 ${count(items, (p) => purchaseTone(p) !== "none")}/${items.length}` : null}
          >
            <PropInput
              value={locked ? category : plans[0].scheduledName || ""}
              placeholder={UNASSIGNED_USAGE_LABEL}
              ariaLabel={t("CATEGORY")}
              onChange={(scheduledName) => plans.forEach((plan) => onUpdatePlan(plan.id, { scheduledName }))}
              disabled={locked}
              className="min-h-0 px-0 text-[1.0625rem] font-bold leading-6 text-foreground sm:text-[1.0625rem] md:min-h-0"
            />
          </Band>
          {plans.map((plan, index) => (
            <div
              key={plan.id}
              data-testid={`props-plan-${plan.id}`}
              className={cn(
                "md:grid md:grid-cols-[minmax(0,19fr)_2.5rem_minmax(0,13fr)_minmax(0,66fr)] max-md:pb-1.5 md:py-1",
                index > 0 && cn("border-t", LINE),
              )}
            >
              <div className="grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)_2.75rem] items-start pl-4 pr-1 md:contents">
                {locked ? (
                  <div className={cn("min-h-9 py-2 pr-2 leading-5 md:col-start-1 md:row-start-1 text-base md:min-h-10 md:py-2.5 md:pl-4 font-bold text-foreground")}>
                    {renderPlanName(plan)}
                  </div>
                ) : (
                  <PropInput
                    value={stripHtml(plan.activityName)}
                    placeholder={t("SUBJECT")}
                    onChange={(activityName) => onUpdatePlan(plan.id, { activityName })}
                    disabled={false}
                    className="pl-0 pr-2 text-base font-bold leading-5 text-foreground sm:text-base md:col-start-1 md:row-start-1 md:pl-4"
                  />
                )}
                <PropInput
                  value={locked ? resolveMembers(plan) : stripHtml(plan.members)}
                  placeholder="負責人"
                  onChange={(members) => onUpdatePlan(plan.id, { members })}
                  disabled={locked}
                  className={cn("px-1 text-xs md:col-start-3 md:row-start-1 md:px-2 md:text-sm", MUTED)}
                />
                {!locked && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => onAddProp(plan.id)}
                    className={cn("h-9 w-11 rounded-md hover:text-foreground md:col-start-2 md:row-start-1 md:mt-0.5 md:w-9", MUTED)}
                    aria-label={`在 ${stripHtml(plan.activityName)} 新增一項道具`}
                    title="在此教案新增一項道具"
                  >
                    <Plus aria-hidden className="size-4" />
                  </Button>
                )}
              </div>
              <div className="md:col-start-4 md:row-start-1 md:divide-y md:divide-foreground/[0.08]">
                {plan.props?.length > 0 ? (
                  plan.props.map((prop) => renderItem(plan, prop))
                ) : (
                  <p className={cn("px-4 pb-2.5 text-xs md:py-2.5 md:pl-[6.625rem] md:text-sm", MUTED)}>無所需物品</p>
                )}
              </div>
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}

interface PropsConfirmListProps {
  activityGroups: PlanGroups;
  teachingGroups: PlanGroups;
  blocks: readonly CampItemBlock[];
  locked: boolean;
  editingItems: boolean;
  onToggleEditingItems: () => void;
  resolveMembers: (plan: LessonPlan) => string;
  renderPlanName: (plan: LessonPlan) => ReactNode;
  onUpdatePlan: (id: string, updates: Partial<LessonPlan>) => void;
  onEditItems: (edit: CampItemEdit) => void;
  onAddItem: () => void;
}

/** 左邊分類（同一類只寫一次）｜右邊各項。 */
const CATEGORY_GRID = "grid grid-cols-[5.25rem_minmax(0,1fr)] rounded-lg md:grid-cols-[minmax(0,14fr)_minmax(0,86fr)]";
const CATEGORY_TEXT = cn("py-2.5 pl-4 pr-1.5 text-xs font-semibold leading-5 md:text-sm md:leading-5 break-all", MUTED);
/** 列點的圓點。 */
const DOT = "before:absolute before:left-0.5 before:top-[0.5rem] before:size-1.5 before:rounded-full before:bg-stone-400 dark:before:bg-stone-500";
const CONFIRM_ROW = "grid grid-cols-[minmax(0,1fr)_auto] items-center pr-2 md:pr-3";

/** 全營期道具：出發前核對用，每一項要確認兩次。解鎖後只能勾選，版面跟鎖定時一樣。 */
export function PropsConfirmList({
  activityGroups, teachingGroups, blocks, locked, editingItems, onToggleEditingItems,
  resolveMembers, renderPlanName, onUpdatePlan, onEditItems, onAddItem,
}: PropsConfirmListProps) {
  const marks = useMarks().confirm;
  const { t } = useTranslation();

  const plansOf = (groups: PlanGroups) => Object.values(groups).flat();
  const planChecks = (groups: PlanGroups) => plansOf(groups).map((p) => [p.isPropsPacked, p.isPreDepartureChecked] as const);
  const activity = planChecks(activityGroups);
  const teaching = planChecks(teachingGroups);
  const camp = blocks.flatMap((block) => block.items.map((item) => [item.isPacked, item.isChecked] as const));
  const all = [...activity, ...teaching, ...camp];
  const doneIn = (checks: typeof all) => count(checks, ([first, second]) => first && second);
  const progressOf = (checks: typeof all) => (checks.length > 0 ? `完成 ${doneIn(checks)}/${checks.length}` : null);
  const remaining = all.length - doneIn(all);

  const renderPlans = (groups: PlanGroups, emptyText: string) =>
    Object.keys(groups).length === 0 ? (
      <p className={EMPTY}>{emptyText}</p>
    ) : (
      Object.entries(groups).map(([category, plans], index) => (
        <div key={plans[0].id} className={cn(CATEGORY_GRID, "max-md:grid-cols-1 max-md:pb-2 md:py-1", index > 0 && cn("border-t", LINE))}>
          <div className={cn(CATEGORY_TEXT, "max-md:pb-0 max-md:pt-2")}>{category}</div>
          <div>
            {plans.map((plan, planIndex) => {
              const done = confirmTone(plan.isPropsPacked, plan.isPreDepartureChecked) === "done";
              return (
                <div
                  key={plan.id}
                  data-testid={`props-plan-${plan.id}`}
                  className={cn(
                    CONFIRM_ROW,
                    "min-h-11 items-start max-md:pl-4 max-md:pt-0.5 md:grid-cols-[minmax(0,20fr)_minmax(0,14fr)_minmax(0,52fr)_auto] md:items-start",
                    planIndex > 0 && "max-md:mt-2",
                  )}
                >
                  <div className="py-2 pr-2 text-sm leading-5 md:contents">
                    <div className="flex flex-wrap items-baseline gap-x-2 md:contents">
                      <span className={cn("text-base font-bold md:py-2.5 md:pl-3 md:pr-3 md:leading-5", done ? MUTED : "text-foreground")}>{renderPlanName(plan)}</span>
                      <span className={cn("text-xs md:py-2.5 md:pr-3 md:text-sm md:leading-5", MUTED)}>{resolveMembers(plan)}</span>
                    </div>
                    {plan.props?.length > 0 ? (
                      <ul className="mt-1 space-y-1 text-[0.9375rem] md:mt-0 md:py-2.5 md:pr-3">
                        {plan.props.map((prop) => (
                          <li key={prop.id} className={cn("relative break-all pl-4", DOT, done ? MUTED : "text-foreground")}>
                            {prop.name}
                            <span className={cn("ml-2 font-bold tabular-nums", done ? MUTED : ACCENT)}>
                              {prop.quantity}{prop.unit === "custom" ? "" : ` ${prop.unit}`}
                            </span>
                            {prop.remarks && <span className={cn("ml-2 text-xs md:text-[0.8125rem]", MUTED)}>{prop.remarks}</span>}
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className={cn("text-xs md:py-2.5 md:text-sm", MUTED)}>無所需物品</p>
                    )}
                  </div>
                  <CheckPair
                    name={stripHtml(plan.activityName)}
                    marks={marks}
                    values={[plan.isPropsPacked, plan.isPreDepartureChecked]}
                    disabled={locked}
                    onChange={(i, checked) => onUpdatePlan(plan.id, i === 0 ? { isPropsPacked: checked } : { isPreDepartureChecked: checked })}
                  />
                </div>
              );
            })}
          </div>
        </div>
      ))
    );

  return (
    <div data-testid="props-list" className={BOARD}>
      <ProgressStrip
        marks={marks}
        values={[
          `${count(all, ([first]) => first)}/${all.length}`,
          `${count(all, ([, second]) => second)}/${all.length}`,
        ]}
        remaining={remaining > 0 ? <>還差 <b className="font-semibold text-foreground">{remaining}</b> 項</> : "全部確認完了"}
        groups={[activity, teaching, camp].map((checks) => checks.map(([first, second]) => confirmTone(first, second)))}
      />
      <section className="mb-3 md:mb-4">
        <Band group="activity" marks={marks} progress={progressOf(activity)}>活動組</Band>
        {renderPlans(activityGroups, "目前沒有活動組資料")}
      </section>
      <section className="mb-3 md:mb-4">
        <Band group="teaching" marks={marks} progress={progressOf(teaching)}>教學組</Band>
        {renderPlans(teachingGroups, "目前沒有教學組資料")}
      </section>
      <section data-testid="camp-items-body">
        <Band marks={marks} progress={progressOf(camp)}>
          營期其他物品
          {!locked && <EditItemsButton editing={editingItems} onClick={onToggleEditingItems} />}
        </Band>
        {blocks.length === 0 && <p className={EMPTY}>目前沒有營期物品資料</p>}
        {blocks.map((block, index) => (
          <div key={block.items[0].id} className={cn(CATEGORY_GRID, index > 0 && cn("border-t", LINE))}>
            <div data-testid={`camp-item-usage-${block.items[0].id}`}>
              <PropInput
                value={block.usage ?? (editingItems ? "" : UNASSIGNED_USAGE_LABEL)}
                placeholder={UNASSIGNED_USAGE_LABEL}
                ariaLabel={t("PROP_USAGE")}
                // 改分類吃整個 block，不是對每一筆各寫一次（見 camp-items.ts）
                onChange={(usage) => onEditItems({ kind: "assign-usage", block, usage })}
                disabled={!editingItems}
                className={CATEGORY_TEXT}
              />
            </div>
            <div>
              {block.items.map((item) => (
                  <div
                    key={item.id}
                    data-testid={`camp-item-row-${item.id}`}
                    className={CONFIRM_ROW}
                  >
                    <div className="flex items-center pl-3">
                      <span aria-hidden className="mr-2.5 size-1.5 shrink-0 rounded-full bg-stone-400 dark:bg-stone-500" />
                      <PropInput
                        value={item.name}
                        placeholder={t("PROP_NAME")}
                        onChange={(name) => onEditItems({ kind: "patch", itemId: item.id, patch: { name } })}
                        disabled={!editingItems}
                        className={cn(
                          "pl-0 pr-2 text-[0.9375rem] font-semibold leading-5",
                          confirmTone(item.isPacked, item.isChecked) === "done" ? MUTED : "text-foreground",
                        )}
                        testId={`camp-item-name-${item.id}`}
                      />
                      {editingItems && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          data-testid={`camp-item-delete-${item.id}`}
                          onClick={() => onEditItems({ kind: "remove", itemId: item.id })}
                          className={cn("mr-1 size-9 shrink-0 rounded-md hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400", MUTED)}
                          aria-label={`刪除 ${item.name}`}
                          title="刪除"
                        >
                          <Trash2 aria-hidden className="size-4" />
                        </Button>
                      )}
                    </div>
                    <CheckPair
                      name={item.name}
                      marks={marks}
                      values={[item.isPacked, item.isChecked]}
                      disabled={locked}
                      onChange={(i, checked) => onEditItems({ kind: "patch", itemId: item.id, patch: i === 0 ? { isPacked: checked } : { isChecked: checked } })}
                    />
                  </div>
              ))}
            </div>
          </div>
        ))}
        {editingItems && (
          <Button
            type="button"
            data-testid="camp-items-add"
            onClick={onAddItem}
            size="sm"
            variant="ghost"
            className={cn("ml-1 h-10 gap-2 px-3 text-sm hover:text-foreground", ACCENT)}
          >
            <Plus aria-hidden className="size-4" /> 新增物品
          </Button>
        )}
      </section>
    </div>
  );
}

function EditItemsButton({ editing, onClick }: { editing: boolean; onClick: () => void }) {
  const label = editing ? "完成編輯" : "編輯營期其他物品";
  const Icon = editing ? Check : Pencil;
  return (
    <Button
      type="button"
      data-testid="camp-items-edit"
      variant="ghost"
      size="icon"
      onClick={onClick}
      className={cn("ml-1 size-9 shrink-0 rounded-md hover:bg-black/5 dark:hover:bg-white/10", editing ? ACCENT : MUTED)}
      aria-label={label}
      title={label}
    >
      <Icon aria-hidden className="size-4" />
    </Button>
  );
}
