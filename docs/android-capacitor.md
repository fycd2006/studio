# Android 原生殼（Capacitor）建置與金鑰設定

本專案使用 Capacitor 7 包裝線上版 [https://ntutcdcamp.vercel.app](https://ntutcdcamp.vercel.app)，提供 Android 原生殼（iOS 維持免費 PWA 體驗）。網站只要合併回 `main` 並部署，Android App 開啟即自動載入最新版，僅在新增原生外掛或更新 App 圖示時才需重新打包 APK。

## 包含的原生能力

| 能力 | 實作位置 | 說明 |
|---|---|---|
| 頂部狀態列＋底部系統手勢列即時同色 | `android/app/src/main/java/tw/edu/ntut/cdcamp/SystemChromePlugin.java` + `src/lib/theme-color.ts` | 切換淺／深主題、開啟抽屜／彈窗變暗、計時省電模式（OLED／日光）時，頂底系統列與圖示反白毫秒級同步，不再出現異色底條。底部面板打開時，頂部跟著遮罩變暗，底部手勢列改用面板的顏色（舊版 APK 不支援上下分色，需重新打包安裝） |
| 外層鎖定不縮放、內層表格可縮放 | `android/app/src/main/java/tw/edu/ntut/cdcamp/MainActivity.java` + `src/components/ui/PinchZoomContainer.tsx` | 停用外層 WebView 縮放，僅保留表格與藍圖畫布的內層兩指縮放 |
| Android 原生 Google 登入 | `@capacitor-firebase/authentication` + `src/lib/capacitor-bridge.ts` | 避開 Google 封鎖 WebView `signInWithPopup`（403 `disallowed_useragent`） |
| 原生觸覺回饋與實體返回鍵 | `@capacitor/haptics` + `@capacitor/app` | 依序返回站內瀏覽歷程，最底層才退至背景 |
| 系統鬧鐘音軌統一響鈴（前景服務完整播放） | `CampAlarmEngine.java` + `CampAlarmService.java` + `android/app/src/main/res/raw/` + `src/lib/alarm-audio.tsx` | 預先拼接完整 16-bit PCM 緩衝區並透過前景服務＋`AudioTrack` (`USAGE_ALARM`) 連續播放完整秒數（3–60 秒不斷音），媒體靜音時仍會響，並即時回傳響鈴狀態給 WebView |
| 原生通知、即時倒數列、FCM 關 App 喚醒與鎖屏全螢幕鬧鐘頁 | `CampNotificationHelper.java` + `CampAlarmReceiver.java` + `CampAlarmActivity.java` + `CampFcmService.java` + `src/hooks/use-timer-alarms.ts` | 登入後雙軌訂閱（Android SDK 持久化＋`/api/timer/push-subscribe`）FCM 高優先 data-only 計時廣播（僅 `start`/`extend` 用 `high`、`stop`/`reset` 用 `normal`，避免 Google 降權；處理時持有 `PARTIAL_WAKE_LOCK`），即使 App 已滑掉或進入待機，仍能跳出橫幅＋常駐 `Chronometer` 倒數列並於背景排好 `AlarmManager.setAlarmClock()`；附 5 秒個人背景推播實測與各品牌防殺速查 |

---

## 首次設定：啟用原生 Google 登入與正式簽章 APK

本 repo 為公開專案，**切勿將 `google-services.json` 或 `.jks` 金鑰 commit 至 Git**（已於 `.gitignore` 忽略），請透過 GitHub Actions Secrets 注入。

### 1. 產生 Android 簽章 Keystore（只需做一次）

在本機安裝有 Java（JDK 17+）的終端機執行：

```bash
keytool -genkey -v -keystore ntut-cd-camp-release.jks -alias cd-camp -keyalg RSA -keysize 2048 -validity 10000
```

查詢此金鑰的 **SHA-1** 與 **SHA-256** 指紋：

```bash
keytool -list -v -keystore ntut-cd-camp-release.jks -alias cd-camp
```

> 若要先測試 Debug APK 並啟用 Google 登入，也可用同樣方式在 Firebase Console 補登 Debug Keystore 的 SHA-1。

### 2. 在 Firebase Console 註冊 Android App

1. 前往專案的 **Firebase Console → 專案設定 → 您的應用程式 → 新增應用程式（Android）**。
2. Android 套件名稱（Package Name）填入：**`tw.edu.ntut.cdcamp`**。
3. 填入步驟 1 取得的 **SHA-1**（與 SHA-256）。
4. 下載 **`google-services.json`**（切勿放進 Git）。
5. 確認 **Authentication → Sign-in method → Google** 已啟用。

### 3. 設定 GitHub Repository Secrets

前往 GitHub Repo → **Settings → Secrets and variables → Actions → New repository secret**：

先將檔案轉成單行 Base64（PowerShell 範例）：

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("google-services.json")) | Set-Clipboard
[Convert]::ToBase64String([IO.File]::ReadAllBytes("ntut-cd-camp-release.jks")) | Set-Clipboard
```

新增以下 Secrets：

| Secret 名稱 | 必填 | 說明 |
|---|---|---|
| `ANDROID_GOOGLE_SERVICES_JSON_B64` | 原生 Google 登入必填 | `google-services.json` 的 Base64 字串 |
| `ANDROID_KEYSTORE_B64` | 正式簽章 APK 必填 | `ntut-cd-camp-release.jks` 的 Base64 字串 |
| `ANDROID_KEYSTORE_PASSWORD` | 正式簽章 APK 必填 | Keystore 密碼 |
| `ANDROID_KEY_ALIAS` | 正式簽章 APK 必填 | Key 別名（例如 `cd-camp`） |
| `ANDROID_KEY_PASSWORD` | 正式簽章 APK 必填 | Key 密碼 |

> 尚未設定 Keystore Secrets 前，仍可直接手動跑 Workflow 產出 **Debug APK** 安裝到手機測試介面、頭尾系統列同步、縮放與 Email 登入。

### 4. 在雲端打包並下載 APK

1. 前往 GitHub Repo → **Actions → Build Android APK → Run workflow**。
2. 選擇 `release`（已設 Keystore Secrets）或 `debug`。
3. 執行完成後於該次 Run 的 **Artifacts** 下載 `NTUT-CD-Camp-v*.apk`，傳至社團群組或雲端硬碟即可安裝。

## App 內的更新提醒

使用者的 App 太舊、而且新的 APK 已經放上 GitHub Release，App 才會跳出「App 有新版」，設定頁也會出現更新按鈕。只有網站更新時不會提醒。

- 需要重裝的版本寫在 `src/lib/apk-update.ts` 的 `ANDROID_SHELL_VERSION`。改到 `android/`、`capacitor.config.ts` 或 Capacitor 套件卻沒更新它，`npm run verify` 會紅，並說明要改哪裡。
- 改了之後要記得發布 APK（執行 Build Android APK，並保留 `publish_release`）。APK 沒放上去，就不會有人看到提醒。
