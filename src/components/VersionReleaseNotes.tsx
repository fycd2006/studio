import { ChevronDown } from "lucide-react";
import { RELEASE_SECTIONS, type VersionHistoryEntry } from "@/data/version-history";

const sectionDot: Record<(typeof RELEASE_SECTIONS)[number][0], string> = {
  added: "bg-emerald-500",
  improved: "bg-orange-500",
  fixed: "bg-sky-500",
};

export function VersionReleaseNotes({ entry, defaultOpen = false }: { entry: VersionHistoryEntry; defaultOpen?: boolean }) {
  const date = new Intl.DateTimeFormat("zh-TW", { dateStyle: "long", timeZone: "Asia/Taipei" }).format(
    new Date(entry.date + "T00:00:00+08:00"),
  );

  return (
    <article className="grid items-start gap-2 sm:grid-cols-[7.5rem_minmax(0,1fr)] sm:gap-4">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 sm:flex-col sm:items-start sm:gap-1.5 sm:pt-3">
        <span className="rounded-full bg-tonal-primary-soft px-2.5 py-0.5 text-xs font-semibold tabular-nums text-tonal-on-primary-soft">
          v{entry.version}
        </span>
        <time dateTime={entry.date} className="text-xs tabular-nums text-muted-foreground">{date}</time>
      </div>
      <div className="space-y-3 rounded-2xl bg-surface-container-high/70 px-4 py-3.5 text-card-foreground">
        <h4 className="text-base font-semibold tracking-tight">{entry.title}</h4>
        {"changes" in entry ? (
          <>
            <p className="text-sm leading-relaxed text-muted-foreground">{entry.summary}</p>
            <div className="space-y-2">
              {RELEASE_SECTIONS.map(([key, label]) => {
                const items = entry.changes[key];
                if (!items.length) return null;
                return (
                  <details key={key} open={defaultOpen} className="group rounded-xl bg-surface-container">
                    <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                      <span className={`size-2 rounded-full ${sectionDot[key]}`} aria-hidden="true" />
                      {label}
                      <span className="text-xs tabular-nums text-muted-foreground">({items.length})</span>
                      <ChevronDown aria-hidden="true" className="ml-auto size-4 shrink-0 text-muted-foreground transition-transform duration-200 ease-camp-enter group-open:rotate-180 motion-reduce:transition-none" />
                    </summary>
                    <ul className="list-disc space-y-1.5 border-t border-foreground/[0.08] py-3 pl-8 pr-3 text-sm leading-relaxed">
                      {items.map(item => <li key={item}>{item}</li>)}
                    </ul>
                  </details>
                );
              })}
            </div>
          </>
        ) : (
          <ul className="list-disc space-y-1.5 pl-4 text-sm leading-relaxed text-muted-foreground">
            {entry.highlights.map((item, index) => <li key={index}>{item}</li>)}
          </ul>
        )}
      </div>
    </article>
  );
}
