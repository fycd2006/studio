"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { AnimatePresence, m, useReducedMotion } from "framer-motion";
import { MotionProvider } from "@/components/MotionProvider";
import { ArrowLeft, Check, Copy, MessageSquareWarning } from "lucide-react";
import { M3_SPRING_FAST_SPATIAL } from "@/lib/m3-motion";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TonalCard, TonalPillButton } from "@/components/ui/studio-primitives";
import { FeedbackTrace } from "@/components/FeedbackTrace";
import {
  FEEDBACK_DESCRIPTION_LIMIT, feedbackCategories, feedbackCategoryLabels,
  type FeedbackReport,
} from "@/lib/feedback";
import { feedbackContext, hasPreviousFeedbackTrace, newFeedbackId, sendFeedback } from "@/lib/feedback-client";

type Category = (typeof feedbackCategories)[number];

export default function FeedbackPage() {
  return (
    <MotionProvider>
      <FeedbackPageContent />
    </MotionProvider>
  );
}

function FeedbackPageContent() {
  const prefersReducedMotion = useReducedMotion();
  const [language, setLanguage] = useState<"zh" | "en">("zh");
  useEffect(() => {
    try {
      if (localStorage.getItem("app_lang") === "en") setLanguage("en");
    } catch {
      /* Default to zh when storage is unavailable. */
    }
  }, []);
  const isEn = language === "en";
  const categoryLabelsEn: Record<Category, string> = {
    interrupted: "Page interrupted or reloaded",
    "home-flicker": "Homepage flickering",
    navigation: "Page switching",
    login: "Login issue",
    editor: "Plan editor",
    other: "Other issue",
  };
  const [category, setCategory] = useState<Category>("interrupted");
  const [description, setDescription] = useState("");
  const [includeTrace, setIncludeTrace] = useState(true);
  const [trace, setTrace] = useState<FeedbackReport["context"]>();
  const [hasPrior, setHasPrior] = useState(false);
  const [preferPrior, setPreferPrior] = useState<boolean>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState("");
  const [copiedReceipt, setCopiedReceipt] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const receiptRef = useRef<HTMLDivElement>(null);
  const descriptionRef = useRef<HTMLTextAreaElement>(null);
  const previousReceiptRef = useRef("");
  const attempt = useRef<FeedbackReport>(null);
  const sending = useRef(false);

  useEffect(() => {
    const previous = previousReceiptRef.current;
    previousReceiptRef.current = receipt;

    if (receipt) {
      receiptRef.current?.focus();
    } else if (previous) {
      descriptionRef.current?.focus();
    }
  }, [receipt]);

  async function copyReceipt() {
    if (!receipt) return;
    setCopyFailed(false);
    try {
      await navigator.clipboard.writeText(receipt);
      setCopiedReceipt(true);
      window.setTimeout(() => setCopiedReceipt(false), 2000);
    } catch {
      setCopiedReceipt(false);
      setCopyFailed(true);
    }
  }

  useEffect(() => {
    if (new URLSearchParams(location.search).get("issue") === "home-flicker") setCategory("home-flicker");
  }, []);
  const usePrior = preferPrior ?? (category === "interrupted" || category === "home-flicker" ? undefined : false);
  useEffect(() => {
    setHasPrior(hasPreviousFeedbackTrace());
    setTrace(feedbackContext(usePrior, true));
  }, [usePrior]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending.current) return;
    const details = description.trim();
    if (!details) {
      setError(isEn ? "Please briefly describe what happened" : "請簡單描述發生的狀況");
      descriptionRef.current?.focus();
      return;
    }
    sending.current = true;
    setBusy(true);
    setError("");
    const report = attempt.current ?? {
      id: newFeedbackId(), at: Date.now(), kind: "manual", category, description: details,
      context: feedbackContext(usePrior, includeTrace),
    };
    attempt.current = report;
    try {
      const result = await sendFeedback(report);
      if (result.ok) setReceipt(report.id);
      else setError(result.error);
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  return (
    <main className="min-h-[100svh] bg-background px-4 pb-[calc(2.5rem+env(safe-area-inset-bottom))] pt-[calc(2.5rem+env(safe-area-inset-top))] text-foreground sm:py-16">
      <div className="mx-auto max-w-lg">
        {/* 用 <a> 而非 <Link>，保留整頁重新載入，讓網站狀態異常的使用者回到乾淨的首頁 */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a href="/" className="mb-5 inline-flex min-h-11 items-center gap-2 rounded-lg text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary">
          <ArrowLeft aria-hidden size={16} /> {isEn ? "Back to Camp Studio" : "返回營隊網站"}
        </a>
        <TonalCard className="p-5 sm:p-7">
          <div className="flex items-center gap-2.5">
            <MessageSquareWarning aria-hidden size={23} className="text-tonal-primary" />
            <h1 className="text-2xl font-medium tracking-tight">{isEn ? "Report an Issue" : "回報網站問題"}</h1>
          </div>
          {receipt ? (
            <m.div
              ref={receiptRef}
              tabIndex={-1}
              role="status"
              aria-atomic="true"
              initial={prefersReducedMotion ? false : { opacity: 1, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={
                prefersReducedMotion
                  ? { duration: 0 }
                  : { duration: 0.2, ease: [0.22, 1, 0.36, 1] }
              }
              className="mt-5 space-y-3 rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
            >
              <p className="flex items-center gap-2 font-medium">
                <svg
                  aria-hidden="true"
                  width="18"
                  height="18"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="shrink-0 text-emerald-600 dark:text-emerald-400"
                >
                  <m.circle
                    cx="12"
                    cy="12"
                    r="10"
                    initial={prefersReducedMotion ? false : { opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={
                      prefersReducedMotion
                        ? { duration: 0 }
                        : { duration: 0.24, ease: [0.22, 1, 0.36, 1] }
                    }
                  />
                  <m.path
                    d="m9 12 2 2 4-4"
                    initial={prefersReducedMotion ? false : { opacity: 0 }}
                    animate={{ opacity: 1 }}
                    transition={
                      prefersReducedMotion
                        ? { duration: 0 }
                        : { duration: 0.2, delay: 0.08, ease: [0.22, 1, 0.36, 1] }
                    }
                  />
                </svg>
                {isEn ? "Report received" : "已收到回報"}
              </p>
              <p className="text-sm text-muted-foreground">{isEn ? "Share this receipt ID with an admin if you want to follow up." : "如需追蹤，請將回報編號提供給管理員。"}</p>
              <div className="flex flex-wrap items-center gap-2 rounded-md bg-background/80 px-3 py-2">
                <p className="min-w-0 flex-1 break-all font-mono text-sm">{receipt}</p>
                <Button type="button" variant="outline" size="sm" onClick={() => void copyReceipt()} className="min-h-11 shrink-0 sm:min-h-9">
                  <AnimatePresence mode="wait" initial={false}>
                    {copiedReceipt ? (
                      <m.span
                        key="copied"
                        initial={prefersReducedMotion ? false : { scale: 0.6, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        exit={prefersReducedMotion ? undefined : { scale: 0.6, opacity: 0 }}
                        transition={prefersReducedMotion ? { duration: 0 } : M3_SPRING_FAST_SPATIAL}
                        className="inline-flex items-center"
                      >
                        <Check aria-hidden size={15} />
                      </m.span>
                    ) : (
                      <m.span
                        key="copy"
                        initial={prefersReducedMotion ? false : { scale: 0.6, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        exit={prefersReducedMotion ? undefined : { scale: 0.6, opacity: 0 }}
                        transition={prefersReducedMotion ? { duration: 0 } : M3_SPRING_FAST_SPATIAL}
                        className="inline-flex items-center"
                      >
                        <Copy aria-hidden size={15} />
                      </m.span>
                    )}
                  </AnimatePresence>
                  {copiedReceipt ? (isEn ? "Copied" : "已複製") : (isEn ? "Copy ID" : "複製編號")}
                </Button>
              </div>
              {copyFailed && (
                <p role="alert" className="text-sm text-tonal-alert">
                  {isEn
                    ? "Copy failed. Please select the receipt ID manually."
                    : "無法複製，請手動選取回報編號。"}
                </p>
              )}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="min-h-11 sm:min-h-9"
                onClick={() => {
                  attempt.current = null;
                  setDescription("");
                  setReceipt("");
                  setCopiedReceipt(false);
                  setCopyFailed(false);
                  setError("");
                }}
              >
                {isEn ? "Submit another report" : "再回報一筆"}
              </Button>
            </m.div>
          ) : (
            <form onSubmit={submit} className="mt-5 space-y-4">
              <fieldset disabled={busy} className="space-y-4">
                <div className="space-y-1.5">
                  <label htmlFor="feedback-category" className="text-sm font-medium">{isEn ? "Issue Type" : "問題類型"}</label>
                  <Select
                    value={category}
                    onValueChange={(value) => {
                      attempt.current = null;
                      setPreferPrior(undefined);
                      setCategory(value as Category);
                    }}
                    disabled={busy}
                  >
                    <SelectTrigger
                      id="feedback-category"
                      className="h-11 w-full rounded-xl border-input bg-background/70 px-3.5 text-base text-foreground hover:border-foreground/30 focus:ring-tonal-primary focus:ring-offset-0 dark:bg-surface-container-high/70 md:text-sm"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent className="rounded-xl border border-foreground/10 shadow-xl">
                      {feedbackCategories.map(value => (
                        <SelectItem key={value} value={value} className="min-h-11 cursor-pointer rounded-lg text-sm md:min-h-10">
                          {isEn ? categoryLabelsEn[value] : feedbackCategoryLabels[value]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="feedback-description" className="text-sm font-medium">{isEn ? "What happened?" : "發生了什麼事？"}</label>
                  <textarea ref={descriptionRef} id="feedback-description" value={description} onChange={event => {
                    attempt.current = null;
                    setDescription(event.target.value);
                  }} required maxLength={FEEDBACK_DESCRIPTION_LIMIT} rows={5}
                    placeholder={isEn ? "e.g. Switching between Home and Plans showed an error message" : "例如：在 LINE 切換首頁和教案時\n畫面顯示「重複發生問題」"}
                    aria-invalid={Boolean(error) && !description.trim()}
                    aria-describedby={
                      error && !description.trim()
                        ? "feedback-help feedback-error"
                        : "feedback-help"
                    }
                    className="w-full rounded-xl border border-input bg-background/70 p-3.5 text-base text-foreground placeholder:text-muted-foreground/80 hover:border-foreground/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary dark:bg-surface-container-high/70 md:text-sm" />
                  <p id="feedback-help" className="text-xs text-muted-foreground">
                    {isEn ? "Describe the app, steps, and error message. Do not include passwords or passcodes." : "請描述開啟網站的 App、操作順序和錯誤文字。如果知道裝置與 iOS 版本，也可以一起填寫。請勿填入密碼或營隊通行碼。"}
                  </p>
                </div>
                <div className="rounded-xl border border-foreground/[0.08] bg-surface-container/60 px-3.5 py-2.5">
                  <label className="flex min-h-11 items-center gap-2 text-sm sm:min-h-9">
                    <input type="checkbox" checked={includeTrace} onChange={event => {
                      attempt.current = null;
                      setIncludeTrace(event.target.checked);
                    }} className="size-4 accent-orange-600" />
                    {isEn ? "Attach recent page & interaction log" : "附上最近的頁面與操作紀錄"}
                  </label>
                  {includeTrace && trace && (
                    <details className="text-sm">
                      <summary className="min-h-11 cursor-pointer rounded-lg py-2.5 leading-6 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary md:min-h-9 md:py-1.5">{isEn ? "Inspect attached log" : "查看附上的操作"}</summary>
                      {hasPrior && <div role="group" aria-label={isEn ? "Log source" : "操作紀錄來源"} className="my-1 flex flex-wrap gap-2">
                        <Button type="button" size="sm" variant={preferPrior === true ? "secondary" : "outline"} onClick={() => {
                          attempt.current = null;
                          setPreferPrior(true);
                        }}>{isEn ? "Previous session log" : "上次開啟時的紀錄"}</Button>
                        <Button type="button" size="sm" variant={preferPrior === false ? "secondary" : "outline"} onClick={() => {
                          attempt.current = null;
                          setPreferPrior(false);
                        }}>{isEn ? "Current session log" : "本次開啟的紀錄"}</Button>
                      </div>}
                      <FeedbackTrace context={trace} />
                    </details>
                  )}
                </div>
              </fieldset>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {isEn ? "Admins receive your description, app version, and browser info. Logs contain only route types and UI actions." : "管理員會收到問題描述、網站版本和可辨識的瀏覽環境。操作紀錄只包含頁面類型和點擊、滑動等動作。"}
              </p>
              {error && <p id="feedback-error" role="alert" className="text-sm text-destructive">{error}</p>}
              <TonalPillButton type="submit" variant="primary" size="lg" disabled={busy} className="h-11 w-full px-6 sm:w-auto">
                {busy ? (isEn ? "Sending…" : "等待伺服器確認…") : (isEn ? "Submit Report" : "送出回報")}
              </TonalPillButton>
            </form>
          )}
        </TonalCard>
      </div>
    </main>
  );
}
