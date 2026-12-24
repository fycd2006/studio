# 間歇失敗（反模式 13 與未定案的症狀）

測試時紅時綠、紅的位置會換時讀這份。定案之前**不要用 `retries` 或加長 timeout 蓋掉**。

## 反模式 13：把間歇失敗當成「測試寫壞了」（這條抓到真 bug）

整套 27 支一開始在本機有 ~1/3 的間歇失敗率，而且**紅的位置會換**。很容易直接
當成測試不穩、然後用 `retries` 或調大 timeout 收尾 —— 那會把一個**使用者會遇到
的白屏 bug** 永久埋掉。

**實際結果：症狀 1 是產品 bug。**

| | |
| :--- | :--- |
| 症狀 | `route-guard` 的 `/lesson-plans/activity`：pathname 一直停在原地，沒走到 `/login` |
| 真因 | 當時的 `/lesson-plans/[slug]` 頁面（已刪）用 `next/navigation` 的 `redirect()`。那在**初次文件請求**回的是 **HTTP 200 + RSC payload**（夾一段 `NEXT_REDIRECT;replace;/plans?group=activity;307;`），**沒有 Location header** —— 跳轉是**客戶端 router** 做的 |
| 使用者看到什麼 | 連跑 12 次，**6 次**客戶端沒執行跳轉，使用者被留在 `/lesson-plans/<組別>` 看**完全空白**的頁面：`document.body.innerText` 長度 **0**、沒有錯誤、沒有 overlay。因為那個 page 只負責 redirect、不 render 任何東西，跳轉沒發生就是白屏 |
| 修法 | 改用 `next.config.ts` 的 `redirects()` —— 請求進到 React 之前就發真 307。`curl -D -` 實測有 `Location: /plans?group=activity` |

**這個查錯過程裡被推翻的三個假設**（別再走一遍）：

| 假設 | 怎麼排除的 |
| :--- | :--- |
| `next dev` 的逐路由編譯吃掉 timeout | 在 `scripts/e2e.sh` 加全路由預熱，實測三輪**每個路由都 <3s 已編譯完**，照樣 2/3 紅 |
| 冷快取（剛跑過 `npm run build`） | `rm -rf .next` 之後跑兩輪都全綠 |
| `FirebaseErrorListener` 把 client tree 炸掉 | 加了「記錄但不吞」的 uncaught exception 收集器，route-guard 單獨跑六輪（2 輪紅）**uncaught 全部是 0** |

**方法論**：間歇失敗要先回答「**卡住的時候使用者看到什麼**」。寫一支一次性
probe，重複同一個動作 10+ 次，**不斷言**、只記錄 pathname + `body.innerText`
長度 + title。這一步直接把「測試不穩」翻成「6/12 白屏」，後面才有東西可修。

## 已定案：`cy.visit()` 報 `ESOCKETTIMEDOUT`

2026-12-23 在 `route-guard` 連紅三條。原因是 `next dev` 第一次造訪才編譯，`/settings` 冷快取時編了 49 秒，
超過 15 秒的逾時（`cypress/logs/dev-server.log` 有 `Compiled ... in 49.2s`）。
`scripts/e2e.sh` 現在會在開跑前預熱所有路由。再看到這個訊息，先對 dev server log 的編譯時間，不要加長逾時。

這跟上面那個白屏不是同一件事：那次每個路由都已編譯完還是紅，這次是頁面根本還沒編好。

## ⚠️ 還沒定案：Firestore channel 偶發沒通

| 紅在哪 | 訊息 |
| :--- | :--- |
| `role-permission` 第一條 | `Expected to find element: [data-testid="plan-row-…"], but never found it`（出現率約 1/10） |

下面兩筆觀測很可能是同一件事的不同外觀，但都還沒抓到直接證據。

**2026-10-15 新增的一筆觀測**：
`editor/field-persistence.cy.ts` 的 `afterEach` 在 `/plans` 上等 `plans-search-input`
等了 20 秒沒等到。截圖顯示使用者看到的是**載入轉圈**（不是白屏），網路面板裡
Firestore 的 Listen channel 是開著的，而且**沒有任何 uncaught exception、沒有
permission error**。對應的判斷式是

```ts
// src/lib/plans-context.tsx
isLoading: isUserLoading || campsData === null || (!!activeCampId && rawPlansData === null)
```

也就是說 camps 的 snapshot 一直沒到。當時的 `useCollection` 被規則擋掉時一定會有錯誤紀錄，這次沒有，
所以是訂閱上去了但第一份 snapshot 沒回來。

⚠️ 現在 `use-collection` / `use-doc` 遇到 `permission-denied` **不再發出任何錯誤**（停用成員時會正常發生），
所以「log 裡沒有 permission error」已經不能用來排除被規則擋掉，要看網路面板或 `firestore-debug.log`。

**2026-10-16 新增的一筆觀測 —— 這次拿到了比較具體的方向。**
全套執行時 `plans/create-delete` 的「選教學組新增」紅了一次（單獨重跑兩次都綠）。
訊息是「資料庫應出現新教案：expected false to equal true」，而**截圖裡畫面上那一列
好好地在**（總覽顯示 2 筆、新教案掛在教學組）。也就是：

> 本地視圖有了、伺服器端沒有 —— 而 `dbDocsUntil` 輪詢 12 秒都還是沒有。

截圖的網路面板裡，Firestore 的 **Write channel**
（`/google.firestore.v1.Firestore/Write/channel`）是紅的；旁邊的 Listen channel 正常 200。
Firestore 的延遲補償會讓本地先畫出來，所以 Write channel 卡住的外觀就是
「畫面有、資料庫沒有」，而且**不會有任何錯誤提示**（寫入是 fire-and-forget，反模式 5）。

這幾筆可以串起來：都是某一條 Firestore channel 偶發沒通
（Listen 沒通 → 列表不出現／一直轉圈；Write 沒通 → 畫面有但資料庫沒有）。
**2026-12-23 新增的觀測 —— 卡的位置更前面。**
一天內約 140 條測試裡紅了 4 次，換位置出現：`route-guard` 的 `/lesson-plans/activity`、
`version-chain-broken` 進場、`rich-text` 進編輯器（2 次）。同一條重跑都會過。

有看截圖的都停在「正在確認登入狀態…」，而 dev server log 在頁面 `200` 之後**沒有** `GET /api/auth/login`。
原因還不知道，有兩種可能，截圖分不出來：

- 頁面的 JS 還沒接手。伺服器輸出的 HTML 本來就是這個轉圈，接手失敗看起來一模一樣。
- 接手了，但卡在 `src/lib/auth-context.tsx` 的 `await auth.authStateReady()`，那個請求排在它後面。

前兩次剛好硬碟很忙，後兩次沒有，不能拿來當解釋。這段還原登入的程式**只在 emulator 模式執行**，
所以線上使用者會不會遇到，目前沒有證據。

下一步：在 `restoreTestSession()` 的開頭與 `authStateReady()` 之後各留一筆 console 記錄，重複跑到紅，
看停在哪一筆。有出現 `GET /api/auth/login` 的話就是卡在 Firestore，從 `cypress/logs/emulator.log` 對時間戳，
確認是 emulator 端把連線切掉，還是 client 端重連失敗。
**在定案之前，不要用 `retries` 把它蓋掉。**
