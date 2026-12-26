"use client";

import { useEffect, useState } from "react";
import { findApkUpdate } from "@/lib/apk-update";
import { getInstalledAndroidVersion } from "@/lib/capacitor-bridge";

let pending: Promise<string | null> | null = null;

// 提醒和設定頁共用同一次查詢；失敗就忘掉，下次還能再試
function checkApkUpdate(): Promise<string | null> {
  pending ??= getInstalledAndroidVersion()
    .then((installed) => (installed ? findApkUpdate(installed) : null))
    .catch(() => {
      pending = null;
      return null;
    });
  return pending;
}

/** 手機上的 Android App 需要重裝時，回傳新版本號。 */
export function useApkUpdate(): string | null {
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    void checkApkUpdate().then((found) => {
      if (active) setVersion(found);
    });
    return () => {
      active = false;
    };
  }, []);
  return version;
}
