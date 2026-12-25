"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, CircleCheck, MessageSquareWarning } from "lucide-react";
import { Button } from "@/components/ui/button";
import { TonalCard, TonalPillButton } from "@/components/ui/studio-primitives";
import { FeedbackTrace } from "@/components/FeedbackTrace";
import {
  FEEDBACK_DESCRIPTION_LIMIT, feedbackCategories, feedbackCategoryLabels,
  type FeedbackReport,
} from "@/lib/feedback";
import { feedbackContext, hasPreviousFeedbackTrace, newFeedbackId, sendFeedback } from "@/lib/feedback-client";

type Category = (typeof feedbackCategories)[number];

export default function FeedbackPage() {
  const [category, setCategory] = useState<Category>("interrupted");
  const [description, setDescription] = useState("");
  const [includeTrace, setIncludeTrace] = useState(true);
  const [trace, setTrace] = useState<FeedbackReport["context"]>();
  const [hasPrior, setHasPrior] = useState(false);
  const [preferPrior, setPreferPrior] = useState<boolean>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState("");
  const attempt = useRef<FeedbackReport>(null);
  const sending = useRef(false);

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
      setError("請簡單描述發生的狀況");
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
    <main className="min-h-[100svh] bg-background px-4 py-10 text-foreground sm:py-16">
      <div className="mx-auto max-w-lg">
        {/* 用 <a> 而非 <Link>，保留整頁重新載入，讓網站狀態異常的使用者回到乾淨的首頁 */}
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
        <a href="/" className="mb-5 inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
          <ArrowLeft aria-hidden size={16} /> 返回營隊網站
        </a>
        <TonalCard className="p-5 sm:p-7">
          <div className="flex items-center gap-2.5">
            <MessageSquareWarning aria-hidden size={23} className="text-tonal-primary" />
            <h1 className="text-2xl font-medium tracking-tight">回報網站問題</h1>
          </div>
          {receipt ? (
            <div role="status" className="mt-5 space-y-2 rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-4">
              <p className="flex items-center gap-2 font-medium"><CircleCheck aria-hidden size={18} /> 已收到回報</p>
              <p className="text-sm text-muted-foreground">如需追蹤，請將回報編號提供給管理員。</p>
              <p className="break-all font-mono text-sm">{receipt}</p>
            </div>
          ) : (
            <form onSubmit={submit} className="mt-5 space-y-4">
              <fieldset disabled={busy} className="space-y-4">
                <div className="space-y-1.5">
                  <label htmlFor="feedback-category" className="text-sm font-medium">問題類型</label>
                  <select id="feedback-category" value={category} onChange={event => {
                    attempt.current = null;
                    setPreferPrior(undefined);
                    setCategory(event.target.value as Category);
                  }} className="min-h-11 w-full rounded-2xl border-0 bg-surface-container-high px-3.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary">
                    {feedbackCategories.map(value => <option key={value} value={value}>{feedbackCategoryLabels[value]}</option>)}
                  </select>
                </div>
                <div className="space-y-1.5">
                  <label htmlFor="feedback-description" className="text-sm font-medium">發生了什麼事？</label>
                  <textarea id="feedback-description" value={description} onChange={event => {
                    attempt.current = null;
                    setDescription(event.target.value);
                  }} required maxLength={FEEDBACK_DESCRIPTION_LIMIT} rows={5}
                    placeholder="例如在 LINE 內快速切換首頁和教案，畫面顯示「重複發生問題」"
                    aria-describedby="feedback-help"
                    className="w-full rounded-2xl border-0 bg-surface-container-high p-3.5 text-base text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary" />
                  <p id="feedback-help" className="text-xs text-muted-foreground">請描述開啟網站的 App、操作順序和錯誤文字。如果知道裝置與 iOS 版本，也可以一起填寫。請勿填入密碼或營隊通行碼。</p>
                </div>
                <div className="rounded-2xl bg-surface-container-high/60 px-3.5 py-2.5">
                  <label className="flex min-h-9 items-center gap-2 text-sm">
                    <input type="checkbox" checked={includeTrace} onChange={event => {
                      attempt.current = null;
                      setIncludeTrace(event.target.checked);
                    }} className="size-4 accent-orange-600" />
                    附上最近的頁面與操作紀錄
                  </label>
                  {includeTrace && trace && (
                    <details className="text-sm">
                      <summary className="cursor-pointer py-1 text-muted-foreground">查看附上的操作</summary>
                      {hasPrior && <div role="group" aria-label="操作紀錄來源" className="my-1 flex flex-wrap gap-2">
                        <Button type="button" size="sm" variant={preferPrior === true ? "secondary" : "outline"} onClick={() => {
                          attempt.current = null;
                          setPreferPrior(true);
                        }}>上次開啟時的紀錄</Button>
                        <Button type="button" size="sm" variant={preferPrior === false ? "secondary" : "outline"} onClick={() => {
                          attempt.current = null;
                          setPreferPrior(false);
                        }}>本次開啟的紀錄</Button>
                      </div>}
                      <FeedbackTrace context={trace} />
                    </details>
                  )}
                </div>
              </fieldset>
              <p className="text-xs leading-relaxed text-muted-foreground">管理員會收到問題描述、網站版本和可辨識的瀏覽環境。操作紀錄只包含頁面類型和點擊、滑動等動作。</p>
              {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
              <TonalPillButton type="submit" variant="primary" size="lg" disabled={busy} className="h-11 w-full px-6 sm:w-auto">
                {busy ? "等待伺服器確認…" : "送出回報"}
              </TonalPillButton>
            </form>
          )}
        </TonalCard>
      </div>
    </main>
  );
}
