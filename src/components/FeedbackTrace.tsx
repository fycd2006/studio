import { feedbackLabels, type FeedbackContext } from "@/lib/feedback";

export function FeedbackTrace({ context }: { context: FeedbackContext }) {
  if (!context.trace.length) return <p className="text-sm text-muted-foreground">這個瀏覽器沒有可附上的近期操作紀錄。</p>;
  return (
    <ol className="divide-y divide-border/70">
      {context.trace.map((step, index) => (
        <li key={index} className="flex flex-wrap items-baseline gap-x-3 py-2 text-sm">
          <time dateTime={new Date(step.at).toISOString()} className="font-mono text-xs tabular-nums text-muted-foreground">
            {new Date(step.at).toLocaleTimeString("zh-TW", { hour12: false })}
          </time>
          <span>{feedbackLabels[step.page]} · {feedbackLabels[step.action]}{step.count > 1 ? ` × ${step.count}` : ""}</span>
        </li>
      ))}
    </ol>
  );
}
