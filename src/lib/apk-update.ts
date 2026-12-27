/**
 * App 本身最後一次改變是在哪一版。
 *
 * App 開的就是線上網站，網站更新不用重裝；只有 `android/`、`capacitor.config.ts` 或 Capacitor 套件
 * 變了才需要，所以不能拿網站版本來比。忘記改這裡，`tests/unit/apk-update.test.ts` 會紅。
 */
export const ANDROID_SHELL_VERSION = "2.11.1";

const LATEST_RELEASE_API = "https://api.github.com/repos/fycd2006/studio/releases/latest";
const APK_ASSET = "NTUT-CD-Camp-android.apk";
const SNOOZE_KEY = "apk_update_dismissed";
const SNOOZE_MS = 24 * 60 * 60 * 1000;

function parseVersion(version: string): number[] | null {
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(version.trim());
  return match ? match.slice(1).map(Number) : null;
}

/** 看不懂的版本號一律當作不用更新，寧可不提醒也不要亂叫人重裝。 */
export function isOlderVersion(version: string, target: string): boolean {
  const a = parseVersion(version);
  const b = parseVersion(target);
  if (!a || !b) return false;
  const i = a.findIndex((part, index) => part !== b[index]);
  return i >= 0 && a[i] < b[i];
}

interface LatestRelease {
  tag_name?: unknown;
  assets?: { name?: unknown }[];
}

/**
 * 手機上的 App 需要重裝時，回傳可以下載的版本，否則回傳 null。
 *
 * 網站上線比 APK 打包完成早，所以還要確認新的 APK 真的放上去了，
 * 不然使用者會下載到同一個舊版，裝完又被提醒。
 */
export async function findApkUpdate(installed: string, fetchRelease = fetch): Promise<string | null> {
  if (!isOlderVersion(installed, ANDROID_SHELL_VERSION)) return null;
  const response = await fetchRelease(LATEST_RELEASE_API);
  if (!response.ok) return null;
  const release = (await response.json()) as LatestRelease;
  const version = String(release.tag_name ?? "").replace(/^v/, "");
  if (!parseVersion(version) || isOlderVersion(version, ANDROID_SHELL_VERSION)) return null;
  return release.assets?.some((asset) => asset.name === APK_ASSET) ? version : null;
}

/** 按過「稍後」就隔一天再提醒；期間又出新版則照樣提醒。 */
export function isApkUpdateSnoozed(version: string, now = Date.now()): boolean {
  try {
    const saved = JSON.parse(window.localStorage.getItem(SNOOZE_KEY) || "null");
    return saved?.version === version && now < saved.until;
  } catch {
    return false;
  }
}

export function snoozeApkUpdate(version: string, now = Date.now()): void {
  try {
    window.localStorage.setItem(SNOOZE_KEY, JSON.stringify({ version, until: now + SNOOZE_MS }));
  } catch {
    // 存不了就只在這次關掉
  }
}
