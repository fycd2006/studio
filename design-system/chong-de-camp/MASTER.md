# Design System Master File — NTUT Chong De Camp

> 已於 2026-12-26 同步至線上實作系統 **Fluid Glass + M3E Warm Tonal**（完整 Design Tokens、斷點與動效選型請見根目錄 [DESIGN.md](../../DESIGN.md)；程式碼真實來源：`src/app/globals.css`、`tailwind.config.ts`、`src/components/ui/studio-primitives.tsx`）。

---

## 1. Color Palette & Verified WCAG 2.1 AA Contrast

| Token | Light Mode | Dark Mode | Contrast / Role |
| :--- | :--- | :--- | :--- |
| `--background` | `#F6F2EB` (`37 30% 95.5%`) | `#0B1012` (`197 24% 5.9%`) | 頁面主背景 |
| `--card` | `#FFFFFF` | `#15181A` | 卡片／工作紙背景 |
| `--primary` / `--primary-foreground` | `#C03F0C` / `#FFFFFF` | `#FFB58A` / `#421700` | 主按鈕與強調色（淺 **5.31:1**／深 **8.99:1**） |
| `--accent` / `--accent-foreground` | `#F9941F` / `#251D18` | `#FF751A` / `#421700` | 互動懸停與強調（淺 **7.34:1**／深 **5.76:1**） |
| `--muted` / `--muted-foreground` | `#EEEBE8` / `#6B5F57` | `#21282C` / `#9AA4AC` | 次要背景與說明文字（淺 **5.21:1**／深 **5.94:1**） |
| `--destructive` / `--destructive-foreground` | `#CA2121` / `#FFFFFF` | `#CF3030` / `#FFFFFF` | 危險動作（淺 **5.61:1**／深 **5.10:1**；深色 `.text-destructive` 對應 `--tonal-alert`） |
| `--input` | `#938576` | `#65727B` | 輸入框／互動元件邊框（**>= 3.03:1**，符合 1.4.11） |
| `--border` | `35 15% 82%` | `206 11% 20%` | 裝飾性分隔線 |

- **Tailwind v3 規則**：不可使用非標準透明度（如 `/98`、`/12`、`/14`、`/18`）；需使用任意值語法（如 `/[0.98]`、`/[0.12]`）或預設色階。

---

## 2. Typography

- **Latin / Display**：`Space Grotesk`（標題與大數字）＋ `Inter`（介面內文），皆搭配系統繁中字型（`PingFang TC` / `Microsoft JhengHei`）以維持最佳 LCP。
- **字級下限**：介面可讀標籤不得小於 `12px`（`text-xs`）。
- **手機輸入框**：`input`／`textarea` 於 `< md` 使用 `text-base`（`16px`），避免 iOS Safari 聚焦自動放大。
- **數字對齊**：倒數計時、輪次與統計數值一律加 `tabular-nums`。

---

## 3. Interaction, Mobile Field Ergonomics & Accessibility

- **觸控目標**：手機端按鈕與互動區以 `44×44px`（`min-h-11 min-w-11`）為基準（唯道具表緊湊列高上限由 E2E 規範守在 `40px`）。
- **焦點與鍵盤**：禁止裸 `outline-none`；一律提供 `focus-visible:ring-2 focus-visible:ring-ring`。自訂彈窗統一採用 Radix `Dialog` / `AlertDialog`（`BottomSheet` 另內建 `inert` 與 focus trap）。
- **動態與無障礙**：尊重 `prefers-reduced-motion: reduce`；停用裝飾性旋轉／滑動與非必要 `animate-pulse`。圖示統一使用 `lucide-react`（勿用 emoji 充當圖示）。
- **列印規範**：`@media print` 僅隱藏 `.no-print` 與介面導覽，嚴禁直接隱藏裸 `button`。

---

## 4. Official Terminology Glossary（全站正式用語對照表）

| 統一用語 | 避免混用 | 說明 |
| :--- | :--- | :--- |
| **營隊／專案** | 活動（專指營隊本身時） | 對外情境稱「營隊」；設定頁工作區切換與權限鎖定稱「專案」 |
| **教案** | 文件／檔案（專指活動教案時） | 單份活動計畫文件 |
| **關卡** | 站（僅保留既有「輪站」複合詞） | 跑關活動的單一遊戲關卡 |
| **道具** | 物資／器材 | 教案與行政中心清點的物品 |
| **管理員** | 幹部（除「幹部通行碼」既有詞外） | 具備編輯／後台管理權限的帳號角色（`admin`） |
| **隊輔／關主** | 小隊輔 | 現場帶隊／顧關志工（`crew` 角色） |
| **異動紀錄** | 版本紀錄（專指 `/history` 時） | `/history` 為全營隊近期異動；單份教案內才稱「版本紀錄」 |
