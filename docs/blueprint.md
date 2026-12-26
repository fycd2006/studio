# NTUT CD Camp — Volunteer Studio Blueprint

> 已於 2026-12-26 同步至實際線上架構（v2.4+）。早期 LocalStorage 與藍綠色草稿僅屬歷史設計階段。

## 核心架構

- **前端框架**：Next.js 15 (App Router) + React 19 + TypeScript
- **樣式與設計系統**：Tailwind CSS v3 + Radix UI + Lucide Icons + Fluid Glass / M3E Warm Tonal（詳見 `design-system/chong-de-camp/MASTER.md` 與 `design-system/ntut-admin/MASTER.md`）
- **資料與驗證**：Firebase 11（Firestore、Firebase Authentication、Storage）＋伺服器端 Admin SDK API Routes（`src/app/api/`）
- **教案編輯與繪圖**：Tiptap 富文本 `src/components/O2RichEditor.tsx` + `src/components/FabricCanvas.tsx`
- **匯出工具**：`docx`（前端 `src/lib/export-utils.ts` 與伺服器端 `src/app/api/export/route.ts`）、`xlsx`、PDF 與 ZIP 批次匯出

## 核心功能模組

1. **首頁與導覽**：`src/app/page.tsx`、`src/components/TransparentNavbar.tsx`、`src/components/MobileFloatingDock.tsx`、`src/components/HeroCarousel.tsx`
2. **登入與權限**：`src/app/login/page.tsx`、`src/components/AccountLogin.tsx`、`src/components/InAppBrowserBanner.tsx`、`src/app/settings/page.tsx`、`src/components/MemberSettings.tsx`
3. **教案總覽與協作編輯**：`src/app/plans/page.tsx`、`src/components/PlanEditor.tsx`、`src/components/VersionHistorySidebar.tsx`、`src/lib/plans-context.tsx`、`src/hooks/use-presence.ts`
4. **營隊行政與現場調度**：`src/components/AdminSection.tsx`、`src/components/AdminTimer.tsx`、`src/components/PropsBoard.tsx`、`src/components/PropsTable.tsx`、`src/components/AdminRotationTable.tsx`、`src/components/SmartRotationWizardModal.tsx`、`src/lib/rotation-scheduler.ts`
5. **異動紀錄與問題回報**：`src/app/history/page.tsx`、`src/app/feedback/page.tsx`、`src/components/FeedbackSettings.tsx`

## 視覺與無障礙原則

- **色彩**：淺色暖米白底（`#F7F4F0`）＋深橘主色（`#C03F0C`，白字對比 `5.31:1`）；深色黑曜底（`#0B1113`）＋暖橘主色（`#FFB58A`，深字對比 `8.99:1`）
- **字型**：`Space Grotesk`（標題／數字）＋ `Inter`（內文）＋系統繁中字型
- **行動場域**：手機觸控目標 `>= 44px`、輸入框 `>= 16px` 防 iOS 放大、尊重 `prefers-reduced-motion`
