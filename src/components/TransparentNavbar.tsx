"use client";

import { useEffect, useRef, useState, type MouseEvent } from "react";
import { useTheme } from "next-themes";
import { useActionBarStore } from "@/store/action-bar-store";
import { useAdminLockStore } from "@/store/admin-lock-store";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import {
  Home,
  FolderOpen,
  Settings,
  ChevronDown,
  ChevronUp,
  Plus,
  Volume2,
  Monitor,
  Clock,
  CalendarClock,
  FileSpreadsheet,
  Package2,
  Star,
  Check,
  Sun,
  Moon,
  History,
  MessageSquareWarning,
  Smartphone,
  Flame,
  X,
} from "lucide-react";
import { useMascotStore } from "@/store/mascot-store";
import { detectBrowserEnv } from "@/lib/browser-env";
import { isCapacitorNative } from "@/lib/capacitor-bridge";
import { OPEN_ANDROID_INSTALL_PROMPT_EVENT } from "@/lib/apk-download";
import {
  M3_SPRING_FAST_SPATIAL,
  triggerHaptic,
} from "@/lib/m3-motion";
import { accessibleCamps } from "@/lib/camp-access";
import { cn, getUnifiedGroupBadgeParams } from "@/lib/utils";
import { usePlanNavigation } from "@/hooks/use-plans";
import { useAlarmAudio } from "@/lib/alarm-audio";
import { usePresenceStore } from "@/store/presence-store";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { BottomSheet, LockTogglePill } from "@/components/ui/studio-primitives";
import { MobileFloatingDock } from "@/components/MobileFloatingDock";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/lib/auth-context";
import { useTranslation } from "@/lib/i18n-context";
import { AnimatePresence, m, useReducedMotion } from "framer-motion";

interface NavbarProps {
  groups?: Array<{ id: string; slug: string; nameZh: string; nameEn: string }>;
}

function MenuGlyph({ open, hovered = false }: { open: boolean; hovered?: boolean }) {
  const prefersReducedMotion = useReducedMotion();
  const springTransition = prefersReducedMotion ? { duration: 0 } : M3_SPRING_FAST_SPATIAL;

  return (
    <span
      aria-hidden="true"
      className="relative flex h-4 w-[14px] items-center justify-center"
    >
      <m.span
        initial={false}
        animate={{
          y: open ? 0 : -4.5,
          rotate: open ? 45 : 0,
        }}
        transition={springTransition}
        className="absolute right-0 top-1/2 -mt-[0.8px] h-[1.6px] w-[14px] origin-center rounded-full bg-current"
      />
      <m.span
        initial={false}
        animate={{
          scaleX: open ? 0 : 1,
          opacity: open ? 0 : 1,
        }}
        transition={
          prefersReducedMotion
            ? { duration: 0 }
            : { ...M3_SPRING_FAST_SPATIAL, opacity: { duration: 0.12 } }
        }
        className="absolute right-0 top-1/2 -mt-[0.8px] h-[1.6px] w-[14px] origin-center rounded-full bg-current"
      />
      <m.span
        initial={false}
        animate={{
          scaleX: open || hovered ? 1 : 9 / 14,
          x: open || hovered ? 0 : 2.5,
          y: open ? 0 : 4.5,
          rotate: open ? -45 : 0,
        }}
        transition={springTransition}
        className="absolute right-0 top-1/2 -mt-[0.8px] h-[1.6px] w-[14px] origin-center rounded-full bg-current"
      />
    </span>
  );
}

function menuButtonClass(open: boolean) {
  return cn(
    "group relative h-11 w-11 shrink-0 inline-flex items-center justify-center rounded-full cursor-pointer select-none md:h-9 md:w-9",
    "after:absolute after:-inset-1 after:content-[''] md:after:hidden",
    "transition-transform duration-150 ease-camp-enter",
    "active:scale-[0.94] active:brightness-95 dark:active:brightness-110 motion-reduce:transition-none motion-reduce:active:scale-100",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background",
    open
      ? "bg-tonal-primary-soft text-tonal-on-primary-soft ring-1 ring-tonal-primary/25 shadow-[0_4px_14px_-4px_rgba(194,65,12,0.22)] dark:ring-tonal-primary/35 dark:shadow-[inset_0_1px_0_rgba(255,210,180,0.18),0_6px_18px_-6px_rgba(0,0,0,0.55)]"
      : "bg-white/90 text-foreground ring-1 ring-foreground/[0.07] shadow-[0_2px_8px_-2px_rgba(37,30,25,0.10)] backdrop-blur-md hover:bg-white hover:shadow-[0_4px_14px_-4px_rgba(37,30,25,0.16)] dark:bg-surface-container/90 dark:ring-white/[0.08] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.10),0_4px_14px_-4px_rgba(0,0,0,0.45)] dark:hover:bg-surface-container-high",
  );
}

export function TransparentNavbar({ groups }: NavbarProps) {
  const [activeSubmenu, setActiveSubmenu] = useState<"plans" | "admin" | null>(null);
  const { readiness, enable, disable } = useAlarmAudio();
  const audioUnlocked = readiness === "ready";
  const [isQuickAddExpanded, setIsQuickAddExpanded] = useState(false);
  const [isCampSwitcherExpanded, setIsCampSwitcherExpanded] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isDesktopMenuOpen, setIsDesktopMenuOpen] = useState(false);
  const [isMenuHovered, setIsMenuHovered] = useState(false);
  const [themeMounted, setThemeMounted] = useState(false);
  const [showAndroidApkAction, setShowAndroidApkAction] = useState(false);

  const isNavbarVisible = useActionBarStore((s) => s.isNavbarVisible);
  const setIsNavbarVisible = useActionBarStore((s) => s.setIsNavbarVisible);
  const lockVisible = useAdminLockStore((s) => s.visible);
  const lockIsLocked = useAdminLockStore((s) => s.isLocked);
  const lockOnToggle = useAdminLockStore((s) => s.onToggle);

  const prefersReducedMotion = useReducedMotion();
  const { resolvedTheme, setTheme } = useTheme();

  const pathname = usePathname();
  const router = useRouter();
  const { toast } = useToast();
  const { t, language } = useTranslation();
  const { role, member } = useAuth();
  const mascotEnabled = useMascotStore((s) => s.enabled);
  const setMascotEnabled = useMascotStore((s) => s.setEnabled);
  const hydrateMascotPreferences = useMascotStore((s) => s.hydratePreferences);
  const {
    camps,
    defaultCampId,
    activeCampId,
    setActiveCampId,
    activePlanId,
    groups: allGroups,
    addPlan,
  } = usePlanNavigation();
  const presencePlanId = usePresenceStore((s) => s.planId);
  const presenceViewers = usePresenceStore((s) => s.activeViewers);
  const isPlanDetail = /^\/plans\/[^/]+$/.test(pathname);
  const activeViewers = isPlanDetail && presencePlanId === activePlanId ? presenceViewers : [];

  useEffect(() => {
    if (!isPlanDetail) return;
    setIsMobileMenuOpen(false);
    setIsDesktopMenuOpen(false);
    setIsCampSwitcherExpanded(false);
    setActiveSubmenu(null);
  }, [isPlanDetail]);
  const lastScrollY = useRef(0);
  const closeSubmenuTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const plansOpenedByHoverRef = useRef(false);
  const desktopSubmenuContainerRef = useRef<HTMLDivElement>(null);
  const plansSubmenuToggleRef = useRef<HTMLButtonElement>(null);

  const activeCamp = camps?.find((c) => c.id === activeCampId);
  const visibleCamps = accessibleCamps(camps || [], role);
  const displayGroups = groups || allGroups || [];

  useEffect(() => {
    setThemeMounted(true);
    hydrateMascotPreferences();
    const detected = detectBrowserEnv();
    setShowAndroidApkAction(
      detected.isAndroid && !isCapacitorNative() && !detected.isInAppBrowser,
    );
  }, []);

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

  const DESKTOP_NAV_ITEMS = [
    { key: "home", href: "/", icon: Home, labelKey: "NAV_HOME" as const },
    { key: "plans", href: "/plans", icon: FolderOpen, labelKey: "NAV_PLANS" as const },
    { key: "timer", href: "/admin?tab=timer", icon: Clock, labelKey: "NAV_TIMER" as const, adminTab: "timer" as const },
    { key: "schedule", href: "/schedule", icon: CalendarClock, labelKey: "NAV_SCHEDULE" as const },
    { key: "tables", href: "/admin?tab=tables", icon: FileSpreadsheet, labelKey: "NAV_TABLES" as const, adminTab: "tables" as const },
    { key: "props", href: "/admin?tab=props", icon: Package2, labelKey: "NAV_PROPS" as const, adminTab: "props" as const },
  ];

  // Mobile dock keeps 5 items with Timer centered at index 2.
  const MOBILE_NAV_ITEMS = [
    { key: "home", href: "/", icon: Home, labelKey: "NAV_HOME" as const },
    { key: "plans", href: "/plans", icon: FolderOpen, labelKey: "NAV_PLANS" as const },
    { key: "timer", href: "/admin?tab=timer", icon: Clock, labelKey: "NAV_TIMER" as const, adminTab: "timer" as const },
    { key: "schedule", href: "/schedule", icon: CalendarClock, labelKey: "NAV_SCHEDULE" as const },
    { key: "tables", href: "/admin?tab=tables", icon: FileSpreadsheet, labelKey: "NAV_TABLES" as const, adminTab: "tables" as const },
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
    setActiveSubmenu((prev) => {
      if (prev !== menu && menu === "plans") {
        plansOpenedByHoverRef.current = true;
      }
      return menu;
    });
  };

  const handleMouseLeave = () => {
    closeSubmenuTimeoutRef.current = setTimeout(() => {
      plansOpenedByHoverRef.current = false;
      setActiveSubmenu(null);
    }, 180);
  };

  const closeMenus = () => {
    setIsMobileMenuOpen(false);
    setIsDesktopMenuOpen(false);
    setIsCampSwitcherExpanded(false);
  };

  const toggleAudioUnlock = async () => {
    if (audioUnlocked) {
      disable();
      toast({ title: t("AUDIO_DISABLED_TITLE"), description: t("NAV_TIMER_AUDIO_SYNCED") });
      return;
    }

    if (await enable()) {
      toast({ title: t("AUDIO_UNLOCKED_TITLE"), description: t("NAV_TIMER_AUDIO_SYNCED") });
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

  const handleQuickAddPlan = async (groupSlug: string, groupName: string) => {
    closeMenus();
    if (role !== "admin") {
      toast({ title: t("READONLY_TITLE"), description: t("READONLY_QUICK_ADD_DESC") });
      return;
    }

    if (!(await addPlan(groupSlug))) {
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
      // Ignore top/bottom overscroll rubber-banding so bars never jitter at edges.
      if (currentY <= 0) {
        setIsNavbarVisible(true);
        lastScrollY.current = 0;
        return;
      }
      const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
      if (maxScroll <= 0 || currentY >= maxScroll - 2) return;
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
    setIsCampSwitcherExpanded(false);
  }, [pathname]);

  useEffect(() => {
    const mql = window.matchMedia("(min-width: 768px)");
    const handleChange = () => {
      setIsMobileMenuOpen(false);
      setIsDesktopMenuOpen(false);
      setIsCampSwitcherExpanded(false);
    };
    mql.addEventListener("change", handleChange);
    return () => mql.removeEventListener("change", handleChange);
  }, []);

  useEffect(() => {
    if (activeSubmenu !== "plans") return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setActiveSubmenu(null);
        plansSubmenuToggleRef.current?.focus();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [activeSubmenu]);

  useEffect(() => {
    const routes = ["/", "/plans", "/schedule", "/admin", "/settings"];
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

  const displayNickname = member?.nickname?.trim() || "";
  const isEn = language === "en";
  const roleLabel = role === "admin" ? (isEn ? "Admin" : "管理員") : (isEn ? "Crew" : "組員");
  const avatarInitial = (displayNickname || roleLabel).slice(0, 1);
  const activeThemeMode: "light" | "dark" =
    themeMounted && resolvedTheme === "dark" ? "dark" : "light";

  const renderMenuBody = (isMobile: boolean) => (
    <div className="flex flex-col gap-2.5">
      {/* Section 1: Identity + Camp Switcher card */}
      <div className="rounded-2xl bg-surface-container/75 p-2.5 ring-1 ring-foreground/[0.04] dark:bg-surface-container-high/90 dark:ring-white/[0.06]">
        <div className="flex items-center gap-2.5 px-1 py-0.5">
          <div
            aria-hidden="true"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-tonal-primary-soft text-sm font-bold text-tonal-on-primary-soft ring-1 ring-tonal-primary/20"
          >
            {avatarInitial}
          </div>
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <span
              className="truncate text-sm font-semibold text-foreground"
              title={displayNickname || roleLabel}
            >
              {displayNickname || roleLabel}
            </span>
            <span
              className={cn(
                "shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold",
                role === "admin"
                  ? "bg-tonal-primary-soft text-tonal-on-primary-soft"
                  : "bg-white/80 text-fg-secondary ring-1 ring-foreground/[0.06] dark:bg-surface-container dark:ring-white/[0.08]",
              )}
            >
              {roleLabel}
            </span>
          </div>
        </div>

        <div className="my-2 h-px bg-foreground/[0.07] dark:bg-white/[0.08]" />

        <button
          type="button"
          aria-expanded={isCampSwitcherExpanded}
          onClick={() => {
            triggerHaptic(6);
            setIsCampSwitcherExpanded((prev) => !prev);
          }}
          className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-2 py-1.5 text-left transition-transform duration-150 hover:bg-white/70 motion-safe:active:scale-[0.98] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary dark:hover:bg-white/[0.06] md:min-h-9"
        >
          <div className="min-w-0 flex-1">
            <p className="text-xs text-muted-foreground">{t("CURRENT_CAMP")}</p>
            <p className="truncate text-[13px] font-semibold text-foreground">
              {activeCamp ? activeCamp.name : t("NO_FILE")}
            </p>
          </div>
          <ChevronDown
            className={cn(
              "h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200 motion-reduce:transition-none",
              isCampSwitcherExpanded && "rotate-180",
            )}
            aria-hidden="true"
          />
        </button>

        <AnimatePresence initial={false}>
          {isCampSwitcherExpanded && (
            <m.div
              key="camp-switcher-list"
              initial={prefersReducedMotion ? false : { opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
              transition={
                prefersReducedMotion
                  ? { duration: 0 }
                  : { duration: 0.16, ease: [0.22, 1, 0.36, 1] }
              }
              className="overflow-hidden"
            >
              <div className="max-h-48 space-y-1 overflow-y-auto pt-1.5">
                {visibleCamps.length > 0 ? (
                  visibleCamps.map((camp) => {
                    const isSelected = camp.id === activeCampId;
                    const isDefault = camp.id === defaultCampId;
                    return (
                      <button
                        key={camp.id}
                        type="button"
                        onClick={() => {
                          triggerHaptic(8);
                          if (camp.id !== activeCampId) {
                            setActiveCampId(camp.id);
                          }
                          closeMenus();
                        }}
                        className={cn(
                          "flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-left text-[13px] transition-transform duration-150 motion-safe:active:scale-[0.98] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary md:min-h-9",
                          isSelected
                            ? "bg-white font-semibold text-foreground ring-1 ring-tonal-primary/25 shadow-[0_1px_2px_rgba(37,30,25,0.06)] dark:bg-surface-container dark:ring-tonal-primary/35"
                            : "font-medium text-fg-secondary hover:bg-white/75 hover:text-foreground dark:hover:bg-surface-container/80",
                        )}
                      >
                        <span className="flex min-w-0 items-center gap-1.5">
                          {isDefault && (
                            <Star
                              className="h-3.5 w-3.5 shrink-0 fill-amber-500 text-amber-500 dark:fill-amber-400 dark:text-amber-400"
                              aria-hidden="true"
                            />
                          )}
                          <span className="truncate">{camp.name}</span>
                        </span>
                        {isSelected && (
                          <Check
                            className="h-4 w-4 shrink-0 text-tonal-primary"
                            aria-hidden="true"
                          />
                        )}
                      </button>
                    );
                  })
                ) : (
                  <p className="px-2 py-1.5 text-xs text-muted-foreground">{t("NO_FILE")}</p>
                )}
              </div>
            </m.div>
          )}
        </AnimatePresence>
      </div>

      {/* Section 2: Quick Actions */}
      <div className="flex flex-col gap-1">
        {role === "admin" && (
          <div className="rounded-2xl bg-surface-container/75 p-2 ring-1 ring-foreground/[0.04] dark:bg-surface-container-high/90 dark:ring-white/[0.06]">
            <button
              type="button"
              aria-expanded={isQuickAddExpanded}
              onClick={() => {
                triggerHaptic(6);
                setIsQuickAddExpanded((prev) => !prev);
              }}
              className="group flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-2 py-1 text-sm font-medium text-foreground transition-transform duration-150 hover:bg-white/60 motion-safe:active:scale-[0.98] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary dark:hover:bg-white/[0.06] md:min-h-9"
            >
              <span className="inline-flex items-center gap-2.5">
                <Plus
                  className="h-4 w-4 text-tonal-primary transition-transform duration-150 motion-safe:group-hover:scale-110 motion-reduce:transition-none"
                  aria-hidden="true"
                />
                <span>{t("QUICK_ADD_PLAN")}</span>
              </span>
              <ChevronDown
                className={cn(
                  "h-4 w-4 text-muted-foreground transition-transform duration-200 motion-reduce:transition-none",
                  isQuickAddExpanded && "rotate-180",
                )}
                aria-hidden="true"
              />
            </button>

            <AnimatePresence initial={false}>
              {isQuickAddExpanded && (
                <m.div
                  key="quick-add-chips"
                  initial={prefersReducedMotion ? false : { opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
                  transition={
                    prefersReducedMotion
                      ? { duration: 0 }
                      : { duration: 0.16, ease: [0.22, 1, 0.36, 1] }
                  }
                  className="overflow-hidden"
                >
                  {safeGroups.length > 0 ? (
                    <div className="grid grid-cols-2 gap-1.5 pt-2">
                      {safeGroups.map((group) => {
                        const badgeParams = getUnifiedGroupBadgeParams(group.slug, group.nameZh);
                        return (
                          <button
                            type="button"
                            key={group.id}
                            onClick={() => {
                              triggerHaptic(8);
                              void handleQuickAddPlan(
                                group.slug,
                                language === "zh" ? group.nameZh : group.nameEn,
                              );
                            }}
                            className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl bg-white px-2.5 py-2 text-left text-[13px] font-medium text-foreground shadow-[0_1px_2px_rgba(37,30,25,0.06)] ring-1 ring-foreground/[0.04] transition-transform duration-150 ease-out hover:bg-tonal-primary-soft hover:text-tonal-on-primary-soft motion-safe:active:scale-[0.97] active:brightness-95 dark:active:brightness-110 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary dark:bg-surface-container dark:ring-0 dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] dark:hover:bg-tonal-primary-soft md:min-h-9"
                          >
                            <span
                              className="h-2 w-2 shrink-0 rounded-full"
                              style={{ backgroundColor: badgeParams.uiBg }}
                              aria-hidden="true"
                            />
                            <span className="truncate">
                              {language === "zh" ? group.nameZh : group.nameEn}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="px-2 py-2 text-xs text-muted-foreground">
                      {t("NO_GROUP_AVAILABLE")}
                    </div>
                  )}
                </m.div>
              )}
            </AnimatePresence>
          </div>
        )}

        <button
          type="button"
          onClick={() => {
            triggerHaptic(6);
            void toggleAudioUnlock();
          }}
          className="group flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-2xl px-3 text-sm font-medium text-foreground transition-transform duration-150 hover:bg-surface-container/80 motion-safe:active:scale-[0.98] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary dark:hover:bg-surface-container-high md:min-h-10"
        >
          <span className="inline-flex items-center gap-2.5">
            <Volume2
              className="h-4 w-4 text-tonal-primary transition-transform duration-150 motion-safe:group-hover:scale-110 motion-reduce:transition-none"
              aria-hidden="true"
            />
            <span>{audioUnlocked ? t("AUDIO_DISABLE") : t("AUDIO_ENABLE")}</span>
          </span>
          <span
            className={cn(
              "shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold",
              readiness === "ready"
                ? "bg-tonal-ok-soft text-tonal-on-ok-soft"
                : "bg-amber-500/15 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300",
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
          className="group flex min-h-11 w-full cursor-pointer items-center gap-2.5 rounded-2xl px-3 text-sm font-medium text-foreground transition-transform duration-150 hover:bg-surface-container/80 motion-safe:active:scale-[0.98] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary dark:hover:bg-surface-container-high md:min-h-10"
        >
          <Monitor
            className="h-4 w-4 text-tonal-primary transition-transform duration-150 motion-safe:group-hover:scale-110 motion-reduce:transition-none"
            aria-hidden="true"
          />
          <span>{t("ENTER_SAVER_MODE")}</span>
        </button>
      </div>

      {/* Section 3: Appearance */}
      <div className="flex items-center justify-between gap-2 rounded-2xl bg-surface-container/75 px-3 py-2 ring-1 ring-foreground/[0.04] dark:bg-surface-container-high/90 dark:ring-white/[0.06]">
        <span className="text-[13px] font-medium text-foreground">{t("THEME_LABEL")}</span>
        <div
          role="radiogroup"
          aria-label={t("THEME_LABEL")}
          className="relative inline-flex items-center rounded-full bg-foreground/[0.06] p-1 dark:bg-black/30"
        >
          {(
            [
              {
                value: "light",
                label: isEn ? "Light" : "淺色",
                Icon: Sun,
              },
              {
                value: "dark",
                label: isEn ? "Dark" : "深色",
                Icon: Moon,
              },
            ] as const
          ).map(({ value, label, Icon }) => {
            const isSelected = themeMounted && activeThemeMode === value;
            return (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={isSelected}
                tabIndex={isSelected || (!themeMounted && value === "light") ? 0 : -1}
                onKeyDown={(event) => {
                  const { key, currentTarget } = event;

                  if (
                    !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(key)
                  ) return;

                  const radios = Array.from(
                    currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>(
                      '[role="radio"]',
                    ) ?? [],
                  );

                  if (radios.length < 2) return;

                  const index = radios.indexOf(currentTarget);
                  const next =
                    key === "Home"
                      ? 0
                      : key === "End"
                        ? radios.length - 1
                        : (index +
                            (key === "ArrowLeft" || key === "ArrowUp" ? -1 : 1) +
                            radios.length) %
                          radios.length;

                  event.preventDefault();
                  event.stopPropagation();
                  radios[next]?.focus({ preventScroll: true });
                  radios[next]?.click();
                }}
                onClick={() => {
                  triggerHaptic(8);
                  setTheme(value);
                }}
                className={cn(
                  "relative inline-flex min-h-11 min-w-11 cursor-pointer select-none items-center justify-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-opacity duration-150 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary md:min-h-8",
                  isSelected
                    ? "text-foreground"
                    : "text-fg-secondary hover:text-foreground",
                )}
              >
                {isSelected && (
                  <m.span
                    layoutId={`${isMobile ? "mobile" : "desktop"}-menu-theme-pill`}
                    transition={
                      prefersReducedMotion ? { duration: 0 } : M3_SPRING_FAST_SPATIAL
                    }
                    className="absolute inset-0 rounded-full bg-white shadow-[0_1px_3px_rgba(37,30,25,0.12)] ring-1 ring-foreground/[0.06] dark:bg-surface-container dark:ring-white/[0.10] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
                  />
                )}
                <span className="relative z-10 inline-flex items-center gap-1.5">
                  <Icon
                    className={cn(
                      "h-3.5 w-3.5 shrink-0",
                      isSelected && "text-tonal-primary",
                    )}
                    aria-hidden="true"
                  />
                  <span>{label}</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Section 4: Navigation */}
      <div className="flex flex-col gap-0.5 border-t border-foreground/[0.07] pt-2 dark:border-white/[0.08]">
        <Link
          href="/admin?tab=props"
          onClick={(e) => {
            closeMenus();
            setAdminTab("props");
            window.dispatchEvent(new CustomEvent("admin-tab-change", { detail: "props" }));
            if (pathname === "/admin") {
              e.preventDefault();
              window.history.pushState(null, "", "/admin?tab=props");
            }
          }}
          className={cn(
            "group flex min-h-11 w-full items-center gap-2.5 rounded-2xl px-3 text-sm font-medium transition-transform duration-150 motion-safe:active:scale-[0.98] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary md:min-h-10",
            pathname === "/admin" && adminTab === "props"
              ? "bg-tonal-primary-soft/70 text-tonal-on-primary-soft"
              : "text-foreground hover:bg-surface-container/80 dark:hover:bg-surface-container-high",
          )}
        >
          <Package2
            className="h-4 w-4 shrink-0 text-tonal-primary transition-transform duration-150 motion-safe:group-hover:scale-110 motion-reduce:transition-none"
            aria-hidden="true"
          />
          <span>{isEn ? "Props Overview" : "道具總覽"}</span>
        </Link>

        <Link
          href="/history"
          onClick={closeMenus}
          className={cn(
            "group flex min-h-11 w-full items-center gap-2.5 rounded-2xl px-3 text-sm font-medium transition-transform duration-150 motion-safe:active:scale-[0.98] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary md:min-h-10",
            pathname === "/history"
              ? "bg-tonal-primary-soft/70 text-tonal-on-primary-soft"
              : "text-foreground hover:bg-surface-container/80 dark:hover:bg-surface-container-high",
          )}
        >
          <History
            className="h-4 w-4 shrink-0 text-tonal-primary transition-transform duration-150 motion-safe:group-hover:scale-110 motion-reduce:transition-none"
            aria-hidden="true"
          />
          <span>{isEn ? "Recent Activity" : "近期異動紀錄"}</span>
        </Link>

        <Link
          href="/settings"
          prefetch={true}
          data-feedback-action="nav-settings"
          onClick={(e) => {
            closeMenus();
            if (pathname === "/settings") {
              e.preventDefault();
              window.history.pushState(null, "", "/settings");
              window.dispatchEvent(new PopStateEvent("popstate"));
            }
          }}
          className={cn(
            "group flex min-h-11 w-full items-center gap-2.5 rounded-2xl px-3 text-sm font-medium transition-transform duration-150 motion-safe:active:scale-[0.98] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary md:min-h-10",
            pathname === "/settings"
              ? "bg-tonal-primary-soft/70 text-tonal-on-primary-soft"
              : "text-foreground hover:bg-surface-container/80 dark:hover:bg-surface-container-high",
          )}
        >
          <Settings
            className="h-4 w-4 shrink-0 text-tonal-primary transition-transform duration-150 motion-safe:group-hover:scale-110 motion-reduce:transition-none"
            aria-hidden="true"
          />
          <span>{t("SETTINGS")}</span>
        </Link>

        <Link
          href="/feedback"
          onClick={closeMenus}
          className={cn(
            "group flex min-h-11 w-full items-center gap-2.5 rounded-2xl px-3 text-sm font-medium transition-transform duration-150 motion-safe:active:scale-[0.98] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary md:min-h-10",
            pathname === "/feedback"
              ? "bg-tonal-primary-soft/70 text-tonal-on-primary-soft"
              : "text-foreground hover:bg-surface-container/80 dark:hover:bg-surface-container-high",
          )}
        >
          <MessageSquareWarning
            className="h-4 w-4 shrink-0 text-tonal-primary transition-transform duration-150 motion-safe:group-hover:scale-110 motion-reduce:transition-none"
            aria-hidden="true"
          />
          <span>{isEn ? "Report Issue" : "回報網站問題"}</span>
        </Link>

        <button
          type="button"
          onClick={() => {
            triggerHaptic(8);
            setMascotEnabled(!mascotEnabled);
          }}
          aria-pressed={mascotEnabled}
          className="group flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-2xl px-3 text-sm font-medium text-foreground transition-transform duration-150 hover:bg-surface-container/80 motion-safe:active:scale-[0.98] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary dark:hover:bg-surface-container-high md:min-h-10"
        >
          <span className="inline-flex items-center gap-2.5">
            <Flame
              className={cn(
                "h-4 w-4 shrink-0 transition-transform duration-150 motion-safe:group-hover:scale-110 motion-reduce:transition-none",
                mascotEnabled ? "text-tonal-primary" : "text-muted-foreground",
              )}
              aria-hidden="true"
            />
            <span>{isEn ? "Camp Companion" : "營隊夥伴"}</span>
          </span>
          <span
            className={cn(
              "shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold",
              mascotEnabled
                ? "bg-tonal-primary-soft text-tonal-on-primary-soft"
                : "bg-surface-container-high text-muted-foreground",
            )}
          >
            {mascotEnabled ? (isEn ? "On" : "開啟") : (isEn ? "Off" : "關閉")}
          </span>
        </button>

        {showAndroidApkAction && (
          <button
            type="button"
            onClick={() => {
              triggerHaptic(8);
              closeMenus();
              window.dispatchEvent(new CustomEvent(OPEN_ANDROID_INSTALL_PROMPT_EVENT));
            }}
            className="group flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 rounded-2xl px-3 text-sm font-medium text-foreground transition-transform duration-150 hover:bg-surface-container/80 motion-safe:active:scale-[0.98] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary dark:hover:bg-surface-container-high md:min-h-10"
          >
            <span className="inline-flex items-center gap-2.5">
              <Smartphone
                className="h-4 w-4 shrink-0 text-tonal-primary transition-transform duration-150 motion-safe:group-hover:scale-110 motion-reduce:transition-none"
                aria-hidden="true"
              />
              <span>{isEn ? "Install Android App" : "下載 Android App"}</span>
            </span>
            <span className="shrink-0 rounded-full bg-tonal-ok-soft px-2 py-0.5 text-xs font-semibold text-tonal-on-ok-soft">
              APK
            </span>
          </button>
        )}
      </div>
    </div>
  );

  const hasStickySubbar =
    pathname === "/plans" || (pathname === "/admin" && adminTab === "props");

  return (
    <>
      {/* ── 1. TOP PROGRESSIVE FROSTED MIST & HEADER (M3 Small Top App Bar: 56px mobile / 60px desktop) ── */}
      <div
        aria-hidden="true"
        className={cn(
          "no-print pointer-events-none fixed inset-x-0 top-0 z-[39] transition-opacity duration-200 motion-reduce:transition-none",
          hasStickySubbar
            ? "h-[calc(3.5rem+env(safe-area-inset-top))] md:h-[calc(3.75rem+env(safe-area-inset-top))] bg-background/90 backdrop-blur-md"
            : "edge-mist-top h-[calc(4.5rem+env(safe-area-inset-top))] md:h-[calc(5rem+env(safe-area-inset-top))]",
          isPlanDetail
            ? "opacity-0"
            : hasStickySubbar
              ? "opacity-100"
              : isScrolled
                ? "opacity-100"
                : pathname === "/"
                  ? "opacity-65"
                  : "opacity-90",
        )}
      />
      <header
        aria-hidden={isPlanDetail || undefined}
        inert={isPlanDetail || undefined}
        className={cn(
          "no-print pointer-events-none fixed left-0 top-0 w-full px-4 pt-[env(safe-area-inset-top)] sm:px-8 transition-[transform,opacity] duration-200 ease-camp-enter motion-reduce:transition-none",
          isPlanDetail ? "z-0 opacity-0 -translate-y-4" : "z-40 opacity-100 translate-y-0",
        )}
      >
        <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-3 md:h-[60px]">
          {/* Left: Brand logo & stronger wordmark */}
          <div className={isPlanDetail ? "pointer-events-none" : "pointer-events-auto"}>
            <Link
              href="/"
              className="group flex min-h-11 items-center gap-2.5 rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
            >
              <div
                data-splash-target
                className="relative h-8 w-8 shrink-0 overflow-hidden rounded-full bg-surface-container p-0.5 transition-transform duration-150 motion-safe:group-hover:scale-105 motion-reduce:transition-none"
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
                {isEn ? "NTUT CD" : "北科崇德"}
              </span>
            </Link>
          </div>

          {/* Right: Collaborators, Admin Lock Pill, System Menu */}
          <div className={cn("flex items-center gap-2", isPlanDetail ? "pointer-events-none" : "pointer-events-auto")}>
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

            {(pathname === "/admin" || pathname === "/schedule") && lockVisible && lockOnToggle && (
              <LockTogglePill
                isLocked={lockIsLocked}
                onToggle={lockOnToggle}
                testId={pathname === "/schedule" ? "schedule-lock-toggle" : "admin-lock-toggle"}
              />
            )}

            {/* Desktop System Menu (Radix Dropdown) */}
            <div className="hidden md:block">
              <DropdownMenu
                modal={false}
                open={isDesktopMenuOpen}
                onOpenChange={(open) => {
                  setIsDesktopMenuOpen(open);
                  if (!open) setIsCampSwitcherExpanded(false);
                }}
              >
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label="System Menu"
                    aria-expanded={isDesktopMenuOpen}
                    onMouseEnter={() => setIsMenuHovered(true)}
                    onMouseLeave={() => setIsMenuHovered(false)}
                    className={menuButtonClass(isDesktopMenuOpen)}
                  >
                    <MenuGlyph open={isDesktopMenuOpen} hovered={isMenuHovered} />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="end"
                  sideOffset={10}
                  className="w-[316px] origin-top-right rounded-[26px] border-0 bg-[#FAF8F5]/[0.98] p-3 ring-1 ring-foreground/[0.08] shadow-[inset_0_1px_0_rgba(255,255,255,0.85),0_20px_52px_-16px_rgba(37,30,25,0.22)] backdrop-blur-xl data-[state=open]:duration-200 data-[state=closed]:duration-150 dark:bg-[#161B1E]/[0.97] dark:ring-1 dark:ring-white/[0.09] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.10),0_24px_56px_-14px_rgba(0,0,0,0.75)]"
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
        onClose={() => {
          setIsMobileMenuOpen(false);
          setIsCampSwitcherExpanded(false);
        }}
        ariaLabel={t("SETTINGS")}
        className="bg-[#FAF8F5]/[0.98] dark:bg-[#161B1E]/[0.97] backdrop-blur-xl ring-1 ring-foreground/[0.08] dark:ring-white/[0.09]"
      >
        <div className="pb-8">
          <div className="mb-2 flex items-center justify-between px-1">
            <span className="text-xs font-semibold text-muted-foreground">{t("SETTINGS")}</span>
            <button
              type="button"
              onClick={() => {
                triggerHaptic(6);
                setIsMobileMenuOpen(false);
                setIsCampSwitcherExpanded(false);
              }}
              aria-label={isEn ? "Close menu" : "關閉選單"}
              className="inline-flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full bg-surface-container text-foreground hover:bg-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
          {renderMenuBody(true)}
        </div>
      </BottomSheet>

      {/* ── 2A. MOBILE BOTTOM BAR ── */}
      <MobileFloatingDock
        navItems={MOBILE_NAV_ITEMS}
        isItemActive={isItemActive}
        onNavClick={handleNavClick}
        isPlanDetail={isPlanDetail}
        isNavbarVisible={isNavbarVisible}
        audioUnlocked={audioUnlocked}
        onToggleAudio={toggleAudioUnlock}
      />

      {/* ── 2B. DESKTOP BOTTOM FLOATING DOCK (smooth exit/enter for Plan Editor) ── */}
      <AnimatePresence initial={false}>
      {!isPlanDetail && (
        <m.div
          key="desktop-dock-mist"
          aria-hidden="true"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={
            prefersReducedMotion
              ? { duration: 0 }
              : { duration: 0.18, ease: [0.22, 1, 0.36, 1] }
          }
          className="no-print edge-mist-bottom pointer-events-none fixed bottom-0 inset-x-0 z-40 hidden h-28 md:block"
        />
      )}
      {!isPlanDetail && (
      <m.div
        key="desktop-dock-wrapper"
        initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 24, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: 24, scale: 0.97 }}
        transition={
          prefersReducedMotion
            ? { duration: 0 }
            : { duration: 0.2, ease: [0.22, 1, 0.36, 1] }
        }
        className="pointer-events-none fixed bottom-6 inset-x-0 z-50 hidden justify-center md:flex"
      >
        <div className="pointer-events-auto">
        <div
          ref={desktopSubmenuContainerRef}
          className="relative"
          onMouseLeave={handleMouseLeave}
          onBlur={(e) => {
            if (
              activeSubmenu === "plans" &&
              e.relatedTarget &&
              !desktopSubmenuContainerRef.current?.contains(e.relatedTarget as Node)
            ) {
              setActiveSubmenu(null);
            }
          }}
        >
          <AnimatePresence>
            {activeSubmenu === "plans" && (
              <m.div
                id="desktop-plans-submenu"
                role="region"
                aria-label={language === "zh" ? "教案組別選單" : "Plan groups menu"}
                initial={prefersReducedMotion ? { opacity: 0, x: "-50%" } : { opacity: 0, y: 8, x: "-50%", scale: 0.96 }}
                animate={{ opacity: 1, y: 0, x: "-50%", scale: 1 }}
                exit={prefersReducedMotion ? { opacity: 0, x: "-50%" } : { opacity: 0, y: 8, x: "-50%", scale: 0.96 }}
                transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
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
                        className="group flex min-h-11 flex-col justify-between rounded-xl bg-surface-container-high p-3 hover:bg-surface-container-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary focus-visible:ring-offset-2"
                      >
                        <div className="flex items-center gap-2">
                          <span
                            className="h-2 w-2 shrink-0 rounded-full"
                            style={{ backgroundColor: badgeParams.uiBg }}
                            aria-hidden="true"
                          />
                          <span className="truncate text-xs font-semibold text-foreground group-hover:text-tonal-primary group-focus-visible:text-tonal-primary">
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
              </m.div>
            )}
          </AnimatePresence>

          <nav
            data-ember-perch="dock"
            className="glass-pill flex items-center gap-1 rounded-full border border-hairline-light p-1.5 shadow-[0_20px_50px_rgba(0,0,0,0.22)] dark:shadow-[0_20px_50px_rgba(0,0,0,0.6)] sm:gap-1.5"
          >
            {DESKTOP_NAV_ITEMS.map((item) => {
              const active = isItemActive(item);
              const Icon = item.icon;
              const linkClass = cn(
                "inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3.5 py-2 text-xs font-medium transition-transform duration-150 motion-reduce:transition-none",
                active || (item.key === "plans" && activeSubmenu === "plans")
                  ? "bg-tonal-primary-soft font-semibold text-tonal-on-primary-soft"
                  : "text-fg-secondary hover:bg-foreground/[0.06] hover:text-foreground",
              );

              if (item.key === "plans") {
                const isPlansSubmenuOpen = activeSubmenu === "plans";
                return (
                  <div
                    key={item.key}
                    className={cn(
                      "relative inline-flex shrink-0 items-center whitespace-nowrap rounded-full transition-transform duration-150 motion-reduce:transition-none",
                      active || isPlansSubmenuOpen
                        ? "bg-tonal-primary-soft font-semibold text-tonal-on-primary-soft"
                        : "text-fg-secondary hover:bg-foreground/[0.06] hover:text-foreground",
                    )}
                    onMouseEnter={() => handleMouseEnter("plans")}
                  >
                    <Link
                      href={item.href}
                      aria-current={active ? "page" : undefined}
                      prefetch={true}
                      data-feedback-action="nav-plans"
                      onClick={(e) => handleNavClick(e, item.href)}
                      className="inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-l-full py-2 pl-3.5 pr-1 text-xs font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>{t(item.labelKey)}</span>
                    </Link>
                    <button
                      ref={plansSubmenuToggleRef}
                      type="button"
                      aria-label={language === "zh" ? "切換教案組別選單" : "Toggle plan groups menu"}
                      aria-expanded={isPlansSubmenuOpen}
                      aria-controls="desktop-plans-submenu"
                      onClick={() => {
                        if (activeSubmenu === "plans" && plansOpenedByHoverRef.current) {
                          plansOpenedByHoverRef.current = false;
                          return;
                        }
                        plansOpenedByHoverRef.current = false;
                        setActiveSubmenu((prev) => (prev === "plans" ? null : "plans"));
                      }}
                      className="inline-flex h-8 w-6 shrink-0 cursor-pointer items-center justify-center rounded-r-full pr-1.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
                    >
                      <ChevronUp
                        className={cn(
                          "h-3 w-3 transition-transform duration-200 motion-reduce:transition-none",
                          isPlansSubmenuOpen
                            ? "rotate-180 text-tonal-primary opacity-100"
                            : "opacity-70",
                        )}
                        aria-hidden="true"
                      />
                    </button>
                  </div>
                );
              }

              return (
                <Link
                  key={item.key}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  prefetch={true}
                  data-feedback-action={`nav-${item.key}`}
                  onClick={(e) => handleNavClick(e, item.href, item.adminTab)}
                  className={linkClass}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{t(item.labelKey)}</span>
                </Link>
              );
            })}
          </nav>
        </div>
        </div>
      </m.div>
      )}
      </AnimatePresence>
    </>
  );
}
