# 環境擋板與紅了怎麼查

測試一條都沒跑起來、或截圖看不出原因時讀這份。會卡住的操作地雷（同時跑兩份、跑到一半改 `src/`）在 [cypress/README.md](../../../../cypress/README.md)。

## 環境 Fail Fast（跑任何測試之前的三道擋板）

`cypress/support/e2e.ts` 的 `before()` 會先確認三件事，不符就當場停並直接說要改哪裡：

1. **受測網址必須是本機**（`localhost` / `127.0.0.1` / `[::1]`）
2. **`CYPRESS_firestoreEmulatorHost` 必須有值**
3. **前端必須真的接在 emulator 上** —— 不是猜，是攔 `console.log` 看 app 自己有沒有印出
   `[Firebase Emulator] Firestore → host:port`（`src/firebase/index.ts` 的 `getSdks()` 印的）

為什麼這三道比一般專案重要：每支測試的 `beforeEach` 都會 `cy.resetDb()` **清空整個資料庫**。
BASE_URL 被指到線上站、或 dev server 沒帶 emulator 設定就起來了，測試會一邊清 emulator、
一邊對著**真的 Firebase 專案**操作 —— 而且不會有任何錯誤訊息。

第 1、3 道都實測過會擋下來（鑑別力驗證）：

```
# 可連得到但不是本機的 hostname
CYPRESS_BASE_URL=http://0.0.0.0:3100 npx cypress run ...
  → ❌ 受測網址不是本機，E2E 拒絕執行！  0 passing

# 本機網址，但 dev server 沒帶 NEXT_PUBLIC_USE_FIREBASE_EMULATOR
CYPRESS_BASE_URL=http://localhost:3200 npx cypress run ...
  → ❌ 前端沒有接到 Firebase emulator！  0 passing
```

**新增擋板時要連鑑別力一起驗** —— 一道永遠不會紅的擋板等於沒有擋板。

## Firestore emulator 起不來

`cypress/logs/emulator.log` 只會說 `exited with code: 1`，真正的原因在根目錄的 `firestore-debug.log`。

| 訊息 | 原因與做法 |
|---|---|
| `Unable to establish loopback connection` / `UnixDomainSockets ... Invalid argument: connect` | 從 Claude 桌面 App 裡執行時，Java 在 App 的虛擬化暫存資料夾建不了 socket。換一個暫存位置再跑：`export JAVA_TOOL_OPTIONS='-Djdk.net.unixdomain.tmpdir=C:\Users\<你>\.cache'`（2026-12-23 實測可行） |

## 每一條都停在登入頁，寫著「無法還原測試登入」

不是登入壞了，是 **Auth emulator 不在了**。Firestore 是獨立的 java 程序，emulator 主程式退出後它還活著，
只有 Auth 會消失，所以光看 Firestore 的 port 看不出來。真正的原因在 `firebase-debug.log`，搜 `EADDRINUSE`。
`scripts/e2e.sh` 會在開跑前檢查 Auth；跑到一半才掛的話，還是會看到這個畫面。

## 同一台電腦同時跑兩份 E2E

不能在同一個資料夾跑兩份：`.next`、截圖和資料庫都會互相蓋掉。要平行就各用一份副本，並且每一份都換掉：

- 環境變數 `E2E_APP_PORT`、`E2E_FIRESTORE_PORT`、`E2E_AUTH_PORT`
- 該份 `firebase.json` 裡的 auth、firestore（含 `websocketPort`）、hub、**logging**。
  logging 預設固定 4500，沒換會讓後啟動的 emulator 直接退出，就是上一節那個症狀

## 紅了依序看這四個

第四個最常被忘記但最有用：

1. `cypress/screenshots/` 截圖、`cypress/videos/` 錄影
2. `cypress/logs/dev-server.log` —— Next.js 的編譯錯誤都在這
3. `cypress/logs/emulator.log` —— emulator 沒起來、port 被占用
4. **API input/output** —— 截圖和錄影都答不出「送了什麼、回了什麼」：

```bash
CYPRESS_ENABLE_API_LOG=true npm run e2e -- --spec cypress/e2e/feature_test/plans/create-delete.cy.ts
# 讀 cypress/reports/<spec>-<測試名>-api-log.json
```

本專案的寫入是 fire-and-forget（反模式 5），更需要這份紀錄：
「畫面沒變」到底是請求沒送出、送錯了、還是後端回了錯，**光看畫面分不出來**。

實作在 `cypress/support/api-log.ts`，預設關閉（全站 intercept 有成本）。
它踩過兩個坑，都寫在檔案註解裡，改它之前先讀：

| 坑 | 症狀 | 正解 |
|---|---|---|
| 用模組層旗標「只註冊一次」intercept | Cypress 每個測試前會清掉所有路由 → 只有該 spec 的**第一個測試**收得到紀錄，其餘默默是空的（實測 3 個測試只產出 1 份 json） | 每個測試都重新註冊，不要加旗標 |
| middleware 處理器裡呼叫 `req.continue()` | 等於結束整個路由鏈 → spec 自己設的 `.as('xxx')` 再也對不到，報「`cy.wait('@xxx')` ... No request ever occurred」，看起來像請求根本沒送出 | 處理器直接 `return`，讓請求繼續往下一個相符的路由走 |

另外它只記 API 類流量並對 response body 設上限 —— 不過濾的話 Next.js dev server 的
JS chunk / HMR / 字型 / 圖片會連完整 body 一起吞進去，**一個測試吐 22MB 的 json**。
報告裡的 `Authorization` / `Cookie` 會被遮成 `[REDACTED]`。
