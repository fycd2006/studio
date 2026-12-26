"use client";

import Link from "next/link";
import { TonalCard } from "@/components/ui/studio-primitives";
import { useTranslation } from "@/lib/i18n-context";

export default function NotFound() {
  const isEn = useTranslation().language === "en";

  return (
    <div className="grid min-h-[80dvh] place-items-center px-4 py-24">
      <TonalCard className="w-full max-w-md space-y-5 p-8 text-center">
        <div className="space-y-2">
          <h1 className="text-xl font-semibold tracking-tight text-foreground">
            {isEn ? "Page not found" : "找不到這個頁面"}
          </h1>
          <p className="text-sm leading-relaxed text-muted-foreground">
            {isEn ? "The link may be wrong, or the page has moved." : "網址可能有誤，或頁面已經移走。"}
          </p>
        </div>
        <div className="flex flex-wrap justify-center gap-2">
          <Link
            href="/"
            className="inline-flex h-11 items-center rounded-full bg-tonal-primary px-5 text-sm font-semibold text-tonal-on-primary hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
          >
            {isEn ? "Back to Home" : "回首頁"}
          </Link>
          <Link
            href="/plans"
            className="inline-flex h-11 items-center rounded-full bg-surface-container-high px-5 text-sm font-medium text-foreground hover:bg-surface-container-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary"
          >
            {isEn ? "Plans" : "看教案"}
          </Link>
        </div>
      </TonalCard>
    </div>
  );
}
