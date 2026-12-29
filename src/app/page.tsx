"use client";

import { usePlans } from "@/hooks/use-plans";
import { useSchedule } from "@/hooks/use-schedule";
import { useAuth } from "@/lib/auth-context";
import { localDate } from "@/lib/camp-day";
import { currentMinutesOfDay } from "@/lib/schedule-time";
import {
  findActiveRotationWindow,
  ROTATION_LEAD_MINUTES,
} from "@/lib/schedule-rotation-bridge";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { m, useReducedMotion } from "framer-motion";
import {
  Clock,
  MapPin,
  Tent,
  ArrowRight,
  FileText,
  Check,
  Users,
} from "lucide-react";
import { cn, stripHtml, getUnifiedGroupBadgeParams } from "@/lib/utils";
import Link from "next/link";
import { format } from "date-fns";
import { HeroCarousel } from "@/components/HeroCarousel";
import { RollingNumber } from "@/components/RollingNumber";
import { RotatingText } from "@/components/RotatingText";
import { TonalCard, TonalPillButton } from "@/components/ui/studio-primitives";
import { useTranslation } from "@/lib/i18n-context";

function parseLocalDate(dateStr?: string): Date | null {
  if (!dateStr) return null;
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (isoMatch) {
    const [, y, m, d] = isoMatch;
    const date = new Date(Number(y), Number(m) - 1, Number(d));
    return Number.isNaN(date.getTime()) ? null : date;
  }
  const fallback = new Date(dateStr);
  return Number.isNaN(fallback.getTime()) ? null : fallback;
}

function parseEndOfDayTime(dateStr?: string): number | null {
  const date = parseLocalDate(dateStr);
  if (!date) return null;
  date.setHours(23, 59, 59, 999);
  return date.getTime();
}

function getDaysRemaining(targetDate: string | undefined, nowMs: number): number | null {
  const target = parseLocalDate(targetDate);
  if (!target) return null;
  const now = new Date(nowMs);
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return Math.round((target.getTime() - todayStart) / (1000 * 60 * 60 * 24));
}

function formatStageDate(start?: string, end?: string, compact = false): string {
  if (!start) return compact ? "TBD" : "時程待定 (TBD)";
  const startDate = parseLocalDate(start);
  if (!startDate) return compact ? "TBD" : "時程待定 (TBD)";
  if (compact) return format(startDate, "MM/dd");
  const startStr = format(startDate, "yyyy/MM/dd");
  if (end && end !== start) {
    const endDate = parseLocalDate(end);
    if (endDate) {
      return `${startStr} ~ ${format(endDate, "MM/dd")}`;
    }
  }
  return startStr;
}

export default function Home() {
  const prefersReducedMotion = useReducedMotion();
  const router = useRouter();
  const { role } = useAuth();
  const isAdmin = role === "admin";
  const { camps, activeCampId, plans, tables, groups, isLoading } = usePlans();
  const { schedule, isLoading: scheduleLoading } = useSchedule(activeCampId);
  const { t, language } = useTranslation();
  const activeCamp = camps?.find((c) => c.id === activeCampId);

  // Live clock so milestones auto-switch as soon as a stage date passes.
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    let timer = 0;
    // 對齊整分鐘，跨過午夜時倒數才會準時少一天
    const refresh = () => {
      window.clearTimeout(timer);
      const now = Date.now();
      setNowMs(now);
      timer = window.setTimeout(refresh, 60_000 - (now % 60_000) + 50);
    };
    refresh();
    const onVisibility = () => {
      if (document.visibilityState === "visible") refresh();
    };
    // 手機把 App 切到背景時計時器會停，回來要立刻重算
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pageshow", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pageshow", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, []);

  useEffect(() => {
    if (isLoading) return;
    if ((camps?.length || 0) === 0 && isAdmin) {
      router.replace("/settings?createProject=1");
    }
  }, [isLoading, camps, isAdmin, router]);

  useEffect(() => {
    if (!role || isLoading || scheduleLoading || !activeCampId || !schedule) {
      return;
    }
    const campTables = tables.filter((table) => table.campId === activeCampId);
    if (campTables.length === 0) return;
    const active = findActiveRotationWindow({
      schedule,
      tables: campTables,
      today: localDate(),
      nowMinutes: currentMinutesOfDay(),
      camp: activeCamp,
      leadMinutes: ROTATION_LEAD_MINUTES,
    });
    if (!active) return;
    const key = `rotation-auto-redirect:${activeCampId}:${active.slot.id}`;
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, "1");
    } catch {
      return;
    }
    router.replace("/admin?tab=tables");
  }, [role, isLoading, scheduleLoading, activeCampId, schedule, tables, activeCamp, router]);

  const heroQuotes = useMemo(
    () =>
      language === "zh"
        ? [
            "崇德人，崇德魂！用生命影響生命。",
            "點燃每個孩子心中的無限可能。",
            "你今天的每一份用心，都在為孩子的夢想打底。",
            "熱情不是名詞，是我們現在進行式的行動。",
            "正在載入孩子們的笑容與無限好奇……",
            "微小而持續的付出，正在凝聚改變的力量。",
          ]
        : [
            "Lead with passion, inspire through action.",
            "Igniting infinite potential in every young heart.",
            "Every detail crafted today shapes a child's future.",
            "Passion is an ongoing commitment to excellence.",
            "Loading genuine smiles, courage, and curiosity...",
            "Small deliberate efforts compound into profound transformation.",
          ],
    [language],
  );

  const planQuotes = useMemo(
    () =>
      language === "zh"
        ? [
            "台上的閃亮，來自這裡每一個教案的千錘百鍊。",
            "我們寫下的不只是活動流程，更是孩子未來回憶裡的感動啟發。",
            "每一次的推演與優化，都是為了接住每一雙充滿好奇的眼睛。",
            "教育沒有捷徑，投入的每一分鐘都在縮短孩子與夢想的距離。",
            "從科學探索到品格實踐，裝備迎向未來的超能力。",
          ]
        : [
            "Brilliance on stage is forged in the meticulous craft of our curriculum.",
            "We author not just event workflows, but lifelong moments of inspiration.",
            "Every dry-run exists to honor the curious gaze of each child.",
            "No shortcuts in mentorship; every minute invested brings dreams closer.",
            "Equipping youth with resilience, scientific curiosity, and moral grounding.",
          ],
    [language],
  );

  const timeline = useMemo(
    () => [
      {
        label: t("MEETING_1"),
        code: "M1",
        start: activeCamp?.meeting1StartDate,
        end: activeCamp?.meeting1EndDate,
        icon: Clock,
      },
      {
        label: t("MEETING_2"),
        code: "M2",
        start: activeCamp?.meeting2StartDate,
        end: activeCamp?.meeting2EndDate,
        icon: FileText,
      },
      {
        label: t("MEETING_3"),
        code: "M3",
        start: activeCamp?.meeting3StartDate,
        end: activeCamp?.meeting3EndDate,
        icon: Clock,
      },
      {
        label: language === "zh" ? "集訓" : "Training",
        code: "TR",
        start: activeCamp?.trainingStartDate,
        end: activeCamp?.trainingEndDate,
        icon: Users,
      },
      {
        label: language === "zh" ? "駐站" : "On Site",
        code: "OS",
        start: activeCamp?.siteStartDate,
        end: activeCamp?.siteEndDate,
        icon: MapPin,
      },
      {
        label: language === "zh" ? "營期" : "Camp Live",
        code: "LIVE",
        start: activeCamp?.campStartDate,
        end: activeCamp?.campEndDate,
        icon: Tent,
      },
    ],
    [activeCamp, t, language],
  );

  const currentFocusedIdx = useMemo(() => {
    // 單一日期（無 end）視為該階段的「結束日／截止日」；
    // 找出第一個尚未結束的階段，全部已過期則停在最後一個已設日期的階段。
    let lastConfiguredIdx = -1;
    for (let i = 0; i < timeline.length; i++) {
      const stage = timeline[i];
      const endMs = parseEndOfDayTime(stage.end || stage.start);
      if (endMs === null) continue;
      lastConfiguredIdx = i;
      if (endMs >= nowMs) {
        return i;
      }
    }
    return lastConfiguredIdx >= 0 ? lastConfiguredIdx : 0;
  }, [timeline, nowMs]);

  const [selectedStage, setSelectedStage] = useState(currentFocusedIdx);

  // Auto-switch the expanded pillar whenever the live date crosses into a new stage.
  useEffect(() => {
    setSelectedStage(currentFocusedIdx);
  }, [currentFocusedIdx]);

  const recentPlans = useMemo(() => {
    if (!plans) return [];
    return [...plans]
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
      .slice(0, 5);
  }, [plans]);

  const daysToCamp = useMemo(
    () => getDaysRemaining(activeCamp?.campStartDate || activeCamp?.campEndDate, nowMs),
    [activeCamp?.campStartDate, activeCamp?.campEndDate, nowMs],
  );

  const campStatus = useMemo(() => {
    if (daysToCamp === null) return { state: "unset" as const, dayNumber: 0 };
    if (daysToCamp > 0) return { state: "upcoming" as const, dayNumber: 0 };
    const endMs = parseEndOfDayTime(activeCamp?.campEndDate || activeCamp?.campStartDate);
    if (endMs !== null && nowMs > endMs) return { state: "ended" as const, dayNumber: 0 };
    return { state: "live" as const, dayNumber: Math.max(1, Math.abs(daysToCamp) + 1) };
  }, [daysToCamp, activeCamp?.campEndDate, activeCamp?.campStartDate, nowMs]);

  const safeGroups = useMemo(() => {
    if (!groups || groups.length === 0) {
      return [
        { id: "group-activity", slug: "activity", nameZh: "活動組", nameEn: "Activity" },
        { id: "group-teaching", slug: "teaching", nameZh: "教學組", nameEn: "Teaching" },
        { id: "group-life", slug: "life", nameZh: "生活組", nameEn: "Life" },
        { id: "group-art", slug: "art", nameZh: "美宣組", nameEn: "Design" },
        { id: "group-props", slug: "props", nameZh: "器材組", nameEn: "Props" },
        { id: "group-admin", slug: "general", nameZh: "總務組", nameEn: "General" },
      ];
    }
    return groups;
  }, [groups]);

  const groupCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const group of safeGroups) {
      const count =
        plans?.filter(
          (p) =>
            p.groupId === group.id ||
            p.groupId === group.slug ||
            p.category?.toLowerCase() === group.slug.toLowerCase(),
        ).length || 0;
      counts.set(group.id, count);
    }
    return counts;
  }, [safeGroups, plans]);

  const maxGroupCount = useMemo(
    () => Math.max(1, ...Array.from(groupCounts.values())),
    [groupCounts],
  );

  const railWidthPct = ((currentFocusedIdx + 1) / timeline.length) * 100;
  const activeNode = timeline[selectedStage] || timeline[0];
  const activeNodeState =
    selectedStage < currentFocusedIdx
      ? "past"
      : selectedStage === currentFocusedIdx
        ? "current"
        : "upcoming";
  const ActiveIcon = activeNode.icon;

  if (!isLoading && (camps?.length || 0) === 0 && !isAdmin) {
    return (
      <div className="flex min-h-screen w-full items-center justify-center bg-background px-5 py-24 text-foreground">
        <TonalCard className="mx-auto flex w-full max-w-md flex-col items-center space-y-4 p-8 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-tonal-primary-soft text-tonal-on-primary-soft">
            <Tent className="h-7 w-7" aria-hidden="true" />
          </div>
          <h1 className="text-xl font-semibold tracking-tight text-foreground">
            {language === "zh" ? "目前尚無可用的營隊專案" : "No camp project available yet"}
          </h1>
          <p className="text-sm leading-relaxed text-muted-foreground">
            {language === "zh"
              ? "請等待管理員建立營隊專案後再開始協作。建立完成後重新整理頁面即可進入。"
              : "Please wait for an admin to create a camp project. Refresh the page once it is ready."}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
            <TonalPillButton
              variant="primary"
              size="md"
              className="min-h-11"
              onClick={() => window.location.reload()}
            >
              {language === "zh" ? "重新整理" : "Refresh"}
            </TonalPillButton>
            <Link
              href="/settings"
              className="inline-flex min-h-11 items-center justify-center rounded-full bg-surface-container-high px-4 text-sm font-medium text-foreground transition-colors hover:bg-surface-container-hover"
            >
              {t("SETTINGS")}
            </Link>
          </div>
        </TonalCard>
      </div>
    );
  }

  return (
    <div className="relative flex min-h-screen w-full flex-col overflow-x-clip bg-background font-sans text-foreground transition-colors selection:bg-tonal-primary/20">
      {/* ── 1. HERO (bleeds to y = 0 behind borderless header) ── */}
      <section className="relative flex min-h-[58svh] w-full flex-col justify-end overflow-hidden px-5 pb-8 pt-20 sm:min-h-[68svh] sm:px-10 sm:pb-12 sm:pt-28 md:px-14 xl:px-20">
        <div
          data-feedback-home-photos
          className="absolute inset-0 z-0 overflow-hidden"
        >
          <HeroCarousel />
          <div className="pointer-events-none absolute inset-0 z-10 w-full bg-gradient-to-r from-background via-background/95 to-transparent sm:w-[82%] md:w-[74%]" />
          <div className="pointer-events-none absolute inset-x-0 bottom-0 z-10 h-48 bg-gradient-to-t from-background via-background/90 to-transparent" />
          <div className="pointer-events-none absolute inset-x-0 top-0 z-10 h-24 bg-gradient-to-b from-background/70 to-transparent" />
        </div>

        <div className="relative z-20 mx-auto flex w-full max-w-[1440px] flex-col gap-8 md:flex-row md:items-end md:justify-between">
          <div className="max-w-xl">
            <h1 className="text-5xl font-normal leading-[0.94] tracking-[-0.04em] text-foreground sm:text-7xl lg:text-[84px]">
              <span className="block font-light text-foreground/80">NTUT</span>
              <span className="block font-semibold text-tonal-primary">CHONG DE</span>
            </h1>

            <div className="mt-5 flex min-h-[3.4em] max-w-[44ch] items-center overflow-hidden text-sm leading-relaxed text-muted-foreground sm:text-base">
              <RotatingText items={heroQuotes} intervalMs={5500} className="w-full" />
            </div>

            <div className="mt-7">
              <Link
                href="/plans"
                prefetch={true}
                data-feedback-action="nav-plans"
                className="group inline-flex h-12 items-center gap-2 rounded-full bg-tonal-primary px-6 text-sm font-semibold text-tonal-on-primary transition-[opacity,transform] duration-150 hover:opacity-90 active:scale-[0.97] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
              >
                <span>{t("HOME_BTN_PLANS")}</span>
                <ArrowRight
                  className="h-4 w-4 transition-transform duration-150 group-hover:translate-x-1 motion-reduce:transition-none"
                  aria-hidden="true"
                />
              </Link>
            </div>
          </div>

          {/* Right editorial countdown anchor (no boxed card, no 4-col HUD) */}
          <div className="flex items-baseline gap-3 md:block md:shrink-0 md:text-right">
            {campStatus.state === "live" ? (
              <div className="flex items-baseline gap-2.5 leading-none md:justify-end">
                <span className="text-[36px] font-semibold tracking-[-0.03em] text-tonal-primary md:text-[64px]">
                  {language === "zh" ? "進行中" : "LIVE"}
                </span>
                <span className="text-sm font-medium tabular-nums text-muted-foreground md:text-lg">
                  {language === "zh" ? (
                    <>第 <RollingNumber value={campStatus.dayNumber} /> 天</>
                  ) : (
                    <>Day <RollingNumber value={campStatus.dayNumber} /></>
                  )}
                </span>
              </div>
            ) : campStatus.state === "ended" ? (
              <div className="flex items-baseline gap-2 leading-none md:justify-end">
                <span className="text-[36px] font-medium tracking-[-0.03em] text-muted-foreground md:text-[64px]">
                  {language === "zh" ? "已結束" : "Ended"}
                </span>
              </div>
            ) : (
              <div className="flex items-baseline gap-2 leading-none md:justify-end">
                <span className="text-[44px] font-light tracking-[-0.04em] tabular-nums text-foreground md:text-[88px]">
                  {daysToCamp !== null ? <RollingNumber value={daysToCamp} testId="home-countdown-days" /> : "--"}
                </span>
                <span className="text-sm font-medium text-muted-foreground md:text-lg">
                  {t("DAYS_REMAINING")}
                </span>
              </div>
            )}
            <div data-testid="home-countdown-label" className="order-first text-sm font-medium text-tonal-primary md:mt-2">
              {campStatus.state === "unset"
                ? (language === "zh" ? "尚未設定營期" : "Camp dates not set")
                : campStatus.state === "upcoming"
                  ? (language === "zh" ? "距離營期" : "Until camp")
                  : (language === "zh" ? "營期" : "Camp")}
            </div>
          </div>
        </div>
      </section>

      {/* ── 2. KINETIC AUTO-SWITCHING MILESTONES ── */}
      <section className="mx-auto w-full max-w-[1440px] px-5 py-12 sm:px-10 sm:py-16 md:px-14 xl:px-20">
        <div className="mb-5 flex min-h-9 flex-wrap items-center justify-between gap-2">
          <h2 className="text-xl font-semibold tracking-[-0.02em] text-foreground sm:text-2xl">
            {t("MILESTONES")}
          </h2>

          <div className="flex items-center gap-2">
            {selectedStage !== currentFocusedIdx && (
              <TonalPillButton
                variant="soft"
                size="sm"
                onClick={() => setSelectedStage(currentFocusedIdx)}
                className="h-8 px-2.5 text-xs"
              >
                {language === "zh" ? `回到${timeline[currentFocusedIdx]?.label}` : `Back to ${timeline[currentFocusedIdx]?.label}`}
              </TonalPillButton>
            )}
            <Link
              href="/admin?tab=timer"
              className="group inline-flex items-center gap-1 text-[13px] font-medium text-tonal-primary transition-opacity duration-150 hover:opacity-80 motion-reduce:transition-none"
            >
              <span>{language === "zh" ? `當前進行：${timeline[currentFocusedIdx]?.label}` : `Current: ${timeline[currentFocusedIdx]?.label}`}</span>
              <ArrowRight
                className="h-3.5 w-3.5 transition-transform duration-150 group-hover:translate-x-0.5 motion-reduce:transition-none"
                aria-hidden="true"
              />
            </Link>
          </div>
        </div>

        {/* Continuous horizontal progress rail */}
        <div className="mb-4 h-[3px] w-full overflow-hidden rounded-full bg-surface-container-high">
          <m.div
            className="h-full w-full origin-left rounded-full bg-tonal-primary"
            initial={prefersReducedMotion ? false : { scaleX: 0 }}
            animate={{ scaleX: railWidthPct / 100 }}
            transition={
              prefersReducedMotion
                ? { duration: 0 }
                : { duration: 0.45, ease: [0.22, 1, 0.36, 1] }
            }
          />
        </div>

        {/* Desktop: 6-pillar expanding Warm Tonal accordion */}
        <div
          className="hidden min-h-[296px] items-stretch gap-3 md:flex"
          role="tablist"
          aria-label={t("MILESTONES")}
        >
          {timeline.map((node, i) => {
            const st =
              i < currentFocusedIdx
                ? "past"
                : i === currentFocusedIdx
                  ? "current"
                  : "upcoming";
            const isExpanded = i === selectedStage;
            const Icon = node.icon;

            return (
              <m.button
                key={node.code}
                type="button"
                role="tab"
                aria-selected={isExpanded}
                data-feedback-action="home-timeline-select"
                onClick={() => setSelectedStage(i)}
                initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={
                  prefersReducedMotion
                    ? { duration: 0 }
                    : { delay: i * 0.04, duration: 0.24, ease: [0.22, 1, 0.36, 1] }
                }
                className={cn(
                  "relative min-w-[74px] overflow-hidden rounded-[26px] text-left",
                  "transition-transform duration-150 ease-camp-enter motion-reduce:transition-none",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary",
                  isExpanded ? "flex-[4.3] cursor-default" : "flex-1 cursor-pointer motion-safe:active:scale-[0.98]",
                  st === "current"
                    ? "bg-gradient-to-br from-tonal-primary-soft via-tonal-primary-soft to-tonal-primary/20 text-tonal-on-primary-soft ring-1 ring-tonal-primary/15 shadow-[0_10px_28px_-16px_rgba(194,65,12,0.28)] dark:ring-0 dark:shadow-[inset_0_1px_0_rgba(255,210,180,0.18),0_18px_40px_-20px_rgba(0,0,0,0.7)]"
                    : st === "past"
                      ? cn("bg-surface-container text-foreground dark:bg-surface-container-high dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]", !isExpanded && "hover:bg-surface-container-hover")
                      : cn("bg-white text-foreground ring-1 ring-foreground/[0.05] shadow-[0_1px_3px_rgba(37,30,25,0.05)] dark:bg-surface-container dark:ring-0 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.07)]", !isExpanded && "hover:bg-surface-container-high"),
                )}
              >
                {/* Expanded content */}
                <div
                  className={cn(
                    "absolute inset-0 flex flex-col justify-between p-7 transition-[opacity,transform] duration-200 ease-camp-enter motion-reduce:transition-none",
                    isExpanded
                      ? "pointer-events-auto translate-y-0 opacity-100 delay-75"
                      : "pointer-events-none translate-y-3 opacity-0",
                  )}
                >
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute -right-2 -top-4 select-none text-[128px] font-light leading-none tabular-nums opacity-[0.09]"
                  >
                    0{i + 1}
                  </span>

                  <div className="relative z-10 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <span className="text-sm font-semibold tabular-nums opacity-75">
                        0{i + 1}
                      </span>
                      {st === "current" && (
                        <span className="rounded-full bg-tonal-primary px-2.5 py-1 text-xs font-semibold text-tonal-on-primary">
                          {language === "zh" ? "進行中" : "Active"}
                        </span>
                      )}
                      {st === "past" && (
                        <span className="rounded-full bg-surface-container px-2.5 py-1 text-xs font-medium text-muted-foreground">
                          {language === "zh" ? "已完成" : "Done"}
                        </span>
                      )}
                    </div>
                    <span
                      className={cn(
                        "inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl",
                        st === "current"
                          ? "bg-tonal-primary text-tonal-on-primary"
                          : "bg-surface-container text-foreground",
                      )}
                    >
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </span>
                  </div>

                  <div className="relative z-10 my-auto py-4">
                    <h3
                      className={cn(
                        "text-[48px] font-medium leading-none tracking-[-0.03em] lg:text-[54px]",
                        st === "current" ? "text-tonal-on-primary-soft" : "text-foreground",
                      )}
                    >
                      {node.label}
                    </h3>
                  </div>

                  <div className="relative z-10 flex items-center justify-between border-t border-foreground/[0.08] pt-4 text-sm tabular-nums opacity-85">
                    <span>{formatStageDate(node.start, node.end)}</span>
                  </div>
                </div>

                {/* Collapsed content */}
                <div
                  className={cn(
                    "absolute inset-0 flex flex-col items-center justify-between px-2 py-6 text-center transition-[opacity,transform] duration-200 ease-camp-enter motion-reduce:transition-none",
                    isExpanded
                      ? "pointer-events-none scale-95 opacity-0"
                      : "pointer-events-auto scale-100 opacity-100 delay-75",
                  )}
                >
                  <span className="text-xs font-semibold tabular-nums opacity-70">
                    0{i + 1}
                  </span>
                  <div className="my-auto flex flex-col items-center gap-3">
                    {st === "past" ? (
                      <Check className="h-4 w-4 text-tonal-primary" aria-hidden="true" />
                    ) : (
                      <Icon
                        className={cn(
                          "h-5 w-5",
                          st === "current" ? "text-tonal-primary" : "text-muted-foreground",
                        )}
                        aria-hidden="true"
                      />
                    )}
                    <span className="max-w-full break-words px-1 text-center text-[15px] font-medium leading-tight tracking-tight lg:text-[17px]">
                      {node.label}
                    </span>
                  </div>
                  <span className="text-xs tabular-nums opacity-70">
                    {formatStageDate(node.start, node.end, true)}
                  </span>
                </div>
              </m.button>
            );
          })}
        </div>

        {/* Mobile: zero-scroll 6-stop grid (3x2 in English) + elevated tonal focus card */}
        <div className="space-y-3.5 md:hidden">
          <div
            className={cn(
              "grid",
              language === "zh" ? "grid-cols-6 gap-1" : "grid-cols-3 gap-1.5",
            )}
            role="tablist"
            aria-label={t("MILESTONES")}
          >
            {timeline.map((node, i) => {
              const isSelected = i === selectedStage;
              const isCurrent = i === currentFocusedIdx;
              const isPast = i < currentFocusedIdx;
              return (
                <m.button
                  key={node.code}
                  id={`mobile-milestone-tab-${node.code}`}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  aria-controls="mobile-milestone-panel"
                  data-feedback-action="home-timeline-select"
                  onClick={() => setSelectedStage(i)}
                  initial={prefersReducedMotion ? false : { opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={
                    prefersReducedMotion
                      ? { duration: 0 }
                      : { delay: i * 0.04, duration: 0.22, ease: [0.22, 1, 0.36, 1] }
                  }
                  className={cn(
                    "inline-flex min-h-11 min-w-0 cursor-pointer items-center justify-center break-words rounded-full px-1 py-1 text-center text-xs font-medium leading-tight transition-transform duration-150 motion-safe:active:scale-[0.97] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background md:h-9 md:min-h-0",
                    isSelected
                      ? "bg-tonal-primary font-semibold text-tonal-on-primary"
                      : isCurrent
                        ? "bg-tonal-primary-soft text-tonal-on-primary-soft"
                        : isPast
                          ? "bg-surface-container-high text-foreground"
                          : "bg-surface-container text-foreground",
                  )}
                >
                  {node.label}
                </m.button>
              );
            })}
          </div>

          <div
            id="mobile-milestone-panel"
            role="tabpanel"
            aria-labelledby={`mobile-milestone-tab-${activeNode.code}`}
            className={cn(
              "relative flex min-h-[178px] flex-col justify-between overflow-hidden rounded-[28px] p-6",
              activeNodeState === "current"
                ? "bg-gradient-to-br from-tonal-primary-soft via-tonal-primary-soft to-tonal-primary/20 text-tonal-on-primary-soft ring-1 ring-tonal-primary/15 shadow-[0_10px_28px_-16px_rgba(194,65,12,0.28)] dark:ring-0 dark:shadow-[inset_0_1px_0_rgba(255,210,180,0.18),0_18px_40px_-20px_rgba(0,0,0,0.7)]"
                : activeNodeState === "past"
                  ? "bg-surface-container text-foreground dark:bg-surface-container-high dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
                  : "bg-white text-foreground ring-1 ring-foreground/[0.05] shadow-[0_1px_3px_rgba(37,30,25,0.05)] dark:bg-surface-container dark:ring-0 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.07)]",
            )}
          >
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -right-1 -top-3 select-none text-[96px] font-light leading-none tabular-nums opacity-[0.1]"
            >
              0{selectedStage + 1}
            </span>

            <div className="relative z-10 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold tabular-nums opacity-75">
                  0{selectedStage + 1}
                </span>
                {activeNodeState === "current" && (
                  <span className="rounded-full bg-tonal-primary px-2.5 py-0.5 text-xs font-semibold text-tonal-on-primary">
                    {language === "zh" ? "進行中" : "Active"}
                  </span>
                )}
                {activeNodeState === "past" && (
                  <span className="rounded-full bg-surface-container px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                    {language === "zh" ? "已完成" : "Done"}
                  </span>
                )}
              </div>
              <span
                className={cn(
                  "inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl",
                  activeNodeState === "current"
                    ? "bg-tonal-primary text-tonal-on-primary"
                    : "bg-surface-container text-foreground",
                )}
              >
                <ActiveIcon className="h-5 w-5" aria-hidden="true" />
              </span>
            </div>

            <h3 className="relative z-10 my-4 break-words text-[34px] font-medium leading-tight tracking-[-0.03em] sm:text-[38px]">
              {activeNode.label}
            </h3>

            <div className="relative z-10 border-t border-foreground/[0.08] pt-3 text-[13px] tabular-nums opacity-85">
              {formatStageDate(activeNode.start, activeNode.end)}
            </div>
          </div>
        </div>
      </section>

      {/* ── 3. DIVISIONS & RECENT ACTIVITY ── */}
      <section className="mx-auto grid w-full max-w-[1440px] grid-cols-1 items-start gap-10 px-5 pb-16 pt-4 sm:px-10 md:px-14 lg:grid-cols-12 lg:gap-10 xl:px-20">
        {/* Left: Divisions (Light Mode divider-only; Dark Mode tonal container) */}
        <div className="space-y-3 lg:col-span-7">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-xl font-semibold tracking-[-0.02em] text-foreground sm:text-2xl">
              {language === "zh" ? "組別教案清冊" : "Division Plans"}
            </h2>
            <Link
              href="/plans"
              className="group inline-flex items-center gap-1 text-[13px] font-medium text-tonal-primary transition-opacity duration-150 hover:opacity-80 motion-reduce:transition-none"
            >
              <span>{t("HOME_BTN_PLANS")}</span>
              <ArrowRight
                className="h-3.5 w-3.5 transition-transform duration-150 group-hover:translate-x-0.5 motion-reduce:transition-none"
                aria-hidden="true"
              />
            </Link>
          </div>

          <div className="divide-y divide-foreground/[0.08] overflow-hidden bg-transparent dark:rounded-[28px] dark:bg-surface-container">
            {safeGroups.map((group, idx) => {
              const badgeParams = getUnifiedGroupBadgeParams(group.slug, group.nameZh);
              const count = groupCounts.get(group.id) ?? 0;
              const pct = count > 0 ? Math.max(12, Math.round((count / maxGroupCount) * 100)) : 0;

              return (
                <Link
                  key={group.id}
                  href={`/plans?group=${encodeURIComponent(group.slug)}`}
                  className="group flex items-center justify-between gap-4 px-1 py-4 transition-colors duration-150 hover:bg-surface-container/60 dark:px-5 dark:hover:bg-tonal-primary/[0.06] motion-reduce:transition-none sm:px-2"
                >
                  <div className="flex min-w-0 items-baseline gap-3">
                    <span className={cn("shrink-0 text-xs font-semibold tabular-nums", badgeParams.softText)}>
                      0{idx + 1}
                    </span>
                    <span className="truncate text-[16px] font-medium text-foreground sm:text-[18px]">
                      {language === "zh" ? group.nameZh : group.nameEn}
                    </span>
                  </div>

                  <div className="flex shrink-0 items-center gap-3">
                    <span className="hidden h-[3px] w-16 overflow-hidden rounded-full bg-foreground/[0.08] sm:block">
                      <span
                        className="block h-full rounded-full opacity-40 transition-opacity duration-200 group-hover:opacity-90 motion-reduce:transition-none"
                        style={{ width: `${pct}%`, backgroundColor: badgeParams.uiBg }}
                      />
                    </span>
                    <span className="w-8 text-right text-[13px] tabular-nums text-muted-foreground">
                      <RollingNumber value={count} />
                    </span>
                    <ArrowRight
                      className="h-4 w-4 text-muted-foreground transition-transform duration-150 motion-safe:group-hover:translate-x-1 group-hover:text-tonal-primary group-focus-visible:text-tonal-primary motion-reduce:transition-none"
                      aria-hidden="true"
                    />
                  </div>
                </Link>
              );
            })}
          </div>
        </div>

        {/* Right: Recent Activity (single borderless tonal card, no nested boxes) */}
        <TonalCard className="space-y-4 p-5 sm:p-6 lg:col-span-5">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="text-base font-semibold text-foreground">{language === "zh" ? "即時動態" : "Recent Activity"}</h2>
            <Link
              href="/history"
              className="text-[13px] font-medium text-tonal-primary transition-opacity duration-150 hover:opacity-80 motion-reduce:transition-none"
            >
              {language === "zh" ? "近期修改紀錄" : "View all"}
            </Link>
          </div>

          <div className="divide-y divide-foreground/[0.08]">
            {recentPlans.map((plan) => (
              <Link
                key={plan.id}
                href={`/plans/${encodeURIComponent(plan.id)}`}
                className="flex items-center justify-between gap-3 py-3 text-left transition-colors duration-150 hover:text-tonal-primary motion-reduce:transition-none"
              >
                <span className="truncate text-sm font-medium text-foreground">
                  {stripHtml(plan.activityName) || (language === "zh" ? "未命名教案" : "Untitled Plan")}
                </span>
                <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                  {plan.updatedAt ? format(new Date(plan.updatedAt), "MM/dd") : "—"}
                </span>
              </Link>
            ))}

            {recentPlans.length === 0 && (
              <p className="py-8 text-center text-sm text-muted-foreground">
                {language === "zh" ? "目前尚無教案紀錄" : "No plans yet"}
              </p>
            )}
          </div>

          <div className="flex min-h-[2.8em] items-center border-t border-foreground/[0.08] pt-3 text-[13px] leading-relaxed text-muted-foreground">
            <RotatingText items={planQuotes} intervalMs={6000} className="w-full" />
          </div>
        </TonalCard>
      </section>

      {/* ── 4. MINIMAL FOOTER ── */}
      <footer className="relative z-10 w-full border-t border-foreground/[0.08] bg-background px-5 py-10 pb-28 sm:px-10 md:px-14 md:pb-28 xl:px-20">
        <div className="mx-auto flex max-w-[1440px] flex-col items-start justify-between gap-4 text-[13px] text-muted-foreground sm:flex-row sm:items-center">
          <span className="font-medium text-foreground">{t("SITE_SUB_NAME")}</span>
          <div className="flex flex-wrap items-center gap-6">
            <Link href="/plans" className="transition-colors hover:text-foreground">
              {t("HOME_BTN_PLANS")}
            </Link>
            <Link href="/admin" className="transition-colors hover:text-foreground">
              {t("HOME_BTN_ADMIN")}
            </Link>
            <Link href="/settings" className="transition-colors hover:text-foreground">
              {t("SETTINGS")}
            </Link>
            <Link href="/feedback" className="transition-colors hover:text-foreground">
              {language === "zh" ? "回報網站問題" : "Feedback"}
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
