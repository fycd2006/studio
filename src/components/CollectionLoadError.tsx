"use client";

import { RefreshCw, WifiOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useTranslation } from "@/lib/i18n-context";

type CollectionResource = "camps" | "plans" | "tables";

interface CollectionLoadErrorProps {
  resource: CollectionResource;
  page?: boolean;
}

const TITLES = {
  camps: {
    zh: "無法載入營隊資料",
    en: "Unable to load camps",
  },
  plans: {
    zh: "無法載入教案",
    en: "Unable to load lesson plans",
  },
  tables: {
    zh: "無法載入輪站表",
    en: "Unable to load rotation tables",
  },
} as const;

export function CollectionLoadError({
  resource,
  page = false,
}: CollectionLoadErrorProps) {
  const { language } = useTranslation();
  const isEn = language === "en";

  return (
    <div
      role="alert"
      data-testid={`collection-error-${resource}`}
      className={
        page
          ? "flex min-h-[100dvh] flex-col items-center justify-center bg-background px-6 text-center"
          : "flex min-h-[420px] flex-col items-center justify-center px-6 text-center"
      }
    >
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-surface-container-high text-muted-foreground">
        <WifiOff className="h-6 w-6" aria-hidden="true" />
      </div>

      <h2 className="text-lg font-medium text-foreground">
        {TITLES[resource][isEn ? "en" : "zh"]}
      </h2>

      <p className="mt-2 max-w-sm text-sm leading-relaxed text-muted-foreground">
        {isEn
          ? "Check your connection and access permissions, then reload the page."
          : "請確認網路連線與存取權限，再重新整理頁面。"}
      </p>

      <Button
        type="button"
        className="mt-6 gap-2"
        onClick={() => window.location.reload()}
        data-testid={`collection-retry-${resource}`}
      >
        <RefreshCw className="h-4 w-4" aria-hidden="true" />
        {isEn ? "Reload page" : "重新整理頁面"}
      </Button>
    </div>
  );
}
