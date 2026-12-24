# Firestore、身分與清理的陷阱（反模式 5、6、7、11、15）

紅在「畫面有、資料庫沒有」「看到上一支的舊資料」「被導去 /login」「cleanup 沒清乾淨」「permission denied」時讀這份。

## 反模式 5：Firestore 的寫入是 fire-and-forget，「畫面看到了」不等於「資料庫有了」

🔒 實測 2026-10-15，`plans/create-delete.cy.ts` 第二條踩到。

`src/lib/plans-context.tsx` 的寫入全部走 `setDocumentNonBlocking` / `updateDocumentNonBlocking` /
`deleteDocumentNonBlocking` —— 送出去就不等了。而 Firestore client SDK 有**延遲補償**：
本地寫入會立刻反映到 `onSnapshot`，所以**畫面先長出那一列**，伺服器端可能還沒收到。

```ts
// ❌ 按完馬上讀資料庫 → 間歇性撈到舊資料
cy.getByTestId('plans-add-group-activity').click();
cy.toastText().should('include', '已建立');
cy.dbDocs('lessonPlans').then((docs) => {
  const created = docs.find((d) => d.activityName === '新教案');
  expect(created, '應建出新教案').to.exist;     // → expected undefined to exist
});

// ✅ 用會重試的讀取
cy.dbDocsUntil<PlanDoc>(
  'lessonPlans',
  (docs) => docs.some((d) => d.activityName === '新教案'),
  { reason: '資料庫裡應找得到剛建立的「新教案」（寫入是 fire-and-forget，需等它真的落地）' },
).then((docs) => {
  const created = docs.find((d) => d.activityName === '新教案');
  expect(created!.campId, '新教案應掛在目前選定的營隊下').to.eq(scenario.campId);
});
```

`cy.dbDocsUntil` **不是放寬斷言**：條件在時限內沒成立，最後仍會拿不滿足條件的結果讓 expect 紅掉。
它裡面的固定等待是**輪詢間隔**，不是用等待取代斷言。

**不要因此只驗畫面就收工** —— 那會漏掉「畫面長出來了但寫入其實失敗」，而這正是
fire-and-forget + 樂觀更新的典型失敗樣貌（寫入失敗不會讓畫面退回去）。

## 反模式 6：在 emulator 模式下還開著離線持久化

`src/firebase/index.ts` 原本一律用
`initializeFirestore(app, { localCache: persistentLocalCache(...) })`。
那會把資料存進 IndexedDB，而 IndexedDB **跨 `cy.visit` 共用同一個瀏覽器 profile**
→ `cy.resetDb()` 清空 emulator 之後，畫面仍可能先畫出上一支測試的舊資料
→ 已經修好的東西看起來還是壞的。

```ts
// ✅ getSdks() 現在這樣分流（已實作）
const useEmulator = isEmulatorEnabled();
if (useEmulator) {
  firestore = getFirestore(firebaseApp);           // 不開 persistentLocalCache
  connectFirestoreToEmulator(firestore, connectFirestoreEmulator);
} else {
  firestore = initializeFirestore(firebaseApp, { localCache: persistentLocalCache(...) });
}
```

⚠️ `initializeFirebase()` 上面標著 **DO NOT MODIFY THIS FUNCTION**，所以 emulator 的接線
全部做在 `getSdks()` 裡。要動 Firebase 初始化時維持這個分界。

## 反模式 7：身分與營隊在 `cy.visit` 之後才寫 localStorage

app 在**第一個 effect** 就讀這兩個值：

- `studio_role`：正式站的身分由 Firebase Auth 加 `users/{uid}` 決定，不看它。但 emulator 模式下，
  `src/lib/auth-context.tsx` 的 `restoreTestSession` 看到它才會拿 `/api/auth/login` 的 cookie
  換回測試身分；沒有就登出、導去 `/login`
- `activeCampId`：`src/lib/plans-context.tsx` 用它建 Firestore 查詢

```ts
// ❌ 先 visit 再寫 → 已經被導去 /login，或查詢已經用 activeCampId=null 建好了
cy.visit('/plans');
cy.window().then((win) => win.localStorage.setItem('activeCampId', campId));

// ✅ 用 cy.visitApp，它在 onBeforeLoad 寫
cy.loginAs('admin');
cy.visitApp('/plans', { campId: scenario.campId });
```

`cy.loginAs` 會走**真的** `/api/auth/login`（帳密驗證壞掉要讓測試紅，不能被 fixture 繞過），
拿到 role 之後由 `cy.visitApp` 在載入前放進 localStorage。

**測試帳密**：`cypress.config.ts` 的 `env` 與 `scripts/e2e.sh` 的 `STUDIO_*` **必須是同一組**。
兩邊不一致時 `cy.loginAs` 會拿到 401，而症狀看起來像「登入功能壞了」。

## 反模式 11：cleanup 用「測試建的資料沒有的欄位」當比對鍵

🔒 實測 2026-10-15，寫 `plans/create-delete.cy.ts` 時發現。

`scenarioId` 只存在於**fixture 自己建的**文件上。測試透過 UI 建出來的教案
（`src/lib/plans-context.tsx` 的 `addPlan`）**沒有這個欄位**，只有 `campId`。

只比對 `scenarioId` 的話，cleanup 會回報「清乾淨了」，而 UI 建的那幾筆一筆都沒刪到 ——
**清不到跟清乾淨看起來一模一樣**。

```ts
// ✅ cleanupCampScenario 現在這樣做（cypress/plugins/firestore.ts）
//    1. 先用 scenarioId 撈出這個 scenario 的 camp id
//    2. 再用 campId 串刪 lessonPlans / rotationTables（含 UI 建的）
//    3. planVersions / planPresence 掛在 planId 上 → 用剛刪的 planIds 串
//    4. 最後用**同一組條件**重查一次當 remaining 回傳
```

**規則**

- cleanup 的鑰匙要用「測試改不動的東西」：id、campId。**不要**用名稱 / email / 標題 ——
  測試很可能改掉它們，改掉就清不到。
- 禁止同一支 cleanup 對不同表用不同欄位比對（兩把鑰匙 → 刪掉一半、留下畸形資料）。
- cleanup 跑完要有斷言。`cy.cleanupCampScenario` 已內建 `remaining` 全 0 的斷言。
- ⚠️ **`remaining: 0` 的已知盲點**：它是用「刪除時的同一組條件」重查的 ——
  **刪不到的東西也不會被算進殘留**。所以每支 spec 的 `beforeEach` 仍然要 `cy.resetDb()`，
  那是最後一道保險。

## 反模式 15：訂閱沒等身分就緒就發出去（這條定案了一個間歇失敗）

🔒 實測 2026-10-16 定案，**已修**（`src/lib/timer-context.tsx`）。當時是匿名登入，現在改成成員帳號，競態的形狀一樣。

身分是非同步拿到的。訂閱只看 `db` 就發出去的話，登入完成前那個讀取會帶著 `"auth": null` 被規則拒絕：

```
FirebaseError: Missing or insufficient permissions
{ "auth": null, "method": "get", "path": "/databases/(default)/documents/userSettings/global" }
```

```ts
// ✅ 規則要查 users/{uid} 的 status 與 role，所以要等到 role，不是只等 user
useMemoFirebase(() => {
  if (!db || !user || !role) return null;
  return doc(db, 'userSettings', 'global');
}, [db, user, role]);
```

- 為什麼間歇：競態。本機約 1/10，網路越慢越容易中。
- 現在的外觀：`use-doc` / `use-collection` 遇到 `permission-denied` 只會把資料設成 null，**沒有任何提示**，
  看起來像「列表不出現」或一直載入。
- **同類風險**：任何新的 `useMemoFirebase(() => ..., [db])`。寫的時候問一句「登入還沒完成時這個訂閱會發出去嗎」。

**對應測試**：`cypress/e2e_fixture/auth-race.cy.ts`（把 `accounts:signInWithCustomToken` 延遲 4 秒）。
要在 `onBeforeLoad` 裡 `win.indexedDB.deleteDatabase('firebaseLocalStorageDb')`：Firebase Auth 的身分存在
IndexedDB，Cypress 的 testIsolation **不清 IndexedDB**，沒清的話身分一開始就在手上，競態不會發生，
bug 還在也照樣綠。

⚠️ 鑑別力只在匿名登入那一版驗過（拿掉閘就紅）；改成成員帳號後還沒重驗。
