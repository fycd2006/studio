"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Check, Copy, MessageSquareWarning, RefreshCw, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { TonalCard } from "@/components/ui/studio-primitives";
import { useFirebase } from "@/firebase/provider";
import { FeedbackTrace } from "@/components/FeedbackTrace";
import { cn } from "@/lib/utils";
import {
  FEEDBACK_API, FEEDBACK_PATH, feedbackCategories, feedbackCategoryLabels, feedbackKindLabels, feedbackLabels,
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

type FilterValue = "all" | (typeof feedbackCategories)[number] | "home-reload";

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
  const [filter, setFilter] = useState<FilterValue>("all");
  const [query, setQuery] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copyErrorId, setCopyErrorId] = useState<string | null>(null);

  const filteredRecords = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    return records.filter((record) => {
      if (filter === "home-reload" && record.kind !== "home-reload") return false;
      if (filter !== "all" && filter !== "home-reload" && record.category !== filter) return false;
      if (!keyword) return true;
      const haystack = [
        record.id,
        record.description ?? "",
        record.code ?? "",
        record.context.page,
        feedbackLabels[record.context.page] ?? "",
        record.context.version,
        record.context.app ?? "",
      ].join(" ").toLowerCase();
      return haystack.includes(keyword);
    });
  }, [records, filter, query]);

  async function copyRecordId(id: string) {
    setCopyErrorId(null);
    try {
      await navigator.clipboard.writeText(id);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2000);
    } catch {
      setCopiedId(null);
      setCopyErrorId(id);
    }
  }

  return (
    <TonalCard className="space-y-5 p-5 sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-xl font-medium">
          <MessageSquareWarning size={20} aria-hidden className="text-tonal-primary" /> 問題回報
        </h2>
        <Button asChild variant="outline" size="sm" className="min-h-11 sm:min-h-9">
          <Link href={FEEDBACK_PATH}>回報網站問題 <ArrowUpRight aria-hidden size={15} /></Link>
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">遇到畫面中斷、登入或操作問題，可以描述發生前的步驟並附上診斷資料。</p>
      {isAdmin && (
        <div className="space-y-3 border-t border-border pt-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-medium">
              收到的回報
              {records.length > 0 && (
                <span role="status" aria-atomic="true" className="ml-2 text-xs font-normal text-muted-foreground tabular-nums">
                  {filteredRecords.length === records.length
                    ? `${records.length} 筆`
                    : `${filteredRecords.length} / ${records.length} 筆`}
                </span>
              )}
            </h3>
            <Button type="button" variant="ghost" size="sm" disabled={loading} onClick={() => void load()} className="min-h-11 sm:min-h-9">
              <RefreshCw aria-hidden size={15} /> 重新整理
            </Button>
          </div>
          {records.length > 0 && (
            <div className="space-y-2.5">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <Input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="搜尋編號、描述、頁面或版本…"
                  aria-label="搜尋問題回報"
                  className="h-11 pl-9 text-base md:h-9 md:text-sm"
                />
              </div>
              <div role="group" aria-label="篩選回報類型" className="flex flex-wrap gap-1.5">
                {([
                  ["all", "全部"],
                  ...feedbackCategories.map((c) => [c, feedbackCategoryLabels[c]] as const),
                  ["home-reload", feedbackKindLabels["home-reload"]],
                ] as const).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={filter === value}
                    onClick={() => setFilter(value)}
                    className={cn(
                      "min-h-11 md:min-h-9 rounded-full px-3 py-1 text-xs font-medium transition-transform duration-150 ease-camp-enter motion-safe:active:scale-[0.97] motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      filter === value
                        ? "bg-tonal-primary text-tonal-on-primary"
                        : "bg-surface-container-high text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          {loading && <p role="status" className="text-sm text-muted-foreground">正在讀取回報…</p>}
          {!loading && !error && records.length === 0 && <p className="text-sm text-muted-foreground">目前沒有收到回報。</p>}
          {!loading && !error && records.length > 0 && filteredRecords.length === 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface-container-high/50 px-3.5 py-3 text-sm text-muted-foreground">
              <span>找不到符合篩選條件的回報。</span>
              <Button type="button" variant="ghost" size="sm" onClick={() => { setFilter("all"); setQuery(""); }}>
                清除篩選
              </Button>
            </div>
          )}
          {filteredRecords.map(record => (
            <details key={record.id} className="rounded-xl border border-border px-3.5 py-3">
              <summary className="flex min-h-11 cursor-pointer list-none flex-col justify-center rounded-lg py-1 text-sm font-medium transition-opacity duration-150 active:opacity-80 motion-reduce:transition-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary [&::-webkit-details-marker]:hidden">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span>
                    {record.category ? feedbackCategoryLabels[record.category] : feedbackKindLabels[record.kind]}
                  </span>
                  <span className="text-xs font-normal tabular-nums text-muted-foreground">
                    {new Date(record.receivedAt).toLocaleString("zh-TW", { hour12: false })} · {feedbackLabels[record.context.page]}
                  </span>
                </div>
                {record.description && (
                  <p className="mt-1 truncate text-xs font-normal text-muted-foreground">
                    {record.description}
                  </p>
                )}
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
                  <div>
                    <dt className="text-muted-foreground">回報編號</dt>
                    <dd className="flex flex-wrap items-center gap-2">
                      <span className="break-all font-mono">{record.id}</span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-11 px-2.5 text-xs md:h-8"
                        onClick={() => void copyRecordId(record.id)}
                      >
                        {copiedId === record.id ? <><Check aria-hidden size={13} /> 已複製</> : <><Copy aria-hidden size={13} /> 複製編號</>}
                      </Button>
                      {copyErrorId === record.id && (
                        <span role="alert" className="text-xs text-tonal-alert">
                          無法複製，請手動選取回報編號。
                        </span>
                      )}
                      <span role="status" className="sr-only">
                        {copiedId === record.id ? "已複製回報編號" : ""}
                      </span>
                    </dd>
                  </div>
                  <div><dt className="text-muted-foreground">{record.kind === "home-reload" ? "最後操作時間" : "回報端時間"}</dt><dd className="tabular-nums">{new Date(record.at).toLocaleString("zh-TW", { hour12: false })}</dd></div>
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
    </TonalCard>
  );
}
