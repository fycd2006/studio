# 斷言要驗什麼（反模式 8、9、12，副作用與 API 合約）

寫斷言、或測試紅了準備動手改它之前讀這份。

## 反模式 8：用固定等待代替斷言

```ts
// ❌
cy.getByTestId('plans-add-group-activity').click();
cy.wait(1000);                                      // 沒驗 toast、沒驗列表、沒驗資料庫

// ✅ 三層都驗
cy.toastText().should('include', '已建立');                            // 使用者看得到的回饋
cy.contains('[data-testid^="plan-row-"]', '新教案').should('be.visible'); // 列表真的多一列
cy.dbDocsUntil('lessonPlans', (d) => d.some((x) => x.activityName === '新教案')); // 資料庫真的有
cy.reload();                                                           // 持久化：重載還在
cy.contains('[data-testid^="plan-row-"]', '新教案').should('be.visible');
```

**唯一允許的 `cy.wait(N)`**：
1. `cy.dbDocsUntil` 內部的輪詢間隔（已封裝，不要在 spec 裡自己寫一份）
2. 所有斷言都跑完之後、純粹為了錄影看得清楚的末尾停留 2–5 秒，且**必須寫註解說明用途**

## 反模式 9：驗到「看得見」就收工

```ts
// ❌ 只證明「畫面渲染到了」
it('刪除對話框應該打得開', () => {
  cy.getByTestId(`plan-row-${id}`).findByTestId(`plan-actions-${id}`).click();
  cy.getByTestId(`plan-action-delete-${id}`).click();
  cy.getByTestId('plan-delete-dialog').should('be.visible');
});
//   沒驗防呆（沒打字時按鈕該鎖著）、沒送出、沒驗列表少一列、沒驗資料庫

// ✅ 走完 動作 → 結果
cy.getByTestId('plan-delete-confirm').should('be.disabled');          // 防呆
cy.getByTestId('plan-delete-input').click().type('delete').should('have.value', 'delete');
cy.getByTestId('plan-delete-confirm').should('not.be.disabled').click();
cy.toastText().should('include', '已刪除');
cy.getByTestId(`plan-row-${id}`).should('not.exist');                  // 使用者視角
cy.dbDocsUntil('lessonPlans', (d) => !d.some((x) => x.id === id));     // 資料庫
cy.reload();
cy.getByTestId(`plan-row-${id}`).should('not.exist');                  // 持久化
```

**判定**：把這支測試的**最後一個斷言**單獨拿出來看 —— 它證明的是「畫面渲染到了」還是
「使用者完成了任務」？全部斷言都是 `should('be.visible')` / `should('have.length.gte', N)`、
全程沒有 click / type → 違反。

**篩選 / 查詢類的「使用者視角」長相不是持久化**，是「同一筆、兩種條件、相反結果」：

```ts
// ✅ 搜尋真的在做事
cy.getByTestId('plans-search-input').type(target.activityName);
cy.getByTestId(`plan-row-${target.id}`).should('be.visible');
cy.getByTestId(`plan-row-${other.id}`).should('not.exist');     // ← 這一句才是重點
```

## 反模式 12：測試紅了，在講得出「它要守什麼」之前就動手弄綠

一支測試紅了，**在還沒能一句白話講出「它要守的業務行為是什麼」之前就開始改它** = 違反。
即使你只改 setup / 換 selector / 補步驟、沒碰斷言，也可能修錯方向、或把該紅的弄成假綠。

**本次的正反兩例，差別就在這裡：**

| 紅掉的現象 | 錯的反應 | 實際根因 |
|---|---|---|
| `pointer-events: none ... from <body>` | 加 `{ force: true }` → 綠 | **真的產品 bug**（反模式 3）。force 會把它藏起來 |
| `expected button not to be 'disabled'` | 把斷言改成 `should('exist')` → 綠 | 焦點被 Radix 搶走（反模式 4），斷言本來是對的 |
| `expected undefined to exist`（讀資料庫） | 刪掉資料庫那層斷言 → 綠 | 寫入還沒落地（反模式 5），該補重試而不是砍斷言 |

**必做流程**

1. 先確立目的：從測試名 + 斷言在驗什麼 + `git log -p` 看它原本怎麼寫、被誰改過。
2. 分類：真壞（抓到 bug → 別動斷言、回報）／ setup 漂移（場景被改壞 → 修 setup 回原意）／
   測試過時（產品已移除該流程 → 重寫或刪，需使用者背書）。
3. 目的不確定 → 問使用者，而且要附上**檔案路徑**與**你認為的測試目的（白話）**。
4. **鑑別力驗證**：修綠之後，把「真正該讓它紅的實作」改壞 → 測試必須變紅。
   本次反模式 3 就是這樣驗的：把 `e.preventDefault()` 加回去，那條測試立刻紅回原來的訊息。

## 瀏覽器副作用必驗清單

API 成功 ≠ 副作用執行。本專案觸發以下副作用的地方，測試必有對應的 stub + 斷言：

| 副作用 | 實作位置 | 驗法 |
|---|---|---|
| 檔案下載（Word / PDF / Excel） | `src/lib/export-utils.ts`、`src/lib/export-excel.ts`（`createElement('a')` + `a.click()`） | 讓它真的下載，用 `cy.task('downloads:waitForFile')` 拿檔名與內容來驗（做法見 `export-single.cy.ts`） |
| 檔案另存對話框 | `export-utils.ts` 的 `showSaveFilePicker`（支援時優先用） | 測試環境沒有這個 API 會自動走 anchor 分支；要測它就 stub `win.showSaveFilePicker` |
| 頁內跳轉 | `router.push` | `cy.location('pathname').should('eq', ...)` |
| 提示訊息 | Radix toast | `cy.toastText()`（反模式 10） |
| 整頁重載 | `src/components/AppShell.tsx` 的 `window.location.reload()` | 重載後重新斷言，不要假設狀態還在 |

寫測試時的自我檢查：使用者按下去之後，**眼睛會看到什麼變化**？那個變化是 browser 層還是
server 層？測試有沒有斷言**那個變化**真的發生，而不是只驗「函式被呼到」？

## API 合約：改了欄位必填性，`cypress/e2e/api/` 要同步改

`cypress/e2e/api/` 是 API 合約的最後防線。feature 新增必填欄位、改變必填條件、
或調整 POST/PATCH body 結構時，`feature_test/` 通常會跟著更新，但 `api/` 常常被遺漏 ——
導致 api test 已無法反映真實合約，甚至在 CI 靜默通過一個「用舊邏輯送出的請求」。

| 改動類型 | 必須同步更新的 `api/` 測試 |
|---|---|
| 新增必填欄位 | 相關 POST/PATCH test 要加入該欄位 + body 驗證 |
| 欄位從選填改必填 | api/ 的表單操作要補上填寫步驟，否則送出會被擋 |
| API 回應新增欄位 | 補 `expect(response.body).to.have.property(...)` |
| 移除欄位或選項 | 移除對應步驟，避免因選項消失而 fail |

**每次實作新功能或改動欄位必填性，都要打開 `cypress/e2e/api/` 對應檔案確認是否需要更新。**
