---
name: camp-frontend-design
description: >-
  Full-lifecycle frontend design, Design Tokens, motion selection, and visual verification workflow for NTUT Chong De Camp (Next.js 15 / React 19 / Tailwind CSS v3 / Radix UI / Framer Motion). Synthesizes Apple HIG, Google Material Design 3, Microsoft Fluent 2, IBM Carbon, and 14 open-source UI motion repos. MUST be activated before designing, creating, or modifying any page, component, layout, style, or animation, and to run the Design -> Develop -> Render -> Screenshot (Desktop/Tablet/Mobile) -> Visual Audit -> Auto-Fix loop.
---

# Camp Frontend Design — 設計規範與視覺閉環工作流

> 本檔案為 Claude Code 自動載入入口（與 Antigravity / Codex `.agents/skills/camp-frontend-design/` 同步）。

## 必讀設計規範（開發或修改任何 UI 前必須先讀）

1. 專案根目錄 [DESIGN.md](../../../DESIGN.md)（整合 Apple HIG × Material Design 3 × Fluent 2 × IBM Carbon 與完整 Design Tokens）
2. 程式碼真實來源：`src/app/globals.css`、`tailwind.config.ts`、`src/lib/m3-motion.ts`、`src/components/ui/studio-primitives.tsx`
3. 深度參考：
   - [四大設計體系融合指南](./references/design-systems-synthesis.md)
   - [14 個開源動效專案選型指南](./references/motion-ecosystem.md)

## 六階段閉環工作流

1. **Design**：讀取 [DESIGN.md](../../../DESIGN.md)，選定 M3 Tonal 表面層級、Fluent 2 `4px` 間距與完整元件狀態、Apple HIG 44px 觸控與繁中排版、IBM Carbon 表格對齊，以及合適的動效方案（優先 `framer-motion` + `src/lib/m3-motion.ts`）。
2. **Develop**：優先使用 `src/components/ui/studio-primitives.tsx`；**保留網站原有的品牌識別色與設計個性**（如品牌主色捲動條 `bg-primary/20`、組別彩點、登入頁照片牆與暖橘氣質，禁止為了極簡擅自去色）；嚴守 Tailwind v3 透明度寫法（不可用 `/98`、`/14` 等非標準值）、禁止 `transition-all`、禁止 `< 12px` 字級、支援 `prefers-reduced-motion`。
3. **Render**：**嚴禁**在 `npm run dev` 上寫入或造假資料（會連到正式 Firebase）。一律透過本機 Firebase Emulator（`scripts/e2e.sh` 同一組 emulator 環境變數）起 `http://localhost:3100`。
4. **Screenshot**：待進場動畫完全靜止後，截取三端點實機畫面：**桌機 `1440×900`、平板 `768×1024`、手機 `390×844`**（淺色／深色），並抽檢 `getComputedStyle` 與水平溢出。
5. **Visual Audit**：實際檢視截圖，排查元素錯位、留白失衡、視覺層級混亂、毛玻璃背景穿透、內容溢出／雙重截斷與中文孤字換行。
6. **Auto-Fix & Re-Verify**：主動修復後重截確認，並執行 `npm run verify`（含 `npm run check:design` 與 `npm run check:docs`）及受影響的 `npm run e2e`。
