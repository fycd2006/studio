# 畫面與 Radix 的陷阱（反模式 1、2、3、4、10）

紅在「被蓋住」「找到 2 個」「打字掉字」「提示抓不到」時讀這份。

## 反模式 1：忘了全站的「最新更新通知」會蓋住整個畫面

🔒 實測 2026-10-15，第一次跑 `login.cy.ts` 就踩到。

`src/components/WhatsNewDialog.tsx` 在
`localStorage.lastSeenReleaseId !== VERSION_HISTORY[0].id` 時自己跳出來。
而每支測試都從乾淨的 localStorage 開始 → **它每次都跳**。

症狀長這樣，而且完全誤導：

```
cy.type() failed because this element is being covered by another element:
  <div class="py-2 pb-8 space-y-8">...</div>
```

讀起來像「被測的那個輸入框壞了」，實際上跟它一點關係都沒有。

```ts
// ❌ 用 force 繞過
cy.getByTestId('login-password-input').type('pw', { force: true });
//    → 連「真的被別的東西蓋住」（例如對話框該關卻沒關）也一起變綠

// ❌ 塞一個假的 id
win.localStorage.setItem('lastSeenReleaseId', 'whatever');
//    → 會走「找不到這個 id」分支，對話框照樣跳

// ✅ 已經在 cypress/support/e2e.ts 處理掉了：
//    task `app:latestReleaseId` 從 src/data/version-history.ts 讀出**真正**的
//    最新 id，在 window:before:load 預先寫進 localStorage。
//    一般的測試什麼都不用做。
```

要**故意**測這個對話框時，自己把 key 清掉：

```ts
cy.visit('/', { onBeforeLoad: (win) => win.localStorage.removeItem('lastSeenReleaseId') });
```

**同類風險**：任何「依 localStorage 決定要不要跳出來」的 UI 都有這個問題。目前用到哪些 key：
`git grep -nE "localStorage\.(get|set)Item|INTENT_KEY =" -- src`。
新增這類 key 時要同步想「測試裡它該是什麼值」。

## 反模式 2：忘記 RWD 讓同一個元素在 DOM 裡有兩份

🔒 實測 2026-10-15，`plans/create-delete.cy.ts` 連踩三次。

本專案大量使用「桌機一份 + 手機一份」的寫法（`hidden md:block` / `flex md:hidden`），
**兩份都在 DOM 裡**，只是各自被斷點藏起來。於是：

```ts
// ❌ 1：撈到看不見的那一份
cy.getByTestId('plans-add-trigger').click();
//   → "This element is not visible because its parent has CSS property: display: none"
//     （我第一次把 testid 加在手機版那顆上，桌機跑就永遠點不到）

// ❌ 2：撈到兩個
cy.getByTestId(`plan-actions-${id}`).click();
//   → "cy.click() can only be called on a single element. Your subject contained 2 elements."
//     錯誤訊息講的是「不能對 2 個元素點擊」，完全看不出真正的問題是**找的範圍不對**

// ❌ 3：前綴選擇器把兩份都吃進來
cy.get('[data-testid^="plan-row-"]').should('have.length', 2);
//   → "Too many elements found. Found '4', expected '2'."
//     因為手機列當時叫 plan-row-mobile-${id}，前綴 plan-row- 兩邊都中
```

**規則**

- 桌機與手機的同一個東西要**不同的 testid 命名空間**，而且不能是彼此的前綴：
  `plan-row-${id}`（桌機列）/ `plan-card-mobile-${id}`（手機列）。
- 列內的按鈕 testid 可以同名，但**一定要先鎖定那一列**再往下找：
  ```ts
  cy.getByTestId(`plan-row-${id}`).findByTestId(`plan-actions-${id}`).click();
  ```
- 加新的 testid 之前先 `grep -n 'md:hidden\|hidden md:' <檔案>`，確認自己加在哪一份上。
- 用 `^=` 前綴選擇器之前，先數一下它會命中幾個：
  ```bash
  grep -o 'data-testid[^ ]*' src/app/plans/page.tsx | sort | uniq -c
  ```

## 反模式 3：Radix 的 `onSelect` + `preventDefault` 把對話框弄成死的（這條抓到真 bug）

🔒 實測 2026-10-15，**這是真的產品 bug，已修**（`src/app/plans/page.tsx` 刪除教案那一項）。

原本的寫法：

```tsx
// ❌ 原始碼（已修掉）
<DropdownMenuItem
  onSelect={(e) => {
    e.preventDefault();      // ← Radix 因此**不關閉選單**
    e.stopPropagation();
    handleDeletePlan(plan.id, getPlanDisplayName(plan));
  }}
>
```

Radix 的 `onSelect` 一旦 `preventDefault`，選單就不關。選單是 modal layer，
會在 `<body>` 留下 `pointer-events: none`（`data-scroll-locked="1"`），
而刪除確認對話框**不在那個 layer 裡** → 整張對話框吃不到指標事件。

實測證據（不依賴 cypress 的 actionability 判斷）：

```
選單開啟後 body style = pointer-events: none; | scroll-locked=1
[~0ms]    bodyPE=none inputPE=none
[~5000ms] bodyPE=none inputPE=none          ← 五秒後依然沒解除
menu content 數=1, role=menu 且 open=1       ← 選單真的還開著
hit-test 命中：<html>                        ← 點在輸入框正中央，打到的是 <html>
命中的是不是輸入框本人：false
點一下對話框之後：bodyPE=auto 選單還開著=0    ← 第一下點擊被拿去關選單了
點一下之後 hit-test 命中輸入框本人：true      ← 第二下才真的進得去
```

**使用者實際體感**：按「刪除教案」→ 對話框跳出來 → 點輸入框**沒反應** → 再點一次才能打字。

```tsx
// ✅ 修法：不要 preventDefault，讓選單正常關閉
onSelect={(e) => {
  e.stopPropagation();
  handleDeletePlan(plan.id, getPlanDisplayName(plan));
}}
```

**檢查清單**

| 情況 | 動作 |
|---|---|
| 寫任何 `DropdownMenuItem` / `MenubarItem` 的 `onSelect` | 問自己「這個動作會開對話框嗎」。會 → **不可** `preventDefault` |
| 既有的 `onSelect` 有 `preventDefault` | 看它之後做什麼。只是下載 / 改資料 → 選單不關只是體驗怪；會開需要輸入的對話框 → 這條 |
| 測試報 `pointer-events: none ... inherited from <body>` | **不要**加 `{ force: true }`。那是在幫一個壞掉的東西變綠 |
| 想確認是真 bug 還是測試太嚴格 | 用 `document.elementFromPoint(cx, cy)` 問瀏覽器自己的 hit-test，它不經過 cypress 的判斷 |

本專案目前仍帶 `preventDefault` 的選單項（**刻意保留**，它們不開對話框）：
單筆與批次的下載 Word / PDF、更換組別。改動它們要連同本條一起重新評估。

## 反模式 4：Radix 關閉選單時把焦點搶走，後面的按鍵全打到按鈕上

🔒 實測 2026-10-15，修完反模式 3 之後緊接著踩到。

Radix 關閉選單時會執行 `onCloseAutoFocus`，把焦點**還給觸發按鈕**，
而那發生在非同步的下一輪。對話框剛開的瞬間直接打字：

```ts
// ❌
cy.getByTestId('plan-delete-input').type('delet');
cy.getByTestId('plan-delete-confirm').should('not.be.disabled');
//   → AssertionError: expected '<button...>' not to be 'disabled'
```

實測輸入框裡只有 `"d"` —— 第一個字進去了，**後面的字被打到那顆按鈕上**。
而紅的訊息只說「按鈕應該不是 disabled」，完全看不出是焦點被搶走。

```
對話框剛開時焦點在：<DIV testid=plan-action-delete-...>   ← 正在卸載的選單項
選單消失後焦點在：<BUTTON testid=plan-actions-...>        ← Radix 還回去的觸發按鈕
```

```ts
// ✅ 等選單真的消失，再點一下輸入框把焦點拿回來，然後才打字
cy.get('[role="menu"]').should('not.exist');
cy.getByTestId('plan-delete-input').click().type('delet').should('have.value', 'delet');
cy.getByTestId('plan-delete-input').type('e').should('have.value', 'delete');
```

**規則**

- 從選單 / 下拉開出來的對話框，第一次打字前一律：等 `[role="menu"]` 消失 → `.click()` 輸入框 → 才 `.type()`。
- `.type()` 後面**接 `.should('have.value', ...)`**。這一句是這類 flake 唯一的防線：
  字被吃掉時它會直接紅在「值不對」，而不是紅在三行之後某個莫名其妙的按鈕狀態。
- **不要**改用 `cy.wait(500)` 等焦點塵埃落定 —— 它會在別人的機器上不夠久（見反模式 8）。

**附帶發現（未修，另記）**：對話框開啟後焦點停在對話框**後面**那顆 ⋯ 按鈕上，
不在對話框裡。鍵盤使用者要先 Tab 很多次才進得去。要修的話是給這個自製對話框補焦點管理
（它不是 Radix Dialog，所以沒有內建的 focus trap）。

## 反模式 10：toast 抓錯層級，把功能正常的東西誤報成「畫面什麼都沒說」

本專案的提示是 Radix toast（`src/components/ui/toaster.tsx`），**渲染在 portal、幾秒後自己消失**。

```ts
// ❌ 找某段文字 / 抓單一則 toast → 抓不到，或剛好在消失之後才跑
cy.contains('已建立').should('be.visible');

// ✅ 抓外層容器再看它的文字（cy.toastText 已封裝）
cy.toastText().should('include', '已建立');
```

兩條以上的斷言要放在**同一個 `should` 回呼**裡：提示會消失，拆成兩句的話第二句很可能在
容器已經空了之後才跑，`not.include` 一定會過 —— 那是一句永遠不會紅的填充物。

```ts
cy.toastText().should((text) => {
  expect(text).to.include('唯讀模式');
  expect(text).to.not.include('已建立');
});
```

## 補充：在編輯器的表格裡，用鍵盤移動，不要點儲存格

2026-12-23 重複執行的結果：Cypress 的 `click()` 5 次紅 3 次（游標跑到表格**下面**那一行，
表格工具列不出現）；`realClick()` 5 次紅 2 次（焦點沒進編輯器，字打到下一個欄位）。
插入表格後游標本來就在第一格，用 `cy.realPress('Tab')` 與 `cy.realPress(['Shift', 'Tab'])` 移動。

按表格工具列之前，要先把表格捲回畫面內：
`find('table').scrollIntoView({ offset: { top: -300, left: 0 } })`。
Cypress 會把操作對象捲到頂欄後面，而表格一離開畫面，工具列就收起來（沒捲回來時 6 次全紅）。
捲回來之後，走到表格的 5 次全過。
