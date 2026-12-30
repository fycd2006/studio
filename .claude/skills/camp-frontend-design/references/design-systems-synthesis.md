# 四大官方設計體系深度融合指南

本文件彙整 **Apple HIG、Google Material Design 3、Microsoft Fluent 2、IBM Carbon Design System** 的核心原則，並直接對應到本專案的實作方式，作為開發與視覺審查的判斷依據。

---

## 1. Apple Human Interface Guidelines (HIG)
> 來源：`developer.apple.com/design/human-interface-guidelines/`

- **核心強項**：視覺層級（Clarity & Deference）、空間呼吸感、留白節奏、平台一致性與觸控人體工學。
- **落地到本專案的具體規則**：
  1. **內容優先（Deference）**：頁面背景維持低干擾暖紙（`#F6F2EB`）與深海黑曜石（`#0B1012`）；導覽列與浮動元件不與教案正文搶奪視覺焦點。
  2. **克制留白與群組親近性**：相關元素用 `4–8px` 聚攏，不同區塊用 `20–32px` 拉開；不要用多餘的線條與外框把畫面切碎（例如淺色 `/plans` 列表僅以 1px hairline 分隔）。
  3. **觸控目標與安全區域**：手機可互動元件建議至少 `44×44px`（`min-h-11 min-w-11`）；底欄與底部抽屜固定加上 `env(safe-area-inset-bottom)`；輸入框 `< md` 預設建議維持 `16px`（`text-base`）防止 iOS Safari 縮放。高密度表格例外見 [DESIGN.md](../../../../DESIGN.md)。
  4. **流暢排版與繁中細節**：使用 `tabular-nums` 穩定倒數與清單日期；行高 `1.55–1.6` 維持中文閱讀舒適；避免標題與副標在同一列互相截斷，或尾端單字掉行形成孤字。

---

## 2. Google Material Design 3 (M3 / M3 Expressive)
> 來源：`m3.material.io/foundations/layout/understanding-layout/overview`

- **核心強項**：跨裝置響應式佈局（Window Size Classes）、Tonal Surface 色調表面系統、元件形變互動與物理彈簧動效。
- **落地到本專案的具體規則**：
  1. **Window Size Classes 三斷點適配**：
     - **Compact (`< 640px`, 測試視口 `390×844`)**：單欄流、底部懸浮導覽列、`BottomSheet` 下滑抽屜、右下角 Squircle FAB（`rounded-[16px]`）。
     - **Medium (`640px–1023px`, 測試視口 `768×1024`)**：彈性雙欄卡片、頂部導覽、自適應對話框（`ResponsiveSheetDialog`）。
     - **Expanded (`>= 1024px`, 測試視口 `1440×900`)**：多欄工作台（編輯器三欄結構、計時＋輪站／廣播雙欄，單卡無配對時置中避免右側大片空洞）。
  2. **Tonal Surface 階層**：不依賴浮誇陰影，而是透過 `--background` → `--surface-container` → `--surface-container-high` → `--surface-container-hover` 與 `--tonal-primary-soft` / `--tonal-ok-soft` / `--tonal-alert-soft` 建立清晰的前後層次。
  3. **M3 Expressive Spring Physics**：統一呼叫 `src/lib/m3-motion.ts` 的 `M3_SPRING_FAST_SPATIAL`、`M3_SPRING_DEFAULT_SPATIAL`、`M3_SPRING_SLOW_SPATIAL`、`M3_SPRING_FAST_EFFECTS`，並搭配 `TonalPillButton` 按壓圓角形變（`rounded-full active:rounded-[13px]`）。

---

## 3. Microsoft Fluent 2
> 來源：`fluent2.microsoft.design/layout`

- **核心強項**：嚴格 `4px` 基礎間距體系、資訊分層、嚴謹元件狀態機、毛玻璃／壓克力材質的可讀性規範。
- **落地到本專案的具體規則**：
  1. **4px 基礎網格**：元件內距、圖示間距、表單列高全面對齊 `4px` 倍數（`4 / 8 / 12 / 16 / 20 / 24 / 32 / 40 / 48px`），消除隨意拼湊的奇數像素。
  2. **九態元件狀態機**：設計或修改任何互動元件，皆需檢核：
     - `Rest`（靜止） / `Hover`（懸停） / `Pressed`（按壓回饋） / `Focus-Visible`（鍵盤外框）
     - `Selected / Active`（選中態） / `Disabled`（停用但仍具輪廓可辨識） / `Read-Only`（去框純展示，不誤導使用者嘗試輸入）
     - `Loading`（骨架或明確進度，不亂用 `animate-pulse`） / `Error`（明確錯誤文案與對比色）
  3. **Acrylic / Glass 材質紀律**：毛玻璃只能用在浮層或有高不透明度背板的容器上（如登入卡 `bg-[#FAF8F5]/[0.97]`、彈窗 `bg-[#FAF8F5]/[0.98]`），確保背景照片拼貼或頁面文字不會透出干擾閱讀。
  4. **一致表單外觀**：同一個產品內的輸入框、下拉選單與文字區需採用統一的底色、邊框（`border-input`）、圓角與聚焦環，避免某頁突然變成無邊框灰塊或未修飾原生控制項。

---

## 4. IBM Carbon Design System
> 來源：`carbondesignsystem.com/building-blocks/grid/overview/` & Data Table Patterns

- **核心強項**：複雜資料表格、企業級資訊密集介面、2x 網格秩序、高掃視效率與無障礙狀態傳達。
- **落地到本專案的具體規則**：
  1. **2x Grid 與資料密度分層**：大寬度行政頁面使用清楚的欄位比例與固定最小欄寬，主標題與次要資訊建立明確視覺權重。
  2. **表格對齊一致性**：文字欄一律靠左、純數值與短狀態標記統一置中或靠右，且**欄標題（`<th>`）必須與儲存格（`<td>`）對齊方向一致**，避免視覺重心拉扯。
  3. **行動端寬表處理**：優先轉為結構化垂直卡片（如 `PropsBoard` 手機版）；若因結構必須保留表格（如 `PropsTable`），必加右側漸層淡出遮罩與「可左右滑動」視覺提示。
  4. **色盲友善的狀態語法**：核取與警示不單靠顏色（紅／綠／橘），一律搭配明確圖示（`Warehouse` / `ShoppingCart` / `Check` / `CheckCheck` / `VolumeX`）與文字標籤。
  5. **紙本列印無損**：`@media print` 只隱藏 `.no-print` 與操作導覽，保留教案名稱、核取框與輪站對戰格（這些元素在 DOM 上可能是 `button`）。

---

## 快速衝突仲裁原則（當四套體系有張力時）

1. **保留品牌靈魂與識別色 > 通用極簡美學**：設計體系服務於品牌個性；禁止擅自將刻意設計的品牌識別色（例如主色捲動條 `bg-primary/20`、營火橘強調、組別彩點、吉卜力照片牆）改成中性灰白。
2. **可讀性與無障礙 > 美感裝飾**（WCAG 2.1 AA / Fluent 2 材質紀律優先，必要時只調明度／不透明度，不抽掉色相）。
3. **現場單手操作效率 > 桌機極致資訊密度**（手機版優先 Apple HIG 44px 觸控與 M3 BottomSheet；桌機版優先 IBM Carbon 掃視效率）。
4. **既有專案原語與棘輪 > 外部新風格**（嚴守 `src/components/ui/studio-primitives.tsx` 與 `scripts/check-design-ratchet.mjs`）。
