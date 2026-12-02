"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, MessageSquareWarning, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useFirebase } from "@/firebase/provider";
import { FeedbackTrace } from "@/components/FeedbackTrace";
import {
  FEEDBACK_API, FEEDBACK_PATH, feedbackCategoryLabels, feedbackKindLabels, feedbackLabels,
  type FeedbackRecord,
} from "@/lib/feedback";

const environments = {
  "ios-webview": "iOS App 內建瀏覽器",
  "ios-browser": "iOS 瀏覽器",
  "ios-installed": "iOS 主畫面 App",
  "android-webview": "Android App 內建瀏覽器",
  "android-browser": "Android 瀏覽器",
  other: "其他瀏覽環境",
};

function useFeedbackRecords(enabled: boolean) {
  const { user } = useFirebase();
  const [records, setRecords] = useState<FeedbackRecord[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(enabled);
  const load = useCallback(async (before?: string, signal?: AbortSignal) => {
    if (!enabled || !user) return;
    setLoading(true);
    setError("");
    try {
      const query = before ? `?before=${encodeURIComponent(before)}` : "";
      const result = await fetch(FEEDBACK_API + query, {
        headers: { Authorization: "Bearer " + await user.getIdToken() },
        cache: "no-store", signal,
      });
      const data = await result.json();
      if (!result.ok) throw new Error(data.error);
      if (signal?.aborted) return;
      setRecords(previous => before ? [...previous, ...data.records] : data.records);
      setNext(data.next);
    } catch {
      if (!signal?.aborted) setError("無法讀取紀錄，請確認網路和管理員權限後重試。");
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [enabled, user]);

  useEffect(() => {
    const controller = new AbortController();
    void load(undefined, controller.signal);
    return () => controller.abort();
  }, [load]);

  return { records, next, error, loading, load };
}

export function FeedbackSettings({ isAdmin }: { isAdmin: boolean }) {
  const { records, next, error, loading, load } = useFeedbackRecords(isAdmin);
  return (
    <section className="space-y-5 rounded-xl border border-border bg-card p-5 shadow-sm sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-xl font-medium">
          <MessageSquareWarning size={20} aria-hidden className="text-orange-600 dark:text-orange-400" /> 問題回報
        </h2>
        <Button asChild variant="outline" size="sm">
          <Link href={FEEDBACK_PATH}>回報網站問題 <ArrowUpRight aria-hidden size={15} /></Link>
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">遇到畫面中斷、登入或操作問題，可以描述發生前的步驟並附上診斷資料。</p>
      {isAdmin && (
        <div className="space-y-3 border-t border-border pt-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-medium">收到的回報</h3>
            <Button type="button" variant="ghost" size="sm" disabled={loading} onClick={() => void load()}>
              <RefreshCw aria-hidden size={15} /> 重新整理
            </Button>
          </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          {loading && <p role="status" className="text-sm text-muted-foreground">正在讀取回報…</p>}
          {!loading && !error && records.length === 0 && <p className="text-sm text-muted-foreground">目前沒有收到回報。</p>}
          {records.map(record => (
            <details key={record.id} className="rounded-lg border border-border px-3.5 py-3">
              <summary className="cursor-pointer text-sm font-medium">
                {record.category ? feedbackCategoryLabels[record.category] : feedbackKindLabels[record.kind]}
                <span className="ml-2 text-xs font-normal text-muted-foreground">
                  {new Date(record.receivedAt).toLocaleString("zh-TW", { hour12: false })} · {feedbackLabels[record.context.page]}
                </span>
              </summary>
              <div className="mt-3 space-y-3 border-t border-border pt-3 text-sm">
                {record.description && <p className="whitespace-pre-wrap break-words">{record.description}</p>}
                {record.kind === "home-reload" && <p className="text-muted-foreground">同一分頁在首頁操作後 90 秒內重新載入，前一次未記錄到切至背景或離開頁面。中斷原因仍待確認。</p>}
                <dl className="grid gap-2 text-xs sm:grid-cols-2">
                  <div><dt className="text-muted-foreground">瀏覽環境</dt><dd>
                    {[environments[record.context.environment], record.context.app, record.context.iosVersion].filter(Boolean).join(" · ")}
                  </dd></div>
                  <div><dt className="text-muted-foreground">網站版本與部署</dt><dd className="break-all font-mono">
                    {record.context.version} · {record.context.build}
                  </dd></div>
                  <div><dt className="text-muted-foreground">回報編號</dt><dd className="break-all font-mono">{record.id}</dd></div>
                  <div><dt className="text-muted-foreground">{record.kind === "home-reload" ? "最後操作時間" : "回報端時間"}</dt><dd>{new Date(record.at).toLocaleString("zh-TW", { hour12: false })}</dd></div>
                  {record.code && <div><dt className="text-muted-foreground">錯誤代碼</dt><dd className="break-all font-mono">{record.code}</dd></div>}
                </dl>
                {record.frames && (
                  <ul aria-label="程式位置" className="space-y-1 break-all rounded-md bg-muted p-2 font-mono text-xs">
                    {record.frames.map(frame => <li key={frame}>{frame}</li>)}
                  </ul>
                )}
                <FeedbackTrace context={record.context} />
              </div>
            </details>
          ))}
          {next && <Button variant="outline" size="sm" disabled={loading} onClick={() => void load(next)}>載入較早紀錄</Button>}
        </div>
      )}
    </section>
  );
}
