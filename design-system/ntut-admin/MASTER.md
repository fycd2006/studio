# Design System Master File — NTUT Admin Center

> 已於 2026-12-26 同步至線上實作系統。基礎色彩、字型、無障礙對比與術語規範請一併遵循 [MASTER.md](../chong-de-camp/MASTER.md)。

---

## Admin-Specific Conventions

- **版面結構**：`src/components/AdminSection.tsx` 以 `timer`（計時）、`tables`（輪站）、`props`（道具）三分頁統一管理；**三個分頁刻意共用同一個 `isLocked` 鎖定狀態**，方便管理員在現場切換。
- **危險操作防護**：
  - 全場倒數重置與預設廣播推播（如「雨備啟動」）需經應用內確認對話框；空白輸入禁用發布。
  - 刪除整張輪站表、關卡、輪次或小隊需經 Radix `AlertDialog` 確認。
  - 單筆道具列維持快速刪除，不拖慢採買／清點現場節奏。
- **狀態透明度**：
  - 所有對伺服器或資料庫的寫入操作須等待完成後再顯示成功提示。
  - `AdminTimer` 顯示伺服器時間同步／偏差狀態、`wakeLock` 失敗提示與 `oled`/`daylight` 雙省電模式。
  - 音效解鎖成功一律顯示「音效已解鎖」，未取得手勢時以琥珀色醒目標示。
- **元件對照**：`src/components/ActionBar.tsx`、`src/components/PropsBoard.tsx`、`src/components/PropsTable.tsx`、`src/components/AdminRotationTable.tsx`、`src/components/TeamRotationView.tsx`、`src/components/StationRotationView.tsx`。
