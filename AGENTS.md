# 給 AI 代理的專案規則

Claude Code 與 Codex 都讀這一份。這裡只放「看程式碼看不出來、做錯會出事」的規則，每條附原因。
專案介紹、架構與指令在 [README.md](README.md)。

## 做錯會出事

- **`npm run dev` 連的是真的 Firebase**（讀 `.env.local`）。不要在上面試寫入、刪除或跑測試，那可能就是營隊正在用的資料。
  要試功能就跑 E2E，它只連本機 emulator。
- **不要直接執行 `npx cypress run`**，用 `npm run e2e`。每支測試開始前都會清空整個資料庫，
  `scripts/e2e.sh` 才會保證連到的是 emulator。
- **不要直接 push `main`**，會跳過檢查與審查，也可能蓋掉別人的工作。從 `main` 開分支、發 PR。使用者沒要求就不要 commit 或 push。
- **改 `firestore.rules` 前先討論**。它是唯一擋得住直接呼叫 Firestore 的防線，畫面上藏按鈕不算；
  而且規則要另外部署，不會跟著網站上線。
- **`src/firebase/index.ts` 的 `initializeFirebase()` 不要改**。它有一條只在正式環境才走的分支，改壞了本機看不出來。要動初始化就改 `getSdks()`，emulator 的接線也在那裡。
- **不要讀出、貼上或 commit 金鑰**（`.env*`、`*firebase-adminsdk*.json`、`client_secret_*.json`）。這個 repo 是公開的。

## 怎麼做一件事

1. 先講清楚要解決什麼。會動到好幾個檔案就先列計畫；需求、視覺設計或互動細節有不清楚或兩種以上合理解讀時，**一律先問使用者再動手**。
2. 行為、編譯結果或根因不確定時，先查原始碼、實際產出的 CSS 或做最小可重現實驗，再動手修改，避免憑猜測修錯地方。
3. 小步改，只動跟需求有關的地方。順手發現的問題回報就好，不要混進同一個變更。
4. 跑 `npm run verify`（約一分鐘，和 CI 是同一支，需要 Node 22.18 以上）。動到使用者流程再跑對應的 E2E。
5. 回報時附證據：跑了什麼、結果如何、**哪些沒驗到**。沒跑就說沒跑；無法自動化的實機項目逐項列入未驗清單。

## 需要取捨時

- **測試紅了**：先假設它抓到 bug，因為這裡已經這樣抓到六個。確認是產品刻意改了行為，才改測試，並說明原因。
- **單元測試還是 E2E**：純邏輯寫在 `tests/unit/`，快而且能掃大量組合，但看不到畫面。使用者流程才寫 Cypress，
  看得到真實行為，但慢、也比較容易受環境影響。
- **資料安全優先於流暢**：打字等連續寫入可非同步，失敗須提示。存版本、還原、匯出、備份與刪除須等完成、看結果再報成功；
  資料不完整就明確報錯，避免靜默產出壞檔或漏刪。
- **從源頭修，刪優先於加**：修根因並清掉相關錯誤範例，避免在壞抽象上疊補丁；非法狀態優先用型別或靜態檢查排除。
- **行動端資訊密度優先**：高密度表格依 [DESIGN.md](DESIGN.md) 與既有 E2E 保留單屏可用資訊量，避免為留白犧牲手機操作與完整閱讀。

## 專案護欄（只降不升）

- `npm run verify` 必須零錯誤。ESLint 警告上限及 `scripts/check-design-ratchet.mjs`、`scripts/check-code-ratchet.mjs` 的違規預算只能收緊，避免已清除的問題回流。
- CI 在 Verify 通過後執行 `npm run build`，確認正式環境編譯與靜態頁面預渲染成功，避免只通過型別檢查卻無法建置。
- E2E 維持零重試（見 `cypress.config.ts`），不用 `{ force: true }` 掩蓋操作失敗，否則畫面真的被遮住也可能通過。

## 一定要由人決定

可以分析、提方案，但不要自己定案或執行：

- 登入、權限、`firestore.rules`、API 的身分檢查
- 刪除或搬移既有資料、改變已存資料的格式
- 金鑰、部署、發版（`npm run release`）
- 把成員姓名、email 或教案內容送到新的外部服務
- 使用者看得到的流程與文案要往哪個方向走

## 去哪找

| 要做的事 | 看這裡 |
|---|---|
| 動到 `cypress/` 或測試紅了 | [.claude/skills/camp-cypress-test-fe/SKILL.md](.claude/skills/camp-cypress-test-fe/SKILL.md)，再依它的索引讀需要的那一份 |
| UI 設計規範與視覺驗證 | [DESIGN.md](DESIGN.md)（規範）與 [.claude/skills/camp-frontend-design/SKILL.md](.claude/skills/camp-frontend-design/SKILL.md)（工作流） |
| 比對線上站與設計稿、看部署結果 | [.claude/skills/camp-live-mcp-verify/SKILL.md](.claude/skills/camp-live-mcp-verify/SKILL.md) |
| 輪站排程 | `src/lib/rotation-scheduler.ts`。輪數會自動排到每隊走完每一關（畫面只能選偶數隊，奇數隊不保證）；規則寫在 `tests/unit/rotation-scheduler.test.ts` |
| 吉祥物美術、動畫與抽籤互動 | `.agents/skills/camp-mascot-2d-rig/SKILL.md`（本機 skill；2D 分層去背、慢動作原型品管、組別色與陪伴層防呆） |
| 營隊正式術語與階段名稱 | `src/locales/zh.ts`（**default export**；里程碑為 `一收` / `二收` / `三收` / `駐站` / `營期開始`，勿硬編碼「一籌／二籌／三籌」） |
| 版本號與更新日誌 | [README.md](README.md) 的「版本編號與更新日誌」 |

## 維護這份規則

- 同一個錯發生第二次才加一條，並寫上原因。
- 能用程式擋的，就加進 `scripts/verify.mjs`，不要寫成規則。
- 換模型或工具後重看一遍，已經不需要的就刪掉。過時的規則比沒有規則更糟。
