# 存檔、離開頁面與成功提示（反模式 14、16、17）

碰到編輯器、版本、debounce、卸載時補寫、或「成功」提示時讀這份。三條都抓到過會掉資料的真 bug。

## 反模式 14：只驗「停在頁面上會不會存」，沒驗「馬上離開會不會掉」（這條抓到真 bug）

🔒 實測 2026-10-15，寫 `editor/field-persistence.cy.ts` 時抓到，**已修**。

| | |
| :--- | :--- |
| 症狀 | 在教案編輯器的任何富文字欄位打字，**立刻**按「返回」離開 → 打的字永遠不會進資料庫。等 10 秒再讀也沒有 |
| 使用者看到什麼 | 字在畫面上好好的，右上角寫著「已儲存至雲端」。回到總覽再點進來，字不見了 |
| 為什麼測不到 | 一般的測試會打完字、斷言、再做下一件事 —— 那個「再做下一件事」的空檔就足夠讓 debounce 跑完。**只有在打完立刻離開時才會掉** |

當時的根因是兩層 debounce 中間斷掉了（編輯器後來換成 TipTap，`debounceTimer` 加 `latestHtmlRef` 的補送邏輯還在）：

```
打字 → O2RichEditor debounce 350ms → onChange
     → PlanEditor debounce 400ms → onUpdate → Firestore
```

`O2RichEditor` 的卸載清理函式原本只做 `clearTimeout` —— 等於把還沒送出的內容
**丟掉**，父層 `PlanEditor` 的卸載 flush 根本收不到（它的 pendingUpdates 是空的）。

修的時候踩到兩個 React 細節，都是實測量出來的（在元件裡印 log、從 spec 用
`onBeforeLoad` 攔 `console.log` 收集）：

| 量到的事實 | 後果 |
| :--- | :--- |
| 卸載時 React **先把 ref 設成 null**，才執行 effect 的清理函式（log：`timer=true el=false`） | 只靠 `editorRef.current?.innerHTML` 補送的話條件永遠不成立 —— 程式碼看起來有寫，一次都沒跑過。要另外用一個 `latestHtmlRef` 在每次 input 時同步記下內容 |
| **父層的清理函式先於子層執行**（log：`PlanEditor 卸載` 在 `O2 卸載` 之前） | 子層補送上來的更新，父層已經 flush 過了 → 再排一個 400ms debounce 等於交給沒人會結算的計時器。父層要在清理函式裡立旗標，`handlePlanUpdate` 看到旗標就直接寫出去 |

修完之後又踩到第三個（自己製造的）：

> `isUnmountingRef` 的旗標在**嚴格模式的 mount → 清理 → 再 mount** 時就被設成 true，
> 而沒有在 effect 重新掛上時重設 → 之後每一次打字都走「立即寫入」→ 父層每個字都
> 重新 render → 受控的 input 把後面的字吃掉。症狀：打「王小明」只存到「小明」。
> **凡是在清理函式裡設旗標，就要在 effect 本體把它重設回來。**

```ts
// ✅ 測試長這樣（不要在中間補等待，那會把這條要守的東西拿掉）
cy.typeInEditorField('purpose', text);
cy.getByTestId('editor-back').click();
cy.location('pathname').should('eq', '/plans');
cy.dbDocsUntil('lessonPlans', (docs) => (find(docs)?.purpose ?? '').includes(text));
```

**同類風險**：任何「打字 debounce → 寫後端」的欄位都要問這一題。
**新增這類欄位時要一起補這種測試。**

## 反模式 16：非同步動作沒等它做完就跳成功提示（這條抓到真 bug）

🔒 實測 2026-10-16，寫 `versions/save-restore.cy.ts` 時抓到，**已修**。

```tsx
// ❌ 原始碼（已修掉）—— PlanEditor.tsx 的「還原版本」
const handleRestoreVersion = (versionId: string) => {
  onRestoreVersion?.(versionId);     // ← async，但沒有 await、也沒看回傳值
  setIsHistoryMode(false);
  setSelectedVersion(null);
  toast({ title: "已還原版本" });     // ← 無條件
};
```

而 `restorePlanVersion` 那端，重建不出舊版狀態時原本是**偷偷回傳目前這份教案**：

```ts
// src/lib/plans-context.tsx（已修掉）
if (snapshotIdx === -1) return allPlans.find(p => p.id === activePlanId)!;
```

兩個加起來 = 「還原」把現況原封不動寫回去、畫面跳「已還原版本」、**資料一個字都沒變**。
使用者以為歷史救回來了，然後在舊內容上繼續編輯。

```ts
// ✅ 修法：讓那一端能回報成敗，呼叫端等它、分辨它
restorePlanVersion: (versionId) => Promise<LessonPlan | null>   // 失敗回 null / throw
// 呼叫端
const restored = await onRestoreVersion?.(versionId);
if (!restored) { toast({ title: "還原失敗", variant: "destructive" }); return; }  // 留在原畫面
```

**第二個實例（2026-10-16，用瀏覽器實跑才抓到）**：同一支檔案的「儲存版本」也一樣。
`handleSaveVersion` 不 await、無條件跳「版本已儲存」，而 `saveNewVersion` 在
「內容跟最後一筆版本沒有差異」時會直接 `return`。因為離開編輯器一定會自動存一筆，
**「現況等於最後一筆版本」在這個產品裡是常態** —— 使用者下次進來看一看就按儲存，
十之八九會靜默失敗。修法有兩段：手動存檔不因為「沒差異」而跳過（它的語意是書籤，
不是 diff），而且 `savePlanVersion` 回傳 boolean 讓呼叫端據實提示。

> ⚠️ 這一條**整套 cypress 全綠的情況下沒被抓到**，因為測試都是「打字 → 存版本」，
> 永遠有差異。是照著使用者的真實操作順序（進來 → 什麼都沒改 → 存）才踩到的。
> 寫測試時要特別想一次「**使用者什麼都沒改就按下去**會怎樣」。

**檢查清單**

| 情況 | 動作 |
|---|---|
| 任何 `onXxx?.(...)` 後面緊接著成功 toast | 問「這個函式是 async 嗎」。是 → 要 await 並依結果決定提示 |
| 某個寫入函式有「沒變化就不做」的分支 | 問「使用者**主動**按下去時，這個分支該不該成立」。通常不該 |
| 某個函式在「做不到」的時候回傳一個看起來正常的值 | 那是在把失敗偽裝成成功。寧可 throw 或回 null |
| 失敗時要不要退出目前的模式 | **不要**。退出去會讓人以為動作生效了 |

⚠️ 改成 throw 之後要把**每一個呼叫點**都看過。本次就因此多修一個地方：
`saveNewVersion` 也會呼叫 `getFullVersionState`，鏈斷掉時那個 throw 變成
unhandled promise rejection → 整頁掛掉。那條路徑改成「重建不出前一版就存一份
完整快照」—— 既不會炸，又順手把鏈接回去。測試是 `edge_cases/version-chain-broken.cy.ts`
抓到的（它在修好之前報的是 uncaught exception，不是斷言失敗）。

## 反模式 17：卸載時的「補送」把舊草稿蓋回剛寫進去的新值（這條抓到真 bug）

🔒 實測 2026-10-16，**這是反模式 14 那個修法自己帶出來的後遺症**，已修。

反模式 14 把「卸載時丟掉還在 debounce 的內容」改成「補送出去」。但補送的判斷條件是

```ts
if (!debounceTimer.current) return;   // ← debounce 跑完之後，這個 ref 從來沒有被設回 null
```

而 `handleInput` 的 `setTimeout` 回呼裡**沒有把它清掉**，所以第一次打字之後它**永遠為真** ——
於是每一次卸載都會把 `latestHtmlRef` 再送一遍。寫回同樣的值時看不出來，但只要這期間
有別人寫過這個欄位，補送就會把舊草稿蓋回去。

實際撞到的樣子：按「還原版本」→ 進歷史模式會**卸載**富文字欄位的編輯器 → 補送舊草稿
→ 資料庫先被還原成舊版內容，350ms 後又被草稿改回去。探針紀錄長這樣：

```
[RESTORE] writing nKeys=22 purpose="目標一…"     ← 還原確實寫進去了
[UPDATEPLAN] nKeys=22 purpose="目標一…"
[RESTORE] done
[UPDATEPLAN] nKeys=1  purpose="目標二…"          ← 緊接著被補送蓋回去
```

```ts
// ✅ 修法：送出去了就不再算「還在等著送」
debounceTimer.current = setTimeout(() => {
  debounceTimer.current = null;
  ...
}, 350);
```

**怎麼測得到**：這類多餘寫入不會改變內容，只會改變 `updatedAt`。
對應測試是「**只預覽歷史版本、沒按還原 → `updatedAt` 不能動**」
（`versions/save-restore.cy.ts`）—— 用 `updatedAt` 當探針，是唯一能分辨
「沒寫入」與「寫了同樣的值」的辦法。

**同類風險**：任何「卸載時補做一件事」的邏輯。問兩句：
1. 這個「還沒做完」的旗標，做完之後有沒有被清掉？
2. 如果補送的時候資料已經被**別人**改過，補送會不會把它蓋掉？
