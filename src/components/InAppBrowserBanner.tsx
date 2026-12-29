"use client";

import { useEffect, useState } from "react";
import { Check, Compass, Copy, ExternalLink, X } from "lucide-react";
import {
  buildAndroidDefaultBrowserIntentUrl,
  buildIosSafariUrl,
  buildKakaoExternalUrl,
  buildLineExternalUrl,
  detectBrowserEnv,
  stripExternalRedirectParam,
  tryAutoRedirectExternalBrowser,
  type BrowserEnv,
} from "@/lib/browser-env";
import { Button } from "@/components/ui/button";
import { useFirebase } from "@/firebase/provider";

export function ExternalBrowserRedirector() {
  useEffect(() => {
    tryAutoRedirectExternalBrowser();
  }, []);

  return null;
}

interface InAppBrowserBannerProps {
  variant?: "login" | "floating";
}

export function InAppBrowserBanner({ variant = "login" }: InAppBrowserBannerProps) {
  const { user } = useFirebase();
  const [env, setEnv] = useState<BrowserEnv | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    tryAutoRedirectExternalBrowser();
    setEnv(detectBrowserEnv());
  }, []);

  const signedInWithPassword = Boolean(
    user?.providerData.some((provider) => provider.providerId === "password"),
  );

  if (!env?.isInAppBrowser || dismissed || (variant === "floating" && signedInWithPassword)) return null;

  const recommendedBrowser = env.isIOS ? "Safari" : "預設瀏覽器";
  const currentHref = typeof window !== "undefined" ? window.location.href : "";

  const handleCopy = async () => {
    if (!currentHref) return;
    const cleanUrl = stripExternalRedirectParam(currentHref);
    try {
      await navigator.clipboard.writeText(cleanUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      const textarea = document.createElement("textarea");
      textarea.value = cleanUrl;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      try {
        document.execCommand("copy");
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2500);
      } finally {
        document.body.removeChild(textarea);
      }
    }
  };

  const renderPrimaryAction = () => {
    if (!currentHref) return null;

    if (env.isLine) {
      return (
        <Button
          type="button"
          size="sm"
          className="min-h-11 gap-1.5 rounded-lg bg-gradient-to-r from-orange-500 to-orange-600 px-3 text-xs font-semibold text-white shadow-xs hover:from-orange-600 hover:to-orange-700 sm:h-8 sm:min-h-8"
          onClick={() => {
            window.location.href = buildLineExternalUrl(currentHref);
          }}
        >
          <ExternalLink className="size-3.5" aria-hidden="true" />
          用預設瀏覽器開啟
        </Button>
      );
    }

    if (env.isKakaoTalk) {
      return (
        <a
          href={buildKakaoExternalUrl(currentHref)}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-gradient-to-r from-orange-500 to-orange-600 px-3 text-xs font-semibold text-white shadow-xs hover:from-orange-600 hover:to-orange-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary focus-visible:ring-offset-2 sm:h-8 sm:min-h-8"
        >
          <ExternalLink className="size-3.5" aria-hidden="true" />
          用預設瀏覽器開啟
        </a>
      );
    }

    if (env.isAndroid && !env.isWeChat) {
      return (
        <a
          href={buildAndroidDefaultBrowserIntentUrl(currentHref)}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-gradient-to-r from-orange-500 to-orange-600 px-3 text-xs font-semibold text-white shadow-xs hover:from-orange-600 hover:to-orange-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary focus-visible:ring-offset-2 sm:h-8 sm:min-h-8"
        >
          <ExternalLink className="size-3.5" aria-hidden="true" />
          用預設瀏覽器開啟
        </a>
      );
    }

    if (env.isIOS && !env.isWeChat) {
      return (
        <a
          href={buildIosSafariUrl(currentHref)}
          className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-gradient-to-r from-orange-500 to-orange-600 px-3 text-xs font-semibold text-white shadow-xs hover:from-orange-600 hover:to-orange-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary focus-visible:ring-offset-2 sm:h-8 sm:min-h-8"
        >
          <ExternalLink className="size-3.5" aria-hidden="true" />
          用 Safari 開啟
        </a>
      );
    }

    return null;
  };

  const card = (
    <div
      role="region"
      aria-label="建議改用外部瀏覽器"
      className="rounded-xl border border-amber-500/35 bg-amber-50/95 p-3.5 text-amber-950 shadow-sm backdrop-blur-xl dark:border-amber-400/25 dark:bg-amber-950/80 dark:text-amber-100"
    >
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-amber-500/15 text-amber-700 dark:text-amber-300">
          <Compass className="size-4" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-start justify-between gap-2">
            <p className="text-xs font-semibold leading-snug text-amber-950 dark:text-amber-100 sm:text-sm">
              偵測到使用 {env.inAppName} 內建瀏覽器
            </p>
            {variant === "floating" && (
              <button
                type="button"
                aria-label="關閉提示"
                onClick={() => setDismissed(true)}
                className="-mr-2 -mt-2 inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg text-amber-700/80 hover:bg-amber-500/15 hover:text-amber-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600 dark:text-amber-300/80 dark:hover:text-amber-100 sm:-mr-1 sm:-mt-1 sm:min-h-8 sm:min-w-8"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            )}
          </div>
          <p className="text-xs leading-relaxed text-amber-900/85 dark:text-amber-200/85">
            Google 安全性政策禁止於 App 內建瀏覽器進行帳號驗證，建議改用{" "}
            <span className="font-semibold">{recommendedBrowser}</span>{" "}
            開啟以順利登入與獲得最佳體驗。
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-1.5">
            {renderPrimaryAction()}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="min-h-11 gap-1.5 rounded-lg border-amber-500/35 bg-white/80 px-3 text-xs font-medium text-amber-950 hover:bg-white dark:border-amber-400/30 dark:bg-white/10 dark:text-amber-100 dark:hover:bg-white/15 sm:h-8 sm:min-h-8"
              onClick={() => void handleCopy()}
            >
              {copied ? (
                <>
                  <Check className="size-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  已複製網址
                </>
              ) : (
                <>
                  <Copy className="size-3.5" aria-hidden="true" />
                  複製網址
                </>
              )}
            </Button>
          </div>
          <p className="pt-1 text-xs leading-relaxed text-amber-900/85 dark:text-amber-200/85">
            若未自動跳轉，請點選右上角或右下角「⋯」→「以預設瀏覽器開啟」
          </p>
        </div>
      </div>
    </div>
  );

  if (variant === "floating") {
    return (
      <div className="pointer-events-none fixed inset-x-3 bottom-[calc(5.5rem+env(safe-area-inset-bottom))] z-[72] sm:inset-x-6 md:bottom-24">
        <div className="pointer-events-auto mx-auto max-w-lg">{card}</div>
      </div>
    );
  }

  return card;
}
