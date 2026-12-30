"use client"

import React from "react";
import dynamic from "next/dynamic";
import { Toaster } from "@/components/ui/toaster";
import { usePlanNavigation } from "@/hooks/use-plans";
import { useAuth } from "@/lib/auth-context";
import { usePathname } from "next/navigation";
import { RefreshCw, Sparkles, X } from "lucide-react";
import { AnimatePresence, m, useReducedMotion } from "framer-motion";
import { useToast } from "@/hooks/use-toast";
import { TransparentNavbar } from "@/components/TransparentNavbar";
import { TimerAlarmHost } from "@/components/TimerAlarmHost";
import { InAppBrowserBanner, ExternalBrowserRedirector } from "@/components/InAppBrowserBanner";
import { PwaInstallPrompt } from "@/components/PwaInstallPrompt";
import { ApkUpdatePrompt } from "@/components/ApkUpdatePrompt";
import { useTranslation } from "@/lib/i18n-context";
import { cn } from "@/lib/utils";
import { accessibleCamps } from "@/lib/camp-access";
import { dismissSplash } from "@/lib/splash";
import { LogoLoader } from "@/components/LogoLoader";
import { CollectionLoadError } from "@/components/CollectionLoadError";

const EmberMascotHost = dynamic(
  () =>
    import("@/components/mascot/EmberMascotHost").then((mod) => ({
      default: mod.EmberMascotHost,
    })),
  { ssr: false },
);

/** Routes that should NOT render the navbar */
const AUTH_ROUTES = ["/login"];

/**
 * AppShell — Global layout wrapper with transparent navbar.
 * Navbar is ALWAYS visible except on auth pages.
 */
export function AppShell({ children }: { children: React.ReactNode }) {
  const { isLoading: isAuthLoading } = useAuth();
  const pathname = usePathname();
  const isAuthPage = AUTH_ROUTES.some((r) => pathname.startsWith(r));

  // 登入頁一掛上就能用；其他頁由 AppShellInternal 在資料載入後收掉啟動畫面
  React.useEffect(() => {
    if (isAuthPage) dismissSplash();
  }, [isAuthPage]);

  // Auth pages get a clean, navbar-free shell
  if (isAuthPage) {
    return (
      <>
        <ExternalBrowserRedirector />
        {children}
        <Toaster />
      </>
    );
  }

  return (
    <>
      <ExternalBrowserRedirector />
      {/* 全站響鈴。放在這裡（而不是 AppShellInternal 裡面）有兩個理由：
          auth 頁已經在上面被 return 掉了，所以登入畫面不會響；
          而它在 AppShellInternal 的載入 early return 之上，所以還在轉圈的
          裝置照樣會響。 */}
      <TimerAlarmHost />
      <AppShellInternal>{children}</AppShellInternal>
      {/* Toaster 也必須在 early return 之上。
          原本它在 AppShellInternal 的**最後面**，所以只要那邊還在
          `isAuthLoading || planData.isLoading` 的轉圈分支，整個 toast 容器就
          不存在 —— 這段時間跳出來的提示會靜靜地消失在 use-toast 的 store 裡。
          實測在 /plans 上就是這樣：響鈴真的觸發了（去重紀錄有 timeup），
          但使用者一個字都沒看到。響鈴要「停在任何一頁都看得到」，
          容器就不能跟著載入狀態忽隱忽現。 */}
      <Toaster />
    </>
  );
}

/** Internal shell with transparent navbar — only rendered on non-auth pages */
function AppShellInternal({ children }: { children: React.ReactNode }) {
  const { isLoading: isAuthLoading, role } = useAuth();
  const planData = usePlanNavigation();
  const pathname = usePathname();
  const { toast } = useToast();
  const { t } = useTranslation();
  const prefersReducedMotion = useReducedMotion();
  const [hasVersionUpdate, setHasVersionUpdate] = React.useState(false);
  const [latestVersion, setLatestVersion] = React.useState<string | null>(null);
  const [isUpdateDismissed, setIsUpdateDismissed] = React.useState(false);
  const [isReloading, setIsReloading] = React.useState(false);

  const isPlanDetailRoute = /^\/plans\/[^/]+$/.test(pathname);

  const handleApplyUpdate = () => {
    if (isPlanDetailRoute) {
      const confirmed = window.confirm(
        "重新整理將套用新版本。若教案剛編輯完尚未同步，建議先確認已儲存後再重新整理。確定要立即更新嗎？",
      );
      if (!confirmed) return;
    }
    setIsReloading(true);
    if (!("serviceWorker" in navigator)) {
      window.location.reload();
      return;
    }
    let reloaded = false;
    const onControllerChange = () => {
      reloadOnce();
    };
    const reloadOnce = () => {
      if (reloaded) return;
      reloaded = true;
      window.clearTimeout(fallbackTimer);
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);
    const fallbackTimer = window.setTimeout(reloadOnce, 3000);
    navigator.serviceWorker
      .getRegistration()
      .then((reg) => {
        if (reg?.waiting) {
          reg.waiting.postMessage({ type: "SKIP_WAITING" });
        } else {
          reloadOnce();
        }
      })
      .catch(() => {
        reloadOnce();
      });
  };

  // 停在一個已被鎖定的專案上時，說明發生了什麼事。
  //
  // ⚠️ 這裡**只負責提示**，不負責把人帶走。之前的作法是 router.push("/")，
  //    但那沒有動到 activeCampId —— 專案還是鎖定的那一個，於是每進一頁就
  //    再被踢回首頁一次，連「系統設定 > 工作區」都進不去，人就卡死在裡面
  //    （issue #9）。真正的修正是換掉活躍專案，那由 plans-context 負責；
  //    換成功之後這個 effect 的條件自然不再成立，提示也只會跳一次。
  React.useEffect(() => {
    if (isAuthLoading || role !== 'crew' || !planData.activeCampId) return;
    const activeCamp = planData.camps.find(c => c.id === planData.activeCampId);
    if (!activeCamp?.isLocked) return;
    toast({
      title: t('PROJECT_LOCKED_TITLE'),
      description: t(accessibleCamps(planData.camps, role).length ? 'PROJECT_LOCKED_SWITCHED_DESC' : 'NO_ACCESSIBLE_PROJECTS_DESC'),
      variant: "destructive"
    });
  }, [role, planData.activeCampId, planData.camps, isAuthLoading, toast, t]);

  React.useEffect(() => {
    if (process.env.NODE_ENV !== 'production') {
      return;
    }

    let isMounted = true;

    const markUpdateAvailable = () => {
      if (!isMounted) return;
      setHasVersionUpdate(true);
    };

    const currentBuildId = process.env.NEXT_PUBLIC_BUILD_ID || 'dev';

    const checkVersion = async () => {
      try {
        const res = await fetch('/api/version', { cache: 'no-store' });
        if (!res.ok) return;
        const contentLength = res.headers.get('content-length');
        if (contentLength === '0') return;
        const data = await res.json();
        const latestBuildId = String(data?.buildId || '');
        if (latestBuildId && latestBuildId !== currentBuildId) {
          if (isMounted && typeof data?.version === 'string' && data.version) {
            setLatestVersion(data.version);
          }
          markUpdateAvailable();
        }
      } catch {
        // Silent fail: version check should never block app usage.
      }
    };

    checkVersion();
    const intervalId = window.setInterval(checkVersion, 5 * 60 * 1000);

    let removeControllerListener: (() => void) | undefined;

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.getRegistration().then((registration) => {
        if (!registration) return;

        if (registration.waiting) {
          markUpdateAvailable();
        }

        registration.addEventListener('updatefound', () => {
          const installing = registration.installing;
          if (!installing) return;

          installing.addEventListener('statechange', () => {
            if (installing.state === 'installed' && navigator.serviceWorker.controller) {
              markUpdateAvailable();
            }
          });
        });
      });

      const onControllerChange = () => markUpdateAvailable();
      navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);
      removeControllerListener = () => navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
    }

    return () => {
      isMounted = false;
      window.clearInterval(intervalId);
      if (removeControllerListener) removeControllerListener();
    };
  }, []);

  const failedResource = planData.campsError
    ? "camps"
    : pathname !== "/plans" && planData.plansError
      ? "plans"
      : planData.tablesError
        ? "tables"
        : null;

  const isBooting =
    isAuthLoading || (!failedResource && planData.isLoading);

  React.useEffect(() => {
    if (!isBooting) dismissSplash();
  }, [isBooting]);

  if (isBooting) {
    return <LogoLoader page />;
  }

  if (failedResource) {
    return <CollectionLoadError resource={failedResource} page />;
  }

  const showTopAtmosphere = pathname !== "/" && !pathname.startsWith("/plans/");

  return (
    <div
      className="w-full bg-background text-foreground font-sans min-h-[100dvh] flex flex-col relative"
    >
      {/* Top warm atmosphere glow — kept mounted so it fades smoothly into /plans/[id] */}
      <div
        aria-hidden="true"
        className={cn(
          "no-print pointer-events-none absolute inset-x-0 top-0 h-[360px] bg-no-repeat bg-top bg-[length:100%_360px] bg-[radial-gradient(ellipse_75%_60%_at_50%_-20%,rgba(194,65,12,0.06),transparent_72%)] dark:bg-[radial-gradient(ellipse_68%_55%_at_50%_-18%,rgba(255,181,138,0.12),transparent_70%)] transition-opacity duration-200 motion-reduce:transition-none",
          showTopAtmosphere ? "opacity-100" : "opacity-0",
        )}
      />

      {/* Fluid Glass Minimalist Top Header & Floating Bottom Capsule Nav */}
      <TransparentNavbar groups={planData.groups} />

      <AnimatePresence>
        {hasVersionUpdate && !isUpdateDismissed && (
          <m.div
            initial={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={prefersReducedMotion ? { opacity: 0 } : { opacity: 0, y: -12, scale: 0.98 }}
            transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.22, ease: "easeOut" }}
            role="status"
            aria-live="polite"
            className="pointer-events-none fixed inset-x-3 z-[70] sm:inset-x-6"
            style={{ top: "calc(4.25rem + env(safe-area-inset-top))" }}
          >
            <div className="pointer-events-auto mx-auto flex max-w-lg items-center gap-3 rounded-[24px] border border-orange-500/25 bg-[#FAF8F5]/95 px-3.5 py-2.5 shadow-[0_12px_36px_rgba(0,0,0,0.12)] backdrop-blur-xl dark:bg-[#161B1E]/95 dark:shadow-[0_12px_36px_rgba(0,0,0,0.45)] sm:px-4 sm:py-3">
              <div className="relative flex size-9 shrink-0 items-center justify-center rounded-xl bg-orange-500/[0.12] text-orange-600 dark:text-orange-400">
                <Sparkles className="size-4" aria-hidden="true" />
                <span className="absolute -right-0.5 -top-0.5 size-2 rounded-full bg-orange-500 ring-2 ring-white dark:ring-[#14191C]" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <p className="truncate text-xs font-semibold text-foreground sm:text-sm">
                    有新版本可用
                  </p>
                  {latestVersion && (
                    <span className="shrink-0 rounded-md bg-orange-500/10 px-1.5 py-0.5 text-xs font-semibold tabular-nums text-orange-800 dark:text-orange-400">
                      v{latestVersion}
                    </span>
                  )}
                </div>
                <p className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                  {t('UPDATE_AVAILABLE_DESC')}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  disabled={isReloading}
                  onClick={handleApplyUpdate}
                  className="inline-flex min-h-11 items-center gap-1.5 rounded-full bg-tonal-primary px-4 py-2 text-xs font-semibold text-tonal-on-primary transition-transform duration-150 ease-camp-enter hover:bg-tonal-primary/90 motion-safe:active:scale-[0.98] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary focus-visible:ring-offset-2 disabled:opacity-70 sm:min-h-9"
                >
                  <RefreshCw className={cn("size-3.5", isReloading && "animate-spin")} aria-hidden="true" />
                  {isReloading ? "更新中…" : t('REFRESH_NOW')}
                </button>
                <button
                  type="button"
                  aria-label="稍後再說"
                  onClick={() => setIsUpdateDismissed(true)}
                  className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-muted-foreground hover:bg-stone-100 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary dark:hover:bg-white/10 sm:min-h-8 sm:min-w-8"
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          </m.div>
        )}
      </AnimatePresence>

      <InAppBrowserBanner variant="floating" />
      <PwaInstallPrompt suppressed={isPlanDetailRoute || (hasVersionUpdate && !isUpdateDismissed)} />
      <ApkUpdatePrompt suppressed={isPlanDetailRoute || (hasVersionUpdate && !isUpdateDismissed)} />

      {/* Main Content Area — pb-28 on desktop / non-editor mobile for Fluid Glass bottom dock clearance */}
      <main
        className={cn(
          "flex-1 min-w-0 w-full overflow-x-clip relative",
          isPlanDetailRoute
  ? "pb-0"
  : "pb-[calc(7rem+env(safe-area-inset-bottom))] md:pb-28",
        )}
      >
        {children}
      </main>

      <EmberMascotHost />

    </div>
  );
}
