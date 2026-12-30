---
name: camp-frontend-design
description: >-
  Full-lifecycle frontend design, Design Tokens, motion selection, and visual verification workflow for NTUT Chong De Camp (Next.js 15 / React 19 / Tailwind CSS v3 / Radix UI / Framer Motion). Synthesizes Apple HIG, Google Material Design 3, Microsoft Fluent 2, IBM Carbon, and 14 open-source UI motion repos. MUST be activated before designing, creating, or modifying any page, component, layout, style, or animation, and to run the Design -> Develop -> Render -> Screenshot (Desktop/Tablet/Mobile) -> Visual Audit -> Auto-Fix loop.
---

# Camp Frontend Design — 設計規範與視覺閉環工作流

> `DESIGN.md` 是設計規範的單一來源，棘輪門檻以 `scripts/check-design-ratchet.mjs` 為準。`.claude/skills/camp-frontend-design/` 是版控內的工作流入口；`.agents/skills/camp-frontend-design/` 是本機 Antigravity／Codex 入口（`.gitignore` 忽略、不隨 Git 同步）。兩者共用規範，避免各自維護門檻副本。

## 必讀設計規範（開發或修改任何 UI 前必須先讀）

1. 專案根目錄 [DESIGN.md](../../../DESIGN.md)（整合 Apple HIG × Material Design 3 × Fluent 2 × IBM Carbon 與完整 Design Tokens）
2. 程式碼真實來源：`src/app/globals.css`、`tailwind.config.ts`、`src/lib/m3-motion.ts`、`src/components/ui/studio-primitives.tsx`
3. 深度參考：
   - [四大設計體系融合指南](./references/design-systems-synthesis.md)
   - [14 個開源動效專案選型指南](./references/motion-ecosystem.md)

## 六階段閉環工作流

1. **Design**：讀取 [DESIGN.md](../../../DESIGN.md)，選定 M3 Tonal 表面層級、Fluent 2 `4px` 間距與完整元件狀態、Apple HIG 44px 觸控與繁中排版、IBM Carbon 表格對齊，以及合適的動效方案（優先 `framer-motion` + `src/lib/m3-motion.ts`）。
2. **Develop**：優先使用 `src/components/ui/studio-primitives.tsx`；**保留網站原有的品牌識別色與設計個性**（如品牌主色捲動條 `bg-primary/20`、組別彩點、登入頁照片牆與暖橘氣質，禁止為了極簡擅自去色）；完整棘輪門檻與 Tailwind v3 透明度規則見 [DESIGN.md](../../../DESIGN.md) 與 `scripts/check-design-ratchet.mjs`（含 `idle-pulse = 0`），並支援 `prefers-reduced-motion`。
3. **Render**：**嚴禁**在 `npm run dev` 上寫入或造假資料（會連到正式 Firebase）。一律透過 `scripts/e2e.sh` 啟動連向本機 Firebase Emulator 的 Next.js 測試站（預設 `http://localhost:3100`，`NEXT_PUBLIC_USE_FIREBASE_EMULATOR=1`，可用 `E2E_APP_PORT` 覆寫）。
4. **Screenshot**：待進場動畫完全靜止後，截取三端點 × 雙主題實機畫面：**桌機 `1440×900`、平板 `768×1024`、手機 `390×844`**（淺色與深色），並抽檢 `getComputedStyle` 與水平溢出。
5. **Visual Audit**：實際檢視截圖，排查元素錯位、留白失衡、視覺層級混亂、毛玻璃背景穿透、內容溢出／雙重截斷與中文孤字換行。
6. **Auto-Fix & Verify**：僅在本次授權範圍內修復缺陷（涉及 `AGENTS.md` 列為「一定要由人決定」的項目先停下來討論），重截對照圖後執行 `npm run verify`（含 `npm run check:design` 與 `npm run check:docs`）及受影響的 `npm run e2e`。
