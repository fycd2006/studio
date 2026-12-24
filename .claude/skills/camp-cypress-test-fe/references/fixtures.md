# emulator 架構、fixture 契約與共用指令

寫 `beforeEach` / `afterEach`、需要造資料、或想找現成指令時讀這份。

## 架構：為什麼是 emulator

| | 做法 | 後果 |
|---|---|---|
| ❌ | cypress 直接打正式 / 共用的 Firebase 專案 | 開發與測試共用同一個 Firestore → 測試殘留累積 → 列表撈到別人的殘留 → **隨環境隨機紅，而錯誤訊息指向完全無關的地方** |
| ✅ | 每支 spec 開始前把整個 emulator 清空，資料自己建 | 世界完全可控、可平行、清不乾淨當場紅 |

相關檔案：

| 檔案 | 作用 |
|---|---|
| `firebase.json` | emulator port（firestore 8080 / auth 9099）。**刻意沒有 `.firebaserc`** —— project id 由 `scripts/e2e.sh` 與 `npm run e2e:emu` 用 `--project` 明確帶，repo 不留「預設 Firebase 專案」，免得有人在根目錄下 `firebase deploy` 時打到測試專案 |
| `src/firebase/emulator.ts` | 判斷要不要接 emulator（`NEXT_PUBLIC_USE_FIREBASE_EMULATOR=1`）。`NODE_ENV === 'production'` 時**永遠不接** |
| `src/firebase/index.ts` `getSdks()` | 接 emulator 時改用 `getFirestore`（**不開** persistentLocalCache，原因見反模式 6） |
| `cypress/plugins/firestore.ts` | node 端 admin SDK：清空 / 建 scenario / 清 scenario / 讀文件 / 改一筆 / 刪一筆 |
| `cypress.config.ts` | 把上面那些包成 `db:*` task |
| `cypress/support/commands.ts` | 瀏覽器端的 custom commands |

## fixture 契約（setup / cleanup）

```ts
beforeEach(() => {
  cy.resetDb();          // 整個 emulator 清空 + 斷言真的清乾淨
  cy.clearCookies();     // 身分同時存在 cookie 與 localStorage，兩邊都要清
  cy.setupCampScenario({ campName: '...', plans: [...] }).then((s) => { scenario = s; });
  cy.loginAs('admin');
});

afterEach(() => {
  cy.cleanupCampScenario(scenario.scenarioId);   // 反向刪整組 + 斷言 remaining 全為 0
});
```

**編輯器類的 spec 多一條規則：`afterEach` 要先離開編輯器頁，再清資料。**

```ts
afterEach(() => {
  cy.visit('/plans');
  cy.location('pathname').should('eq', '/plans');   // 只確認換頁，不等頁面上的元素
  cy.cleanupCampScenario(scenario.scenarioId);
});
```

人還留在 `/plans/<id>` 上時刪掉 `lessonPlans` → 頁面切到「找不到教案」分支 →
`PlanEditor` 卸載 → 它的卸載處理器用**卸載前的閉包狀態**補寫一筆 `planVersions`。
那筆是在 cleanup 第一輪刪完**之後**才長出來的，於是「cleanup 前一刻量到 0 筆、
cleanup 自己報 remaining 1 筆」，看起來像比對鍵寫錯（反模式 11），其實完全無關。

`cleanupCampScenario` 現在會**最多刪三輪**並回傳 `passes`；跑超過一輪時
`cy.cleanupCampScenario` 會印一行警告。⚠️ 重試不會弱化自證：比對鍵真的錯的話，
三輪都撈不到，`remaining` 照樣不是 0。

⚠️ 那一行 `cy.location` 刻意**不等 `/plans` 上的元素**。等元素會把 cleanup 綁上
「app 要載入成功」這個條件 —— 實測遇過 `/plans` 停在載入轉圈超過 20 秒（見 [flaky.md](flaky.md)），結果 `afterEach` 紅掉、同一支 spec 後面的測試全被跳過，
而訊息只說「找不到 plans-search-input」。

**規則**

- 要「某一筆有特定狀態的資料」→ 一律 `setupCampScenario` 自己建。**禁止**撈既有資料的第 0 筆來操作。
- 這支 spec 的所有 case 一共需要什麼，**一次想清楚、一次建齊**。缺一塊就補一個單點工具 → fixture 會散成三四處、每一處都要自己記得清，然後一定漏。
- `setupCampScenario` 的回傳值是 fixture 的 Fail Fast：它會斷言 `campId` 存在、教案筆數等於你要的數量。數量對不上就當場停，不要讓它在下游偽裝成功能壞掉。
- cleanup **一定要自證**。`cy.cleanupCampScenario` 會斷言 `remaining` 每一項都是 0 —— 「有寫 cleanup」跟「cleanup 真的清到」是兩件事，清不到跟清乾淨從回傳值上看起來一模一樣，除非把重查結果一起回傳。

### 可用的 Custom Commands（寫測試前先看這張表）

| Command | 用途 |
|---|---|
| `cy.resetDb()` | 清空 emulator + 自證 |
| `cy.setupCampScenario(options)` | 一次建齊 camp + 教案 + userSettings，回傳所有 id |
| `cy.cleanupCampScenario(scenarioId)` | 反向刪整組 + 斷言 remaining 全 0 |
| `cy.loginAs('admin' \| 'crew')` | 走**真的** `/api/auth/login`（帳密驗證壞掉要讓測試紅），並記下身分 |
| `cy.visitApp(path, { campId })` | 以「已登入 + 已選定營隊」開頁（在 `onBeforeLoad` 寫 localStorage，見反模式 7） |
| `cy.getByTestId(id)` / `.findByTestId(id)` | 後者只找目前元素的後代（見反模式 2） |
| `cy.dbDocs(collection)` | 直接讀 Firestore，驗「畫面操作真的寫進資料庫」 |
| `cy.dbDocsUntil(collection, predicate, opts)` | 同上但會重試，給非同步寫入用（見反模式 5） |
| `cy.toastText()` | 抓 toast **外層容器**的文字（見反模式 10） |
| `cy.selectCamp(campId)` | 已載入的頁面上換營隊 |
| `cy.editorField(field)` | 編輯器某個欄位**可輸入**的那個元素（富文字是 contenteditable、人員是 input） |
| `cy.typeInEditorField(field, text)` | 清空該欄位再輸入，並當場驗字真的進去了 |

需要新的共用邏輯 → **擴充這份 commands，不要在 spec 裡複製第二份**。同一段 setup 出現第 3 次就該收斂成 command。
