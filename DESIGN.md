# DESIGN.md — 北科崇德營隊教案工作台設計規範與 Design Tokens

> **定位**：本專案前端設計的單一真實來源（Single Source of Truth）。所有頁面與元件在設計、開發、修改與視覺審查前**必須**先對照本文件與對應實作檔：
> `src/app/globals.css`、`tailwind.config.ts`、`src/lib/m3-motion.ts`、`src/components/ui/studio-primitives.tsx`。

---

## 1. 產品定位、目標使用者與設計體系選型

### 1.1 產品脈絡與使用情境
- **產品**：北科崇德青年志工營隊教案與行政協作工作台（Next.js 15 / React 19 / Tailwind CSS v3.4 / Radix UI + shadcn/ui / Framer Motion / Tiptap / Fabric.js）。
- **核心使用情境**：
  1. **深夜備課與長文共編（桌機為主，深色／淺色）**：活動組、教學組志工同時撰寫教案、道具清單、繪製場地藍圖與管理版本。
  2. **營期現場高壓執行（手機為主，戶外強光／室內暗場）**：隊輔與關主單手查詢跑關動線、核對道具採買／點交、值星官控管全場倒數與廣播。
  3. **多維度行政排程（平板／桌機，資料密集）**：幹部排定輪站矩陣、檢查衝突、批次匯出 Word / PDF / Excel 與列印紙本。

### 1.2 四大世界級設計體系融合策略

本專案不盲從單一規範，而是依各體系最強項組合成 **「Warm Tonal Atelier（日光紙感 × 營火黑曜石）」** 混合架構：

| 設計體系 | 在本專案擔任的角色 | 核心採用規範 |
| :--- | :--- | :--- |
| **Google Material Design 3 (M3 / M3E)** | **主要視覺架構與跨裝置響應骨架** | Tonal Surface 色調表面層級（以深淺色階取代厚重陰影）、Window Size Classes 三斷點適配（手機底導覽 / 平板彈性 / 桌機多欄）、M3 Expressive 彈簧物理動效（`src/lib/m3-motion.ts`） |
| **Apple Human Interface Guidelines (HIG)** | **空間呼吸感、字體排版與行動端手感** | 內容優先的克制留白、清晰視覺層級、繁中閱讀行高（`1.55–1.6`）與避免孤字、`44×44px` 觸控區、`16px` 手機輸入防縮放、`safe-area-inset` 安全邊距、`tabular-nums` 等寬數字 |
| **Microsoft Fluent 2** | **4px 精密間距、元件狀態機與玻璃材質紀律** | `4px` 微間距 / `8px` 區塊節奏、完整互動狀態（Rest / Hover / Pressed / Focus-Visible / Selected / Disabled / Read-Only / Error）、壓克力與毛玻璃的可讀性紀律（前景文字絕不與背景雜訊直接對撞） |
| **IBM Carbon Design System** | **資料密集表格、矩陣與企業級資訊秩序** | 套用於輪站總表（`AdminRotationTable`）、道具清點表（`PropsBoard` / `PropsTable`）、教案總覽與異動紀錄：欄標題與儲存格對齊一致、語意狀態色、明確橫向捲動提示或手機卡片化、無損列印規則 |

---

## 2. Color Tokens（色彩系統與 WCAG 2.1 AA 驗證）

> 真實來源：`src/app/globals.css` 與 `tailwind.config.ts`。所有色彩皆採語意化 CSS 變數，禁止在頁面元件內硬寫無法自動適配深色模式的灰黑字色或低對比亮橘。

### 2.1 Surface & Neutral Tokens（表面階層 — M3 Tonal）

| Token | CSS Variable | Light Mode | Dark Mode | 用途與層級 |
| :--- | :--- | :--- | :--- | :--- |
| Page Canvas | `--background` | `37 30% 95.5%`（約 `#F7F4F0`） | `197 24% 5.9%`（約 `#0B1113`） | 全站基底畫布（日光暖紙 / 深海黑曜石，以 `globals.css` HSL 變數為準） |
| Card / Sheet | `--card` | `#FFFFFF` (`0 0% 100%`) | `#15181A` (`200 11% 9.2%`) | 編輯器紙面、主要卡片容器 |
| Popover / Menu | `--popover` | `#FFFFFF` (`0 0% 100%`) | `#1C2023` (`206 11% 12.5%`) | 下拉選單、對話框、浮層面板 |
| Surface Container | `--surface-container` | `34 31% 92%` | `203 15% 10%` | 次級色調容器、搜尋框、暗色列表卡片 |
| Surface High | `--surface-container-high` | `35 28% 86%` | `202 14% 15%` | Tonal 膠囊按鈕底色、表格表頭底色 |
| Surface Hover | `--surface-container-hover` | `34 25% 81%` | `201 14% 19%` | Tonal 互動懸停態 |
| Muted Surface | `--muted` | `35 15% 92%` | `202 14% 15%` | 頁籤底槽、靜態次要區塊 |
| Hairline Border | `--hairline-border` | `rgba(31,25,21,0.10)` | `rgba(255,255,255,0.10)` | `1px` 結構分隔線 |
| Input Border | `--input` | `30 12% 52%` | `204 10% 44%` | 表單邊框（對比 >= `3.03:1`，符合 WCAG 1.4.11） |

### 2.2 Brand, Semantic & Status Tokens（品牌與狀態色）

| Token | CSS Variable | Light Mode | Dark Mode | 對比與規則 |
| :--- | :--- | :--- | :--- | :--- |
| Primary / On-Primary | `--primary` / `--primary-foreground` | `17 88% 40%` / `#FFFFFF` | `22 100% 77%` / `21 100% 13%` | 淺 **5.31:1** / 深 **9.03:1**；主 CTA、聚焦外框 |
| Tonal Primary Soft | `--tonal-primary-soft` / `--tonal-on-primary-soft` | `23 100% 89%` / `20 100% 15%` | `22 78% 17%` / `23 100% 89%` | 選中態膠囊、解鎖態、輕強調徽章 |
| Accent / On-Accent | `--accent` / `--accent-foreground` | `32 95% 55%` / `20 20% 12%` | `24 100% 55%` / `21 100% 13%` | 淺 **7.34:1** / 深 **5.77:1** |
| Alert / Destructive | `--destructive` / `--destructive-foreground` | `0 72% 46%` / `#FFFFFF` | `0 62% 50%` / `#FFFFFF` | 淺 **5.60:1** / 深 **5.10:1**；深色 `.text-destructive` 自動映射至 `--tonal-alert` |
| Alert Soft | `--tonal-alert-soft` / `--tonal-on-alert-soft` | `6 100% 92%` / `358 100% 13%` | `357 100% 21%` / `6 100% 92%` | 計時結束警示、衝突警告卡 |
| Success Soft | `--tonal-ok-soft` / `--tonal-on-ok-soft` | `152 81% 90%` / `163 88% 20%` | `162 71% 14%` / `152 76% 80%` | 音效已解鎖、已同步、完成核取 |
| Foreground / Secondary / Muted | `--foreground` / `--fg-secondary` / `--muted-foreground` | `20 20% 12%` / `24 10% 31%` / `24 10% 38%` | `#FFFFFF` / `206 12% 74%` / `206 10% 64%` | 深色 `--muted-foreground` 壓 `--muted` 為 **5.90:1** |

### 2.3 品牌識別特色保護原則（嚴禁為了「極簡」把特色洗白）
- **保留網站獨有識別色與情感細節**：四大設計體系是用來校準**對比度、層級、間距與跨裝置體驗**，**不是**把網站改成千篇一律的黑白灰企業後台。以下屬於本專案刻意設計的品牌辨識語彙，修改 UI 時**必須保留**：
  - **營火橘主色與品牌捲動條**：`::-webkit-scrollbar-thumb` 刻意採用品牌主色半透明（`bg-primary/20 hover:bg-primary/40`）呼應識別色，不得擅自改成無色灰條。
  - **組別識別彩點與溫潤色調**：活動組／教學組等組別彩色圓點、淺色暖紙底（`--background: 37 30% 95.5%`，約 `#F7F4F0`）與深色黑曜石（`--background: 197 24% 5.9%`，約 `#0B1113`）暖橘光暈。
  - **吉卜力風營隊照片牆**：`/login` 背景拼貼牆保留情感記憶與品牌溫度（只透過卡片高不透明度與背景暗幕確保可讀性，不撤除照片牆）。
  - **調整規則**：只有在實際違反 WCAG 對比或造成閱讀障礙時才微調亮度／不透明度，**維持原本的色相與個性**。

### 2.4 Tailwind v3 透明度與玻璃材質硬規則（Fluent 2 + WCAG）
- **禁止非標準色階透明度**：Tailwind v3 不會編譯 `/12`、`/14`、`/18`、`/98` 等非內建值（不產生對應 CSS，實際背景由其他樣式與 CSS cascade 決定）。必須使用預設值（`/10`、`/15`、`/20`、`/95`）或方括號任意值（`/[0.12]`、`/[0.97]`、`/[0.98]`）。
- **毛玻璃卡片可讀性**：覆蓋在照片牆或高對比背景上的卡片必須具備高遮蔽不透明度搭配暗幕（例如 `login/page.tsx` 採淺 `bg-[#FAF8F5]/[0.98]`／深 `dark:bg-[#161B1E]/[0.96]` 配 `bg-slate-900/50`；`WhatsNewDialog.tsx` 採淺深 `[0.98]` 配 `bg-black/60`），禁止讓背景拼貼線條穿透表單文字。

---

## 3. Typography Tokens（字體與繁中排版系統 — Apple HIG）

- **字型家族**（`src/app/layout.tsx`，受 `scripts/check-design-ratchet.mjs` 限制最多 2 支 Google Fonts）：
  - `font-headline`: `Space Grotesk` + 系統繁中黑體（標題、序號、計時大數字）
  - `font-body`: `Inter` + 系統繁中黑體（介面內文、表單、列表）
  - `font-code`: `ui-monospace`（僅用於回報編號與技術碼；`scripts/check-design-ratchet.mjs` 計數的是 `font-mono` 工具類，上限 `<= 6` 處）

| 層級 | Token / Class | 尺寸 | 行高 | 字重 / 字距 | 用途 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Page Title | `PageHeader` `h2` | `20px` (mobile) / `26px` (sm+) | `1.25`（`leading-tight`） | `700` / `-0.025em` | 各主頁單行頁首（不加 eyebrow、`//` 或外框） |
| Section Heading | `text-base` / `text-[17px]` | `16–17px` | `1.35` | `600` / `-0.015em` | 卡片標題、列表主標 |
| Body | `text-sm` / `text-base` | `14–16px` | `1.55–1.6` | `400–500` | 教案內文、說明段落、表單標籤 |
| Mobile Input | `text-base md:text-sm`（預設建議） | `16px` (< md) / `14px` (md+) | `1.5` | `400` | 防止 iOS Safari 聚焦輸入框時自動放大畫面（個別高密度表格元件依需求調整） |
| Caption / Badge | `text-xs`（預設下限） | `12px` | `1.4` | `500` | **介面可讀下限**；棘輪禁止小於 `12px` 的任意字級（含 `11px` 與小數 `px`） |
| Tabular Metrics | `tabular-nums` | 依層級 | `1.0–1.4` | `500–600` | 計時器、日期、序號、道具數量、統計數字**必加** |

- **排版規則**：棘輪全面禁止 `uppercase` + `tracking-*` 組合（不限中英文，見 `scripts/check-design-ratchet.mjs`）；短警示標籤應使用獨立膠囊或 `whitespace-nowrap` 避免尾端單字掉行（孤字）。

---

## 4. Spacing, Grid & Responsive Breakpoints（4px 節奏與三端點斷點 — Fluent 2 + M3 + Carbon）

### 4.1 4px 基準間距 Scale
| Token | Value | Tailwind | 使用場景 |
| :--- | :--- | :--- | :--- |
| `space-1` | `4px` | `1` | 圖示與文字微距、緊湊徽章間距 |
| `space-2` | `8px` | `2` | 元件內部元素、按鈕群組間距 |
| `space-3` | `12px` | `3` | 表單欄位標籤與輸入框、緊湊清單列距 |
| `space-4` | `16px` | `4` | 手機頁面左右邊距（`px-4`）、一般卡片元素間距 |
| `space-5` | `20px` | `5` | 卡片標準內距（`p-5`）、桌機欄位間距（`gap-5`） |
| `space-6` | `24px` | `6` | 桌機大卡片內距（`sm:p-6`）、區塊垂直間隔 |
| `space-8` | `32px` | `8` | 平板／桌機頁面邊距（`sm:px-8`）、主要段落區隔 |
| `space-10` | `40px` | `10` | 大頁面邊距（`md:px-10`）、雙欄安全欄距（`sm:gap-x-10`） |

### 4.2 響應式斷點與標準驗證視口（M3 Window Size Classes）
| Window Class | Tailwind Breakpoint | 標準驗證視口 | 導覽與版面策略 |
| :--- | :--- | :--- | :--- |
| **Compact（手機）** | `< 640px`（`default`） | **`390×844`** | 單欄堆疊、底部懸浮導覽列 + `pb-[calc(6rem+env(safe-area-inset-bottom))]`、抽屜操作統一走 `BottomSheet`、複雜表格改卡片或加右側漸層捲動提示 |
| **Medium（平板）** | `640px – 1023px`（`sm` / `md`） | **`768×1024`** | 雙欄卡片或可切換清單、頂部固定導覽列；注意 `useIsMobile()`／`ResponsiveSheetDialog` 切換點為 **`768px`**（`640–767px` 仍走手機版 `BottomSheet`，`768px` 以上才轉置中 `Dialog`） |
| **Expanded（桌機）** | `>= 1024px`（`lg` / `xl`） | **`1440×900`** | 多欄工作台；實際頁面容器上限：輪站表 `max-w-[960px]`、計時／設定 `max-w-[1040px]`、異動紀錄 `max-w-[1060px]`、教案編輯器 `max-w-[1160px]`、教案總覽 `max-w-[1280px]`、營期總表 `max-w-[1360px]`、首頁／導覽列 `max-w-[1440px]` |

---

## 5. Radii, Elevation & Component Sizing Tokens

### 5.1 圓角體系（Radii）
| 層級 | Value | Tailwind | 元件 |
| :--- | :--- | :--- | :--- |
| Micro / Cell | `4px–8px` | `rounded-sm` / `rounded-lg` | 緊湊核取方塊、行內程式碼、一般輸入框 |
| Medium Control | `10px / 12px` | `rounded-xl` / `rounded-2xl` | 下拉選單項目、表單區塊、表格外框（依 `--radius: 8px` 計算；`rounded-[16px]` 用於手機 FAB 等自訂元件） |
| Major Card / Dialog | `24px–28px` | `rounded-[24px]` / `rounded-[28px]` | `TonalCard`、`DialogContent`、登入主卡、暗色清單外框 |
| Sheet Top | `30px` | `rounded-t-[30px]` | `BottomSheet` 底部抽屜 |
| Pill | `9999px` | `rounded-full` | `TonalPillButton`、搜尋框、狀態膠囊（按壓回饋為 `scale-[0.97]` 與 `opacity-85`） |

### 5.2 Elevation（光影層級）
- **Flat Tonal（預設）**：以 `bg-surface-container` / `bg-surface-container-high` 區分層次，不亂加厚重 `shadow-lg`。
- **Paper Card（Light `TonalCard`）**：`bg-white ring-1 ring-foreground/[0.05] shadow-[0_1px_2px_rgba(37,30,25,0.05),0_10px_28px_-18px_rgba(37,30,25,0.14)]`。
- **Obsidian Card（Dark `TonalCard`）**：`bg-surface-container shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_18px_40px_-24px_rgba(0,0,0,0.78)]`（以上緣 1px 內光取代白邊框）。
- **Floating Overlay（Popover / Dialog / Glass Pill）**：`shadow-xl` / `shadow-2xl` + `backdrop-blur-xl`。

### 5.3 元件尺寸與互動狀態規範（Fluent 2 + HIG）
- **觸控目標與高密度例外**：手機端按鈕、頁籤與可點擊列建議至少 `44×44px`（`min-h-11 min-w-11`；`TonalPillButton` 依尺寸擴大點擊區，其中 `icon` 變體採 `after:-inset-1`）。例外：手機道具表無備註的短項目列高不得超過 `40px`（既有 E2E 約束，`cypress/e2e/feature_test/admin/props-mobile-layout.cy.ts`）；`CheckCell` 維持 `h-10`，`PropInput` 採 `min-h-9 md:min-h-10` 並依內容自動增高，長文不得截斷。
- **優先使用統一原語**：頁首用 `PageHeader`、卡片用 `TonalCard`、膠囊按鈕用 `TonalPillButton`、鎖定切換用 `LockTogglePill`、響應式彈窗用 `ResponsiveSheetDialog`（全部位於 `src/components/ui/studio-primitives.tsx`）。
- **完整狀態設計**：
  - `Hover`：色調切換（`hover:bg-surface-container-hover`），**禁止** `transition-all`（棘輪 `= 0`），必須精確宣告過渡屬性。
  - `Focus-Visible`：一律 `focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-tonal-primary`（禁止裸 `outline-none`）。
  - `Disabled`：維持可辨識輪廓（`disabled:opacity-40`；深色工具列圖示不得暗到不可見）。
  - `Read-Only / Preview`：唯讀態必須移除可編輯輸入框的邊框質感，讓使用者一眼區分「可修改」與「歷史快照」。

---

## 6. Motion & Animation Tokens（動效規範與 14 開源生態系選型）

### 6.1 專案內建動效 Token（`src/lib/m3-motion.ts` & `src/app/globals.css`）
| Token / Utility | 參數 | 使用場景 |
| :--- | :--- | :--- |
| `M3_SPRING_FAST_SPATIAL` | `stiffness: 800, damping: 34` | 鎖定圖示翻轉、膠囊按壓回彈、開關切換 |
| `M3_SPRING_DEFAULT_SPATIAL` | `stiffness: 380, damping: 31` | 頁籤底線滑動（`layoutId`）、抽屜展開、視圖切換 |
| `M3_SPRING_SLOW_SPATIAL` | `stiffness: 200, damping: 23` | 大面積頁面轉場、全螢幕模式切換 |
| `M3_SPRING_FAST_EFFECTS` | `stiffness: 3800, damping: 123` | 純透明度與色彩變化（臨界阻尼，零回彈） |
| Entrance / Route Fade | `160–260ms`, `cubic-bezier(0.22, 1, 0.36, 1)` | 路由切換（`.route-enter`）、登入卡片進場（**禁止超過 `350ms`** 以免阻塞操作） |

### 6.2 動效硬底線
1. **強制尊重 `prefers-reduced-motion: reduce`**：CSS 需補 `motion-reduce:transition-none motion-reduce:animate-none`，Framer Motion 需讀取 `useReducedMotion()`。
2. **位移優先 GPU 合成屬性**：位移與縮放僅動 `transform` 與 `opacity`（避免對 `width`、`height`、`top`、`left` 做連續補間，`layout-transition = 0`）；純色彩／背景狀態切換允許短促過渡（`M3_SPRING_FAST_EFFECTS` 或精確 CSS `transition-[background-color,color,border-color]`）。
3. **棘輪紅線（以 `scripts/check-design-ratchet.mjs` 為單一來源）**：掃描 `src/{app,components,lib,pages}` 內的 `js/jsx/ts/tsx/css/mdx`；`transition-all` = `0`、`idle-pulse`（`animate-pulse / bounce / ping`）= `0`（唯一例外為 `src/components/ui/skeleton.tsx`）、`google-fonts <= 2`、`font-mono <= 6`、`architectural-tag = 0`、`bare-outline-none = 0`、`layout-transition = 0`、`nonstandard-color-opacity = 0`、`micro-text-sub12 = 0`、`uppercase-tracked = 0`。

### 6.3 14 套開源動效生態系選型原則（詳細對照見 Skill Reference）
- **本專案優先使用已安裝套件**：UI 轉場與手勢用 **`framer-motion`**（`motiondivision/motion`）；場地手繪藍圖用 **`fabric`**（已整合於 `FabricCanvas.tsx`）。
- **禁止為單一微互動引入冗餘大套件**；僅在出現明確新需求時按場景選用：
  - **AI 介面微互動**：`flohoeller/affectui`（shadcn 風格單檔元件）
  - **SVG / 文字時間軸編排**：`juliangarnier/anime`（Anime.js）或 **`airbnb/lottie-web`**（AE 匯出動畫）
  - **輕量數值插值 / 補間引擎**：`franciscop/ola`（連續即時插值）、`jeremyckahn/shifty`、`CreateJS/TweenJS`
  - **互動式 2D/3D 畫布與匯出**：`konvajs/konva`（React 節點式 2D 畫布）、`jonobr1/two.js`（幾何動態插畫）、`lume/lume`（3D HTML/WebGL）、`mattdesl/gifenc`（瀏覽器/Node 快速 GIF 編碼）
  - **程式碼生成影片 / 簡報動畫**（非前端主 bundle）：`remotion-dev/skills`（React 宣傳片）、`motion-canvas/motion-canvas`（TS 流程動畫）、`ManimCommunity/manim`（Python 數學／原理教學動畫）

---

## 7. 術語一致性與品質守門

- **正式用語**（以 `src/locales/zh.ts` 為程式內單一真實來源；設計系統對照見 [design-system/chong-de-camp/MASTER.md](design-system/chong-de-camp/MASTER.md)）：
  - **營隊／專案**（不用模糊「活動」指稱整個營隊）
  - **教案**（列表欄名統一為「教案名稱」，不用「檔案名稱」）
  - **關卡**（保留「輪站」複合詞）
  - **道具**（不用「物資／器材」）
  - **管理員**（`admin`）、**隊輔／關主**（`crew`，不用「小隊輔」）
  - **近期異動紀錄**（`/history` 頁面；單份教案側欄才稱「版本紀錄」）
- **自動化守門**：每次改動後必須執行 `npm run verify`（含 `npm run check:design` 棘輪與 `npm run check:docs` 文件路徑檢查）；牽涉使用者流程與畫面時，透過 `scripts/e2e.sh` 啟動連向本機 Firebase Emulator 的 Next.js 測試站（預設 `http://localhost:3100`，可用 `E2E_APP_PORT` 覆寫）實機渲染驗證三端點並跑對應 `npm run e2e`。
