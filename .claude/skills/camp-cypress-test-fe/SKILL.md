---
name: camp-cypress-test-fe
description: Use when planning, writing, reviewing, or debugging Cypress E2E tests for 北科崇德營隊教案平台 (camp-plan-studio, Next.js 15 + Firebase Firestore). Triggered by requests like "寫 cypress test"、"加 E2E"、"測試規劃"、"修測試"、"cypress 紅了"、"補 data-testid"、"測權限"、"驗持久化", or any task touching `cypress/` 底下的檔案、`cypress.config.ts`、`scripts/e2e.sh`、`src/firebase/emulator.ts`。此 skill 記錄本專案實測踩過的反模式與 emulator fixture 契約。NOT for 比對線上站與設計稿的人眼驗證（那用 camp-live-mcp-verify）。
---

# Camp Cypress Test FE

這份是主檔，只放每次都用得到的東西。細節在 `references/`，**對到情境再讀那一份**，不用全部讀完。
每一條都是在這個 repo 上實際跑出來的，不是抄來的通則。

## 核心原則

1. **E2E 一律跑在 Firebase emulator 上，資料自己建自己清**。每支測試開始前都會清空整個資料庫，指到真實專案就是刪掉營隊資料。
2. **測試紅了先假設抓到 bug，不是測試寫錯**。已經這樣抓到六個真的（反模式 3、13、14、15、16、17）。
3. **寫之前先看 `cypress/support/commands.ts`**，不要自己重寫登入、清資料、等寫入落地。

## 現在要做什麼 → 讀哪一份

| 情境 | 讀 |
|---|---|
| 寫 `beforeEach` / `afterEach`、造資料、找現成指令 | [fixtures.md](references/fixtures.md) |
| 決定開新檔還是擴充、挑下一支要補的 | [coverage.md](references/coverage.md) |
| 寫斷言，或測試紅了準備動手改它 | [assertions.md](references/assertions.md) |
| 被蓋住、找到 2 個、掉字、抓不到提示、選單與對話框 | [ui-traps.md](references/ui-traps.md) |
| 畫面有但資料庫沒有、看到舊資料、被導去 `/login`、cleanup 沒清乾淨 | [data-traps.md](references/data-traps.md) |
| 編輯器、版本、debounce、離開頁面、成功提示 | [save-and-unload.md](references/save-and-unload.md) |
| 時紅時綠 | [flaky.md](references/flaky.md) |
| 一條都沒跑起來、截圖看不出原因 | [debugging.md](references/debugging.md) |

## 怎麼跑

```bash
npm run e2e                                                       # 全部
npm run e2e -- --spec cypress/e2e/feature_test/auth/login.cy.ts   # 單一支
npm run e2e:open                                                  # 開 GUI
```

- Windows 要在 Git Bash 裡執行。
- **不要直接 `npx cypress run`**。一般的 `npm run dev` 讀 `.env.local`，會連到**真的** Firebase。`scripts/e2e.sh` 會起 emulator 與專用 dev server（port 3100），結束時收掉。
- 不要同時跑兩份，也不要跑到一半改 `src/`，兩種都會紅得像產品壞掉。
- PR 上的 E2E 已移除 `continue-on-error`，失敗會讓 CI 變紅（另須在 GitHub 分支保護設為必過檢查）。若遇間歇失敗請依 [flaky.md](references/flaky.md) 查根因，截圖與錄影在該次執行的 artifact。

## 放哪個資料夾

型別在前，功能在後。這樣「不准 mock」這種規則才掛得住。

| 資料夾 | 用途 | 規則 |
|---|---|---|
| `cypress/e2e/feature_test/<功能>/` | UI 整合測試 | **必須**透過畫面操作；**禁止** mock；**禁止**只有 `cy.request` |
| `cypress/e2e/api/` | 純 API 測試 | 只用 `cy.request()` |
| `cypress/e2e/access_page/` | 這個身分進不進得去這一頁 | 不操作功能 |
| `cypress/e2e/edge_cases/` | 壞輸入、極端值、壞狀態 | |
| `cypress/e2e_fixture/` | 需要假的 API 回應 | **只有這裡**可以 `cy.intercept(..., { body })` |

`e2e_fixture/` 刻意放在 `e2e/` 外面，`specPattern` 不可縮成 `cypress/e2e/**`，否則那些測試會被靜默略過。

## 先對每支測試問這 10 題

反模式是按情境寫的，情境對不上就容易放行，所以先問原則。任一題答不出來就要提出來，即使下面 17 條都對不上。

| # | 問題 | 反模式 |
|---|---|---|
| 1 | 測試結束時，**有沒有斷言真的跑過**？ | 8 |
| 2 | 有沒有**任一斷言站在使用者視角**（畫面上看得到／看不到什麼）？ | 9 |
| 3 | 使用者真正要完成的動作，**走完了嗎**？ | 9 |
| 4 | 測試建的資料**清掉了嗎**？清不掉會不會被發現？ | 11 |
| 5 | 這支測試**在守什麼業務行為**？講得出來嗎？ | 12 |
| 6 | 間歇失敗的那一刻，**使用者看到什麼**？（白屏算 bug，不算測試不穩） | 13 |
| 7 | 使用者**做完就立刻離開**（按返回 / 關分頁）時，這個功能還成立嗎？ | 14 |
| 8 | 這個 Firestore 訂閱**等身分就緒了嗎**？（依賴有沒有 `user` 與 `role`） | 15 |
| 9 | 成功提示是**等動作真的完成**才跳的嗎？使用者**什麼都沒改**就按下去呢？ | 16 |
| 10 | 這個動作改了資料之後，畫面的本地草稿**也跟著換掉了嗎**？（不然它會寫回來） | 17 |

## 17 條反模式索引

| # | 一句話 | 細節 |
|---|---|---|
| 1 | 全站的「最新更新通知」會蓋住整個畫面，已在 `support/e2e.ts` 處理，不要用 `force` 繞過 | [ui-traps](references/ui-traps.md) |
| 2 | 桌機與手機兩份元素都在 DOM 裡，先鎖定那一列再往下找 | [ui-traps](references/ui-traps.md) |
| 3 | Radix 的 `onSelect` 用了 `preventDefault` 又開對話框，對話框會是死的 | [ui-traps](references/ui-traps.md) |
| 4 | 選單關閉時會搶走焦點：等選單消失 → 點輸入框 → 打字後驗 `have.value` | [ui-traps](references/ui-traps.md) |
| 5 | 寫入是 fire-and-forget，讀資料庫用會重試的 `cy.dbDocsUntil` | [data-traps](references/data-traps.md) |
| 6 | emulator 模式不可開離線持久化，否則會看到上一支的舊資料 | [data-traps](references/data-traps.md) |
| 7 | 身分與營隊要在載入前寫好，用 `cy.visitApp` | [data-traps](references/data-traps.md) |
| 8 | 不用固定等待代替斷言 | [assertions](references/assertions.md) |
| 9 | 驗到「看得見」不算完，要走完動作並驗結果與重載 | [assertions](references/assertions.md) |
| 10 | 提示訊息抓外層容器，多條斷言放同一個 `should` | [ui-traps](references/ui-traps.md) |
| 11 | cleanup 的比對鍵要用測試改不動的 id | [data-traps](references/data-traps.md) |
| 12 | 講不出測試在守什麼之前，不要動手弄綠 | [assertions](references/assertions.md) |
| 13 | 間歇失敗先查使用者看到什麼，不要當成測試不穩 | [flaky](references/flaky.md) |
| 14 | 打完字馬上離開也要存得到 | [save-and-unload](references/save-and-unload.md) |
| 15 | 訂閱要等 `user` 與 `role` 都有才發出去 | [data-traps](references/data-traps.md) |
| 16 | 非同步動作要等它完成、看結果，才跳成功提示 | [save-and-unload](references/save-and-unload.md) |
| 17 | 卸載時的補送不可以把舊草稿蓋回新值 | [save-and-unload](references/save-and-unload.md) |

## 加 `data-testid`

- 命名 `<區塊>-<元素>-<用途>`，動態值放最後：`plan-row-${plan.id}`。動態值從 scenario 回傳的 id 組，不要硬編。
- **不用畫面文字或 `aria-label` 當 selector**：有中英切換，按鈕也會在載入中換字，碎掉時看起來像 UI bug。
- 桌機與手機各用不同的命名空間，而且不能互為前綴（反模式 2）。

## Workflow

1. **講出這支要守什麼業務行為**（一句白話）。講不出來就先別寫。
2. 查 [coverage.md](references/coverage.md)：能擴充就不開新檔；純邏輯改寫單元測試。
3. 讀 [fixtures.md](references/fixtures.md)，設計**一個** scenario 一次建齊這支所有 case 要的資料。
4. 需要的 testid 先加進 `src/`，確認加在桌機還是手機那一份。
5. 寫斷言：使用者視角 → 資料庫 → 重載。權限類一定要「擋得住」與「放得行」成對。
6. 跑那一支到綠。
7. **鑑別力驗證**：把實作改壞，確認它真的會紅，再改回來。永遠不會紅的測試等於沒有。
8. `npm run verify`，再跑一次 `npm run e2e`。

## 一律禁止

- ❌ 把測試指向真實 Firebase 專案
- ❌ `{ force: true }` 繞過「被蓋住 / pointer-events: none」（那常常是真 bug）
- ❌ `cy.wait(固定秒數)` 代替斷言，或用 `retries` 蓋掉間歇失敗
- ❌ 只驗畫面不驗資料庫，或只驗資料庫不驗畫面
- ❌ 為了讓測試通過改斷言
- ❌ 建了資料不清，或 cleanup 沒有自證
- ❌ 在 spec 裡複製第二份登入 / 清資料邏輯（擴充 commands）
