# 14 個開源 UI 動效、互動畫布與程式動畫專案選型指南

本文件整理 14 個高品質開源動畫與互動專案的定位、適用場景，以及在本專案（Next.js 15 / React 19 / Tailwind CSS / Framer Motion / Fabric.js）中的選型與避坑原則。

---

## 一、總覽選型矩陣

| # | 專案 | GitHub | 核心專長 | 本專案對應定位 |
| :--- | :--- | :--- | :--- | :--- |
| 1 | **Motion (Framer Motion)** | `motiondivision/motion` | 頁面轉場、手勢交互、捲動動畫、`layoutId` 共享元素、物理彈簧 | **已安裝（`framer-motion`）— 首選主力**；搭配 `src/lib/m3-motion.ts` |
| 2 | **AffectUI** | `flohoeller/affectui` | 專為 AI 介面設計的精緻微互動與 Agent UI 元件（shadcn 單檔模式） | 若未來加入 AI 教案助手／對話工具列，可直接參考或單檔引入 |
| 3 | **Anime.js** | `juliangarnier/anime` | 文字逐字動畫、SVG 路徑描邊、按鈕／圖示多段時間軸編排 | 僅在需要複雜 SVG 時間軸或活動宣傳 Hero 特效時選用；一般 UI 優先用 CSS / Framer Motion |
| 4 | **Lottie Web** | `airbnb/lottie-web` | 直接播放 After Effects 匯出的 JSON 向量動畫 | 適合品牌啟動頁、空狀態插畫或結營慶祝動效（注意控制 JSON 體積與 reduced-motion 降級為靜態圖） |
| 5 | **Konva** | `konvajs/konva` | 支援拖曳、縮放、旋轉、圖層事件的高效能 2D 互動畫布 | 與本專案既有的 **`fabric`**（`FabricCanvas.tsx`）同類；**勿並存兩套 2D Canvas 引擎**，除非決定重構場地藍圖或做互動場地排位圖 |
| 6 | **Two.js** | `jonobr1/two.js` | 2D 向量動態插畫、幾何圖形生成（支援 SVG / Canvas / WebGL） | 適合營隊主題動態背景或幾何視覺實驗頁，不適合一般業務表單 |
| 7 | **TweenJS** | `CreateJS/TweenJS` | 傳統 JS 物件屬性補間鏈式 API | 適合 Canvas/遊戲迴圈補間；React UI 元件優先用 Framer Motion |
| 8 | **Shifty** | `jeremyckahn/shifty` | 極輕量、高效能純 TS/JS 補間底層引擎（無框架綁定） | 適合自建底層 Canvas/SVG 補間或需要零依賴客製緩動時使用 |
| 9 | **Ola** | `franciscop/ola` | 無需手寫 `requestAnimationFrame` 迴圈的連續數學數值插值 | 適合捲動視差、跟隨滑鼠座標、即時儀表數值平滑過渡 |
| 10 | **Lume** | `lume/lume` | 3D HTML 元素與 WebGL 場景宣告式元件 | 適合 3D 展示頁、互動營隊地圖或紀念卡片翻轉；避免用於日常行政後台 |
| 11 | **gifenc** | `mattdesl/gifenc` | 瀏覽器與 Node.js 純 JS 高速 GIF 編碼器（支援色彩量化） | 適合「把場地藍圖步驟或輪站流程匯出成動態 GIF 分享到 LINE 群組」的功能 |
| 12 | **Remotion Skills** | `remotion-dev/skills` | 用 React 寫出決定性（deterministic）程式碼影片的 AI Agent Skill | 適合用程式碼產出營隊宣傳片、更新亮點短片（獨立影片專案，不進網站前端 bundle） |
| 13 | **Motion Canvas** | `motion-canvas/motion-canvas` | TypeScript 編排複雜流程動畫與資料視覺化影片 | 適合製作輪站演算法教學動畫、幹部培訓簡報影片（獨立創作工具） |
| 14 | **Manim** | `ManimCommunity/manim` | Python 數學公式、幾何與原理講解動畫 | 適合教學組製作營隊課程科普／數學原理展示影片（獨立 Python 管線） |

---

## 二、本專案動效開發決策樹（避免過度工程與包體膨脹）

1. **按鈕微互動、懸停色調、狀態切換**
   → 首選 **Tailwind CSS 精確 `transition-[...]`**（0 JS 開銷，禁止 `transition-all`）。
2. **React 進場退場、頁籤共享底線（`layoutId`）、抽屜／彈窗物理彈簧、手勢拖曳**
   → 首選已安裝的 **`framer-motion`** + `src/lib/m3-motion.ts` 的 `M3_SPRING_*`（已內建，零額外依賴）。
3. **場地手繪藍圖與物件操作**
   → 延續既有的 **`fabric`**（`src/components/FabricCanvas.tsx`）；若未來要將藍圖流程匯出動態圖給 LINE 群組，優先考慮 **`gifenc`**。
4. **品牌宣傳頁 / 紀念特輯 / AI 對話微互動**
   → 單檔微互動參考 **`AffectUI`**；SVG 時間軸選 **`Anime.js`**；AE 向量動畫選 **`Lottie`**；連續數值插值選 **`Ola`**。
5. **非網站頁面的影片／簡報／教材生成**
   → 宣傳短片用 **`Remotion` + `remotion-dev/skills`**；技術流程圖解用 **`Motion Canvas`**；數學科普用 **`Manim`**。

---

## 三、動效效能與無障礙鐵律

- **進場時間上限**：功能性表單與頁面切換進場必須在 **`160–280ms`** 內完成（例如 `/login` 卡片、`/plans` 篩選切換），禁止使用 `800ms` 慢速淡入拖慢操作與造成閃屏感。
- **GPU 屬性限定**：位移與縮放僅操作 `transform` 與 `opacity`（搭配 `tabular-nums` 避免數字抖動），避免觸發 Layout Thrashing；純色彩／背景狀態切換允許短促過渡（細節見 [DESIGN.md](../../../../DESIGN.md)）。
- **減少動態偏好（WCAG 2.3.3）**：所有 CSS 與 JS 動畫必須尊重 `prefers-reduced-motion: reduce`（Framer Motion 一律掛 `useReducedMotion()`，CSS 一律加 `motion-reduce:transition-none motion-reduce:animate-none`）。
- **省電與戶外現場**：避免無意義的常駐 `animate-pulse` / `animate-bounce` / 無限旋轉（完整棘輪門檻以 `DESIGN.md` 與 `scripts/check-design-ratchet.mjs` 為準，目前 `idle-pulse = 0`，僅 `src/components/ui/skeleton.tsx` 例外）。
