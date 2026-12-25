"use client";

import React, { useEffect, useState, useSyncExternalStore } from "react";
import dynamic from "next/dynamic";
import { motion, AnimatePresence } from "framer-motion";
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
  X,
} from "lucide-react";
import { useToast } from "@/hooks/use-toast";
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
function useDesktopSettings() {
  return useSyncExternalStore(subscribeDesktop, getIsDesktop, () => true);
}

export default function SettingsPage() {
  const isDesktop = useDesktopSettings();
  const { role, member, logout, memberNicknames, nicknameIndex } = useAuth();
  const { camps, activeCampId, deleteCamp, plans, tables } = usePlans();
  const { theme, setTheme } = useTheme();
  const { language, setLanguage, t } = useTranslation();
  const { toast } = useToast();
  const searchParams = useSearchParams();

  const [activeTab, setActiveTab] = useState<SettingsSectionId>("account");
  const [mobileDetail, setMobileDetail] = useState<SettingsSectionId | null>(null);
  const [isAddingProject, setIsAddingProject] = useState(false);

  const [isVersionHistoryOpen, setIsVersionHistoryOpen] = useState(false);
  const [versionHistory, setVersionHistory] = useState<VersionHistoryEntry[]>([]);
  const [currentVersion, setCurrentVersion] = useState(
    process.env.NEXT_PUBLIC_APP_VERSION || "dev",
  );

  const [isDangerModalOpen, setIsDangerModalOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState<false | "downloading">(false);
  const [deleteInput, setDeleteInput] = useState("");

  const activeCamp = camps.find((c) => c.id === activeCampId);
  const isAdmin = role === "admin";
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
    const tab = searchParams.get("tab");
    if (tab === "account" || tab === "workspace" || tab === "preferences" || tab === "feedback") {
      setActiveTab(tab);
      setMobileDetail(tab);
    } else if (tab === "versions") {
      setIsVersionHistoryOpen(true);
    } else if (tab === "danger" && isAdmin) {
      setIsDangerModalOpen(true);
    }
    if (searchParams.get("createProject") === "1" && isAdmin) {
      setActiveTab("workspace");
      setMobileDetail("workspace");
      setIsAddingProject(true);
    }
  }, [searchParams, isAdmin]);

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

  useEffect(() => {
    if (!isVersionHistoryOpen && !isDangerModalOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setIsVersionHistoryOpen(false);
        if (!isDeleting) {
          setIsDangerModalOpen(false);
          setDeleteInput("");
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isVersionHistoryOpen, isDangerModalOpen, isDeleting]);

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
    if (!activeCampId || deleteInput !== "delete" || isDeleting === "downloading") return;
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
        title: language === "zh" ? "備份完成" : "Backup completed",
        description:
          language === "zh"
            ? "ZIP 備份已下載，即將刪除專案。"
            : "ZIP downloaded. Deleting...",
      });
    } catch (e) {
      console.error("Backup failed", e);
    }
    deleteCamp(activeCampId);
    setIsDeleting(false);
    setIsDangerModalOpen(false);
    setDeleteInput("");
  };

  const renderSectionContent = (sectionKey: SettingsSectionId) => {
    if (sectionKey === "account") {
      return <MemberSettings />;
    }
    if (sectionKey === "workspace") {
      return (
        <WorkspaceSettings
          initialAddingProject={isAddingProject}
          onAddingProjectHandled={() => setIsAddingProject(false)}
        />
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
                  "group cursor-pointer overflow-hidden rounded-2xl bg-surface-container/60 p-2 text-left transition-[box-shadow,transform,background-color] duration-150 active:scale-[0.98] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary",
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
                  "group cursor-pointer overflow-hidden rounded-2xl bg-surface-container/60 p-2 text-left transition-[box-shadow,transform,background-color] duration-150 active:scale-[0.98] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary",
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
                  "h-8 cursor-pointer whitespace-nowrap rounded-full px-3.5 text-xs font-medium transition-colors",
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
                  "h-8 cursor-pointer whitespace-nowrap rounded-full px-3.5 text-xs font-medium transition-colors",
                  language === "en"
                    ? "bg-tonal-primary-soft font-semibold text-tonal-on-primary-soft"
                    : "text-fg-secondary hover:text-foreground",
                )}
              >
                EN
              </button>
            </div>
          </div>
        </TonalCard>
      );
    }
    return <FeedbackSettings isAdmin={isAdmin} />;
  };

  const activeSectionMeta = sections.find((s) => s.key === activeTab) || sections[0];
  const mobileSectionMeta = sections.find((s) => s.key === mobileDetail) || sections[0];

  return (
    <div className="min-h-screen bg-background font-sans text-foreground transition-colors selection:bg-tonal-primary/20">
      <div className="mx-auto max-w-[1040px] px-4 pb-28 pt-20 sm:px-6 md:px-8 md:pt-24">
        {isDesktop ? (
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
                      onClick={() => setActiveTab(section.key)}
                      className={cn(
                        "flex h-10 w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 text-left text-sm transition-colors",
                        isActive
                          ? "bg-tonal-primary-soft font-semibold text-tonal-on-primary-soft"
                          : "font-medium text-muted-foreground hover:bg-surface-container hover:text-foreground",
                      )}
                    >
                      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span className="truncate">{section.label}</span>
                    </button>
                  );
                })}

                <button
                  type="button"
                  data-testid="settings-tab-versions"
                  onClick={() => setIsVersionHistoryOpen(true)}
                  className="flex h-10 w-full cursor-pointer items-center justify-between gap-2 rounded-xl px-3 text-left text-sm font-medium text-muted-foreground transition-colors hover:bg-surface-container hover:text-foreground"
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
                    className="flex h-10 w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 text-left text-sm font-medium text-tonal-alert transition-colors hover:bg-tonal-alert-soft/60"
                  >
                    <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{t("TAB_DANGER")}</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={logout}
                  className="flex h-10 w-full cursor-pointer items-center gap-2.5 rounded-xl px-3 text-left text-sm font-medium text-muted-foreground transition-colors hover:bg-surface-container hover:text-foreground"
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
          <div className="space-y-4">
            <div className="flex items-center gap-2.5">
              <TonalPillButton
                variant="tonal"
                size="icon"
                aria-label={t("SETTINGS_TITLE")}
                className="bg-surface-container hover:bg-surface-container-high"
                onClick={() => setMobileDetail(null)}
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              </TonalPillButton>
              <h1 className="text-[19px] font-semibold tracking-[-0.015em] text-foreground">
                {mobileSectionMeta.label}
              </h1>
            </div>
            {renderSectionContent(mobileDetail)}
          </div>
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
                    onClick={() => {
                      setActiveTab(section.key);
                      setMobileDetail(section.key);
                    }}
                    className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-surface-container-high"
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
                className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-surface-container-high"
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
                  className="flex w-full cursor-pointer items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-surface-container-high"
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
                className="flex w-full cursor-pointer items-center gap-3 px-4 py-3.5 text-left text-muted-foreground transition-colors hover:bg-surface-container-high hover:text-foreground"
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

      {/* ── VERSION HISTORY MODAL ── */}
      <AnimatePresence>
        {isVersionHistoryOpen && (
          <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 sm:p-6">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-black/50 backdrop-blur-sm"
              onClick={() => setIsVersionHistoryOpen(false)}
            />
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label={language === "zh" ? "版本歷程時間軸" : "Version History"}
              initial={{ opacity: 0, y: 16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.96 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="relative flex max-h-[84vh] w-full max-w-3xl flex-col overflow-hidden rounded-[28px] bg-surface-container shadow-2xl"
            >
              <div className="flex items-center justify-between gap-3 border-b border-foreground/[0.08] px-6 py-5">
                <div>
                  <h3 className="text-lg font-semibold text-foreground">
                    {language === "zh" ? "版本歷程時間軸" : "Version History"}
                  </h3>
                  <p className="mt-0.5 text-xs text-muted-foreground tabular-nums">
                    {language === "zh" ? "目前執行版本" : "Active Deployment Version"} v
                    {currentVersion}
                  </p>
                </div>
                <TonalPillButton
                  variant="tonal"
                  size="icon"
                  aria-label="關閉"
                  onClick={() => setIsVersionHistoryOpen(false)}
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </TonalPillButton>
              </div>

              <div className="min-h-0 space-y-5 overflow-y-auto p-5 sm:p-6">
                {versionHistory.map((entry) => (
                  <VersionReleaseNotes key={entry.id} entry={entry} />
                ))}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* ── DELETE PROJECT MODAL ── */}
      <AnimatePresence>
        {isDangerModalOpen && isAdmin && (
          <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 sm:p-6">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-black/50 backdrop-blur-sm"
              onClick={() => {
                if (!isDeleting) {
                  setIsDangerModalOpen(false);
                  setDeleteInput("");
                }
              }}
            />
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label={language === "zh" ? "刪除當前專案目錄" : "Delete Current Project Directory"}
              initial={{ opacity: 0, y: 12, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.96 }}
              transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
              className="relative w-full max-w-sm space-y-5 rounded-[28px] bg-surface-container p-6 shadow-2xl"
            >
              <div className="space-y-2">
                <h3 className="text-lg font-semibold text-rose-600 dark:text-rose-400">
                  {language === "zh" ? "刪除當前專案目錄" : "Delete Current Project Directory"}
                </h3>
                <p className="text-[13px] leading-relaxed text-muted-foreground">
                  {language === "zh"
                    ? "此操作將永久刪除「"
                    : 'This action will permanently delete all data for "'}
                  <span className="font-semibold text-foreground">
                    {activeCamp?.name || "當前專案"}
                  </span>
                  {language === "zh"
                    ? "」的所有教案、表格及活動資料。刪除前系統將自動下載完整備份。"
                    : '". Backups will be auto-generated before removal.'}
                </p>
              </div>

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
                  className="h-11 w-full rounded-full bg-surface-container-high px-4 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-rose-500"
                />
              </div>

              <div className="flex justify-end gap-2">
                <TonalPillButton
                  variant="ghost"
                  size="md"
                  disabled={isDeleting === "downloading"}
                  onClick={() => {
                    setIsDangerModalOpen(false);
                    setDeleteInput("");
                  }}
                >
                  {t("CANCEL")}
                </TonalPillButton>
                <TonalPillButton
                  variant="primary"
                  size="md"
                  disabled={deleteInput !== "delete" || isDeleting === "downloading"}
                  onClick={() => void handleConfirmDeleteProject()}
                  className="bg-tonal-alert text-white hover:opacity-90 disabled:bg-tonal-alert-soft disabled:text-tonal-on-alert-soft/80 disabled:opacity-100"
                >
                  {isDeleting === "downloading" ? "備份中..." : t("CONFIRM_PURGE")}
                </TonalPillButton>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
