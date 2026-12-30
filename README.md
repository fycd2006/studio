# NTUT CD Camp — Volunteer Studio (北科崇德青年志工營隊教案工作台)

一套專為營隊設計的現代化全功能教案編輯、排程調度與活動管理工作台。支援即時協作、版本歷史比對、Google Docs 風格吸頂排版、手機端鍵盤避讓置底工具列、自動輪站調度演算法、道具採買清點，以及 PDF / Word 完整匯出功能。手機可用瀏覽器或 Android App 開啟。

---

## 🛠️ 技術棧 (Tech Stack)

- **框架**：[Next.js 15 (App Router)](https://nextjs.org/) + [React 19](https://react.dev/)
- **語言**：[TypeScript](https://www.typescriptlang.org/)
- **樣式與元件**：[Tailwind CSS](https://tailwindcss.com/) + [Radix UI](https://www.radix-ui.com/) + Lucide Icons
- **後端與資料庫**：[Firebase 11](https://firebase.google.com/) (Firestore、Authentication)
- **動畫與互動**：[Framer Motion](https://www.framer.com/motion/) + [@hello-pangea/dnd](https://github.com/hello-pangea/dnd)
- **編輯器與畫布**：以 [Tiptap](https://tiptap.dev/) 製作的 O2RichEditor + [Fabric.js](http://fabricjs.com/) 手繪藍圖
- **匯出工具**：`docx`、`pdfkit`、`xlsx`、`file-saver`
- **Android App**：[Capacitor 7](https://capacitorjs.com/) 外殼，開啟時載入線上站

---

## 🚀 快速開始 (Quick Start)

### 1. 環境需求
- **Node.js**：`>= 22.18`（與 CI 相同；單元測試直接執行 TypeScript，舊版跑不起來）
- **套件管理器**：`npm`

### 2. 安裝依賴
```bash
git clone https://github.com/fycd2006/studio.git
cd studio
npm install
```

### 3. 配置環境變數
複製 `.env.example` 為 `.env.local` 並填入對應的 Firebase 與 API 金鑰：
```bash
cp .env.example .env.local
```

> **重要**：請向專案負責人索取開發環境用 `.env.local` 內容，切勿將任何金鑰 commit 至 Git。

### 4. 啟動開發伺服器
```bash
npm run dev
```
瀏覽器開啟 [http://localhost:3000](http://localhost:3000)（或 3001）。

### 5. 常用指令
| 指令 | 說明 |
| :--- | :--- |
| `npm run dev` | 啟動本機開發伺服器 |
| `npm run build` | 執行 Next.js 生產環境打包編譯 |
| `npm run start` | 啟動生產打包後之伺服器 |
| `npm run lint` | 執行 ESLint 程式碼檢查 |
| `npm run verify` | **發 PR 前必跑**：型別、Lint、單元測試、文件路徑、版本一致性、設計規範一次跑完，和 CI 是同一支 |
| `npm run typecheck` | 只跑型別檢查（主專案 + cypress 兩份 tsconfig） |
| `npm run test:unit` | 只跑單元測試（`tests/unit/`，不到兩秒） |
| `npm run check:docs` | 檢查文件提到的檔案、指令與連結是否還存在 |
| `npm run check:design` | 檢查樣式有沒有違反設計規範（見 [DESIGN.md](DESIGN.md)） |
| `npm run e2e` | 跑 Cypress E2E（自動起 Firebase emulator 與專用 dev server；Windows 請在 Git Bash 執行） |
| `npm run e2e:open` | 同上，但開 Cypress GUI |
| `npm run release -- <major\|minor\|patch> <notes.json>` | 準備版本號與更新日誌 |

---

## 🧪 E2E 測試 (Cypress)

```bash
npm run e2e                                      # 全部
npm run e2e -- --spec cypress/e2e/feature_test/auth/login.cy.ts   # 單一支
npm run e2e:open                                 # GUI
```

**E2E 一律跑在 Firebase emulator 上，不會碰到任何真實的 Firebase 專案。**
`scripts/e2e.sh` 會依序起 emulator（firestore 8080 / auth 9099）→ 專用 dev server（port 3100，
帶測試專用帳密與 emulator 連線設定）→ Cypress，結束時自動收掉。

⚠️ 不要直接 `npx cypress run`：一般的 `npm run dev` 讀 `.env.local`，會連到**真的** Firebase 專案，
而測試每支開始前都會清空資料庫。`cypress/support/e2e.ts` 的 `before()` 有三道擋板
（受測網址必須是本機、emulator 位址必須有、前端必須真的接上 emulator），不符就當場停。

查 API 的 input/output（截圖和錄影都答不出「送了什麼、回了什麼」）：

```bash
CYPRESS_ENABLE_API_LOG=true npm run e2e -- --spec <那一支>
# 讀 cypress/reports/<spec>-<測試名>-api-log.json
```

| 路徑 | 內容 |
| :--- | :--- |
| `cypress/e2e/feature_test/<功能>/` | UI 整合測試（禁 mock、禁純 `cy.request`） |
| `cypress/e2e/access_page/` | 頁面可及性 / 權限閘門掃描 |
| `cypress/e2e/api/` | 純 API 測試 |
| `cypress/e2e/edge_cases/` | 邊界與錯誤處理 |
| `cypress/e2e_fixture/` | **唯一**允許 mock API 回應的地方 |
| `cypress/README.md` | 測試帳號、資料夾分類、紅了怎麼查 |
| `cypress/support/commands.ts` | 共用指令（`cy.loginAs` / `cy.setupCampScenario` / `cy.visitApp` …）—— 寫新測試前先看這份 |
| `cypress/plugins/firestore.ts` | node 端 fixture：清空 / 建 scenario / 清 scenario（含清乾淨自證） |
| `src/firebase/emulator.ts` | emulator 連線判斷（正式環境永遠不接） |
| `.claude/skills/camp-cypress-test-fe/` | 測試規範：實測踩過的反模式與 fixture 契約 |

需要 Java（Firestore emulator 是 jar）。`firebase-tools` 已在 devDependencies，不需要全域安裝。

---

## 📁 專案目錄結構 (Directory Structure)

```text
├── src/
│   ├── app/                      # Next.js App Router 路由
│   │   ├── page.tsx              # 首頁 (Landing / Hero)
│   │   ├── plans/                # 教案列表與分類頁面
│   │   │   ├── page.tsx          # 教案總覽清單
│   │   │   └── [id]/page.tsx     # 單一教案編輯頁面
│   │   ├── admin/                # 行政中心 (計時、輪站表、道具總覽)
│   │   ├── api/                  # 後端 API Routes
│   │   ├── settings/             # 個人帳號與營隊專案設定
│   │   └── login/                # 登入與身分驗證
│   ├── components/               # 核心 UI 與業務元件
│   │   ├── PlanEditor.tsx        # 核心教案編輯器 (Google Docs 樣式)
│   │   ├── MarkdownToolbar.tsx   # 富文本格式工具列 (字型、樣式、顏色、清單、表格)
│   │   ├── O2RichEditor.tsx      # 雙向綁定富文本輸入框
│   │   ├── TransparentNavbar.tsx # 全站透明動態導覽列 (支援手機底導與教案自動避讓)
│   │   ├── RollingNumber.tsx     # 首頁倒數的滾動數字
│   │   ├── PropsBoard.tsx        # 行政中心的道具總覽
│   │   ├── PropsTable.tsx        # 單一教案內的道具表
│   │   ├── ui/ReflowZoom.tsx     # 兩指縮放並重新排版（道具總覽用）
│   │   ├── ui/PinchZoomContainer.tsx # 兩指縮放、可拖曳檢視（表格與畫布用）
│   │   ├── FabricCanvas.tsx      # 手繪視覺藍圖畫布
│   │   └── VersionHistorySidebar.tsx # 歷史版本抽屜
│   ├── lib/                      # 核心業務邏輯與演算法
│   │   ├── plans-context.tsx     # 全域教案狀態機 (Firestore 即時監聽、CRUD、版本比對)
│   │   ├── rotation-scheduler.ts # 跑關輪站調度排程演算法
│   │   ├── theme-color.ts        # 手機頂部與底部系統列的顏色
│   │   ├── export-utils.ts       # PDF 與 Word (.docx) 匯出模組
│   │   └── utils.ts              # 工具函式與樣式合併 (cn, Tailwind)
│   ├── types/                    # TypeScript 型別宣告 (plan.ts 等)
│   └── hooks/                    # 自訂 React Hooks (usePresence, useToast 等)
├── android/                      # Android App 外殼 (Capacitor)
├── docs/                         # 技術文檔與規格書
│   ├── android-capacitor.md      # APK 建置、簽章與原生功能
│   ├── image-processing/         # OpenCV 藝術風格圖片處理引擎文件
│   └── archive/                  # 歷史規劃與重構記錄
├── firestore.rules               # Firestore 資料庫安全性讀寫規則
├── .env.example                  # 環境變數範本檔
└── package.json                  # 專案依賴與腳本
```

---

## 🧭 核心功能與模組架構地圖

### 1. 教案編輯器 (PlanEditor)
- **檔案**：`src/components/PlanEditor.tsx`、`src/components/MarkdownToolbar.tsx`
- **電腦版 (Desktop)**：
  - 採用 **Google Docs 雙層實色吸頂列**（`sticky top-0`）。
  - **頂部列**：整合上一頁導航、組別徽章、標題即時修改、雲端儲存狀態（`已儲存至雲端` / `儲存中...`）、版本紀錄、Word/PDF 匯出選單。
  - **折疊功能**：點擊右側 `^` / `v` 按鈕可自由收闔頂部列，僅留下排版工具列，極大化寫作畫布。
- **手機版 (Mobile)**：
  - **預設檢視模式**：右下角常駐 Google Docs 風格的**懸浮編輯筆（Pencil FAB）**，滑動頁面不誤觸。
  - **編輯模式**：點擊編輯筆後，格式化工具列**平滑升起置於螢幕最底端**（`fixed bottom-0`）。
  - **鍵盤避讓追蹤**：透過 `window.visualViewport` 動態調整底距，當虛擬鍵盤彈出時自動貼緊鍵盤頂部。

### 2. 全域狀態管理與版本歷史 (PlansContext)
- **檔案**：`src/lib/plans-context.tsx`
- **職責**：
  - 封裝 Firestore 的即時 Collection 監聽與 CRUD。
  - 支援自動定期存檔（Debounced Auto-save）。
  - 版本快照與差異比對（使用 `jsondiffpatch` 呈現修改前後的高亮 diff）。
  - 多人協作在線狀態（Presence 與光標佔用指示）。

### 3. 跑關輪站調度演算法 (Rotation Scheduler)
- **檔案**：`src/lib/rotation-scheduler.ts`
- **職責**：營隊關卡與小隊動線自動排程，支援防撞站、時段分派、小隊分組負載平衡。輪數會自動排到每隊走完每一關（例如 8 隊 3 關排 4 輪，4 隊 6 關排 6 輪）。

### 4. 行政中心 (Admin)
- **檔案**：`src/app/admin/page.tsx`、`src/components/AdminSection.tsx`、`src/components/PropsBoard.tsx`
- **職責**：活動計時、輪站表與道具總覽三個分頁。
- **道具總覽**：
  - 「活動道具」、「教學道具」用來採買清點（社團已有／待購買），解鎖後可直接編輯；「全營期道具」是核對用的總表，只能勾選。
  - 手機用兩指縮放，內容會依寬度重新排版，不需要左右滑；縮放後右下角會出現縮小、還原、放大按鈕。

### 5. 首頁倒數
- **檔案**：`src/app/page.tsx`、`src/components/RollingNumber.tsx`
- **職責**：依營期設定顯示剩餘天數或營期第幾天。跨過午夜、或從背景切回來時會自動更新，數字以滾動動畫呈現；裝置開啟「減少動態效果」時直接換成新數字。

### 6. 手機系統列與 Android App
- **檔案**：`src/lib/theme-color.ts`、`src/lib/capacitor-bridge.ts`、`android/`
- **職責**：讓手機頂部狀態列與底部手勢列跟畫面同色。底部面板打開時，頂部跟著遮罩變暗，底部維持面板的顏色。
- 網站部署後 App 會直接載入新版；只有改到 `android/` 的原生程式才需要重新打包並安裝 APK，步驟見 [docs/android-capacitor.md](docs/android-capacitor.md)。

---

## 🤝 協作開發規範 (Git Workflow)

為避免多人協作時產生衝突或覆蓋線上程式碼，請遵守以下規則：

1. **分支管理**：
   - `main` 分支受保護，**請勿直接 push 至 `main`**。
   - 所有開發請從 `main` 切出特性分支：
     - 新功能：`git checkout -b feat/feature-name`
     - 修復錯誤：`git checkout -b fix/issue-name`
2. **Commit 規範**：
   - 採用 Conventional Commits 格式，例如：
     - `feat(editor): add table column resize support`
     - `fix(scheduler): resolve conflict in round 3 timing`
     - `refactor(auth): simplify role verification hook`
3. **提交 PR 前自我檢查**：
   ```bash
   npm run verify     # 型別、Lint、單元測試、文件路徑、版本一致性、設計規範
   npm run build      # 確認打包建置無報錯
   ```
   - PR 會自動跑 `verify`、`npm run build` 與 E2E（已設為 CI 失敗項目；若遇失敗可於該次執行下載截圖與錄影）。
   - 用 AI 工具協作時，規則在 [AGENTS.md](AGENTS.md)。
4. **線上安全性保護**：
   - 請勿在未討論的情況下修改或發布 `firestore.rules`。
   - 請勿在客戶端程式碼硬編碼任何 Service Account 私鑰或憑證。

## 個人帳號與成員管理

在 Firebase Authentication 啟用 Email/Password 和 Google 登入，並把網站網域加入 Authorized domains。忘記密碼使用 Firebase 內建的密碼重設信，可在 Authentication 的 Templates 調整寄件名稱與信件內容。

部署 Next.js 伺服器時，提供同一個 Firebase 專案的 Admin SDK 憑證。在支援 Application Default Credentials 的環境可直接使用執行身分，在其他主機可設定伺服器端秘密 `FIREBASE_ADMIN_SERVICE_ACCOUNT`（服務帳戶 JSON）。正式環境需設定 `CAMP_ADMIN_CODE` 和 `CAMP_CREW_CODE` 作為營隊通行碼。上述秘密僅供伺服器使用。發布帳號功能時，需同步部署本專案的 Firestore Rules。

Firebase Emulator 模式會標示「模擬 Google 登入（本機測試）」，並提供自動化測試用的共用帳號。正式站會開啟 Google 帳戶選擇視窗，由 Google 驗證登入身分。首次登入需要綁定綽號與通行碼，之後沿用個人帳號。


## 版本編號與更新日誌

版本採用 [SemVer](https://semver.org/lang/zh-TW/) 的 `主版號.次版號.修訂號`。網站與 Git 標籤加上 `v`，`package.json` 和 lockfile 使用純數字版本。這次 v2 的完整版本號是 `v2.0.0`。

| 變更內容 | 發布類型 | 範例 |
| --- | --- | --- |
| 登入、資料格式或既有流程出現不相容變更 | `major`，次版號與修訂號歸零 | v2.4.7 → v3.0.0 |
| 相容的新功能或具實質影響的改善 | `minor`，修訂號歸零 | v2.4.7 → v2.5.0 |
| 相容的錯誤修正或小幅調整 | `patch` | v2.4.7 → v2.4.8 |

同批變更採用影響最高的發布類型。從最新正式版本遞增，已發布的版本號保留給原有內容。一般提交維持目前版本號。

日誌最上方放版本號、發布日、更新標題和一段總結。正文依序使用「新發布」、「改善項目」、「修正項目」，每筆說明對應的功能與使用者可見的結果。各類沒有內容時保留空陣列，畫面與發布說明會略過空區塊。發布日期依台北時區。

準備一份 JSON 格式的日誌，再執行 `npm run release -- <major|minor|patch> <notes.json>`。指令同步更新網站版本紀錄與兩個套件清單。

```json
{
  "title": "一句話說明主要更新",
  "summary": "用一段話交代這版對使用者的影響。",
  "changes": {
    "added": [],
    "improved": ["在既有頁面改善的操作。"],
    "fixed": ["已修正的問題與結果。"]
  }
}
```

用 `npm run release -- --check` 驗證版本一致性。用 `npm run --silent release -- --notes` 產生 GitHub Release 內文，將對應版本標籤指向發布提交。
