export type VersionHistoryEntry = {
  id: string;
  version: string;
  label: string;
  date: string;
  title: string;
} & (
  | { summary: string; changes: ReleaseChanges }
  | { highlights: string[] }
);

export const RELEASE_SECTIONS = [
  ["added", "新發布"],
  ["improved", "改善項目"],
  ["fixed", "修正項目"],
] as const;

type ReleaseChanges = Record<(typeof RELEASE_SECTIONS)[number][0], string[]>;

export const VERSION_HISTORY: VersionHistoryEntry[] = [
  {
    "id": "release-2.6.2",
    "version": "2.6.2",
    "label": "更新項目",
    "date": "2026-12-26",
    "title": "CD CAMP 更名、刪表復原與確認框修復、急促鬧鐘、道具表縮放與底列同色",
    "summary": "將 App 統一更名為 CD CAMP 並讓 Android 網頁／舊 PWA 自動彈出升級提示；修復闖關表刪除確認框被遮罩擋住並提供獨立刪表鈕與一鍵復原 Toast；同步加入急促高頻時間到音效、Android 原生計時常亮、教案道具表縮放、BottomSheet 頂暗底亮系統列與營隊單一日期結束日邏輯。",
    "changes": {
      "added": [
        "每張闖關表工具列（桌機／手機解鎖時）新增獨立刪除鈕（與設定鈕以細分隔線區隔防誤觸），刪除後立即跳出含「復原」按鈕的 Toast，可直接一鍵還原整張表格。",
        "新增急促高頻雙音時間到警示音（public/alarm-urgent.wav，1760Hz→2093Hz 四連響 × 4 組共 16 響，並預快取於 Service Worker v12 離線可用）；3 分鐘提醒維持溫和提示音。",
        "新增 Android 原生計時螢幕常亮（SystemChromePlugin.setKeepAwake / FLAG_KEEP_SCREEN_ON），在計時分頁自動維持亮屏、離開自動釋放。",
        "教案編輯器道具表（PropsTable）接入 PinchZoomContainer，恢復兩指捏合（55%–180%）與單手縮放控制。"
      ],
      "improved": [
        "將 Android 原生 App 名稱、PWA manifest 與 iOS 主畫面標題統一更名為 CD CAMP。",
        "Android 網頁版與既有 Android PWA 改用獨立靜音鍵並在載入 1.5s 後自動彈出 CD CAMP 原生 App 升級下載提示（Capacitor App 本體內隱藏），系統選單亦保留常駐入口。",
        "擴充系統列中控（theme-color.ts 與 Android SplitBarDrawable），讓 BottomSheet 升起時頂部狀態列隨暗幕變暗、底部導覽列則獨立跟隨抽屜底色與深淺圖示反白。",
        "表格設定中的 Day 1–Day 5 按鈕改為固定等寬 5 欄（grid-cols-5）並移除點擊縮放變形，消除跳動感。"
      ],
      "fixed": [
        "修復 AlertDialogContent 被 z-[60] 覆蓋導致刪除表格／刪除回合／移除關卡／刪除小隊全部點不到的嚴重問題（預設升至 z-[101]），並於移除關卡與小隊前先收合外層編輯抽屜。",
        "修正首頁營隊時程邏輯：階段僅設定單一日期（無 end）時視為該階段「結束日／截止日」，並支援只設單一日期時的營期倒數顯示。"
      ]
    }
  },
  {
    "id": "release-2.6.1",
    "version": "2.6.1",
    "label": "功能更新",
    "date": "2026-12-26",
    "title": "Android 安心下載彈窗、GitHub Releases 自動發佈與實機頂底列修復",
    "summary": "為 Android 網頁版加入附安心安裝教學與開源驗證連結的原生 App 下載彈窗，並整合 GitHub Releases 固定下載連結；同步修復實機 Android 挖孔狀態列黑條與底部浮動導覽列暗霧瑕疵。",
    "changes": {
      "added": [
        "為 Android 手機瀏覽器訪客新增安心下載彈窗（PwaInstallPrompt），標示社團官方開源建置、2 步驟安裝指引與免下載網頁捷徑備案，並於系統選單與設定頁（/settings）提供常駐「下載 Android App (APK)」入口。",
        "升級 GitHub Actions Build Android APK 工作流程，自動發佈 GitHub Release 與固定公開下載連結（releases/latest/download/NTUT-CD-Camp-android.apk）。"
      ],
      "improved": [
        "改寫 Android 原生殼 Edge-to-Edge 與 SystemChromePlugin，透過 displayCutout / systemBars / IME inset 自動協調頂底系統列顏色與深淺圖示反白，並於頁面回到前景時即時重同步。"
      ],
      "fixed": [
        "修復實機 Android 挖孔區頂部狀態列顯示純黑條的問題，並新增深淺色啟動色票資源避免冷啟動閃黑。",
        "修正 .edge-mist-top / .edge-mist-bottom 在 Android WebView 中 backdrop-filter 與 mask-image 疊加產生的底部暗灰霧塊，並升級 Service Worker 快取至 v11 清除舊版畫面殘留。"
      ]
    }
  },
  {
    "id": "release-2.6.0",
    "version": "2.6.0",
    "label": "功能更新",
    "date": "2026-12-26",
    "title": "新增 Android 原生殼（Capacitor）、頂底系統列即時同色與原生 Google 登入",
    "summary": "新增 Capacitor 7 Android 原生殼並整合 GitHub Actions 雲端自動打包正式簽章 APK；在 Android App 內可毫秒級同步頂部狀態列與底部系統手勢列顏色、鎖定外層縮放、啟用原生觸覺回饋與 Android 原生 Google 登入（iOS 維持免費 PWA 體驗）。",
    "changes": {
      "added": [
        "新增 Capacitor 7 Android 原生殼專案（tw.edu.ntut.cdcamp），指向正式線上工作台並附離線備援頁與品牌啟動圖示；網站日後更新免重包 APK。",
        "新增 Android 原生 SystemChromePlugin，即時同步系統頂部狀態列與底部手勢導覽列底色及圖示深淺反白（支援深淺主題、抽屜彈窗變暗與計時省電模式）。",
        "整合 @capacitor-firebase/authentication 原生 Android Google 登入，避開 Google 封鎖 WebView 彈窗登入的限制，並串接 @capacitor/haptics 觸覺回饋與實體返回鍵。",
        "新增 GitHub Actions 雲端打包 APK 工作流程（Build Android APK）與設定文件（docs/android-capacitor.md），簽章金鑰與 Firebase 設定皆透過 GitHub Secrets 安全管理。"
      ],
      "improved": [
        "於 Android 原生 WebView 層停用外層頁面縮放，保留內層闖關表格、教案表格與繪圖藍圖的獨立縮放手勢。",
        "改善瀏覽器環境偵測，避免 Capacitor 原生殼被誤判為第三方內建瀏覽器或重複跳出 PWA 安裝提示。"
      ],
      "fixed": []
    }
  },
  {
    "id": "release-2.5.4",
    "version": "2.5.4",
    "label": "更新項目",
    "date": "2026-12-26",
    "title": "全畫面明暗狀態列聯動、外層鎖定縮放與表格內層獨立縮放",
    "summary": "建立統一系統色中控機制，讓彈窗、抽屜、省電模式與深淺主題切換時系統狀態列與根畫布同步變暗與還原；同時鎖定手機外層頁面縮放並為闖關總表與教案表格加入內層獨立縮放。",
    "changes": {
      "added": [
        "新增可複用內層縮放容器 PinchZoomContainer，闖關完整總表矩陣支援手機兩指捏合（55%–180%）與單手 - / 100% ↺ / + 縮放控制，外層導覽列與底欄全程固定不位移；教案編輯器表格亦支援委派兩指縮放。"
      ],
      "improved": [
        "建立 src/lib/theme-color.ts 中控協調器並接線至 BottomSheet、Dialog、AlertDialog、Sheet、WhatsNewDialog 與計時省電模式，畫面出現任何遮罩霧化或明暗變化時即時依透明度合成同步更新 meta[name=theme-color]、meta[name=color-scheme] 與根背景色。",
        "鎖定手機外層頁面不縮放（viewport maximum-scale=1 / user-scalable=no、html/body touch-action: pan-x pan-y 與 Safari gesture 防護），保留繪圖畫布與表格容器的專屬縮放手勢。"
      ],
      "fixed": [
        "補齊 color-scheme 宣告、移除啟動頁與行政／教案外殼殘留的舊色碼 #FAF8F5 並升級 Service Worker 快取（v10），同時將 AlertDialog 層級升至 z-[100] 確保開啟確認框時底部導覽列一併被遮罩壓暗。"
      ]
    }
  },
  {
    "id": "release-2.5.3",
    "version": "2.5.3",
    "label": "更新項目",
    "date": "2026-12-26",
    "title": "頂部導覽列高度規範對齊、頭尾明暗漸進霧化與道具頁零遮擋",
    "summary": "依 Apple HIG 與 Material Design 3 Small Top App Bar 規範重構頂部品牌導覽列高度與安全區對齊，徹底修復道具頁捲動時頂部列裁切匯出鈕與雙色斷層問題，並為全站頭尾補上隨明暗與特殊畫面即時聯動的漸進毛玻璃霧化。",
    "changes": {
      "added": [],
      "improved": [
        "全站頂部與底部邊緣升級為自適應明暗漸進毛玻璃霧化（.edge-mist-top / .edge-mist-bottom），透過 backdrop-filter 與漸層 mask 隨淺色（#F7F4F0）／深色（#0B1012）畫布自然融出，捲動內容平滑淡入淡出無硬邊。",
        "強化瀏覽器狀態列 theme-color 全場景聯動：登入頁深色照片牆鎖定 #0B1012、計時省電模式同步更新全部 theme-color 標籤為 #000000（OLED）／#FFFFFF（日光）並於離開時完整還原。",
        "依 Apple HIG × M3 Small Top App Bar 規範統一頂部品牌列固定高度（手機 56px／桌機 60px + safe-area-inset-top），右側安全鎖與選單鈕視覺高度齊平 36px 並保留 44px 手機觸控熱區。"
      ],
      "fixed": [
        "修正道具清點頁（/admin?tab=props）在手機捲動時，頂部 Logo 列因 68px 高度超標向下覆蓋 12px、導致右側「匯出」圓鈕與分頁列遭裁切的問題，並將下游所有 sticky 分頁列與分類標題對齊 safe-area 偏移（零重疊）。",
        "修正道具頁底色寫死 #FAF8F5 與全域畫布 #F7F4F0 不一致所造成的雙色斷層，統一採用 bg-background，使頂部列與 sticky 分頁列融成連續單一毛玻璃層。"
      ]
    }
  },
  {
    "id": "release-2.5.2",
    "version": "2.5.2",
    "label": "更新項目",
    "date": "2026-12-26",
    "title": "闖關總表取消凍結左欄、按鈕手感精修、上下邊緣無縫融合與中英雙語補齊",
    "summary": "依實機手機體驗全面微調闖關三視圖滑動狀態與控制列按鈕尺寸及觸控回饋，徹底消除底部導覽列震動與上下端色差／陰影滲出問題，並補齊全站主要頁面的中英雙語切換覆蓋。",
    "changes": {
      "added": [],
      "improved": [
        "闖關完整總表取消凍結左欄（依關卡／依小隊皆整列同步滑動），補齊雙向邊緣漸層遮罩、穩定佔位的動態滑動提示與 overscroll-x-contain，左右滑動零垂直跳動且列底色無縫連貫。",
        "統一闖關工具列按鈕高度（手機全齊 40px、桌機全齊 32px）並改為單行平滑橫向滑動，為「卡片｜矩陣」、「依關卡｜依小隊」與「我的關卡｜全部」補上 M3 滑動指示膠囊，並讓手機輪次列自動置中捲動。",
        "全面校準按鈕按壓手感：移除全站圓角膠囊按下折方角與過衝曲線，改以分級縮放與壓暗回饋；安全鎖兩態維持正圓膠囊；全域取消手機點擊系統灰藍方塊與雙擊延遲；管理員於鎖定態點擊總表對戰格新增解鎖提示。",
        "補齊中英雙語切換覆蓋（同步 <html lang>）：頂部導覽列、系統選單、安全鎖、首頁、教案總覽、闖關三視圖、計時器、道具分頁、近期異動紀錄與回報網站問題頁皆支援切換英文顯示。"
      ],
      "fixed": [
        "修正手機上下端無法與頁面融為一體的問題：依網站實際淺／深主題動態同步瀏覽器狀態列 theme-color（淺 #F7F4F0／深 #0B1012）與 manifest 底色，並修正多個常駐關閉的 BottomSheet 向上陰影疊加滲出至螢幕底端的灰黑帶。",
        "修正底部懸浮導覽列隨捲動或碰頂／碰底回彈而上下震動閃爍的問題，移除捲動位移並於捲動監聽中忽略頂底回彈區間，同時改用 min-h-[100dvh] 消除短頁假捲動高度。",
        "修正小隊行程與關主視圖在第一／最後一輪停用上／下一輪按鈕時仍觸發按壓縮放與手指游標的假回饋，並改善小隊卡片滑軌陰影裁切與輪次對位精準度。"
      ]
    }
  },
  {
    "id": "release-2.5.1",
    "version": "2.5.1",
    "label": "更新項目",
    "date": "2026-12-26",
    "title": "雙端點動畫防跳動、按鈕互動精修與選單連點修復",
    "summary": "針對桌機與手機實機逐頁巡檢，全面消除版面跳動、按鈕重疊、焦點異常與動畫殘影問題，並修正非模態下拉選單在退場動畫期間快速重開時點擊被吞掉的缺陷。",
    "changes": {
      "added": [],
      "improved": [
        "手機系統選單（BottomSheet）補齊頂部標題列、明確的「關閉選單」按鈕與底部安全間距，並改以 capture 階段攔截 Escape 鍵穩定關閉。",
        "統一全站 Radix Select 選項的懸停與鍵盤聚焦配色為暖橘柔和底與高對比深字，並補齊編輯器「版本歷史」側欄按 Escape 鍵直接關閉的鍵盤體驗。"
      ],
      "fixed": [
        "修正登入頁切換至「忘記密碼」或「註冊營隊帳號」時，AnimatePresence 轉場偶發停在透明狀態導致整張表單空白的問題。",
        "修正桌機計時器展開數字鍵盤時整張卡片下跳並被底部導覽列遮擋，以及手機計時器解鎖後出現重複懸浮「+」按鈕壓住「闖關輪次」標題的問題。",
        "修正教案總覽切換「時間／名稱／類別」排序膠囊時按鈕寬度左右抖動 18px，以及首頁手機版切換里程碑分頁時下方整塊垂直跳動 16px 與深色模式主卡標題對比不足的問題。",
        "修正桌機底部浮島「教案」按鈕滑鼠移入展開後立即點擊會瞬間閃關的問題，改為點擊即固定釘選。",
        "修正道具清單數字翻動上下短暫重疊，以及手機道具頁解鎖後教案名稱下方出現約 70px 空白間隙的問題。",
        "修正輪站檢視點擊第 3 輪進度點時因平滑捲動未鎖定完而彈回第 2 輪，以及手機底部導覽列橘色指示條受動畫位移覆寫而偏右未置中的問題。",
        "修正非模態下拉選單（modal=false）在退場動畫 150ms 內快速再點觸發鈕時，因殘留 DismissableLayer 誤判外部點擊導致選單打不開的問題（例如闖關表復原後立即重開選單按重做）。"
      ]
    }
  },
  {
    "id": "release-2.5.0",
    "version": "2.5.0",
    "label": "更新項目",
    "date": "2026-12-26",
    "title": "頂欄安全鎖與新版系統選單、全站 M3 動效升級、跑關／藍圖 GIF 匯出與 UX 全面強化",
    "summary": "這版納入全站 UX 與無障礙深度檢核修正，將後台鎖定統一整合至頂部導覽列固定位置，並重設計動態漢堡按鈕與分區系統選單（內建營隊快速切換與淺／深色滑動膠囊）；全面導入 M3 彈簧動效與 LazyMotion 減重，新增跑關輪轉與手繪藍圖一鍵匯出動態 GIF 供 LINE 群組分享，並同步強化資料防呆、列印完整度、對比度與平板／手機響應體驗。",
    "changes": {
      "added": [
        "頂部導覽列整合全域雙態安全鎖：於計時、闖關、道具三頁固定於同一位置，已鎖定呈冷靜石底、已解鎖切換為高辨識品牌營火橘並搭配鎖頭彈跳回饋，捲動長清單也能隨時操作。",
        "重設計右上角系統選單與物理變形漢堡鈕：展開時三線彈轉為對稱叉叉；選單依序整合「身分頭像＋營隊快速切換卡」、「快捷操作區（快速新增教案、音效狀態、省電模式）」、「淺／深色滑動分段膠囊」與「近期異動紀錄／系統設定／回報網站問題」，同時移除頁首重複的營隊膠囊。",
        "新增動態 GIF 匯出功能（動態載入 gifenc，零首屏體積負擔）：輪站總表可一鍵匯出「跑關 GIF」、手繪藍圖可「匯出步驟 GIF」，直接分享至 LINE 群組讓隊輔與關主快速掌握動線。",
        "新增輪站排程健康檢查與衝突偵測，於手機與桌機清楚標示缺站、衝突與異常輪次，並於專案建立統一設計規範 DESIGN.md 與跨工具前端視覺檢核 Skill。"
      ],
      "improved": [
        "全站 M3 動效升級與 LazyMotion 減重：全面收斂為輕量 m.* 元件並尊重減少動態偏好；補齊頁籤／排序／視圖／設定導覽共享滑動指示、首頁倒數計數與里程碑時間軸進場、Hero 輪播進度細條、登入表單切換與錯誤輕震、編輯器存檔綠勾描邊與左側大綱追蹤、計時器切輪方向滑動與 +1:00 加時浮標、道具清點數字翻動與完成微彈跳、手機輪站動態形變圓點、設定表單平滑展開與回報成功描邊。",
        "全站無障礙與對比校準（WCAG 2.1 AA / 1.4.11）：補齊淺深色主色、深色頁籤、表單邊框與停用按鈕可讀性，BottomSheet 加入 inert 與焦點鎖定循環，完整保留品牌營火橘識別色與捲動條特色。",
        "強化多端點排版與視覺一致性：淺色登入卡提高霧面遮蔽消除背景照片接縫干擾；問題回報頁改用白紙細框與 Radix 下拉選單；手機教案列表改為標題獨占首列並補回組別彩點；計時器無輪站表鎖定時自動置中、平板小隊動向不截斷小隊名稱、音效未解鎖醒目琥珀提示；編輯器歷史預覽去輸入框邊框並為手機道具表加捲動漸層提示；全站術語對齊「近期異動紀錄」與「教案名稱」。",
        "強化資料安全與操作防呆：教案新增／刪除等待雲端確認後再回報結果；編輯器離線一律顯示離線狀態並在關閉前同步 flush 與阻擋未存離開；刪除營隊若自動備份失敗立即中止；計時器重設與預設廣播補上確認對話框並禁用空白廣播；Email 註冊通行碼錯誤時清楚提示帳號已建立僅需重輸通行碼。"
      ],
      "fixed": [
        "修正首屏「最新更新」彈窗在淺色模式下因非標準透明度語法退化成全透明、標題與關閉按鈕幾乎看不見的問題。",
        "修正列印樣式誤隱藏所有 button，導致紙本列印時教案名稱、道具核取框與輪站對戰格消失的問題，改以 .no-print 精準隱藏操作介面。",
        "修正計時器音效解鎖成功時誤顯示「音效鎖定」的相反文案，以及設定頁工作區展開建立表單後按鈕仍顯示「+ 收合」的圖示矛盾。",
        "修正即時切換深色模式時部分帶過渡效果的按鈕文字卡在淺色深字，以及平板（768px）底部懸浮導覽列文字縱向折行的問題。"
      ]
    }
  },
  {
    "id": "release-2.4.0",
    "version": "2.4.0",
    "label": "更新項目",
    "date": "2026-12-25",
    "title": "全站雙模式 Atelier 設計改版、Google Clock 計時器、手機浮島導覽與 M3E 微互動",
    "summary": "這版整合自 v2.3.0 以來的全站介面與體驗升級：推出淺色「日光紙感」與深色「營火黑曜石」雙模式設計系統，搭配 Google Material 3 Expressive 動態物理與微互動；手機端換上倒數即時取代時鐘的底部浮島導覽與迷你遙控，計時器重構為 Google Clock 9.x 懸浮數字鍵盤操作；同步升級教案總覽、自動切換階段的首頁營隊里程碑、側邊分組設定頁、道具頁即時勾選與闖關表復原／重做紀錄，並大幅優化 Firestore 查詢快取與圖檔載入速度。",
    "changes": {
      "added": [
        "手機版底部改為單一連續玻璃浮島導覽列：倒數進行中（及剛結束 30 秒內）原位以等寬倒數時間與進度細線取代時鐘圖示，長按或點擊頂部橫條可展開迷你計時器遙控抽屜（管理員可即時暫停／開始／+1 分鐘，支援 Esc 與切頁自動收合），並將導覽「總表」更名為「闖關」。",
        "計時器全面改版為 Google Clock 9.x 互動體驗：提供無框懸浮 3×4 數字鍵盤、下滑收闔動畫與底部輪次左右快切列，並加入播放／暫停膠囊變形與單次寫入啟動機制。",
        "全站導入 Google Material 3 Expressive (M3E) 動態物理與觸覺微互動：右上角系統選單換上動態漢堡↔叉叉圖示與浮動藥丸展開，按鈕、鎖定開關與主題日夜圖示支援按壓形變與彈簧切換，並於支援裝置搭配低動態偏好保護的觸覺回饋。",
        "闖關表與道具表新增操作歷史復原／重做（Undo / Redo）功能，搭配營隊切換歷史同步與批次匯出支援。",
        "設定頁外觀切換改為淺色紙感與深色黑曜石即時縮圖預覽卡，成員與營隊管理流程整合彈窗操作。"
      ],
      "improved": [
        "全站建立雙模式「Atelier」視覺與材質語言：淺色模式採暖米色日光紙感畫布、純白浮層卡片與無框細線列表；深色模式採黑曜石層級、頂部高光邊與微溫營火光暈；精簡全站為雙字體並壓縮品牌 LOGO 圖檔約 94% 加快首屏載入，同時加入自動化設計規範檢查防止樣式退化。",
        "教案總覽全面優化：淺色清單改採無框細分隔線搭配組別專屬色彩序號，負責人改列於教案名稱旁提升掃視效率；強化卡片與看板視圖層次，並完整保留桌機與手機抽屜的檢視版型與排序圖示。",
        "首頁營隊里程碑升級為依實際時間自動切換當下階段的動態手風琴與手機焦點卡片，並強化 Hero 圖片區在淺色模式下的文字對比遮罩。",
        "設定頁重構為現代側邊分組導覽（免去橫向捲動），闖關頁小隊選擇器升級為編號方格磚，統一各頁標題與卡片層級。",
        "道具頁拉開閱讀層次：全營期道具改採列點分層、分類標記統一使用與教案庫相同的組別色，勾選時採樂觀更新即時變色，不再等待整頁重繪。",
        "優化 Firestore 資料訂閱與本機快取：依所在頁面收斂監聽範圍並改善歷史版本查詢鏈，減少跨頁與切營隊時的冗餘讀取。"
      ],
      "fixed": [
        "修正闖關總表與系統選單在快速連續執行復原／重做（Undo→Redo）時，Radix 下拉選單關閉動畫誤擋下次點擊的問題。",
        "修正全站背景光暈誤建立堆疊層級，導致智能排關精靈等彈窗被頂部導覽列遮擋的問題。",
        "修正道具頁鎖定狀態下點擊勾選毫無反應的問題，改為明確提示先解鎖。",
        "修正計時器設定新時長並立刻開始時可能與即時快照發生競態覆寫的問題。",
        "修正工作區設定彈出面板與多處深淺色表面（未勾選道具圖示、未選取按鈕標籤、底部導覽列消融遮罩）對比不足的問題，並清理 5 個未使用的舊版元件。"
      ]
    }
  },
  {
    "id": "release-2.3.0",
    "version": "2.3.0",
    "label": "更新項目",
    "date": "2026-12-24",
    "title": "教案編輯器行動端重構、闖關與道具頁全面改版、智能排關與問題回報",
    "summary": "這版涵蓋自 v2.2.0 以來的多項核心升級：手機版教案編輯器重構為貼近 Google 文件的底部工具列與抽屜操作，桌機版同步強化表格範本、圖片工具列與手繪藍圖；闖關頁改版為輕量無框空間設計並重寫智能排關演算法，道具頁區分採買清點與出發前兩次確認；另加入品牌 LOGO 啟動動畫、問題回報與診斷中心，並全面提升計時警報音與跨營隊連結的穩定度。",
    "changes": {
      "added": [
        "新增「問題回報與診斷」功能（獨立回報頁與設定頁入口），可附帶近期操作與錯誤診斷資訊，並強化首頁連線中斷後的狀態復原與錯誤提示。",
        "新增品牌 LOGO 啟動動畫與高清靜態啟動畫面（支援 Android 圖示與多種 iPhone 啟動圖），從主畫面開啟時可立即呈現啟動頁，整頁載入同步採用 LOGO 循環動畫。",
        "手機版教案編輯器重構為 Google Docs M3 操作手感：提供檢視／編輯模式切換、貼緊虛擬鍵盤的底部格式列，以及格式、插入、表格與章節大綱底部抽屜面板。",
        "教案表格新增「流程表／分工表」範本與圖示快捷工具列；手繪藍圖新增手機全螢幕繪圖、箭頭跟隨圖形移動、複製自動編號與拖曳對齊功能。"
      ],
      "improved": [
        "闖關頁面全面改版為輕量無框空間設計：單列頁首搭配橘色底線視圖切換（小隊行程／關主視圖／完整總表）；小隊行程新增輪次焦點卡與進度軌，關主視圖採雙欄卡片與「我的關卡」篩選，完整總表改為彈窗編輯並支援小隊軌跡高亮與衝突提示。",
        "重寫智能排關演算法：偶數小隊自動計算最少輪數並保證每隊完整走完所有關卡且分散重複對手，修正過去小隊數較多時部分小隊整場沒上場的問題。",
        "行政道具頁全面重做：活動道具與教學道具改為採買清點模式（「社團已有／待購買」與待清點數），全營期道具改為出發前「第一次確認／第二次確認」兩次核對，手機與電腦共用分類吸頂清單，匯出 Excel 欄名同步更新。",
        "升級桌機教案編輯器操作體驗：工具列、連結、清單、縮排、貼上與快速鍵更貼近 Google 文件，整合圖片縮放／對齊／說明工具列並改為全頁統一復原紀錄。",
        "改善 iOS Safari 與離線環境下的計時器警報音解鎖與快取播放可靠度。"
      ],
      "fixed": [
        "修正手機版教案編輯器鍵盤頻繁跳出與失焦的問題。",
        "修正多人同時編輯教案時剛打的字被舊內容覆蓋、打字後立刻離開導致自動版本漏字，以及手動存檔與匯出時核取清單損壞或夾帶多餘文字的問題。",
        "修正直接開啟其他營隊教案連結時顯示「找不到教案」的問題：具權限時自動切換至該營隊並提示，載入中亦會先向伺服器確認，營隊已鎖定或連不上網路時顯示明確說明與重試。",
        "修正道具頁手機解鎖後欄位被壓窄，以及快速輸入文字後立刻勾選時剛打的字被舊資料蓋掉的問題。",
        "修正計時器結束回合時可能覆寫剛啟動的新回合或重複送出的問題，並改以目前回合截止時刻推算剩餘時間。"
      ]
    }
  },
  {
    "id": "release-2.2.0",
    "version": "2.2.0",
    "label": "更新項目",
    "date": "2026-11-27",
    "title": "教案編輯器大升級、主流 App 自動外開瀏覽器與行動端安裝引導",
    "summary": "這版將教案編輯器全面升級為現代化專業架構，新增「/」快速指令選單、選字浮動工具列、核取清單、重點提醒框、圖片拖曳與裝置上傳，並重整文件屬性卡與左側章節大綱。同時加入主流 App 自動跳轉外部瀏覽器、新版更新通知卡片與手機／平板 App 安裝引導。",
    "changes": {
      "added": [
        "教案編輯器全面升級：支援輸入「/」（含中文全形「／」）開啟區塊指令選單，可快速插入標題、核取清單（Checklist）、重點提醒框、引言、表格與分隔線，並支援鍵盤上下捲動選取。",
        "反白文字自動跳出磨砂玻璃浮動格式條（粗體、斜體、底線、刪除線、醒目提示、程式碼與連結），並支援 Markdown 即時輸入語法（如 #、-、[]、>）。",
        "圖片支援從裝置直接選擇上傳、拖曳插入與貼上自動壓縮，點選圖片可透過左右握把與浮動工具列調整寬度、對齊、圓角與陰影。",
        "教案頁新增左側可收合「章節大綱（TOC）」，即時顯示各區塊填寫狀態、內文字數與道具數量，並支援一鍵平滑跳轉。",
        "新增全球主流 App（LINE、Instagram、Facebook、Messenger、Threads、TikTok、Discord、KakaoTalk 等）內建瀏覽器偵測，支援自動跳轉預設瀏覽器或提供外部開啟與複製網址引導。",
        "手機與平板以一般瀏覽器開啟時，新增「安裝成 App」引導卡片（Android 支援一鍵安裝、iOS 提供加入主畫面步驟教學，並支援 7 天暫停提醒）。"
      ],
      "improved": [
        "教案頁頂部重新設計為文件大標題搭配緊湊型屬性卡（整合活動類型、主／副關主、時間與地點），段落編輯區採無框紙張質感與淡橘色聚焦外框，閱讀與編輯更清爽。",
        "重構共用格式工具列：新增「+ 插入」快捷選單與分組分隔線，進頁即可直接使用；點擊表格自動於上方浮出快捷操作列（增刪行列、合併／分割儲存格與欄寬拖曳）。",
        "重新設計頂部「有新版本可用」通知為磨砂玻璃懸浮卡片，顯示版本號、更新中動畫與稍後再說按鈕，並修正教案頁雲端同步狀態即時顯示「編輯中／儲存中／已儲存」。"
      ],
      "fixed": [
        "修正插入表格時浮動選單重複觸發交易導致頁面當機的問題。",
        "修正縮放或捲動頁面時「/」指令選單、表格操作列與選字浮動條位置偏移的問題，以及圖片調整寬度後儲存未能保留設定的問題。",
        "預先建立 Firebase 驗證反向代理路徑並讓 Service Worker 跳過快取，避免內建瀏覽器或跨站環境干擾驗證流程。"
      ]
    }
  },
  {
    "id": "release-2.1.0",
    "version": "2.1.0",
    "label": "更新項目",
    "date": "2026-11-27",
    "title": "本名智慧搜尋關主、設定頁全面優化與行事曆區間選取",
    "summary": "這版讓註冊與綁定支援填寫本名，輸入關主時可用本名或綽號任一字元智慧搜尋。帳號設定與工作區設定全面重新設計，新增自動儲存與即時切換營隊，並為營隊時程加入單一行事曆兩點選取區間功能。",
    "changes": {
      "added": [
        "註冊帳號與首次綁定新增「本名」欄位，並可在帳號設定隨時更新本名與綽號。",
        "輸入主關主與副關主時，輸入本名或綽號任一字元皆可跳出智慧建議選單，選取後統一顯示成員綽號。",
        "營隊時程設定新增互動式行事曆：營隊集訓與營期可直接於單一行事曆點選兩個日期設定區間（桌機雙月並排並即時預覽範圍），單日里程碑亦統一改為行事曆點選。"
      ],
      "improved": [
        "重新設計帳號設定介面：營隊所屬組別改為點選即自動儲存，並會依據負責教案智慧推薦組別；密碼設定採展開式操作，停用帳號需二段確認。",
        "重新設計工作區設定：切換營隊專案改為即時更新不重整頁面，專案清單支援搜尋與快速建立範本，時程欄位自動顯示倒數與天數夜數。",
        "組別與活動類別管理顯示對應教案數量，新增組別免填英文名稱，刪除組別採二段確認，移除活動類別支援即時復原。",
        "整體優化登入頁、帳號與管理員設定、小隊／關主闖關視圖、關主選單及更新通知視窗的視覺層級與手機版排版。"
      ],
      "fixed": [
        "修正 Service Worker 快取攔截 Next.js 頁面切換請求的問題，並將確認登入狀態的載入畫面置中顯示。",
        "修正刪除全部活動類別時，系統誤將預設類別還原的問題，並修復設定頁網址參數（?tab 與 ?createProject）直接開啟對應分頁或建立表單的行為。"
      ]
    }
  },
  {
    "id": "release-2.0.0",
    "version": "2.0.0",
    "label": "更新項目",
    "date": "2026-11-26",
    "title": "個人營隊帳號、智慧教案總覽與闖關視圖",
    "summary": "這版加入個人營隊帳號，可用 Google 或 Email 登入並管理密碼。教案總覽會優先顯示與自己及所屬組別相關的教案。闖關表新增小隊行程與關主視圖，現場可直接查看每輪目的地或即將到站的小隊。",
    "changes": {
      "added": [
        "可用 Google 帳戶授權或 Email 註冊登入，首次綁定時使用營隊通行碼加入。",
        "帳號設定可為 Google 帳號設定網站密碼，已有密碼的成員可修改，忘記密碼時可從登入頁寄送重設連結。",
        "小隊行程依輪次顯示關卡、地點及正副關主。選好小隊後，網站會在這台裝置記住選擇。",
        "關主視圖預設顯示自己擔任主關主或副關主的關卡，可按日查看每輪到站的小隊，也可切換至全部關卡。"
      ],
      "improved": [
        "教案總覽會優先排列自己主責、協作及同組的教案，可在帳號設定選擇各營隊的組別。",
        "教案編輯時，主關主與副關主可配對成員。遇到相同綽號可選擇正確帳號，協作與版本紀錄會顯示成員綽號。",
        "調整登入表單、帳號設定與教案總覽的手機版排版及鍵盤操作。",
        "管理員可編輯完整闖關表並預覽小隊或關主視圖。小隊輔可切回唯讀總表。"
      ],
      "fixed": [
        "修正教案儲存版本時，包含主副關主等資料的變更可能無法寫入的問題。",
        "修正成員名單載入前，行政道具表可能無法開啟的問題。",
        "修正計時頁的「當前小隊分佈」可能把已排關的小隊顯示為休息的問題。",
        "修正完整闖關表的行程欄數跟著關卡數變動，以及刪除關卡可能移動其他輪次行程的問題。"
      ]
    }
  },
  {
    id: "build-d866e71",
    version: "1.0.42",
    label: "更新項目",
    date: "2026-11-24",
    title: "教案編輯與道具預覽更新",
    highlights: [
      "在活動道具、教學道具及全營期道具表點選教案名稱，即可預覽完整教案與手繪藍圖。關閉後會回到原本的捲動位置。",
      "從編輯頁或其他功能頁返回教案總覽時，會保留原本的分組篩選、搜尋、排序與顯示模式。",
      "教案編輯時可用浮動工具調整圖片大小與對齊、增刪表格列欄。手繪藍圖支援平移、縮放和復原。",
      "匯出 PDF 或 Word 時，教案內文的表格、圖片與常用文字格式會一併保留。",
      "教案版本紀錄會將自動存檔分組，並可篩選已命名版本、查看與前一版的差異。",
      "全站調整按鈕、卡片與視窗的圓角，讓同類元件在不同頁面維持一致。",
    ],
  },
  {
    id: "build-dt214uj",
    version: "1.0.41",
    label: "更新項目",
    date: "2026-10-13",
    title: "提升平台穩定度與操作流暢性",
    highlights: [
      "所有頁面操作更穩定，減少異常情況發生。",
      "整體頁面載入速度加快，使用體驗更流暢。",
      "優化部分頁面文字顯示，避免特殊符號錯誤。"
    ],
  },
  {
    id: "build-51t5d3k",
    version: "1.0.40",
    label: "更新項目",
    date: "2026-10-13",
    title: "教案編輯體驗與檔案匯出功能升級",
    highlights: [
      "教案編輯頁的工具列現在會固定在畫面頂端，捲動時不會消失。",
      "在手機上，教案編輯工具列會自動避開鍵盤，保持底部可見。",
      "教案頁面新增「匯出」按鈕，可將教案儲存為 PDF 或 Word 檔案。"
    ],
  },
  {
    id: "build-ark9weq",
    version: "1.0.39",
    label: "更新項目",
    date: "2026-09-29",
    title: "管理員頁面權限提示與教案列表功能優化",
    highlights: [
      "管理員頁面中，組員嘗試修改時，不再彈出唯讀模式提示。",
      "教案列表頁的搜尋功能，能更準確找到負責人或協辦人。",
      "手機版教案列表頁，頁面頂部主要功能區塊不再顯示。"
    ],
  },
  {
    id: "build-khdi873",
    version: "1.0.38",
    label: "更新項目",
    date: "2026-09-27",
    title: "營隊輪轉表設定介面優化，操作更直覺",
    highlights: [
      "「營隊輪轉表設定」視窗，已移除「分組對戰模式」選項。",
      "「營隊輪轉表設定」視窗，活動類別將自動預選合適項目。",
      "「營隊輪轉表設定」視窗中，活動類別篩選更精準，只顯示活動。"
    ],
  },
  {
    id: "build-142lzvj",
    version: "1.0.37",
    label: "更新項目",
    date: "2026-09-27",
    title: "輪轉表新增欄位標題，智慧排程顯示規則摘要。",
    highlights: [
      "營隊輪轉表：表格上方新增「小隊名稱」與「輪次」標題。",
      "智慧排程精靈：選取關卡後，彈窗立即顯示賽程規則摘要。",
      "智慧排程精靈：特定排程組合時，會顯示關主輪休與體驗說明。"
    ],
  },
  {
    id: "build-e5hgqd2",
    version: "1.0.36",
    label: "更新項目",
    date: "2026-09-27",
    title: "優化 4 隊 4 關輪轉排程，讓活動更順暢",
    highlights: [
      "排程設定頁，4 隊 4 關時，關主排程確保兩次帶關間有休息。",
      "排程設定頁，4 隊 4 關時，小隊保證跑遍所有關卡且換對手。"
    ],
  },
  {
    id: "build-46sa7oo",
    version: "1.0.35",
    label: "更新項目",
    date: "2026-09-27",
    title: "營隊賽程設定預設模式與說明更清晰",
    highlights: [
      "在設定賽程的彈出視窗，「小隊對戰模式」預設改為「零重複關卡」。",
      "「小隊對戰模式」的兩種選項，其按鈕與說明文字現在更明確。",
      "頁面頂部的已選關卡摘要，現在會更清楚顯示當前模式的說明。"
    ],
  },
  {
    id: "build-lp62e7u",
    version: "1.0.34",
    label: "更新項目",
    date: "2026-09-24",
    title: "新增小隊對戰模式，讓排程更彈性",
    highlights: [
      "在「智慧輪轉排程設定」頁，新增「小隊對戰模式」區塊。",
      "您可選擇「每輪不同隊伍」或「固定小組」進行對戰。",
      "勾選關卡旁的提示文字，會依據對戰模式顯示不同說明。"
    ],
  },
  {
    id: "build-kjzyv1q",
    version: "1.0.33",
    label: "更新項目",
    date: "2026-09-24",
    title: "營隊計畫總覽頁面顯示與操作優化",
    highlights: [
      "「營隊計畫總覽」的「負責人」欄位，現可顯示主要與協同負責人，搜尋也支援。",
      "「營隊計畫總覽」頁面，上方分類標籤列捲動時會固定，方便快速切換。"
    ],
  },
  {
    id: "build-ucz5cji",
    version: "1.0.32",
    label: "更新項目",
    date: "2026-09-24",
    title: "優化「我的教案」頁面分組顯示與滑動操作",
    highlights: [
      "在「我的教案」頁面，選擇分組後，該分組標籤會自動捲動至可視範圍。",
      "在「我的教案」頁，從輸入框或分組標籤處滑動，不再意外切換分組。",
      "「我的教案」列表模式，現在支援左右滑動來切換不同的分組。"
    ],
  },
  {
    id: "build-tihvnf4",
    version: "1.0.31",
    label: "更新項目",
    date: "2026-09-24",
    title: "營隊總覽新增分類篩選，查找營隊更便利",
    highlights: [
      "在營隊總覽頁面搜尋框上方，新增營隊分類標籤列。",
      "點擊分類標籤，頁面會立即篩選並顯示該類別的營隊。",
      "每個分類標籤會顯示該類別的營隊數量，並有底線指示目前選取項。"
    ],
  },
  {
    id: "build-60h5kt7",
    version: "1.0.30",
    label: "更新項目",
    date: "2026-09-24",
    title: "我的教案頁面操作列與按鈕視覺升級",
    highlights: [
      "在「我的教案」頁面，頂部操作列邊角更圓潤，背景更輕透。",
      "「新增」與「下載」按鈕更圓潤，點擊時有明顯動態效果。",
      "檢視模式按鈕更新，外觀更圓潤，選取時視覺更凸顯。"
    ],
  },
  {
    id: "build-9r0btbf",
    version: "1.0.29",
    label: "更新項目",
    date: "2026-07-01",
    title: "營隊計時器更準確，鬧鐘提示音效播放更穩定",
    highlights: [
      "營隊計時器頁面，鬧鐘提示音效在首次點擊後能正常播放。",
      "營隊計時器頁面，倒數時間計算更精準，減少時間偏差。"
    ],
  },
  {
    id: "build-iis0rob",
    version: "1.0.28",
    label: "更新項目",
    date: "2026-07-01",
    title: "提升活動計時與狀態更新的穩定性",
    highlights: [
      "非管理員用戶的倒數計時結束時，不再影響活動進度。",
      "頁面上的倒數計時與時間顯示，現在更穩定準確。"
    ],
  },
  {
    id: "build-pagj5yr",
    version: "1.0.27",
    label: "更新項目",
    date: "2026-07-01",
    title: "提升平台時間顯示的準確度與穩定性",
    highlights: [
      "平台上的時間顯示更精準，例如活動倒數、報名截止。",
      "頁面載入後，時間相關資訊能更快更新。",
      "確保活動時間、報名狀態等重要資訊，顯示更穩定。"
    ],
  },
  {
    id: "build-z3q48dp",
    version: "1.0.26",
    label: "更新項目",
    date: "2026-07-01",
    title: "提升營隊計時器精準度，避免舊設定誤觸停止",
    highlights: [
      "「活動計時器」在時間到點時，會更精準地確認是否該停止。",
      "這能避免多位管理者操作時，舊的計時設定誤觸停止。"
    ],
  },
  {
    id: "build-2l3v3ay",
    version: "1.0.25",
    label: "更新項目",
    date: "2026-07-01",
    title: "營隊活動計時功能更精準，時間顯示更一致",
    highlights: [
      "活動計時器現在顯示時間更準確，減少不同裝置差異。",
      "啟動或結束活動時，時間紀錄將更穩定可靠。",
      "設定活動時長或重設計時，時間紀錄會更精確。"
    ],
  },
  {
    id: "build-epdi45k",
    version: "1.0.24",
    label: "更新項目",
    date: "2026-07-01",
    title: "營隊輪值表優化與管理區塊按鈕調整",
    highlights: [
      "營隊輪值表的表格區域，現在會顯示更簡潔的捲軸。",
      "管理區塊中的縮放按鈕（放大、縮小、適應）已移除。"
    ],
  },
  {
    id: "build-ntfsaqx",
    version: "1.0.23",
    label: "更新項目",
    date: "2026-06-29",
    title: "文字編輯器更新：字體顯示與操作更穩定",
    highlights: [
      "編輯器中較大字體排版更自然流暢。",
      "自訂字體大小後，編輯器會立即更新顯示。",
      "使用字體工具後，編輯區會自動聚焦方便繼續編輯。"
    ],
  },
  {
    id: "build-mzodgpa",
    version: "1.0.22",
    label: "更新項目",
    date: "2026-06-28",
    title: "提升編輯器貼上文字的顯示流暢度",
    highlights: [
      "活動內容編輯頁：在編輯區貼上文字時，內容顯示會更即時順暢。"
    ],
  },
  {
    id: "build-g6zva6y",
    version: "1.0.21",
    label: "更新項目",
    date: "2026-06-28",
    title: "優化教案編輯器文字顯示與格式清除功能",
    highlights: [
      "編輯區不同字體大小文字行距更舒適。",
      "教案編輯區「清除格式」功能更有效。"
    ],
  },
  {
    id: "build-ojddtkx",
    version: "1.0.20",
    label: "更新項目",
    date: "2026-06-28",
    title: "優化內容編輯器工具列輸入框操作",
    highlights: [
      "在內容編輯器的工具列上，點擊連結或圖片輸入框後能直接輸入。",
      "Markdown 編輯工具列的輸入框，現在點擊即可直接輸入文字。"
    ],
  },
  {
    id: "build-g3nla5i",
    version: "1.0.19",
    label: "更新項目",
    date: "2026-06-28",
    title: "新增字型選擇功能，並優化編輯器文字排版",
    highlights: [
      "教案編輯頁工具列新增「字型」按鈕，可選擇多種字體。",
      "教案編輯頁文字行距更舒適，讓內容閱讀起來更流暢。",
      "教案編輯頁工具列「格式」按鈕，在小螢幕上文字會自動隱藏。"
    ],
  },
  {
    id: "build-6v2m2i8",
    version: "1.0.18",
    label: "更新項目",
    date: "2026-06-28",
    title: "編輯工具列排版優化，橫向捲動查看更多功能",
    highlights: [
      "編輯頁面的工具列按鈕，現在會保持單行排列。",
      "螢幕較窄時，工具列可橫向捲動，顯示所有功能。",
      "橫向捲動時，工具列的捲軸將不再顯示，畫面更簡潔。"
    ],
  },
  {
    id: "build-mq72b2l",
    version: "1.0.17",
    label: "更新項目",
    date: "2026-06-28",
    title: "深色模式編輯文字時，顏色顯示更清晰",
    highlights: [
      "在文字編輯器深色模式中，深色字體將自動變亮。",
      "在文字編輯器深色模式中，您選用的顏色會保持清晰可讀。",
      "在文字編輯器深色模式中，反白背景色將自動調整。"
    ],
  },
  {
    id: "build-prop-defaults",
    version: "1.0.16",
    label: "更新項目",
    date: "2026-06-24",
    title: "新增固定營隊用品預設載入功能",
    highlights: [
      "在「行政中樞 - 道具清單」的「營期其他物品確認」中，新增了 23 項固定的常用營隊用品（包含巧拼、延長線、垃圾袋、Slido 等）。",
      "現有營隊專案皆已同步補齊這些固定用品，未來新建的營隊專案也將自動預設載入此清單，無須手動逐一新增。"
    ],
  },
  {
    id: "build-lezk4r3",
    version: "1.0.15",
    label: "更新項目",
    date: "2026-06-23",
    title: "營隊列表新增「類別」排序功能，查找更方便。",
    highlights: [
      "在「營隊列表」頁面，您可以依照營隊「類別」來排序所有營隊了。",
      "營隊列表上方的排序按鈕中，新增了「類別排序」選項。",
      "點擊「排序」選單，現在也提供「類別」選項可供選擇。"
    ],
  },
  {
    id: "build-ua18w4i",
    version: "1.0.14",
    label: "更新項目",
    date: "2026-06-23",
    title: "教案總覽頁面預設改為列表顯示，並新增視覺識別",
    highlights: [
      "教案總覽頁面，預設顯示模式現在改為「列表」檢視，讓您更快速瀏覽資訊。",
      "在列表檢視中，每個教案項目會顯示更清晰的預設圖示，幫助您快速辨識。"
    ],
  },
  {
    id: "build-umdcm1y",
    version: "1.0.13",
    label: "更新項目",
    date: "2026-06-18",
    title: "「歷史紀錄」頁面顯示文字更清晰整潔。",
    highlights: [
      "在「歷史紀錄」頁面，活動名稱顯示將更清晰。",
      "在「歷史紀錄」頁面，成員清單顯示將更清晰。"
    ],
  },
  {
    id: "build-g4gdead",
    version: "1.0.12",
    label: "更新項目",
    date: "2026-05-11",
    title: "優化編輯器文字顯示與管理區塊介面",
    highlights: [
      "在深色模式下編輯文字時，文字顏色現在會自動調整，確保清晰可見。",
      "管理區塊的輸入欄位點擊後，會以淡藍色背景標示。",
      "管理區塊的表格標題文字略微放大，並調整背景顏色。"
    ],
  },
  {
    id: "build-uiux-pro",
    version: "1.0.11",
    label: "重大更新",
    date: "2026-04-24",
    title: "UIUX PRO MAX：全站視覺大改版與體驗升級",
    highlights: [
      "【行政中樞：試算表級進化】道具清單全面升級為全滿版無邊界表格，帶來類似 Google Sheets 的專業檢視體驗。",
      "【行政中樞：視野最大化】新增底部無限網格模擬，並在右下角加入「懸浮按鈕收合箭頭」，滑動時頂部導覽列會自動收合，釋放最大閱讀空間。",
      "【教案總覽：玻璃擬物化】全面套用 UIUX PRO MAX 標準，將散落的操作介面整合為高質感的「分段式膠囊按鈕」，統一版面間距。",
      "【教案編輯：無縫操作列】修正工具列的透明度縫隙，實現滿版無縫吸附，並移除少用的字體大小功能，讓介面更純粹。",
      "【行動版：A4 完美縮放】在手機版開啟「電腦模式」時，A4 稿紙會自動等比縮放以適應手機螢幕，徹底解決畫面溢出問題。",
      "【系統優化與說明】修復多處底層 TypeScript 型別錯誤以提升 PWA 效能，並全面將艱澀的系統更新日誌改寫為白話文說明。"
    ],
  },
  {
    id: "build-jzqen3i",
    version: "1.0.10",
    label: "更新項目",
    date: "2026-04-10",
    title: "教案編輯頁工具列置中與滿版顯示",
    highlights: [
      "教案編輯頁的工具列按鈕現在會置中對齊。",
      "工具列背景延伸至螢幕滿版，不再有左右空隙。"
    ],
  },
  {
    id: "build-ni8mhkn",
    version: "1.0.9",
    label: "更新項目",
    date: "2026-04-10",
    title: "修正工具列背景透明問題",
    highlights: [
      "教案編輯頁捲動時，工具列背後不再透出文字內容。",
      "工具列底部新增分隔線，視覺更清晰。"
    ],
  },
  {
    id: "build-tkc3g42",
    version: "1.0.8",
    label: "更新項目",
    date: "2026-04-10",
    title: "修正工具列吸附與滿版問題",
    highlights: [
      "教案編輯頁工具列改為滿版寬度，消除兩側縫隙。",
      "捲動時工具列能正確吸附在頂端。"
    ],
  },
  {
    id: "build-5padcyz",
    version: "1.0.7",
    label: "更新項目",
    date: "2026-04-10",
    title: "電腦版教案編輯預設為可編輯狀態",
    highlights: [
      "電腦版打開教案後可直接編輯，不需再點擊解鎖按鈕。",
      "手機版維持先閱讀、點鉛筆按鈕後才能編輯的操作方式。",
      "修正工具列與導覽列之間的間距問題。"
    ],
  },
  {
    id: "build-nhgkxar",
    version: "1.0.6",
    label: "更新項目",
    date: "2026-04-10",
    title: "新增版本更新通知彈窗",
    highlights: [
      "開啟網頁時，若有錯過的版本更新會自動彈出通知視窗。",
      "設定頁的版本歷程改為時間軸樣式呈現。"
    ],
  },
  {
    id: "build-cd011d2",
    version: "1.0.5",
    label: "更新項目",
    date: "2026-04-06",
    title: "教案列表頁操作列整合",
    highlights: [
      "教案列表頁上方的操作按鈕重新整理分組。",
      "管理員設定區的分類標籤更加清楚。"
    ],
  },
  {
    id: "build-20fde3a",
    version: "1.0.5",
    label: "更新項目",
    date: "2026-04-06",
    title: "修復教案總覽文字與排序",
    highlights: [
      "教案總覽中的文字不再出現異常符號。",
      "教案清單的排序改為依更新時間由新到舊。"
    ],
  },
  {
    id: "build-201c016",
    version: "1.0.4",
    label: "更新項目",
    date: "2026-04-05",
    title: "手機版按鈕放大與字體調整",
    highlights: [
      "手機版各頁面的按鈕更大、更容易點擊。",
      "全站字體大小與標題層次重新調整。",
      "教案編輯頁的浮動工具列視覺更新。"
    ],
  },
  {
    id: "build-5963fda",
    version: "1.0.4",
    label: "更新項目",
    date: "2026-04-05",
    title: "手機版活動選單改為底部彈出",
    highlights: [
      "手機版選擇活動時，選單從畫面底部滑出，方便單手操作。",
      "修復電腦版活動選單偶爾偏移的問題。"
    ],
  },
  {
    id: "build-fff6e84",
    version: "1.0.4",
    label: "更新項目",
    date: "2026-04-05",
    title: "修正文字格式工具的大小切換",
    highlights: [
      "教案編輯頁的粗體、斜體等格式按鈕現在能正確切換文字大小。",
      "新增一鍵清除所有格式的功能。"
    ],
  },
  {
    id: "build-5792e26",
    version: "1.0.3",
    label: "更新項目",
    date: "2026-04-04",
    title: "版本紀錄保留命名功能",
    highlights: [
      "儲存版本時輸入的名稱會一直保留，直到內容再次被修改。",
      "版本歷程側邊欄可更方便地辨識各個存檔點。"
    ],
  },
  {
    id: "build-429ae4d",
    version: "1.0.3",
    label: "更新項目",
    date: "2026-04-04",
    title: "修復版本歷程誤觸唯讀問題",
    highlights: [
      "打開版本歷程側欄時，若未選擇任何版本，編輯區不再被鎖定。"
    ],
  },
  {
    id: "build-08f02ab",
    version: "1.0.3",
    label: "更新項目",
    date: "2026-04-04",
    title: "手機版鍵盤彈起時工具列對齊修正",
    highlights: [
      "手機編輯教案時，螢幕鍵盤彈出後工具列會正確貼齊鍵盤上方。"
    ],
  },
  {
    id: "build-cd6f269",
    version: "1.0.3",
    label: "更新項目",
    date: "2026-04-04",
    title: "手機版載入速度與主題色修正",
    highlights: [
      "修正手機版瀏覽器顯示的主題顏色。",
      "改善鍵盤相關的操作問題。",
      "頁面載入動畫更加流暢。"
    ],
  },
  {
    id: "build-fdab629",
    version: "1.0.3",
    label: "更新項目",
    date: "2026-04-04",
    title: "新增教案備註欄位與劇本模式",
    highlights: [
      "教案編輯頁新增「備註」欄位，可紀錄額外提醒事項。",
      "新增劇本排版模式，方便撰寫活動流程腳本。"
    ],
  },
  {
    id: "build-e77f37b",
    version: "1.0.3",
    label: "更新項目",
    date: "2026-04-03",
    title: "改善錯誤提示與資料同步",
    highlights: [
      "操作失敗時會顯示更清楚的錯誤原因說明。",
      "修正部分資料未即時同步的問題。"
    ],
  },
  {
    id: "build-05e9d1e",
    version: "1.0.2",
    label: "更新項目",
    date: "2026-03-31",
    title: "一般性修正與穩定性提升",
    highlights: [
      "修復數項小問題，提升整體使用穩定度。"
    ],
  },
  {
    id: "build-601cdf1",
    version: "1.0.2",
    label: "更新項目",
    date: "2026-03-27",
    title: "小組管理改為清單檢視",
    highlights: [
      "設定頁中的小組管理從卡片式改為清單式排列，一目了然。",
      "各小組共用統一的標題列，操作更一致。"
    ],
  },
  {
    id: "build-cc76890",
    version: "1.0.2",
    label: "更新項目",
    date: "2026-03-27",
    title: "時間軸改為清單排版",
    highlights: [
      "設定頁的時間軸從卡片格狀改為簡潔的清單排列。",
      "修正時間輸入框大小不一致的問題。"
    ],
  },
  {
    id: "build-41eca22",
    version: "1.0.2",
    label: "更新項目",
    date: "2026-03-27",
    title: "時間輸入框改為膠囊樣式",
    highlights: [
      "設定頁中單一時間與時間範圍的輸入框改為圓角膠囊造型。"
    ],
  },
  {
    id: "build-9a0dee7",
    version: "1.0.2",
    label: "更新項目",
    date: "2026-03-27",
    title: "設定頁時間軸介面重新設計",
    highlights: [
      "設定頁的營隊時間軸全面翻新為膠囊式輸入框。",
      "文字標籤與說明更正為正確用語。"
    ],
  },
  {
    id: "build-3c44c0d",
    version: "1.0.2",
    label: "更新項目",
    date: "2026-03-27",
    title: "全站視覺升級：移除邊框、改用陰影",
    highlights: [
      "全站各區塊移除多餘邊框線條，改以陰影呈現層次感。",
      "整體畫面更加乾淨簡潔。"
    ],
  },
  {
    id: "build-28f017a",
    version: "1.0.1",
    label: "更新項目",
    date: "2026-03-26",
    title: "修正管理頁手機與電腦版導覽不同步",
    highlights: [
      "管理頁的導覽列在手機版與電腦版之間的切換行為已統一。"
    ],
  },
  {
    id: "build-304a9d8",
    version: "1.0.1",
    label: "更新項目",
    date: "2026-03-26",
    title: "介面微調與匯出功能更新",
    highlights: [
      "多處介面細節調整。",
      "教案匯出功能更新。"
    ],
  },
  {
    id: "build-b4bd8bc",
    version: "1.0.1",
    label: "更新項目",
    date: "2026-03-26",
    title: "修復教案編輯頁的還原按鈕",
    highlights: [
      "修正教案編輯頁中「還原上一步」按鈕無法正常顯示的問題。"
    ],
  },
  {
    id: "build-c2feaeb",
    version: "1.0.1",
    label: "更新項目",
    date: "2026-03-26",
    title: "版本歷程介面全面翻新",
    highlights: [
      "版本歷程側邊欄重新設計，瀏覽更直覺。",
      "可直接在歷程中查看各版本的差異對比。"
    ],
  },
  {
    id: "build-7c0ac51",
    version: "1.0.1",
    label: "更新 #22",
    date: "2026-03-26",
    title: "Styling: Make Plan and Admin page layouts fully responsive on mobile screens (Flex traps, relative sidebars, manual zoom restoration)",
    highlights: [
      "提交代號: 7c0ac51",
      "發布日期: 2026-03-26",
    ],
  },
  {
    id: "build-b35178f",
    version: "1.0.1",
    label: "更新 #23",
    date: "2026-03-26",
    title: "Styling: Remove remaining borders and shadows from Navbar and ActionBar containers for seamless integration",
    highlights: [
      "提交代號: b35178f",
      "發布日期: 2026-03-26",
    ],
  },
  {
    id: "build-bd780e0",
    version: "1.0.1",
    label: "更新 #24",
    date: "2026-03-26",
    title: "Styling: Make Navbar and ActionBar use solid color on internal pages",
    highlights: [
      "提交代號: bd780e0",
      "發布日期: 2026-03-26",
    ],
  },
  {
    id: "build-91a6b4d",
    version: "1.0.1",
    label: "更新 #25",
    date: "2026-03-26",
    title: "Restore scroll handler and fix sticky",
    highlights: [
      "提交代號: 91a6b4d",
      "發布日期: 2026-03-26",
    ],
  },
  {
    id: "build-291d9a8",
    version: "1.0.1",
    label: "更新 #26",
    date: "2026-03-26",
    title: "fix scroll clipping by removing fixed-height layout constraints",
    highlights: [
      "提交代號: 291d9a8",
      "發布日期: 2026-03-26",
    ],
  },
  {
    id: "build-f9c1783",
    version: "1.0.1",
    label: "更新 #27",
    date: "2026-03-26",
    title: "feat: optimize navbar auto-hide and fix double scrollbars UI/UX",
    highlights: [
      "提交代號: f9c1783",
      "發布日期: 2026-03-26",
    ],
  },
  {
    id: "build-df36654",
    version: "1.0.1",
    label: "更新 #28",
    date: "2026-03-25",
    title: "chore: update admin UI and add utility scripts",
    highlights: [
      "提交代號: df36654",
      "發布日期: 2026-03-25",
    ],
  },
  {
    id: "build-567c5be",
    version: "1.0.1",
    label: "更新 #29",
    date: "2026-03-25",
    title: "fix(layout): adjust ActionBar sticky offset to seamlessly connect with Navbar without visible gaps",
    highlights: [
      "提交代號: 567c5be",
      "發布日期: 2026-03-25",
    ],
  },
  {
    id: "build-367d8b5",
    version: "1.0.1",
    label: "更新 #30",
    date: "2026-03-25",
    title: "style: remove drop shadow and apply mix-blend-difference auto text inversion to Navbar and Action Bar",
    highlights: [
      "提交代號: 367d8b5",
      "發布日期: 2026-03-25",
    ],
  },
  {
    id: "build-8738705",
    version: "1.0.1",
    label: "更新 #31",
    date: "2026-03-25",
    title: "fix(layout): lock h-[100dvh] for Admin & PlanEditor pages to restore native sticky behavior for Action Bar",
    highlights: [
      "提交代號: 8738705",
      "發布日期: 2026-03-25",
    ],
  },
  {
    id: "build-20bdb9d",
    version: "1.0.1",
    label: "更新 #32",
    date: "2026-03-24",
    title: "UI/UX 調整與行動版修正",
    highlights: [
      "提交代號: 20bdb9d",
      "發布日期: 2026-03-24",
    ],
  },
  {
    id: "build-153c69b",
    version: "1.0.1",
    label: "更新 #33",
    date: "2026-03-24",
    title: "Fix JSX syntax errors caused by escaped quote marks",
    highlights: [
      "提交代號: 153c69b",
      "發布日期: 2026-03-24",
    ],
  },
  {
    id: "build-dfed146",
    version: "1.0.1",
    label: "更新 #34",
    date: "2026-03-24",
    title: "Fix mobile responsiveness across all pages - improve touch targets, spacing, and layout",
    highlights: [
      "提交代號: dfed146",
      "發布日期: 2026-03-24",
    ],
  },
  {
    id: "build-d94db2b",
    version: "1.0.1",
    label: "更新 #35",
    date: "2026-03-24",
    title: "Remove image processing from homepage, keep advanced art style for login page only",
    highlights: [
      "提交代號: d94db2b",
      "發布日期: 2026-03-24",
    ],
  },
  {
    id: "build-f23b51c",
    version: "1.0.1",
    label: "更新 #36",
    date: "2026-03-23",
    title: "fix: mobile sidebar toggles and timer audio text",
    highlights: [
      "提交代號: f23b51c",
      "發布日期: 2026-03-23",
    ],
  },
  {
    id: "build-bdba765",
    version: "1.0.1",
    label: "更新 #37",
    date: "2026-03-23",
    title: "style: fix mobile sidebar bg-color for proper light/dark mode support",
    highlights: [
      "提交代號: bdba765",
      "發布日期: 2026-03-23",
    ],
  },
  {
    id: "build-2980c2e",
    version: "1.0.1",
    label: "更新 #38",
    date: "2026-03-23",
    title: "style: polish sidebar z-index, visibility, and homepage borders",
    highlights: [
      "提交代號: 2980c2e",
      "發布日期: 2026-03-23",
    ],
  },
  {
    id: "build-2240682",
    version: "1.0.1",
    label: "更新 #39",
    date: "2026-03-23",
    title: "feat: sidebar refactor, multi-view plan overview, and word export",
    highlights: [
      "提交代號: 2240682",
      "發布日期: 2026-03-23",
    ],
  },
  {
    id: "build-4b72913",
    version: "1.0.1",
    label: "更新 #40",
    date: "2026-03-23",
    title: "feat(api): add local json fallback for hero images",
    highlights: [
      "提交代號: 4b72913",
      "發布日期: 2026-03-23",
    ],
  },
  {
    id: "build-49f4b58",
    version: "1.0.1",
    label: "更新 #41",
    date: "2026-03-23",
    title: "fix(carousel): add loop conditions and key to swiper",
    highlights: [
      "提交代號: 49f4b58",
      "發布日期: 2026-03-23",
    ],
  },
  {
    id: "build-bd9e2fd",
    version: "1.0.1",
    label: "更新 #42",
    date: "2026-03-23",
    title: "feat: add albums_json to restore background photos",
    highlights: [
      "提交代號: bd9e2fd",
      "發布日期: 2026-03-23",
    ],
  },
  {
    id: "build-e17f5db",
    version: "1.0.1",
    label: "更新 #43",
    date: "2026-03-23",
    title: "style: remove quotation marks and borders",
    highlights: [
      "提交代號: e17f5db",
      "發布日期: 2026-03-23",
    ],
  },
  {
    id: "build-7565f8b",
    version: "1.0.1",
    label: "更新 #44",
    date: "2026-03-23",
    title: "feat: add Google Photos and RotatingText dashboard enhancements",
    highlights: [
      "提交代號: 7565f8b",
      "發布日期: 2026-03-23",
    ],
  },
  {
    id: "build-c3206ca",
    version: "1.0.1",
    label: "更新 #45",
    date: "2026-03-21",
    title: "UI overhaul: Permissions, Navigation, Global FAP, and Version History Sidebar UI",
    highlights: [
      "提交代號: c3206ca",
      "發布日期: 2026-03-21",
    ],
  },
  {
    id: "build-b598455",
    version: "1.0.1",
    label: "更新 #46",
    date: "2026-03-20",
    title: "feat: refine RBAC, Settings dashboard, and project synchronization",
    highlights: [
      "提交代號: b598455",
      "發布日期: 2026-03-20",
    ],
  },
  {
    id: "build-cdd8f40",
    version: "1.0.1",
    label: "更新 #47",
    date: "2026-03-18",
    title: "feat: Full-site visual revamp with Framer Motion, next-themes, and Navigation enhancements",
    highlights: [
      "提交代號: cdd8f40",
      "發布日期: 2026-03-18",
    ],
  },
  {
    id: "build-17330da",
    version: "1.0.1",
    label: "更新 #48",
    date: "2026-03-13",
    title: "feat: version preview with diff comparison, named filter, auto-save on restore",
    highlights: [
      "提交代號: 17330da",
      "發布日期: 2026-03-13",
    ],
  },
  {
    id: "build-00c5b05",
    version: "1.0.1",
    label: "更新 #49",
    date: "2026-03-12",
    title: "fix: undo now skips duplicate history entries to ensure visible state changes",
    highlights: [
      "提交代號: 00c5b05",
      "發布日期: 2026-03-12",
    ],
  },
  {
    id: "build-5df20fc",
    version: "1.0.1",
    label: "更新 #50",
    date: "2026-03-12",
    title: "feat: optimize timer with NTP sync, Web Worker, audio warm-up, offline UI, SW caching",
    highlights: [
      "提交代號: 5df20fc",
      "發布日期: 2026-03-12",
    ],
  },
  {
    id: "build-237ec48",
    version: "1.0.1",
    label: "更新 #51",
    date: "2026-03-12",
    title: "revert: restore orange theme-color, keep dynamic black only for saver mode",
    highlights: [
      "提交代號: 237ec48",
      "發布日期: 2026-03-12",
    ],
  },
  {
    id: "build-0b2ab34",
    version: "1.0.1",
    label: "更新 #52",
    date: "2026-03-12",
    title: "fix: set theme-color to black globally to remove orange statusbar in PWA",
    highlights: [
      "提交代號: 0b2ab34",
      "發布日期: 2026-03-12",
    ],
  },
  {
    id: "build-035f010",
    version: "1.0.1",
    label: "更新 #53",
    date: "2026-03-12",
    title: "fix: dynamically change theme-color to black in saver mode to remove orange line",
    highlights: [
      "提交代號: 035f010",
      "發布日期: 2026-03-12",
    ],
  },
  {
    id: "build-2c7a435",
    version: "1.0.1",
    label: "更新 #54",
    date: "2026-03-12",
    title: "fix: add viewport-fitcover and safe area padding for PWA fullscreen",
    highlights: [
      "提交代號: 2c7a435",
      "發布日期: 2026-03-12",
    ],
  },
  {
    id: "build-69b5e1e",
    version: "1.0.1",
    label: "更新 #55",
    date: "2026-03-12",
    title: "feat: enhance notifications with tags, renotify, and action buttons",
    highlights: [
      "提交代號: 69b5e1e",
      "發布日期: 2026-03-12",
    ],
  },
  {
    id: "build-36f702d",
    version: "1.0.1",
    label: "更新 #56",
    date: "2026-03-12",
    title: "feat: add PWA manifest and meta tags for installable app",
    highlights: [
      "提交代號: 36f702d",
      "發布日期: 2026-03-12",
    ],
  },
  {
    id: "build-74bc0aa",
    version: "1.0.1",
    label: "更新 #57",
    date: "2026-03-12",
    title: "fix: only trigger 3-min warning when duration exceeds 3 minutes",
    highlights: [
      "提交代號: 74bc0aa",
      "發布日期: 2026-03-12",
    ],
  },
  {
    id: "build-e9e54a8",
    version: "1.0.1",
    label: "更新 #58",
    date: "2026-03-12",
    title: "fix: make pre-wake notifications strictly silent",
    highlights: [
      "提交代號: e9e54a8",
      "發布日期: 2026-03-12",
    ],
  },
  {
    id: "build-f83cd2b",
    version: "1.0.1",
    label: "更新 #59",
    date: "2026-03-12",
    title: "fix: widen pre-wake notification window to prevent timing drift skips",
    highlights: [
      "提交代號: f83cd2b",
      "發布日期: 2026-03-12",
    ],
  },
  {
    id: "build-9e983a8",
    version: "1.0.1",
    label: "更新 #60",
    date: "2026-03-12",
    title: "feat: add pre-wake notifications before timer milestones to wake phone screen",
    highlights: [
      "提交代號: 9e983a8",
      "發布日期: 2026-03-12",
    ],
  },
  {
    id: "build-ed32bc4",
    version: "1.0.1",
    label: "更新 #61",
    date: "2026-03-12",
    title: "fix: request wake lock unconditionally instead of only when running",
    highlights: [
      "提交代號: ed32bc4",
      "發布日期: 2026-03-12",
    ],
  },
  {
    id: "build-427d16d",
    version: "1.0.1",
    label: "更新 #62",
    date: "2026-03-12",
    title: "feat: display current time on timer broadcast and saver views",
    highlights: [
      "提交代號: 427d16d",
      "發布日期: 2026-03-12",
    ],
  },
  {
    id: "build-78a3412",
    version: "1.0.1",
    label: "更新 #63",
    date: "2026-03-12",
    title: "fix: improve sidebar collapsed UI for logo, admin sync, and plan items",
    highlights: [
      "提交代號: 78a3412",
      "發布日期: 2026-03-12",
    ],
  },
  {
    id: "build-6457248",
    version: "1.0.1",
    label: "更新 #64",
    date: "2026-03-12",
    title: "chore: update website title to NTUT CD Camp",
    highlights: [
      "提交代號: 6457248",
      "發布日期: 2026-03-12",
    ],
  },
  {
    id: "build-752abe8",
    version: "1.0.1",
    label: "更新 #65",
    date: "2026-03-12",
    title: "chore: update files",
    highlights: [
      "提交代號: 752abe8",
      "發布日期: 2026-03-12",
    ],
  },
  {
    id: "build-a7454e7",
    version: "1.0.1",
    label: "更新 #66",
    date: "2026-03-12",
    title: "chore: update favicon",
    highlights: [
      "提交代號: a7454e7",
      "發布日期: 2026-03-12",
    ],
  },
  {
    id: "build-6225fae",
    version: "1.0.1",
    label: "更新 #67",
    date: "2026-03-12",
    title: "chore: add logo and favicon",
    highlights: [
      "提交代號: 6225fae",
      "發布日期: 2026-03-12",
    ],
  },
  {
    id: "build-f8cbb09",
    version: "1.0.1",
    label: "更新 #68",
    date: "2026-03-12",
    title: "chore: update logo image",
    highlights: [
      "提交代號: f8cbb09",
      "發布日期: 2026-03-12",
    ],
  },
  {
    id: "build-232fe79",
    version: "1.0.1",
    label: "更新 #69",
    date: "2026-03-12",
    title: "feat: use custom logo image with fallback to icon",
    highlights: [
      "提交代號: 232fe79",
      "發布日期: 2026-03-12",
    ],
  },
  {
    id: "build-cb1f881",
    version: "1.0.1",
    label: "更新 #70",
    date: "2026-03-12",
    title: "Merge pull request #1 from fycd2006/trigger-vercel",
    highlights: [
      "提交代號: cb1f881",
      "發布日期: 2026-03-12",
    ],
  },
  {
    id: "build-0892711",
    version: "1.0.1",
    label: "更新 #71",
    date: "2026-03-12",
    title: "fix: resolve undo/redo crash by using setDoc with merge and handling deletions",
    highlights: [
      "提交代號: 0892711",
      "發布日期: 2026-03-12",
    ],
  },
  {
    id: "build-814e212",
    version: "1.0.1",
    label: "更新 #72",
    date: "2026-03-12",
    title: "trigger: force vercel deploy",
    highlights: [
      "提交代號: 814e212",
      "發布日期: 2026-03-12",
    ],
  },
  {
    id: "build-3d7e692",
    version: "1.0.1",
    label: "更新 #73",
    date: "2026-03-12",
    title: "chore: clean up accidental studio subdirectory",
    highlights: [
      "提交代號: 3d7e692",
      "發布日期: 2026-03-12",
    ],
  },
  {
    id: "build-d395321",
    version: "1.0.1",
    label: "更新 #74",
    date: "2026-03-12",
    title: "feat(whiteboard): optimize UX, fix object insertion and brush UI",
    highlights: [
      "提交代號: d395321",
      "發布日期: 2026-03-12",
    ],
  },
  {
    id: "build-4e6e730",
    version: "1.0.1",
    label: "更新 #75",
    date: "2026-03-12",
    title: "feat: implement zoomable props list and synchronize project structure",
    highlights: [
      "提交代號: 4e6e730",
      "發布日期: 2026-03-12",
    ],
  },
  {
    id: "build-30dd24b",
    version: "1.0.1",
    label: "更新 #76",
    date: "2026-03-12",
    title: "feat: version history enhancements, saver mode portal, local beep audio, double-beep alarm pattern",
    highlights: [
      "提交代號: 30dd24b",
      "發布日期: 2026-03-12",
    ],
  },
  {
    id: "build-3594961",
    version: "1.0.1",
    label: "更新 #77",
    date: "2026-03-12",
    title: "fix: mount hidden audio tags to ensure reliable iOS playback for alarms and test audio",
    highlights: [
      "提交代號: 3594961",
      "發布日期: 2026-03-12",
    ],
  },
  {
    id: "build-c4e8932",
    version: "1.0.1",
    label: "更新 #78",
    date: "2026-03-12",
    title: "fix: ensure test audio plays reliably by using fresh Audio instance",
    highlights: [
      "提交代號: c4e8932",
      "發布日期: 2026-03-12",
    ],
  },
  {
    id: "build-18995eb",
    version: "1.0.1",
    label: "更新 #79",
    date: "2026-03-12",
    title: "fix: resolve Next.js 15 Script component undefined error in layout",
    highlights: [
      "提交代號: 18995eb",
      "發布日期: 2026-03-12",
    ],
  },
  {
    id: "build-0d9718f",
    version: "1.0.1",
    label: "更新 #80",
    date: "2026-03-12",
    title: "fix: adjust 3-min warning to 3 beeps, keep test audio as 1 beep, 0-min as long alarm",
    highlights: [
      "提交代號: 0d9718f",
      "發布日期: 2026-03-12",
    ],
  },
  {
    id: "build-3599271",
    version: "1.0.1",
    label: "更新 #81",
    date: "2026-03-12",
    title: "feat: double-beep x3 rounds using independent Audio instances  single beep test audio",
    highlights: [
      "提交代號: 3599271",
      "發布日期: 2026-03-12",
    ],
  },
  {
    id: "build-77a560d",
    version: "1.0.1",
    label: "更新 #82",
    date: "2026-03-11",
    title: "fix: simplify 3-minute alarm to a single uninterruptable beep for iOS compatibility",
    highlights: [
      "提交代號: 77a560d",
      "發布日期: 2026-03-11",
    ],
  },
  {
    id: "build-74dc260",
    version: "1.0.1",
    label: "更新 #83",
    date: "2026-03-11",
    title: "feat: make saver mode full-screen",
    highlights: [
      "提交代號: 74dc260",
      "發布日期: 2026-03-11",
    ],
  },
  {
    id: "build-046c57f",
    version: "1.0.1",
    label: "更新 #84",
    date: "2026-03-11",
    title: "feat: change 3-minute alarm to play short double-beeps for 3 rounds",
    highlights: [
      "提交代號: 046c57f",
      "發布日期: 2026-03-11",
    ],
  },
  {
    id: "build-beddaff",
    version: "1.0.1",
    label: "更新 #85",
    date: "2026-03-11",
    title: "fix: change 3-minute alarm to use short beeps with wav format for iOS compatibility",
    highlights: [
      "提交代號: beddaff",
      "發布日期: 2026-03-11",
    ],
  },
  {
    id: "build-2256ea3",
    version: "1.0.1",
    label: "更新 #86",
    date: "2026-03-11",
    title: "feat: add extreme saver mode to prevent iOS background sleep for timer",
    highlights: [
      "提交代號: 2256ea3",
      "發布日期: 2026-03-11",
    ],
  },
  {
    id: "build-1a42e17",
    version: "1.0.1",
    label: "更新 #87",
    date: "2026-03-11",
    title: "feat: disable chat input while the agent is generating or streaming responses.",
    highlights: [
      "提交代號: 1a42e17",
      "發布日期: 2026-03-11",
    ],
  },
  {
    id: "build-810c6de",
    version: "1.0.0",
    label: "首次發布",
    date: "2026-03-10",
    title: "Refactor: improve responsive UI and UX for rotation and props tables",
    highlights: [
      "提交代號: 810c6de",
      "發布日期: 2026-03-10",
    ],
  }
];
