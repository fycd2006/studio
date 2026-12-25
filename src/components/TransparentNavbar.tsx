"use client";

import { useEffect, useRef, useState, type MouseEvent } from "react";
import { useActionBarStore } from "@/store/action-bar-store";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import {
  Home,
  FolderOpen,
  Settings,
  ChevronUp,
  Plus,
  Volume2,
  Monitor,
  Clock,
  FileSpreadsheet,
  Package2,
} from "lucide-react";
import { M3_SPRING_DEFAULT_SPATIAL, triggerHaptic } from "@/lib/m3-motion";
import { cn, getUnifiedGroupBadgeParams } from "@/lib/utils";
import { usePlanNavigation } from "@/hooks/use-plans";
import { useAlarmAudio } from "@/lib/alarm-audio";
import { usePresenceStore } from "@/store/presence-store";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { BottomSheet } from "@/components/ui/studio-primitives";
import { ThemeToggle } from "@/components/ThemeToggle";
import { MobileFloatingDock } from "@/components/MobileFloatingDock";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/lib/auth-context";
import { useTranslation } from "@/lib/i18n-context";
import { AnimatePresence, motion } from "framer-motion";

interface NavbarProps {
  groups?: Array<{ id: string; slug: string; nameZh: string; nameEn: string }>;
}

function MenuGlyph({ open }: { open: boolean }) {
  return (
    <span
      aria-hidden="true"
      className="relative flex h-4 w-4 flex-col items-end justify-center gap-[3.5px]"
    >
      <span
        className={cn(
          "h-[1.6px] w-3.5 origin-center rounded-full bg-current transition-[transform,opacity] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
          open && "translate-y-[5.1px] rotate-45",
        )}
      />
      <span
        className={cn(
          "h-[1.6px] w-3.5 origin-center rounded-full bg-current transition-[transform,opacity] duration-150 ease-out motion-reduce:transition-none",
          open && "scale-x-0 opacity-0",
        )}
      />
      <span
        className={cn(
          "h-[1.6px] origin-center rounded-full bg-current transition-[transform,width] duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none",
          open ? "w-3.5 -translate-y-[5.1px] -rotate-45" : "w-2.5 group-hover:w-3.5",
        )}
      />
    </span>
  );
}

function menuButtonClass(open: boolean) {
  return cn(
    "group h-9 w-9 inline-flex items-center justify-center cursor-pointer select-none",
    "transition-[background-color,color,box-shadow,transform,border-radius] duration-200 ease-[cubic-bezier(0.34,1.56,0.64,1)]",
    "active:scale-[0.90] motion-reduce:transition-none motion-reduce:active:scale-100",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background",
    open
      ? "rounded-[12px] bg-tonal-primary-soft text-tonal-on-primary-soft ring-1 ring-tonal-primary/25 shadow-[0_4px_14px_-4px_rgba(194,65,12,0.22)] dark:ring-tonal-primary/35 dark:shadow-[inset_0_1px_0_rgba(255,210,180,0.18),0_6px_18px_-6px_rgba(0,0,0,0.55)]"
      : "rounded-full active:rounded-[11px] bg-white/90 text-foreground ring-1 ring-foreground/[0.07] shadow-[0_2px_8px_-2px_rgba(37,30,25,0.10)] backdrop-blur-md hover:bg-white hover:shadow-[0_4px_14px_-4px_rgba(37,30,25,0.16)] dark:bg-surface-container/90 dark:ring-0 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.10),0_4px_14px_-4px_rgba(0,0,0,0.45)] dark:hover:bg-surface-container-high",
  );
}

export function TransparentNavbar({ groups }: NavbarProps) {
  const [activeSubmenu, setActiveSubmenu] = useState<"plans" | "admin" | null>(null);
  const { readiness, enable, disable } = useAlarmAudio();
  const audioUnlocked = readiness === "ready";
  const [isQuickAddExpanded, setIsQuickAddExpanded] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isDesktopMenuOpen, setIsDesktopMenuOpen] = useState(false);

  const isNavbarVisible = useActionBarStore((s) => s.isNavbarVisible);
  const setIsNavbarVisible = useActionBarStore((s) => s.setIsNavbarVisible);

  const pathname = usePathname();
  const router = useRouter();
  const { toast } = useToast();
  const { t, language } = useTranslation();
  const { role, member } = useAuth();
  const { camps, activeCampId, activePlanId, groups: allGroups, addPlan } = usePlanNavigation();
  const presencePlanId = usePresenceStore((s) => s.planId);
  const presenceViewers = usePresenceStore((s) => s.activeViewers);
  const isPlanDetail = /^\/plans\/[^/]+$/.test(pathname);
  const activeViewers = isPlanDetail && presencePlanId === activePlanId ? presenceViewers : [];
  const lastScrollY = useRef(0);
  const closeSubmenuTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const activeCamp = camps?.find((c) => c.id === activeCampId);
  const displayGroups = groups || allGroups || [];

  const safeGroups = displayGroups.filter(
    (group): group is { id: string; slug: string; nameZh: string; nameEn: string } =>
      !!group &&
      typeof group.id === "string" &&
      group.id.length > 0 &&
      typeof group.slug === "string" &&
      group.slug.length > 0 &&
      typeof group.nameZh === "string" &&
      typeof group.nameEn === "string",
  );

  const planDropdownGroups =
    safeGroups.length > 0
      ? safeGroups
      : [
          { id: "group-activity", slug: "activity", nameZh: "活動組", nameEn: "Activity" },
          { id: "group-teaching", slug: "teaching", nameZh: "教學組", nameEn: "Teaching" },
        ];

  const searchParams = useSearchParams();
  const [adminTab, setAdminTab] = useState<"timer" | "tables" | "props">(() => {
    const tab = (searchParams?.get("tab") || "").toLowerCase();
    if (tab === "tables" || tab === "props") return tab;
    return "timer";
  });

  useEffect(() => {
    const tab = (searchParams?.get("tab") || "").toLowerCase();
    if (tab === "tables" || tab === "props" || tab === "timer") {
      setAdminTab(tab);
    } else if (pathname === "/admin") {
      setAdminTab("timer");
    }
  }, [searchParams, pathname]);

  useEffect(() => {
    const handleAdminTabSync = (e: Event) => {
      const custom = e as CustomEvent<string>;
      if (custom.detail === "timer" || custom.detail === "tables" || custom.detail === "props") {
        setAdminTab(custom.detail);
      }
    };
    window.addEventListener("admin-tab-change", handleAdminTabSync);
    return () => window.removeEventListener("admin-tab-change", handleAdminTabSync);
  }, []);

  const [isScrolled, setIsScrolled] = useState(false);

  useEffect(() => {
    const handleScroll = () => {
      setIsScrolled(window.scrollY > 15);
    };
    window.addEventListener("scroll", handleScroll, { passive: true });
    handleScroll();
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  const NAV_ITEMS = [
    { key: "home", href: "/", icon: Home, labelKey: "NAV_HOME" as const },
    { key: "plans", href: "/plans", icon: FolderOpen, labelKey: "NAV_PLANS" as const },
    { key: "timer", href: "/admin?tab=timer", icon: Clock, labelKey: "NAV_TIMER" as const, adminTab: "timer" as const },
    { key: "tables", href: "/admin?tab=tables", icon: FileSpreadsheet, labelKey: "NAV_TABLES" as const, adminTab: "tables" as const },
    { key: "props", href: "/admin?tab=props", icon: Package2, labelKey: "NAV_PROPS" as const, adminTab: "props" as const },
  ];

  const isItemActive = (item: { href: string; adminTab?: "timer" | "tables" | "props" }) => {
    if (item.adminTab) {
      return pathname === "/admin" && adminTab === item.adminTab;
    }
    if (item.href === "/") {
      return pathname === "/";
    }
    return pathname.startsWith(item.href);
  };

  const handleNavClick = (
    e: MouseEvent<HTMLAnchorElement>,
    href: string,
    targetAdminTab?: "timer" | "tables" | "props",
  ) => {
    setActiveSubmenu(null);
    if (targetAdminTab) {
      setAdminTab(targetAdminTab);
      window.dispatchEvent(new CustomEvent("admin-tab-change", { detail: targetAdminTab }));
      if (pathname === "/admin") {
        e.preventDefault();
        window.history.pushState(null, "", href);
      }
      return;
    }
    if (pathname === href) {
      e.preventDefault();
    }
  };

  const handleMouseEnter = (menu: "plans" | "admin") => {
    if (closeSubmenuTimeoutRef.current) {
      clearTimeout(closeSubmenuTimeoutRef.current);
      closeSubmenuTimeoutRef.current = null;
    }
    setActiveSubmenu(menu);
  };

  const handleMouseLeave = () => {
    closeSubmenuTimeoutRef.current = setTimeout(() => {
      setActiveSubmenu(null);
    }, 180);
  };

  const closeMenus = () => {
    setIsMobileMenuOpen(false);
    setIsDesktopMenuOpen(false);
  };

  const toggleAudioUnlock = async () => {
    if (audioUnlocked) {
      disable();
      toast({ title: t("AUDIO_DISABLED_TITLE"), description: t("NAV_TIMER_AUDIO_SYNCED") });
      return;
    }

    if (await enable()) {
      toast({ title: t("AUDIO_LOCKED_TITLE"), description: t("NAV_TIMER_AUDIO_SYNCED") });
    } else {
      toast({
        title: t("AUDIO_UNLOCK_FAILED_TITLE"),
        description: t("AUDIO_UNLOCK_FAILED_DESC"),
        variant: "destructive",
      });
    }
  };

  const enterBlackoutMode = () => {
    closeMenus();
    router.push("/admin?tab=timer&saver=1");
  };

  const handleQuickAddPlan = (groupSlug: string, groupName: string) => {
    closeMenus();
    if (role !== "admin") {
      toast({ title: t("READONLY_TITLE"), description: t("READONLY_QUICK_ADD_DESC") });
      return;
    }

    const newId = addPlan(groupSlug);
    if (!newId) {
      toast({ title: t("FAILED"), description: t("PLAN_CREATE_FAILED_DESC"), variant: "destructive" });
      return;
    }

    toast({
      title: t("PLAN_CREATED_QUICK"),
      description: t("PLAN_CREATED_QUICK_DESC", { name: groupName }),
    });
    router.push("/plans");
  };

  useEffect(() => {
    const THRESHOLD = 10;

    const handleScroll = () => {
      const currentY = window.scrollY;
      if (Math.abs(currentY - lastScrollY.current) < THRESHOLD) return;
      const goingDown = currentY > lastScrollY.current && currentY > 60;
      setIsNavbarVisible(!goingDown);
      lastScrollY.current = currentY;
    };

    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, [setIsNavbarVisible]);

  useEffect(() => {
    setActiveSubmenu(null);
    setIsMobileMenuOpen(false);
    setIsDesktopMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    const routes = ["/", "/plans", "/admin", "/settings"];
    const prefetchAll = () => {
      routes.forEach((route) => router.prefetch(route));
    };
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof win.requestIdleCallback === "function") {
      const id = win.requestIdleCallback(prefetchAll);
      return () => win.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(prefetchAll, 300);
    return () => window.clearTimeout(timer);
  }, [router]);

  const renderMenuBody = (isMobile: boolean) => (
    <div className="flex flex-col gap-2">
      <div className="rounded-2xl bg-surface-container/75 p-2.5 dark:bg-surface-container-high">
        <button
          type="button"
          onClick={() => {
            triggerHaptic(6);
            setIsQuickAddExpanded((prev) => !prev);
          }}
          className="group flex w-full cursor-pointer items-center justify-between gap-2 px-1.5 py-1 text-sm font-medium text-foreground transition-transform duration-150 active:scale-[0.98] motion-reduce:transition-none"
        >
          <span className="inline-flex items-center gap-2">
            <Plus className="h-4 w-4 text-tonal-primary transition-transform duration-150 group-hover:scale-110 motion-reduce:transition-none" aria-hidden="true" />
            <span>{t("QUICK_ADD_PLAN")}</span>
          </span>
          <ChevronUp
            className={cn(
              "h-4 w-4 text-muted-foreground transition-transform duration-200 motion-reduce:transition-none",
              isQuickAddExpanded ? "rotate-0" : "rotate-180",
            )}
            aria-hidden="true"
          />
        </button>

        <AnimatePresence initial={false}>
          {isQuickAddExpanded && (
            <motion.div
              key="quick-add-chips"
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={M3_SPRING_DEFAULT_SPATIAL}
              className="overflow-hidden"
            >
              {safeGroups.length > 0 ? (
                <div className="grid grid-cols-2 gap-1.5 pt-2">
                  {safeGroups.map((group) => (
                    <button
                      type="button"
                      key={group.id}
                      onClick={() => {
                        triggerHaptic(8);
                        handleQuickAddPlan(group.slug, language === "zh" ? group.nameZh : group.nameEn);
                      }}
                      className="cursor-pointer rounded-xl bg-white px-3 py-2 text-left text-[13px] font-medium text-foreground shadow-[0_1px_2px_rgba(37,30,25,0.06)] ring-1 ring-foreground/[0.04] transition-[background-color,color,transform,border-radius] duration-150 hover:bg-tonal-primary-soft hover:text-tonal-on-primary-soft active:scale-[0.96] active:rounded-[9px] motion-reduce:transition-none dark:bg-surface-container dark:ring-0 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] dark:hover:bg-tonal-primary-soft"
                    >
                      {language === "zh" ? group.nameZh : group.nameEn}
                    </button>
                  ))}
                </div>
              ) : (
                <div className="px-1.5 py-2 text-xs text-muted-foreground">{t("NO_GROUP_AVAILABLE")}</div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <button
        type="button"
        onClick={() => {
          triggerHaptic(6);
          void toggleAudioUnlock();
        }}
        className="group flex h-11 w-full cursor-pointer items-center justify-between rounded-2xl px-3.5 text-sm font-medium text-foreground transition-[background-color,transform] duration-150 hover:bg-surface-container/80 active:scale-[0.98] motion-reduce:transition-none dark:hover:bg-surface-container-high"
      >
        <span className="inline-flex items-center gap-2.5">
          <Volume2 className="h-4 w-4 text-tonal-primary transition-transform duration-150 group-hover:scale-110 motion-reduce:transition-none" aria-hidden="true" />
          <span>{audioUnlocked ? t("AUDIO_DISABLE") : t("AUDIO_ENABLE")}</span>
        </span>
        <span
          className={cn(
            "text-xs font-semibold",
            readiness === "ready" ? "text-tonal-primary" : "text-muted-foreground",
          )}
        >
          {readiness === "ready"
            ? t("AUDIO_STATUS_ON")
            : readiness === "needs-gesture"
              ? t("AUDIO_STATUS_PENDING")
              : t("AUDIO_STATUS_OFF")}
        </span>
      </button>

      <button
        type="button"
        onClick={() => {
          triggerHaptic(6);
          enterBlackoutMode();
        }}
        className="group flex h-11 w-full cursor-pointer items-center gap-2.5 rounded-2xl px-3.5 text-sm font-medium text-foreground transition-[background-color,transform] duration-150 hover:bg-surface-container/80 active:scale-[0.98] motion-reduce:transition-none dark:hover:bg-surface-container-high"
      >
        <Monitor className="h-4 w-4 text-tonal-primary transition-transform duration-150 group-hover:scale-110 motion-reduce:transition-none" aria-hidden="true" />
        <span>{t("ENTER_SAVER_MODE")}</span>
      </button>

      <Link
        href="/settings"
        prefetch={true}
        data-feedback-action="nav-settings"
        onClick={closeMenus}
        className="group flex h-11 w-full items-center gap-2.5 rounded-2xl px-3.5 text-sm font-medium text-foreground transition-[background-color,transform] duration-150 hover:bg-surface-container/80 active:scale-[0.98] motion-reduce:transition-none dark:hover:bg-surface-container-high"
      >
        <Settings className="h-4 w-4 text-tonal-primary transition-transform duration-150 group-hover:scale-110 motion-reduce:transition-none" aria-hidden="true" />
        <span className="shrink-0">{t("SETTINGS")}</span>
        {member?.nickname && (
          <span className="ml-auto min-w-0 truncate text-xs text-muted-foreground" title={member.nickname}>
            {member.nickname}
          </span>
        )}
      </Link>

      <div className="pt-1">
        <div className="flex items-center justify-between rounded-2xl bg-surface-container/75 px-3.5 py-2 dark:bg-surface-container-high">
          <span className="text-[13px] font-medium text-foreground">{t("THEME_LABEL")}</span>
          <ThemeToggle className="h-8 w-8 rounded-full bg-white shadow-sm hover:bg-surface-container dark:bg-surface-container dark:shadow-none dark:hover:bg-surface-container-hover" />
        </div>
        {!isMobile && activeCamp && (
          <p className="px-2 pt-2 text-xs text-muted-foreground truncate">
            {t("CURRENT_CAMP")}：{activeCamp.name}
          </p>
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* ── 1. TOP HEADER ── */}
      <header
        className={cn(
          "pointer-events-none fixed left-0 top-0 z-40 w-full px-4 py-3 transition-[background-color,border-color] duration-200 motion-reduce:transition-none sm:px-8 sm:py-3.5",
          isPlanDetail && "hidden",
          isScrolled
            ? "border-b border-foreground/[0.08] bg-background/90 backdrop-blur-md"
            : "border-b border-transparent bg-transparent",
        )}
      >
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-3">
          {/* Left: Brand logo & stronger wordmark */}
          <div className="pointer-events-auto">
            <Link
              href="/"
              className="group flex items-center gap-2.5 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
            >
              <div
                data-splash-target
                className="relative h-8 w-8 shrink-0 overflow-hidden rounded-full bg-surface-container p-0.5 transition-transform duration-150 group-hover:scale-105 motion-reduce:transition-none"
              >
                <Image
                  src="/NTUTCDlogo.png"
                  alt="NTUTCDlogo"
                  fill
                  sizes="32px"
                  className="rounded-full object-cover"
                  priority
                />
              </div>
              <span className="whitespace-nowrap text-[15px] font-semibold tracking-tight text-foreground sm:text-[16px]">
                北科崇德
              </span>
            </Link>
          </div>

          {/* Right: Active camp tonal pill, collaborators, system menu */}
          <div className="pointer-events-auto flex items-center gap-2">
            {activeCamp && (
              <Link
                href="/settings?tab=workspace"
                className="hidden h-8 max-w-[180px] items-center truncate rounded-full bg-surface-container px-3 text-xs font-medium text-muted-foreground transition-colors hover:bg-surface-container-high hover:text-foreground sm:inline-flex"
              >
                <span className="truncate">{activeCamp.name}</span>
              </Link>
            )}

            {activePlanId && activeViewers.length > 0 && (
              <div className="flex items-center -space-x-1.5">
                {activeViewers.slice(0, 3).map((viewer) => {
                  const initials = viewer.name.slice(0, 2);
                  return (
                    <div
                      key={viewer.uid}
                      className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-background bg-tonal-primary text-xs font-semibold text-tonal-on-primary"
                      title={viewer.name}
                      aria-label={viewer.name}
                    >
                      {initials}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Desktop System Menu (Radix Dropdown) */}
            <div className="hidden md:block">
              <DropdownMenu modal={false} open={isDesktopMenuOpen} onOpenChange={setIsDesktopMenuOpen}>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label="System Menu"
                    aria-expanded={isDesktopMenuOpen}
                    className={menuButtonClass(isDesktopMenuOpen)}
                  >
                    <MenuGlyph open={isDesktopMenuOpen} />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="end"
                  sideOffset={10}
                  className="w-[304px] origin-top-right rounded-[26px] border-0 bg-white/95 p-3 ring-1 ring-foreground/[0.06] shadow-[0_20px_52px_-16px_rgba(37,30,25,0.22)] backdrop-blur-xl data-[state=open]:duration-200 data-[state=closed]:duration-150 dark:bg-surface-container/95 dark:ring-1 dark:ring-white/[0.08] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.10),0_24px_56px_-14px_rgba(0,0,0,0.75)]"
                >
                  {renderMenuBody(false)}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>

            {/* Mobile System Menu (Shared BottomSheet) */}
            <div className="md:hidden">
              <button
                type="button"
                aria-label="System Menu"
                aria-expanded={isMobileMenuOpen}
                className={menuButtonClass(isMobileMenuOpen)}
                onClick={() => {
                  triggerHaptic(8);
                  setIsMobileMenuOpen((prev) => !prev);
                }}
              >
                <MenuGlyph open={isMobileMenuOpen} />
              </button>
            </div>
          </div>
        </div>
      </header>

      <BottomSheet
        open={isMobileMenuOpen}
        onClose={() => setIsMobileMenuOpen(false)}
        ariaLabel={t("SETTINGS")}
      >
        <div className="pb-4">
          {renderMenuBody(true)}
        </div>
      </BottomSheet>

      {/* ── 2A. MOBILE BOTTOM BAR ── */}
      <MobileFloatingDock
        navItems={NAV_ITEMS}
        isItemActive={isItemActive}
        onNavClick={handleNavClick}
        isPlanDetail={isPlanDetail}
        isNavbarVisible={isNavbarVisible}
        audioUnlocked={audioUnlocked}
        onToggleAudio={toggleAudioUnlock}
      />

      {/* ── 2B. DESKTOP BOTTOM FLOATING DOCK (layout preserved; hidden in Plan Editor) ── */}
      {!isPlanDetail && (
        <>
      <div
        aria-hidden="true"
        className="pointer-events-none fixed bottom-0 inset-x-0 z-40 hidden h-28 md:block bg-gradient-to-t from-background via-background/85 to-transparent"
      />
      <div
        className="pointer-events-auto fixed bottom-6 left-1/2 z-50 hidden -translate-x-1/2 opacity-100 md:block"
      >
        <div className="relative" onMouseLeave={handleMouseLeave}>
          <AnimatePresence>
            {activeSubmenu === "plans" && (
              <motion.div
                initial={{ opacity: 0, y: 8, x: "-50%", scale: 0.96 }}
                animate={{ opacity: 1, y: 0, x: "-50%", scale: 1 }}
                exit={{ opacity: 0, y: 8, x: "-50%", scale: 0.96 }}
                transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                className={cn(
                  "absolute bottom-full left-1/2 z-50 mb-3 rounded-2xl border border-foreground/10 bg-surface-container/95 p-3 shadow-2xl backdrop-blur-[24px]",
                  "before:absolute before:left-0 before:top-full before:h-4 before:w-full before:content-['']",
                  planDropdownGroups.length <= 2
                    ? "w-[300px] sm:w-[380px]"
                    : planDropdownGroups.length === 3
                      ? "w-[340px] sm:w-[480px]"
                      : "w-[340px] sm:w-[560px]",
                )}
                onMouseEnter={() => {
                  if (closeSubmenuTimeoutRef.current) {
                    clearTimeout(closeSubmenuTimeoutRef.current);
                    closeSubmenuTimeoutRef.current = null;
                  }
                }}
                onMouseLeave={handleMouseLeave}
              >
                <div
                  className={cn(
                    "grid gap-2",
                    planDropdownGroups.length === 1 && "grid-cols-1",
                    planDropdownGroups.length === 2 && "grid-cols-2",
                    planDropdownGroups.length === 3 && "grid-cols-3",
                    planDropdownGroups.length >= 4 && "grid-cols-2 sm:grid-cols-4",
                  )}
                >
                  {planDropdownGroups.map((group) => {
                    const badgeParams = getUnifiedGroupBadgeParams(group.slug, group.nameZh);
                    return (
                      <Link
                        key={group.id}
                        href={`/plans?group=${encodeURIComponent(group.slug)}`}
                        data-feedback-action="nav-plans"
                        onClick={() => setActiveSubmenu(null)}
                        className="group flex flex-col justify-between rounded-xl bg-surface-container-high p-3 transition-colors hover:bg-surface-container-hover"
                      >
                        <div className="flex items-center gap-2">
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: badgeParams.uiBg }}
                            aria-hidden="true"
                          />
                          <span className="truncate text-xs font-semibold text-foreground transition-colors group-hover:text-tonal-primary">
                            {language === "zh" ? group.nameZh : group.nameEn}
                          </span>
                        </div>
                        <span className="mt-1 line-clamp-1 text-xs text-muted-foreground">
                          {language === "zh" ? group.nameEn : group.nameZh}
                        </span>
                      </Link>
                    );
                  })}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <nav className="glass-pill flex items-center gap-1 rounded-full border border-hairline-light p-1.5 shadow-[0_20px_50px_rgba(0,0,0,0.22)] dark:shadow-[0_20px_50px_rgba(0,0,0,0.6)] sm:gap-1.5">
            {NAV_ITEMS.map((item) => {
              const active = isItemActive(item);
              const Icon = item.icon;
              const linkClass = cn(
                "inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-medium transition-[background-color,color,transform] duration-150 motion-reduce:transition-none",
                active || (item.key === "plans" && activeSubmenu === "plans")
                  ? "bg-tonal-primary-soft font-semibold text-tonal-on-primary-soft"
                  : "text-fg-secondary hover:bg-foreground/[0.06] hover:text-foreground",
              );

              if (item.key === "plans") {
                return (
                  <div
                    key={item.key}
                    className="relative"
                    onMouseEnter={() => handleMouseEnter("plans")}
                  >
                    <Link
                      href={item.href}
                      prefetch={true}
                      data-feedback-action="nav-plans"
                      onClick={(e) => handleNavClick(e, item.href)}
                      className={linkClass}
                    >
                      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{t(item.labelKey)}</span>
                      <ChevronUp
                        className={cn(
                          "h-3 w-3 transition-transform duration-200 motion-reduce:transition-none",
                          activeSubmenu === "plans"
                            ? "rotate-180 text-tonal-primary opacity-100"
                            : "opacity-60",
                        )}
                        aria-hidden="true"
                      />
                    </Link>
                  </div>
                );
              }

              return (
                <Link
                  key={item.key}
                  href={item.href}
                  prefetch={true}
                  data-feedback-action={`nav-${item.key}`}
                  onClick={(e) => handleNavClick(e, item.href, item.adminTab)}
                  className={linkClass}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t(item.labelKey)}</span>
                </Link>
              );
            })}
          </nav>
        </div>
      </div>
        </>
      )}
    </>
  );
}
