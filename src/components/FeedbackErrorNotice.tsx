"use client";

import { useEffect } from "react";
import { FEEDBACK_PATH } from "@/lib/feedback";
import { captureClientFeedback } from "@/lib/feedback-client";

export function FeedbackErrorNotice({ error, retry }: { error: Error; retry: () => void }) {
  useEffect(() => captureClientFeedback("render", error), [error]);

  return (
    <main className="grid min-h-[60vh] place-items-center bg-background px-4 py-10 text-foreground">
      <div className="w-full max-w-md space-y-4 rounded-lg border border-border bg-card p-6">
        <h1 className="text-xl font-medium">頁面暫時無法顯示</h1>
        <p className="text-sm text-muted-foreground">你可以重試，或把發生問題前的操作回報給管理員。</p>
        <div className="flex flex-wrap gap-3">
          <button type="button" onClick={retry} className="min-h-11 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground">重試</button>
          <a href={FEEDBACK_PATH} className="inline-flex min-h-11 items-center rounded-md border border-border px-4 text-sm">回報網站問題</a>
        </div>
      </div>
    </main>
  );
}
