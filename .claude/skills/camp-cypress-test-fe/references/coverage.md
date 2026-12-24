# 要不要開新檔、還有什麼沒守到

決定測試寫在哪、或要挑下一支測試來補時讀這份。

**已有的測試不列在這裡**，手寫的清單和數量一定會過時。直接問 git：

```bash
git ls-files "cypress/**/*.cy.ts"
git grep -nE "^\s*it\(" -- "cypress/**/*.cy.ts"
```

## 新增 spec 前先查：既有的該不該擴充

反射性「新 feature → 新檔」會造成重複的 setup / cleanup，而且功能相關卻散在兩支、各自跑一輪 emulator 清空。

| 寫新 spec 前 | 怎麼檢查 |
|---|---|
| 同功能資料夾裡有沒有已經在測相近流程的 spec？ | 列出 `cypress/e2e/feature_test/<功能>/` 並讀它的檔頭說明 |
| 既有 spec 的 scenario 是不是已經建好我要的資料？ | 看它的 `beforeEach`。是 → 加一條 `it` 進去 |
| 這是「同一條使用者旅程的下一段」嗎？ | 是 → 擴充既有 spec（例如建立→編輯→存版本→還原） |
| 這是「同一個畫面的另一個獨立功能」嗎？ | 是 → 開新檔 |

## 不該用 Cypress 測的

純函式與演算法用單元測試，放 `tests/unit/`，跑 `npm run test:unit`（Node 內建，不到兩秒）。
邊界條件要幾十組輸入，用 E2E 跑等於拿瀏覽器當計算機。

- `src/lib/rotation-scheduler.ts`：已有 `tests/unit/rotation-scheduler.test.ts` 掃過各種隊數、關卡數與輪數。E2E 只驗畫面接得對。
- `src/lib/text-diff.ts`、匯出的格式化：純函式。E2E 只驗「下載真的被觸發、檔名與內容對」。

## 還沒守到的行為

補完一項就刪掉那一列。

### 已知紅燈：不要改測試讓它變綠

| 測試 | 原因 |
|---|---|
| `editor/field-persistence` 的「六個富文字欄位打字」 | 2026-12-23 確認是產品 bug。名稱、時間、地點的輸入框把 `value` 包在 `stripPlainText()` 裡，而它會 `trim()`，所以剛打的空格馬上被吃掉，「活動中心 2F」存成「活動中心2F」。修好後刪掉這一列 |

### P0：現在擋不住的風險

| 要守什麼 | 現況 |
|---|---|
| crew 不能繞過畫面新增或刪除教案 | 畫面只讓 admin 做，但 `firestore.rules` 的 `lessonPlans` 是「啟用中的成員都能寫」，建立與刪除沒有分開限制。改規則前要先討論，測試可以先把現況釘住 |
| `/api/export` 不該被任意呼叫 | 沒有驗證身分，也沒有輸入大小限制。`api/export.cy.ts` 目前只驗輸出正確與缺參數 |
| 資料庫裡已經有的惡意 HTML，載入時不該執行 | 顯示前都會過 `src/lib/editor-html.ts` 的白名單，貼上那條路也有測試；**既有資料重新載入**這條路還沒有回歸測試 |

### P1

| 要守什麼 | 放哪 |
|---|---|
| 登出後真的回到 `/login`，返回鍵也進不去 | `auth/` |
| 換組別、排序與檢視切換 | `plans/` |
| 道具表、復原與重做 | `editor/` |
| 輪替表的建表、關卡、隊伍、日期切換；精靈走完後的表 | `admin/` |
| 營隊的建立、改名、刪除（目前只守到鎖定與切換） | `settings/camps.cy.ts` |
| 組別增刪改之後，教案分頁與下拉同步變動 | `settings/` |
| `/api/account` 的身分檢查與欄位驗證 | `api/` |
| 對 emulator 直接驗 `firestore.rules` | `edge_cases/` |
| Firestore 斷線時畫面不該白屏 | `cypress/e2e_fixture/` |

### P2

拖曳排序、手繪藍圖、編輯器頂欄收合、版本命名、行政中心分頁路由、活動類型、偏好設定、
危險操作區、系統選單、廣播、手機底部分頁列、在線狀態、操作紀錄、
`/api/hero-images`、`/api/version`、各斷點版面、`/api/*` 回 500 時的錯誤呈現。
