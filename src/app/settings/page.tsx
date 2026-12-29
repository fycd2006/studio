"use client";

import React, { useEffect, useState, useSyncExternalStore } from "react";
import dynamic from "next/dynamic";
import { m, useReducedMotion } from "framer-motion";
import { M3_SPRING_DEFAULT_SPATIAL } from "@/lib/m3-motion";
import { useAuth } from "@/lib/auth-context";
import { withPersonnelNames } from "@/lib/plan-personnel";
import { usePlans } from "@/hooks/use-plans";
import { useTheme } from "next-themes";
import { useTranslation } from "@/lib/i18n-context";
import {
  User,
  Layout,
  LogOut,
  ShieldAlert,
  SlidersHorizontal,
  Clock,
  MessageSquareWarning,
  ChevronRight,
  ArrowLeft,
  Check,
  Download,
  ExternalLink,
  ShieldCheck,
  Smartphone,
  Flame,
} from "lucide-react";
import { MASCOT_CATALOG } from "@/lib/mascot/mascot-registry";
import { useMascotStore } from "@/store/mascot-store";
import { isCapacitorNative } from "@/lib/capacitor-bridge";
import {
  ANDROID_APK_DOWNLOAD_URL,
  ANDROID_APK_RELEASES_URL,
} from "@/lib/apk-download";
import { useApkUpdate } from "@/hooks/use-apk-update";
import { useToast } from "@/hooks/use-toast";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { TonalCard, TonalPillButton } from "@/components/ui/studio-primitives";
import { cn } from "@/lib/utils";
import { useSearchParams } from "next/navigation";
import { MemberSettings } from "@/components/MemberSettings";
import type { VersionHistoryEntry } from "@/data/version-history";

const WorkspaceSettings = dynamic(
  () => import("@/components/WorkspaceSettings").then((mod) => mod.WorkspaceSettings),
  { ssr: false },
);
const VersionReleaseNotes = dynamic(
  () => import("@/components/VersionReleaseNotes").then((mod) => mod.VersionReleaseNotes),
  { ssr: false },
);
const FeedbackSettings = dynamic(
  () => import("@/components/FeedbackSettings").then((mod) => mod.FeedbackSettings),
  { ssr: false },
);

type SettingsSectionId = "account" | "workspace" | "preferences" | "feedback";

// Mount ONLY desktop rail OR mobile master/detail so data-testid="settings-tab-*" stays unique.
const desktopMq = "(min-width: 768px)";
function subscribeDesktop(listener: () => void) {
  const query = window.matchMedia(desktopMq);
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}
const getIsDesktop = () => window.matchMedia(desktopMq).matches;
function useDesktopSettings(): boolean | null {
  return useSyncExternalStore(subscribeDesktop, getIsDesktop, () => null);
}

export default function SettingsPage() {
  const prefersReducedMotion = useReducedMotion();
  const isDesktop = useDesktopSettings();
  const { role, member, logout, memberNicknames, nicknameIndex } = useAuth();
  const {
    camps, activeCampId, deleteCamp, plans, tables,
    plansReady, plansError, tablesReady, tablesError,
  } = usePlans();
  const { theme, setTheme } = useTheme();
  const { language, setLanguage, t } = useTranslation();
  const { toast } = useToast();
  const searchParams = useSearchParams();

  const [activeTab, setActiveTab] = useState<SettingsSectionId>("account");
  const [mobileDetail, setMobileDetail] = useState<SettingsSectionId | null>(null);
  const previousDetail = React.useRef<SettingsSectionId | null>(null);
  const detailTitleRef = React.useRef<HTMLHeadingElement>(null);
  const mobileTabRefs = React.useRef<
    Partial<Record<SettingsSectionId, HTMLButtonElement | null>>
  >({});

  useEffect(() => {
    if (isDesktop !== false) return;

    const previous = previousDetail.current;
    previousDetail.current = mobileDetail;

    if (mobileDetail && mobileDetail !== previous) {
      if (searchParams.get("createProject") !== "1") {
        detailTitleRef.current?.focus();
      }
    } else if (!mobileDetail && previous) {
      mobileTabRefs.current[previous]?.focus();
    }
  }, [isDesktop, mobileDetail, searchParams]);
  const [isAddingProject, setIsAddingProject] = useState(false);

  const [isVersionHistoryOpen, setIsVersionHistoryOpen] = useState(false);
  const [versionHistory, setVersionHistory] = useState<VersionHistoryEntry[]>([]);
  const [currentVersion, setCurrentVersion] = useState(
    process.env.NEXT_PUBLIC_APP_VERSION || "dev",
  );

  const [isDangerModalOpen, setIsDangerModalOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState<false | "downloading">(false);
  const [deleteInput, setDeleteInput] = useState("");
  React.useLayoutEffect(() => {
    setDeleteInput("");
  }, [activeCampId]);
  const deletionBusyRef = React.useRef(false);
  const deletionNoticeRef = React.useRef(false);
  const pendingPopStateSyncRef = React.useRef(false);
  const [isNativeAndroidApp, setIsNativeAndroidApp] = useState(false);
  const apkUpdate = useApkUpdate();
  const showApkDownload = !isNativeAndroidApp || apkUpdate !== null;
  const mascotEnabled = useMascotStore((s) => s.enabled);
  const selectedMascotId = useMascotStore((s) => s.selectedMascotId);
  const setMascotEnabled = useMascotStore((s) => s.setEnabled);
  const setSelectedMascotId = useMascotStore((s) => s.setSelectedMascotId);
  const hydrateMascotPreferences = useMascotStore((s) => s.hydratePreferences);

  useEffect(() => {
    setIsNativeAndroidApp(isCapacitorNative());
    hydrateMascotPreferences();
  }, [hydrateMascotPreferences]);

  const activeCamp = camps.find((c) => c.id === activeCampId);
  const backupSource = React.useMemo(
    () => ({ activeCamp, plans, tables, deleteCamp }),
    [activeCamp, plans, tables, deleteCamp],
  );
  const latestSource = React.useRef<typeof backupSource | null>(null);
  React.useLayoutEffect(() => {
    latestSource.current = backupSource;
    return () => { latestSource.current = null; };
  }, [backupSource]);
  const isAdmin = role === "admin";
  const syncSettingsFromLocation = React.useCallback(() => {
    const tab = new URLSearchParams(window.location.search).get("tab");
    const openDanger = tab === "danger" && isAdmin;
    setIsDangerModalOpen(openDanger);
    setIsVersionHistoryOpen(tab === "versions");
    if (!openDanger) setDeleteInput("");

    if (tab === "account" || tab === "workspace" || tab === "preferences" || tab === "feedback") {
      setActiveTab(tab);
      setMobileDetail(tab);
    } else if (!openDanger && tab !== "versions") {
      setMobileDetail(null);
    }
  }, [isAdmin]);

  const flushPendingPopStateSync = React.useCallback(() => {
    if (!pendingPopStateSyncRef.current) return;
    pendingPopStateSyncRef.current = false;
    if (window.location.pathname.replace(/\/$/, "") === "/settings") {
      syncSettingsFromLocation();
    }
  }, [syncSettingsFromLocation]);

  const finishDeletion = () => {
    deletionBusyRef.current = false;
    deletionNoticeRef.current = false;
    setIsDeleting(false);
  };
  const displayName = member?.nickname || (isAdmin ? "管理員" : "組員");
  const avatarInitials = (displayName || "?").trim().slice(0, 1).toUpperCase();

  useEffect(() => {
    if (!isVersionHistoryOpen || versionHistory.length > 0) return;
    let cancelled = false;
    void import("@/data/version-history").then(({ VERSION_HISTORY }) => {
      if (!cancelled) setVersionHistory(VERSION_HISTORY);
    });
    return () => {
      cancelled = true;
    };
  }, [isVersionHistoryOpen, versionHistory.length]);

  useEffect(() => {
    if (deletionBusyRef.current) return;
    const tab = searchParams.get("tab");
    if (tab === "account" || tab === "workspace" || tab === "preferences" || tab === "feedback") {
      setActiveTab(tab);
      setMobileDetail(tab);
    } else if (tab === "versions") {
      setIsVersionHistoryOpen(true);
    } else if (tab === "danger" && isAdmin) {
      setIsDangerModalOpen(true);
    } else if (searchParams.get("createProject") !== "1") {
      setMobileDetail(null);
    }
    if (searchParams.get("createProject") === "1") {
      setActiveTab("workspace");
      setMobileDetail("workspace");
      if (isAdmin) {
        setIsAddingProject(true);
      }
    }
  }, [searchParams, isAdmin]);

  useEffect(() => {
    const handlePopState = () => {
      if (window.location.pathname.replace(/\/$/, "") !== "/settings") return;

      if (deletionBusyRef.current && isAdmin) {
        pendingPopStateSyncRef.current = true;
        setIsDangerModalOpen(true);
        setIsVersionHistoryOpen(false);
        if (!deletionNoticeRef.current) {
          deletionNoticeRef.current = true;
          toast({
            title:
              language === "zh"
                ? "備份或刪除進行中，請稍候。"
                : "Backup or deletion in progress. Please wait.",
          });
        }
        return;
      }

      pendingPopStateSyncRef.current = false;
      syncSettingsFromLocation();
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [isAdmin, language, toast, syncSettingsFromLocation]);

  const handleSelectDesktopTab = (tab: SettingsSectionId) => {
    setActiveTab(tab);
    const params = new URLSearchParams(window.location.search);
    if (params.get("tab") !== tab) {
      window.history.replaceState(null, "", `/settings?tab=${tab}`);
    }
  };

  const handleSelectMobileTab = (tab: SettingsSectionId) => {
    setActiveTab(tab);
    setMobileDetail(tab);
    const params = new URLSearchParams(window.location.search);
    if (params.get("tab") !== tab) {
      window.history.pushState({ settingsTab: tab }, "", `/settings?tab=${tab}`);
    }
  };

  const handleMobileBack = () => {
    if (window.history.state?.settingsTab) {
      window.history.back();
      return;
    }
    setMobileDetail(null);
    window.history.replaceState(null, "", "/settings");
  };

  useEffect(() => {
    const readCurrentVersion = async () => {
      try {
        const res = await fetch("/api/version", { cache: "no-store" });
        if (!res.ok) return;
        const contentLength = res.headers.get("content-length");
        if (contentLength === "0") return;
        const data = await res.json();
        const version = String(data?.version || "").trim();
        if (version) setCurrentVersion(version);
      } catch {
        // Keep env fallback when version endpoint is unavailable.
      }
    };
    void readCurrentVersion();
  }, []);

  const sections: Array<{
    key: SettingsSectionId;
    label: string;
    icon: typeof User;
    summary: string;
  }> = [
    {
      key: "account",
      label: t("TAB_ACCOUNT"),
      icon: User,
      summary: member?.nickname || "",
    },
    {
      key: "workspace",
      label: t("TAB_WORKSPACE"),
      icon: Layout,
      summary: activeCamp?.name || "",
    },
    {
      key: "preferences",
      label: t("TAB_PREFERENCES"),
      icon: SlidersHorizontal,
      summary: `${theme === "dark" ? t("DARK_MODE") : t("LIGHT_MODE")} · ${language === "zh" ? "中文" : "EN"}`,
    },
    {
      key: "feedback",
      label: language === "zh" ? "問題回報" : "Feedback",
      icon: MessageSquareWarning,
      summary: "",
    },
  ];

  const handleConfirmDeleteProject = async () => {
    if (!activeCampId || deleteInput !== "delete" || deletionBusyRef.current) return;
    const zh = language === "zh";
    if (!activeCamp || !plansReady || !tablesReady || plansError || tablesError) {
      const failed = plansError || tablesError;
      toast({
        title: zh ? "無法備份，專案沒有刪除" : "Cannot back up. Project not deleted",
        description: failed
          ? zh
            ? "教案或闖關表讀取失敗，請重新整理後再試。"
            : "Could not load lesson plans or rotation tables. Refresh and try again."
          : zh
            ? "專案、教案或闖關表仍在載入，請稍後再試。"
            : "The project, lesson plans or rotation tables are still loading. Try again shortly.",
        variant: "destructive",
      });
      return;
    }
    deletionBusyRef.current = true;
    deletionNoticeRef.current = false;
    setIsDeleting("downloading");
    toast({
      title: language === "zh" ? "備份中" : "Backing up",
      description:
        language === "zh"
          ? "正在打包所有教案 (Word) 與清單 (Excel) 為 ZIP..."
          : "Packaging files...",
    });
    try {
      const { exportProjectBackupZip } = await import("@/lib/export-excel");
      await exportProjectBackupZip(
        activeCampId,
        activeCamp?.name || "Project",
        camps,
        plans.map((plan) => withPersonnelNames(plan, memberNicknames, nicknameIndex)),
        tables,
      );
      toast({
        title: zh ? "備份檔已建立" : "Backup created",
        description: zh ? "已啟動 ZIP 下載。" : "ZIP download started.",
      });
    } catch (e) {
      // 沒有備份就不能刪：專案刪掉後救不回來
      console.error("Backup failed", e);
      toast({
        title: language === "zh" ? "備份失敗，專案沒有刪除" : "Backup failed. Project not deleted",
        description:
          language === "zh"
            ? "所有資料都還在。請檢查網路連線後，再按一次刪除重試。"
            : "All data is still here. Check your connection, then try deleting again.",
        variant: "destructive",
      });
      finishDeletion();
      return;
    }
    let deleted = false;
    try {
      if (latestSource.current !== backupSource || !(await deleteCamp(activeCampId))) {
        throw new Error("Project changed or deletion failed");
      }
      deleted = true;
      setIsDangerModalOpen(false);
      setDeleteInput("");
    } catch {
      toast({
        title: zh ? "專案刪除失敗" : "Could not delete project",
        description: zh
          ? "請確認目前專案、備份資料與網路連線後再試。"
          : "Check the current project, backup data and connection before retrying.",
        variant: "destructive",
      });
    } finally {
      finishDeletion();
      if (deleted) flushPendingPopStateSync();
    }
  };

  const renderSectionContent = (sectionKey: SettingsSectionId) => {
    if (sectionKey === "account") {
      return <MemberSettings />;
    }
    if (sectionKey === "workspace") {
      return (
        <div className="space-y-4">
          {camps.length === 0 && !isAdmin && (
            <TonalCard className="p-5 text-sm leading-relaxed text-muted-foreground">
              <p className="font-medium text-foreground">
                {language === "zh" ? "目前尚無可用的營隊專案" : "No camp project available yet"}
              </p>
              <p className="mt-1">
                {language === "zh"
                  ? "建立營隊專案需要管理員權限，請等待管理員建立完成後重新整理頁面。"
                  : "Creating a camp project requires admin access. Please wait for an admin to create one and refresh."}
              </p>
            </TonalCard>
          )}
          <WorkspaceSettings
            initialAddingProject={isAddingProject}
            onAddingProjectHandled={() => setIsAddingProject(false)}
          />
        </div>
      );
    }
    if (sectionKey === "preferences") {
      return (
        <TonalCard className="divide-y divide-foreground/[0.08] overflow-hidden">
          <div className="space-y-3.5 px-5 py-5 sm:px-6">
            <span className="block text-sm font-medium text-foreground">{t("THEME_MODE")}</span>
            <div className="grid grid-cols-2 gap-3.5">
              <button
                type="button"
                onClick={() => setTheme("light")}
                aria-pressed={theme !== "dark"}
                className={cn(
                  "group cursor-pointer overflow-hidden rounded-2xl bg-surface-container/60 p-2 text-left transition-transform duration-150 ease-camp-enter motion-safe:active:scale-[0.98] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                  theme !== "dark"
                    ? "ring-2 ring-tonal-primary"
                    : "ring-1 ring-foreground/[0.08] hover:bg-surface-container",
                )}
              >
                <div
                  aria-hidden="true"
                  className="mb-2.5 flex h-[86px] flex-col justify-between overflow-hidden rounded-xl bg-[#F6F2EB] p-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.75)] ring-1 ring-[#251E19]/[0.06]"
                >
                  <div className="flex items-center justify-between">
                    <span className="h-2 w-10 rounded-full bg-[#251E19]/20" />
                    <span className="h-2.5 w-6 rounded-full bg-[#C2410C]" />
                  </div>
                  <div className="space-y-1.5 rounded-lg bg-white p-2 shadow-[0_1px_3px_rgba(37,30,25,0.08)]">
                    <div className="h-1.5 w-3/4 rounded-full bg-[#251E19]/20" />
                    <div className="h-px w-full bg-[#251E19]/10" />
                    <div className="h-1.5 w-1/2 rounded-full bg-[#251E19]/15" />
                  </div>
                </div>
                <div className="flex items-center justify-between px-1 pb-0.5">
                  <span
                    className={cn(
                      "text-xs font-medium",
                      theme !== "dark" ? "font-semibold text-foreground" : "text-fg-secondary",
                    )}
                  >
                    {t("LIGHT_MODE")}
                  </span>
                  {theme !== "dark" && (
                    <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-tonal-primary text-tonal-on-primary">
                      <Check className="h-2.5 w-2.5" strokeWidth={3} aria-hidden="true" />
                    </span>
                  )}
                </div>
              </button>

              <button
                type="button"
                onClick={() => setTheme("dark")}
                aria-pressed={theme === "dark"}
                className={cn(
                  "group cursor-pointer overflow-hidden rounded-2xl bg-surface-container/60 p-2 text-left transition-transform duration-150 ease-camp-enter motion-safe:active:scale-[0.98] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                  theme === "dark"
                    ? "ring-2 ring-tonal-primary"
                    : "ring-1 ring-foreground/[0.08] hover:bg-surface-container",
                )}
              >
                <div
                  aria-hidden="true"
                  className="mb-2.5 flex h-[86px] flex-col justify-between overflow-hidden rounded-xl bg-[#0B1012] p-2.5 ring-1 ring-white/[0.08]"
                  style={{
                    backgroundImage:
                      "radial-gradient(ellipse 85% 65% at 50% -10%, rgba(255,181,138,0.2), transparent 72%)",
                  }}
                >
                  <div className="flex items-center justify-between">
                    <span className="h-2 w-10 rounded-full bg-white/25" />
                    <span className="h-2.5 w-6 rounded-full bg-[#FFB58A]" />
                  </div>
                  <div className="space-y-1.5 rounded-lg border-t border-white/15 bg-[#161B1E] p-2 shadow-[0_6px_14px_rgba(0,0,0,0.45)]">
                    <div className="h-1.5 w-3/4 rounded-full bg-white/25" />
                    <div className="h-px w-full bg-white/10" />
                    <div className="h-1.5 w-1/2 rounded-full bg-white/15" />
                  </div>
                </div>
                <div className="flex items-center justify-between px-1 pb-0.5">
                  <span
                    className={cn(
                      "text-xs font-medium",
                      theme === "dark" ? "font-semibold text-foreground" : "text-fg-secondary",
                    )}
                  >
                    {t("DARK_MODE")}
                  </span>
                  {theme === "dark" && (
                    <span className="inline-flex h-4 w-4 items-center justify-center rounded-full bg-tonal-primary text-tonal-on-primary">
                      <Check className="h-2.5 w-2.5" strokeWidth={3} aria-hidden="true" />
                    </span>
                  )}
                </div>
              </button>
            </div>
          </div>

          <div className="flex items-center justify-between gap-4 px-5 py-4 sm:px-6">
            <span className="text-sm font-medium text-foreground">{t("LANGUAGE_SWITCH")}</span>
            <div className="inline-flex shrink-0 rounded-full bg-surface-container-high p-1">
              <button
                type="button"
                onClick={() => setLanguage("zh")}
                aria-pressed={language === "zh"}
                className={cn(
                  "min-h-11 min-w-11 cursor-pointer whitespace-nowrap rounded-full px-4 text-xs font-medium transition-transform duration-150 ease-camp-enter motion-safe:active:scale-[0.97] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background md:h-8 md:min-h-8 md:px-3.5",
                  language === "zh"
                    ? "bg-tonal-primary-soft font-semibold text-tonal-on-primary-soft"
                    : "text-fg-secondary hover:text-foreground",
                )}
              >
                中文
              </button>
              <button
                type="button"
                onClick={() => setLanguage("en")}
                aria-pressed={language === "en"}
                className={cn(
                  "min-h-11 min-w-11 cursor-pointer whitespace-nowrap rounded-full px-4 text-xs font-medium transition-transform duration-150 ease-camp-enter motion-safe:active:scale-[0.97] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background md:h-8 md:min-h-8 md:px-3.5",
                  language === "en"
                    ? "bg-tonal-primary-soft font-semibold text-tonal-on-primary-soft"
                    : "text-fg-secondary hover:text-foreground",
                )}
              >
                EN
              </button>
            </div>
          </div>

          <div className="space-y-4 px-5 py-5 sm:px-6" data-testid="settings-mascot-section">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-2">
                  <Flame className="h-4 w-4 shrink-0 text-tonal-primary" aria-hidden="true" />
                  <span className="text-sm font-medium text-foreground">
                    {language === "en" ? "Camp Companion" : "營隊夥伴"}
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {language === "en"
                    ? "Roams on screen and naps on the bottom dock. Slot draw remains available in Plans even when off."
                    : "在畫面上陪你逛與趴在底部導覽列休息；關閉後仍可從教案總覽開拉霸抽籤。"}
                </p>
              </div>
              <div
                data-testid="settings-mascot-toggle"
                role="group"
                aria-label={language === "en" ? "Camp Companion visibility" : "營隊夥伴顯示開關"}
                className="inline-flex shrink-0 rounded-full bg-surface-container-high p-1"
              >
                <button
                  type="button"
                  data-testid="settings-mascot-on"
                  onClick={() => setMascotEnabled(true)}
                  aria-pressed={mascotEnabled}
                  className={cn(
                    "min-h-11 min-w-11 cursor-pointer whitespace-nowrap rounded-full px-4 text-xs font-medium transition-transform duration-150 ease-camp-enter motion-safe:active:scale-[0.97] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background md:h-8 md:min-h-8 md:px-3.5",
                    mascotEnabled
                      ? "bg-tonal-primary-soft font-semibold text-tonal-on-primary-soft"
                      : "text-fg-secondary hover:text-foreground",
                  )}
                >
                  {language === "en" ? "On" : "開啟"}
                </button>
                <button
                  type="button"
                  data-testid="settings-mascot-off"
                  onClick={() => setMascotEnabled(false)}
                  aria-pressed={!mascotEnabled}
                  className={cn(
                    "min-h-11 min-w-11 cursor-pointer whitespace-nowrap rounded-full px-4 text-xs font-medium transition-transform duration-150 ease-camp-enter motion-safe:active:scale-[0.97] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background md:h-8 md:min-h-8 md:px-3.5",
                    !mascotEnabled
                      ? "bg-tonal-primary-soft font-semibold text-tonal-on-primary-soft"
                      : "text-fg-secondary hover:text-foreground",
                  )}
                >
                  {language === "en" ? "Off" : "關閉"}
                </button>
              </div>
            </div>

            <div
              role="radiogroup"
              aria-label={language === "en" ? "Select camp companion" : "選擇營隊夥伴"}
              className={cn(
                "grid grid-cols-2 gap-2.5 transition-opacity duration-200 motion-reduce:transition-none sm:grid-cols-3",
                !mascotEnabled && "pointer-events-none opacity-50",
              )}
            >
              {MASCOT_CATALOG.map((mascot) => {
                const isSelected = mascot.available && selectedMascotId === mascot.id;
                return (
                  <button
                    key={mascot.id}
                    type="button"
                    role="radio"
                    aria-checked={isSelected}
                    tabIndex={
                      isSelected ||
                      (!MASCOT_CATALOG.some(
                        (item) => item.available && item.id === selectedMascotId,
                      ) &&
                        mascot.id === MASCOT_CATALOG.find((item) => item.available)?.id)
                        ? 0
                        : -1
                    }
                    disabled={!mascot.available || !mascotEnabled}
                    data-testid={`settings-mascot-option-${mascot.id}`}
                    onKeyDown={(event) => {
                      if (event.nativeEvent.isComposing) return;
                      const keys = [
                        "ArrowRight",
                        "ArrowDown",
                        "ArrowLeft",
                        "ArrowUp",
                        "Home",
                        "End",
                      ];
                      if (!keys.includes(event.key)) return;
                      const group = event.currentTarget.closest('[role="radiogroup"]');
                      if (!group) return;
                      const options = Array.from(
                        group.querySelectorAll<HTMLButtonElement>(
                          'button[role="radio"]:not(:disabled)',
                        ),
                      );
                      if (!options.length) return;
                      event.preventDefault();
                      const current = options.indexOf(event.currentTarget);
                      const step = ["ArrowRight", "ArrowDown"].includes(event.key) ? 1 : -1;
                      const next =
                        event.key === "Home"
                          ? 0
                          : event.key === "End"
                            ? options.length - 1
                            : (current + step + options.length) % options.length;
                      options[next]?.focus();
                      options[next]?.click();
                    }}
                    onClick={() => {
                      if (mascot.available) setSelectedMascotId(mascot.id);
                    }}
                    className={cn(
                      "flex flex-col items-center gap-2 rounded-2xl bg-surface-container/60 p-3 text-center transition-transform duration-150 ease-camp-enter motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                      mascot.available
                        ? "cursor-pointer hover:bg-surface-container motion-safe:active:scale-[0.98]"
                        : "cursor-not-allowed opacity-60",
                      isSelected
                        ? "ring-2 ring-tonal-primary"
                        : "ring-1 ring-foreground/[0.08]",
                    )}
                  >
                    <div className="relative flex h-14 w-14 items-center justify-center rounded-2xl bg-surface-container-high/80">
                      {mascot.previewSrc ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={mascot.previewSrc}
                          alt={mascot.nameZh}
                          className="h-12 w-12 object-contain"
                        />
                      ) : (
                        <span
                          className="h-5 w-5 rounded-full opacity-75"
                          style={{ backgroundColor: mascot.accentHex }}
                          aria-hidden="true"
                        />
                      )}
                      {isSelected && (
                        <span className="absolute -right-1 -top-1 inline-flex h-4 w-4 items-center justify-center rounded-full bg-tonal-primary text-tonal-on-primary">
                          <Check className="h-2.5 w-2.5" strokeWidth={3} aria-hidden="true" />
                        </span>
                      )}
                    </div>
                    <div className="min-w-0 space-y-0.5">
                      <p className="truncate text-xs font-semibold text-foreground">
                        {language === "en" ? mascot.nameEn : mascot.nameZh}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {mascot.available
                          ? language === "en"
                            ? mascot.contraptionEn
                            : mascot.contraptionZh
                          : language === "en"
                            ? "Coming soon"
                            : "即將推出"}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-3 px-5 py-5 sm:px-6" data-testid="settings-android-apk">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <Smartphone className="h-4 w-4 text-tonal-primary" aria-hidden="true" />
                <span className="text-sm font-medium text-foreground">
                  {language === "en" ? "Android App (.apk)" : "Android 原生 App 下載"}
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-tonal-ok-soft px-2 py-0.5 text-xs font-semibold text-tonal-on-ok-soft">
                  <ShieldCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
                  {language === "en" ? "Official Club Build" : "社團官方自建"}
                </span>
              </div>
              {!showApkDownload ? (
                <span className="rounded-full bg-surface-container-high px-3 py-1 text-xs font-medium text-muted-foreground">
                  {language === "en" ? "Installed" : "目前已使用 App"}
                </span>
              ) : (
                <a
                  href={ANDROID_APK_DOWNLOAD_URL}
                  download={isNativeAndroidApp ? undefined : "NTUT-CD-Camp-android.apk"}
                  data-testid="settings-android-apk-download"
                  className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full bg-tonal-primary px-4 text-xs font-semibold text-tonal-on-primary transition-transform duration-150 ease-camp-enter hover:bg-tonal-primary/90 motion-safe:active:scale-[0.97] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background sm:h-9 sm:min-h-9"
                >
                  <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>{apkUpdate
                      ? language === "en" ? `Update to v${apkUpdate}` : `更新到 v${apkUpdate}`
                      : language === "en" ? "Download APK" : "下載 Android App"}</span>
                </a>
              )}
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {language === "en"
                ? "Built automatically from our public GitHub repo. Android shows a standard sideload warning because it is not distributed on Google Play—tap Download anyway, then allow installing from this source."
                : "本 App 由北科崇德營隊透過 GitHub 官方開源自動打包，支援全螢幕、頂底同色與原生 Google 登入。因未上架 Google Play，下載或安裝時若出現「可能有害／允許未知來源／Play Protect」屬正常提醒，請點選「仍要下載／仍要安裝」即可。"}
            </p>
            <a
              href={ANDROID_APK_RELEASES_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center gap-1 rounded-md text-xs font-medium text-tonal-primary hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary md:min-h-9"
            >
              <span>{language === "en" ? "View GitHub Releases" : "檢視 GitHub 開源建置版本"}</span>
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
          </div>
        </TonalCard>
      );
    }
    return <FeedbackSettings isAdmin={isAdmin} />;
  };

  const activeSectionMeta = sections.find((s) => s.key === activeTab) || sections[0];
  const mobileSectionMeta = sections.find((s) => s.key === mobileDetail) || sections[0];

  return (
    <div className="min-h-screen bg-background font-sans text-foreground selection:bg-tonal-primary/20">
      <div className="mx-auto max-w-[1040px] px-4 pb-[calc(7rem+env(safe-area-inset-bottom))] pt-20 sm:px-6 md:px-8 md:pb-28 md:pt-24">
        {isDesktop === null ? (
          <div
            className="min-h-[240px] rounded-[26px] bg-surface-container/60"
            aria-busy="true"
            aria-label={t("SETTINGS_TITLE")}
          />
        ) : isDesktop ? (
          /* ── DESKTOP: Sticky Left Rail + Focused Content Pane ── */
          <div className="grid grid-cols-[216px_minmax(0,1fr)] items-start gap-8">
            <aside className="sticky top-24 space-y-4">
              <div className="flex items-center gap-3 border-b border-foreground/[0.08] px-2 pb-3">
                <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-tonal-primary-soft text-xs font-semibold text-tonal-on-primary-soft">
                  {avatarInitials}
                </span>
                <div className="min-w-0">
                  <div className="truncate text-sm font-semibold text-foreground">{displayName}</div>
                  <div className="text-xs text-muted-foreground">{isAdmin ? "管理員" : "組員"}</div>
                </div>
              </div>

              <nav className="space-y-1" aria-label={t("SETTINGS_PANEL")}>
                {sections.map((section) => {
                  const Icon = section.icon;
                  const isActive = activeTab === section.key;
                  return (
                    <button
                      key={section.key}
                      type="button"
                      data-testid={`settings-tab-${section.key}`}
                      aria-current={isActive ? "page" : undefined}
                      onClick={() => handleSelectDesktopTab(section.key)}
                      className={cn(
                        "relative flex h-10 w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 text-left text-sm transition-transform duration-150 ease-camp-enter motion-safe:active:scale-[0.98] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                        isActive
                          ? "font-semibold text-tonal-on-primary-soft"
                          : "font-medium text-muted-foreground hover:bg-surface-container hover:text-foreground",
                      )}
                    >
                      {isActive && (
                        <m.span
                          layoutId="settings-desktop-tab-pill"
                          aria-hidden="true"
                          transition={
                            prefersReducedMotion
                              ? { duration: 0 }
                              : M3_SPRING_DEFAULT_SPATIAL
                          }
                          className="pointer-events-none absolute inset-0 rounded-xl bg-tonal-primary-soft"
                        />
                      )}
                      <Icon className="relative z-10 h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="relative z-10 truncate">{section.label}</span>
                    </button>
                  );
                })}

                <button
                  type="button"
                  data-testid="settings-tab-versions"
                  onClick={() => setIsVersionHistoryOpen(true)}
                  className="flex h-10 w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-3 text-left text-sm font-medium text-muted-foreground transition-transform duration-150 ease-camp-enter hover:bg-surface-container hover:text-foreground motion-safe:active:scale-[0.98] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                >
                  <span className="inline-flex items-center gap-2.5">
                    <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{t("TAB_VERSIONS")}</span>
                  </span>
                  <span className="text-xs tabular-nums opacity-80">v{currentVersion}</span>
                </button>
              </nav>

              <div className="space-y-1 border-t border-foreground/[0.08] pt-3">
                {isAdmin && (
                  <button
                    type="button"
                    data-testid="settings-tab-danger"
                    onClick={() => {
                      setDeleteInput("");
                      setIsDangerModalOpen(true);
                    }}
                    className="flex h-10 w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 text-left text-sm font-medium text-tonal-alert transition-transform duration-150 ease-camp-enter hover:bg-tonal-alert-soft/60 motion-safe:active:scale-[0.98] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                  >
                    <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{t("TAB_DANGER")}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={logout}
                  className="flex h-10 w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 text-left text-sm font-medium text-muted-foreground transition-transform duration-150 ease-camp-enter hover:bg-surface-container hover:text-foreground motion-safe:active:scale-[0.98] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                >
                  <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>登出系統</span>
                </button>
              </div>
            </aside>

            <div className="min-w-0 space-y-5">
              <h1 className="font-headline text-[24px] font-bold tracking-[-0.025em] text-foreground">
                {activeSectionMeta.label}
              </h1>
              {renderSectionContent(activeTab)}
            </div>
          </div>
        ) : mobileDetail ? (
          /* ── MOBILE: Detail Drill-Down ── */
          <m.div
            key={mobileDetail}
            initial={prefersReducedMotion ? false : { opacity: 0, x: 16 }}
            animate={{ opacity: 1, x: 0 }}
            transition={
              prefersReducedMotion
                ? { duration: 0 }
                : { duration: 0.18, ease: [0.22, 1, 0.36, 1] }
            }
            className="space-y-4"
          >
            <div className="flex items-center gap-2.5">
              <TonalPillButton
                variant="tonal"
                size="icon"
                aria-label={t("SETTINGS_TITLE")}
                className="min-h-11 min-w-11 bg-surface-container hover:bg-surface-container-high"
                onClick={handleMobileBack}
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              </TonalPillButton>
              <h1
                ref={detailTitleRef}
                tabIndex={-1}
                className="scroll-mt-24 rounded-md text-[19px] font-semibold tracking-[-0.015em] text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
              >
                {mobileSectionMeta.label}
              </h1>
            </div>
            {renderSectionContent(mobileDetail)}
          </m.div>
        ) : (
          /* ── MOBILE: Master Grouped List ── */
          <div className="space-y-4">
            <h1 className="px-1 text-[20px] font-semibold tracking-[-0.015em] text-foreground">
              {t("SETTINGS_TITLE")}
            </h1>

            <TonalCard className="divide-y divide-foreground/[0.08] overflow-hidden rounded-[26px]">
              {sections.map((section) => {
                const Icon = section.icon;
                return (
                  <button
                    key={section.key}
                    type="button"
                    data-testid={`settings-tab-${section.key}`}
                    ref={(node) => {
                      mobileTabRefs.current[section.key] = node;
                    }}
                    onClick={() => handleSelectMobileTab(section.key)}
                    className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3.5 text-left transition-opacity duration-150 motion-safe:active:opacity-80 motion-reduce:transition-none hover:bg-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary"
                  >
                    <span className="inline-flex min-w-0 items-center gap-3">
                      <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-surface-container-high text-foreground">
                        <Icon className="h-4 w-4" aria-hidden="true" />
                      </span>
                      <span className="truncate text-[15px] font-medium text-foreground">
                        {section.label}
                      </span>
                    </span>
                    <span className="inline-flex max-w-[46%] shrink-0 items-center gap-1.5 text-muted-foreground">
                      {section.summary && (
                        <span className="truncate text-xs tabular-nums">{section.summary}</span>
                      )}
                      <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                    </span>
                  </button>
                );
              })}

              <button
                type="button"
                data-testid="settings-tab-versions"
                onClick={() => setIsVersionHistoryOpen(true)}
                className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3.5 text-left transition-opacity duration-150 motion-safe:active:opacity-80 motion-reduce:transition-none hover:bg-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary"
              >
                <span className="inline-flex min-w-0 items-center gap-3">
                  <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-surface-container-high text-foreground">
                    <Clock className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span className="truncate text-[15px] font-medium text-foreground">
                    {t("TAB_VERSIONS")}
                  </span>
                </span>
                <span className="inline-flex shrink-0 items-center gap-1.5 text-muted-foreground">
                  <span className="text-xs tabular-nums">v{currentVersion}</span>
                  <ChevronRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                </span>
              </button>

              {showApkDownload && (
                <a
                  href={ANDROID_APK_DOWNLOAD_URL}
                  download={isNativeAndroidApp ? undefined : "NTUT-CD-Camp-android.apk"}
                  data-testid="settings-mobile-apk-download"
                  className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3.5 text-left transition-opacity duration-150 motion-safe:active:opacity-80 motion-reduce:transition-none hover:bg-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary"
                >
                  <span className="inline-flex min-w-0 items-center gap-3">
                    <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-tonal-primary-soft text-tonal-on-primary-soft">
                      <Smartphone className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span className="truncate text-[15px] font-medium text-foreground">
                      {apkUpdate
                        ? language === "en" ? "Update Android App" : "更新 Android App"
                        : language === "en" ? "Download Android App" : "下載 Android App"}
                    </span>
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-1.5">
                    <span className="rounded-full bg-tonal-ok-soft px-2 py-0.5 text-xs font-semibold text-tonal-on-ok-soft">
                      {apkUpdate ? `v${apkUpdate}` : "APK"}
                    </span>
                    <Download className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                  </span>
                </a>
              )}
            </TonalCard>

            {isAdmin && (
              <TonalCard className="overflow-hidden rounded-[26px]">
                <button
                  type="button"
                  data-testid="settings-tab-danger"
                  onClick={() => {
                    setDeleteInput("");
                    setIsDangerModalOpen(true);
                  }}
                  className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3.5 text-left transition-opacity duration-150 motion-safe:active:opacity-80 motion-reduce:transition-none hover:bg-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary"
                >
                  <span className="inline-flex min-w-0 items-center gap-3 text-rose-600 dark:text-rose-400">
                    <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-tonal-alert-soft text-tonal-on-alert-soft">
                      <ShieldAlert className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <span className="text-[15px] font-medium">{t("TAB_DANGER")}</span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                </button>
              </TonalCard>
            )}

            <TonalCard className="overflow-hidden rounded-[26px]">
              <button
                type="button"
                onClick={logout}
                className="flex w-full cursor-pointer items-center gap-3 px-4 py-3.5 text-left text-muted-foreground transition-opacity duration-150 motion-safe:active:opacity-80 motion-reduce:transition-none hover:bg-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-tonal-primary hover:text-foreground"
              >
                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-surface-container-high">
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                </span>
                <span className="text-[15px] font-medium">登出系統</span>
              </button>
            </TonalCard>
          </div>
        )}
      </div>

      {/* ── VERSION HISTORY DIALOG ── */}
      <Dialog open={isVersionHistoryOpen} onOpenChange={setIsVersionHistoryOpen}>
        <DialogContent className="flex max-h-[min(84dvh,calc(100dvh-2rem-env(safe-area-inset-top)-env(safe-area-inset-bottom)))] w-[calc(100%-2rem)] max-w-3xl flex-col gap-0 overflow-hidden rounded-[28px] bg-surface-container p-0 shadow-2xl">
          <DialogHeader className="border-b border-foreground/[0.08] px-6 py-5 pr-14 text-left">
            <DialogTitle className="text-lg font-semibold text-foreground">
              {language === "zh" ? "版本歷程時間軸" : "Version History"}
            </DialogTitle>
            <DialogDescription className="mt-0.5 text-xs text-muted-foreground tabular-nums">
              {language === "zh" ? "目前執行版本" : "Active Deployment Version"} v
              {currentVersion}
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 space-y-5 overflow-y-auto overscroll-contain p-5 sm:p-6">
            {versionHistory.map((entry) => (
              <VersionReleaseNotes key={entry.id} entry={entry} />
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {/* ── DELETE PROJECT DIALOG ── */}
      <Dialog
        open={isDangerModalOpen && isAdmin}
        onOpenChange={(open) => {
          if (!open && deletionBusyRef.current) return;
          setIsDangerModalOpen(open);
          if (!open) {
            setDeleteInput("");
            flushPendingPopStateSync();
          }
        }}
      >
        <DialogContent
          aria-busy={isDeleting === "downloading"}
          className="w-[calc(100%-2rem)] max-w-sm space-y-5 rounded-[28px] bg-surface-container p-6 shadow-2xl"
          onEscapeKeyDown={(e) => {
            if (deletionBusyRef.current) e.preventDefault();
          }}
          onPointerDownOutside={(e) => {
            if (deletionBusyRef.current) e.preventDefault();
          }}
        >
          <DialogHeader className="space-y-2 pr-8 text-left">
            <DialogTitle className="text-lg font-semibold text-rose-600 dark:text-rose-400">
              {language === "zh" ? "刪除當前專案目錄" : "Delete Current Project Directory"}
            </DialogTitle>
            <DialogDescription className="text-[13px] leading-relaxed text-muted-foreground">
              {language === "zh"
                ? "此操作將永久刪除「"
                : 'This action will permanently delete all data for "'}
              <span className="font-semibold text-foreground">
                {activeCamp?.name || "當前專案"}
              </span>
              {language === "zh"
                ? "」的所有教案、表格及活動資料。刪除前系統將自動下載完整備份。"
                : '". Backups will be auto-generated before removal.'}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-2">
            <label
              htmlFor="danger-delete-input"
              className="block text-xs font-medium text-muted-foreground"
            >
              {t("TYPE_DELETE")}
            </label>
            <input
              id="danger-delete-input"
              type="text"
              value={deleteInput}
              onChange={(e) => setDeleteInput(e.target.value)}
              placeholder="delete"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              readOnly={isDeleting === "downloading"}
              aria-invalid={deleteInput.length > 0 && deleteInput !== "delete"}
              className="camp-field h-11 w-full rounded-full border border-input bg-surface-container-high px-4 text-base text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-alert md:text-sm"
            />
          </div>

          <div className="flex flex-wrap justify-end gap-2">
            <TonalPillButton
              variant="ghost"
              size="md"
              className="min-h-11 sm:min-h-10"
              disabled={isDeleting === "downloading"}
              onClick={() => {
                if (deletionBusyRef.current) return;
                setIsDangerModalOpen(false);
                setDeleteInput("");
                flushPendingPopStateSync();
              }}
            >
              {t("CANCEL")}
            </TonalPillButton>
            <TonalPillButton
              variant="primary"
              size="md"
              disabled={deleteInput !== "delete" || isDeleting === "downloading"}
              onClick={() => void handleConfirmDeleteProject()}
              className="min-h-11 bg-tonal-alert text-white dark:text-background hover:opacity-90 disabled:bg-tonal-alert-soft disabled:text-tonal-on-alert-soft/80 disabled:opacity-100 sm:min-h-10"
            >
              <span aria-live="polite" aria-atomic="true">
                {isDeleting === "downloading" ? "備份中..." : t("CONFIRM_PURGE")}
              </span>
            </TonalPillButton>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
