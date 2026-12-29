/**
 * 教案編輯器：版本存檔與還原
 *
 * 守的業務行為：**使用者存過的版本，之後一定救得回來。**
 * 這是全站最後一道資料安全網 —— 其他地方弄壞了還能靠還原救，還原壞了就沒有下一層。
 *
 * 寫這支的時候抓到三個真 bug（都已修，見各自的註解）：
 *   1. 還原之後 350ms，剛還原的內容又被還原前的草稿蓋回去（O2RichEditor 的補送旗標）
 *   2. 還原重建失敗時，畫面照樣跳「已還原版本」而資料一個字都沒變
 *   3. 刪掉一筆 snapshot 版本，它後面所有 patch 就再也還原不回來
 *
 * ── 版本鏈的機制（決定這支的 fixture 怎麼建）───────────────────────
 *
 * #3 併發保護之後，所有新建立的版本（含離開編輯器時的自動存檔）一律存成
 * 獨立的整份 `snapshot`，避免多人從相同基準同時寫入時把 `patch` 錯接成混合內容。
 * 舊版 `patch` 差異鏈的重建與刪基準後實體化保護仍保留，本檔改用 emulator fixture
 * 直接造舊格式 `patch` 來持續守住相容性。
 *
 * 實測出來的版本筆數變化（2026-10-16，dev server）：
 *   進編輯器        → +1 snapshot（名字是 "Auto Save - HH:MM"，見下方 ⚠️）
 *   手動存檔        → +1 snapshot
 *   按返回離開      → +1 自動存檔（isAuto: true，現為獨立 snapshot）
 *
 * ⚠️ 「進編輯器就多一筆」是 **dev 專屬**的假象：React Strict Mode 在 dev 會把
 *    effect 跑成 mount → cleanup → mount，而卸載時的自動存檔就掛在那個 cleanup 上
 *    （PlanEditor.tsx:585）。正式環境不會有這一筆。所以這支**不斷言版本總筆數**，
 *    只按 type／name 找出要用的那一筆 —— 斷言總數會讓測試綁在 dev 的行為上。
 *
 * 對應實作：src/components/PlanEditor.tsx、src/components/VersionHistorySidebar.tsx、
 *           src/lib/plans-context.tsx（saveNewVersion / getFullVersionState /
 *           restorePlanVersion / deletePlanVersion）
 *
 * ⚠️ emulator 測不到的一件事（不是這支的漏洞，是結構限制）：
 *    planVersions 有兩個複合查詢（plans-context.tsx:242、:495），正式環境需要
 *    複合索引，而 repo 裡**沒有 firestore.indexes.json**。emulator 會自動建索引、
 *    正式環境不會 —— 所以這支全綠**不代表線上的版本功能是好的**。
 */

import type { CampScenario } from '../../../plugins/firestore';

interface PlanDoc {
  id: string;
  purpose: string;
  activityName: string;
  updatedAt: number;
  leadAssignees?: { name: string; uid: string | null }[];
}

interface VersionDoc {
  id: string;
  planId: string;
  name: string;
  versionName?: string;
  createdAt: number;
  isAuto?: boolean;
  type: 'snapshot' | 'patch';
  snapshot?: Record<string, unknown>;
  delta?: unknown;
}

const V1 = '目標一：讓學員理解槓桿原理';
const V2 = '目標二：改成讓學員理解浮力';
const V3 = '目標三：又改成讓學員理解摩擦力';

describe('教案編輯器：版本存檔與還原 (admin)', () => {
  let scenario: CampScenario;
  const target = () => scenario.planIds[0];

  beforeEach(() => {
    cy.resetDb();
    cy.clearCookies();
    cy.setupCampScenario({
      campName: 'E2E 版本營隊',
      plans: [{ scheduledName: '大地遊戲', activityName: '要存版本的教案', groupId: 'activity', order: 0 }],
    }).then((s) => {
      scenario = s;
    });
    cy.loginAs('admin');
  });

  afterEach(() => {
    // 先離開編輯器頁再清資料（原因見 editor/field-persistence.cy.ts 的 afterEach）。
    // 這支更需要：編輯器卸載時會自動補一筆 planVersions，留在頁上清會清不乾淨。
    cy.visit('/plans');
    cy.location('pathname').should('eq', '/plans');
    cy.cleanupCampScenario(scenario.scenarioId);
  });

  // ── helpers ────────────────────────────────────────────────

  /**
   * 從總覽點進編輯器。
   *
   * ⚠️ 刻意不用 cy.visitApp 直接深連到 /plans/<id>：返回鈕是
   *    `history.length > 1 ? router.back() : router.push('/plans')`
   *    （PlanEditor.tsx:660），深連進來再按返回會回到 Cypress 的上一頁。
   */
  const openEditor = () => {
    cy.visitApp('/plans', { campId: scenario.campId });
    cy.getByTestId(`plan-row-${target()}`).click();
    cy.getByTestId('editor-title-input', { timeout: 20000 }).should('be.visible');
  };

  /**
   * 用返回鈕離開編輯器 → 觸發卸載時的自動存檔（這是 patch 型版本唯一的來源）。
   *
   * ⚠️ 一定要走**應用內**的換頁（router.back）。用 cy.visit 做整頁導航的話，
   *    自動存檔**一筆都不會產生**：saveNewVersion 要先 await 一次 Firestore 讀取
   *    （plans-context.tsx:526 的 getFullVersionState）才寫得出版本，而整頁導航會
   *    在那個 await 回來之前就把 JS context 拆掉。
   *    實測 2026-10-16：同樣的操作，返回鈕 → 多一筆自動存檔；cy.visit → 零筆。
   *    這也代表**使用者直接關掉分頁或重新整理時，離開前的自動存檔是無效的**
   *    （已記在 skill，未修 —— 修它要有不需要 await 的寫法）。
   */
  const leaveEditor = () => {
    cy.getByTestId('editor-back').click();
    cy.location('pathname').should('eq', '/plans');
  };

  // After a click React removes the trigger before the lazy sidebar chunk mounts.
  // Re-clicking during that gap waits for a button that should no longer exist.
  const openSidebar = () => {
    cy.get('body', { log: false }).then(($body) => {
      if (!$body.find('[data-testid="version-sidebar"]').length) {
        cy.getByTestId('editor-history-trigger').click();
      }
    });
    cy.getByTestId('version-sidebar').should('be.visible');
  };

  const closeSidebar = () => {
    cy.getByTestId('version-sidebar-close').click();
    cy.getByTestId('version-sidebar').should('not.exist');
  };

  const showAutoSaves = () => {
    cy.getByTestId('version-sidebar').then(($sidebar) => {
      for (const group of $sidebar.find('[data-testid="version-auto-group"][aria-expanded="false"]').toArray()) {
        cy.wrap(group).click();
      }
    });
  };

  /**
   * 用「目前狀態」那一列的鉛筆手動存一個具名版本。
   *
   * ⚠️ 鉛筆鈕是 `opacity-0 group-hover:opacity-100`（VersionHistorySidebar.tsx:193）。
   *    CSS 的 :hover 不吃合成事件，`.trigger('mouseover')` 沒有用 ——
   *    Cypress 會紅在「not visible because it has CSS property: opacity: 0」。
   *    所以用 cypress-real-events 的 realHover 讓真實指標移上去。
   */
  const saveNamedVersion = (name: string) => {
    openSidebar();
    cy.getByTestId('version-current-row').realHover();
    cy.getByTestId('version-save-trigger').click();
    // .should('have.value') 不是裝飾：這個 Input 是 autoFocus 的受控元件，
    // 字被吃掉時要當場紅，而不是三行後以「版本沒建出來」的樣子紅（反模式 4）。
    cy.getByTestId('version-save-input').click().type(name).should('have.value', name);
    cy.getByTestId('version-save-confirm').click();
    cy.toastText().should('include', '版本已儲存');
  };

  /** 在並列面板選取版本後，直接從頂部還原。 */
  const restoreVersion = (versionId: string) => {
    openSidebar();
    showAutoSaves();
    cy.getByTestId(`version-row-${versionId}`).click();
    // 預覽模式的訊號：歷史橫幅出現。此時欄位會被 DiffHighlighter 取代
    // （PlanEditor.tsx:1141），所以**預覽中拿不到 editor-field-***，
    // 要等還原完回到一般模式才驗欄位。
    cy.getByTestId('editor-history-banner').should('be.visible');
    cy.getByTestId('version-sidebar').should('be.visible');
    cy.getByTestId('editor-version-restore').click();
    // PE-10：還原會覆寫雲端資料，改由應用內 AlertDialog 二次確認。
    cy.getByTestId('version-restore-confirm').click();
  };

  /** 從面板刪掉一筆版本（面板操作完會回到即時編輯狀態） */
  const deleteVersionViaUi = (versionId: string) => {
    openSidebar();
    showAutoSaves();
    // 刪除鈕只在該版本**被選取時**才出現（VersionHistorySidebar.tsx:287），
    // 而且同樣是 opacity-0 group-hover
    cy.getByTestId(`version-row-${versionId}`).click();
    cy.getByTestId(`version-row-${versionId}`).realHover();
    // PE-10：刪除改由應用內 AlertDialog 確認（取代原生 window.confirm）。
    cy.getByTestId(`version-delete-${versionId}`).click();
    cy.getByTestId('version-delete-confirm').click();
    cy.toastText().should('include', '已刪除版本');
    cy.getByTestId(`version-row-${versionId}`).should('not.exist');
    // ⚠️ 刪掉的是「正在預覽的那一筆」，而 handleDeleteVersion 只清掉 selectedVersion、
    //    沒有關掉 isHistoryMode → 畫面還卡在歷史模式，而橫幅上的「取消」鈕掛在
    //    `selectedVersion &&` 底下、此時不存在。要從「目前狀態」那一列回到即時編輯
    //    （見本檔末附帶發現二）。
    cy.getByTestId('version-current-row').click();
    closeSidebar();
    cy.getByTestId('editor-history-banner').should('not.exist');
  };

  const purposeInDb = (docs: PlanDoc[]) => docs.find((d) => d.id === target())?.purpose ?? '';

  const waitPurposeInDb = (text: string, reason: string) =>
    cy.dbDocsUntil<PlanDoc>('lessonPlans', (docs) => purposeInDb(docs).includes(text), { reason });

  const typePurpose = (text: string) => {
    cy.typeInEditorField('purpose', text);
    waitPurposeInDb(text, `目標欄位應該先落地成「${text}」，否則後面存的版本內容會不確定`);
  };

  /**
   * 等教案不再被寫入，才能拿它當「之前」的基準。
   *
   * 存完具名版本後約 0.6 秒，編輯器還會補一筆內容相同、只有 updatedAt 不同的寫入
   * （探針 2026-12-23：6 次都有，與預覽無關）。太早拍快照會把那一筆算到預覽頭上。
   */
  const waitPlanSettled = (previous?: number, attempt = 1) => {
    cy.dbDocs<PlanDoc>('lessonPlans').then((docs) => {
      const current = docs.find((d) => d.id === target())!.updatedAt;
      if (current === previous) return;
      if (attempt > 6) throw new Error('教案一直有新的寫入，停不下來 —— 可能有寫入迴圈');
      // 輪詢間隔（反模式 8 允許的那一類），要比兩段 debounce 加起來的 0.75 秒長
      // eslint-disable-next-line cypress/no-unnecessary-waiting
      cy.wait(1500, { log: false });
      cy.then(() => waitPlanSettled(current, attempt + 1));
    });
  };

  const newestFirst = (docs: VersionDoc[]) => [...docs].sort((a, b) => b.createdAt - a.createdAt);

  /** 等到自動存檔（isAuto: true）累積到 n 筆（可限定 createdAt > afterCreatedAt），回傳**由舊到新**清單 */
  const autoSavesUntil = (n: number, reason: string, afterCreatedAt = 0) =>
    cy
      .dbDocsUntil<VersionDoc>(
        'planVersions',
        (docs) => docs.filter((v) => v.isAuto === true && v.planId === target() && v.createdAt > afterCreatedAt).length >= n,
        { reason },
      )
      .then((docs) =>
        docs
          .filter((v) => v.isAuto === true && v.planId === target() && v.createdAt > afterCreatedAt)
          .sort((a, b) => a.createdAt - b.createdAt),
      );

  it('第 20 筆差異版本能跨頁找到同時戳基準，還原後重載仍正確', () => {
    cy.dbDocs<PlanDoc>('lessonPlans').then((plans) => {
      const original = plans.find(p => p.id === target())!;
      const createdAt = Date.now() - 60_000;
      // Equal timestamps deliberately force the cursor to use the document ID.
      for (let i = 0; i <= 20; i++) {
        const id = `page-${String(i).padStart(2, '0')}`;
        const content = i === 1
          ? { type: 'patch', delta: JSON.stringify({ purpose: [V1, V2] }) }
          : { type: 'snapshot', snapshot: { ...original, purpose: i === 0 ? V1 : V3 } };
        cy.task('db:patchDoc', { collection: 'planVersions', id, data: {
          id, planId: target(), createdAt, name: id, isAuto: false, ...content,
        } });
      }
    });
    openEditor();
    openSidebar();
    cy.getByTestId('version-row-page-20').should('be.visible');
    cy.getByTestId('version-row-page-00').should('not.exist');
    cy.getByTestId('version-row-page-01').scrollIntoView().click();
    cy.getByTestId('version-row-page-00').should('exist');
    cy.getByTestId('editor-version-restore').should('be.enabled').click();
    // PE-10：還原改由應用內 AlertDialog 二次確認。
    cy.getByTestId('version-restore-confirm').click();
    cy.toastText().should('include', '已還原版本');
    cy.editorField('purpose').should('contain.text', V2);
    waitPurposeInDb(V2, '跨頁重建的內容應已寫入');
    cy.reload();
    cy.editorField('purpose').should('contain.text', V2);
  });

  // ── 1. 最基本的保證 ─────────────────────────────────────────

  it('存版本 → 改內容 → 還原 → 畫面、資料庫、重載三層都回到存檔當時的值', () => {
    openEditor();
    typePurpose(V1);
    saveNamedVersion('基準版');

    cy.dbDocsUntil<VersionDoc>(
      'planVersions',
      (docs) => docs.some((v) => v.name === '基準版'),
      { reason: '手動存檔應該產生一筆名為「基準版」的版本' },
    ).then((docs) => {
      const base = docs.find((v) => v.name === '基準版')!;
      expect(base.type, '手動存檔一律是整份快照（plans-context.tsx:532 的 !isAuto）').to.eq('snapshot');
      expect(base.planId, '版本要掛在這一筆教案上').to.eq(target());
      expect(String(base.snapshot?.purpose ?? ''), '快照裡應該是存檔當時的目標').to.include(V1);

      closeSidebar();

      // 存完之後把內容改掉 —— 還原要能把這一步撤回去
      typePurpose(V2);

      restoreVersion(base.id);

      // ① 使用者視角：還原後回到一般模式，欄位顯示舊值
      cy.toastText().should('include', '已還原版本');
      cy.getByTestId('editor-history-banner').should('not.exist');
      cy.editorField('purpose').should('contain.text', V1);
      cy.editorField('purpose').should('not.contain.text', V2);

      // ② 資料庫：真的寫回去了。
      //
      // ⚠️ 這裡要的不只是「有一刻等於 V1」，而是**穩定**停在 V1。原本
      //    O2RichEditor 的補送旗標在第一次打字後就永遠是真值，於是進入歷史模式
      //    卸載那個欄位編輯器時會把還原前的草稿再送一次 —— 資料庫先變成 V1、
      //    350ms 後又被改回 V2。所以先等 V1 落地，再多確認一次沒有被改回去。
      waitPurposeInDb(V1, '還原後資料庫的目標欄位應該回到 V1').then(() => {
        cy.dbDocsUntil<PlanDoc>(
          'lessonPlans',
          (docs) => !purposeInDb(docs).includes(V2),
          { attempts: 6, reason: '還原之後不可以又被還原前的草稿蓋回 V2' },
        ).then((docs) => {
          expect(purposeInDb(docs), '還原後資料庫裡不該還留著 V2').to.not.include(V2);
          expect(purposeInDb(docs), '還原後資料庫應該是 V1').to.include(V1);
        });
      });

      // ③ 持久化：重載後還是舊值（不是只在 local state 裡回退）
      cy.reload();
      cy.getByTestId('editor-title-input', { timeout: 20000 }).should('be.visible');
      cy.editorField('purpose').should('contain.text', V1);
      cy.editorField('purpose').should('not.contain.text', V2);
    });
  });

  // ── 2. 還原鏈（這條才會走到 jsondiffpatch）────────────────────

  it('還原「離開編輯器時自動存的」版本 —— 獨立快照可精準回到那個時間點', () => {
    openEditor();
    typePurpose(V1);
    saveNamedVersion('基準版');
    let baseCreatedAt = 0;
    cy.dbDocsUntil<VersionDoc>(
      'planVersions',
      (docs) => docs.some((v) => v.name === '基準版'),
      { reason: '手動存檔應該產生一筆名為「基準版」的版本' },
    ).then((docs) => {
      baseCreatedAt = docs.find((v) => v.name === '基準版')!.createdAt;
    });
    closeSidebar();

    // V2 → 離開 → 自動存檔（#3 起改存獨立 snapshot，避免多人併發寫入混合欄位）
    typePurpose(V2);
    const lead = '版本測試關主';
    cy.getByTestId('editor-field-leadMember').find('input').type(lead).blur();
    cy.dbDocsUntil<PlanDoc>('lessonPlans',
      docs => docs.find(doc => doc.id === target())?.leadAssignees?.[0]?.name === lead,
      { reason: '關主配對欄位應該先寫入，才能確認快照完整保存陣列' },
    );
    leaveEditor();

    let autoVersionId = '';
    cy.then(() =>
      autoSavesUntil(1, '按返回離開應該自動補一筆獨立 snapshot 版本', baseCreatedAt).then(
        (autoSaves) => {
          expect(autoSaves[0].type, '新自動存檔應存成獨立 snapshot（#3）').to.eq('snapshot');
          expect(autoSaves[0].isAuto).to.eq(true);
          expect(String(autoSaves[0].snapshot?.purpose ?? '')).to.include(V2);
          expect(autoSaves[0].snapshot?.leadAssignees).to.deep.equal([{ name: lead, uid: null }]);
          autoVersionId = autoSaves[0].id;
        },
      ),
    );

    // 再改一次並離開，讓要還原的那一筆**不是最新的**
    // —— 否則「還原」跟「什麼都不做」的結果一樣，這條測試會失去鑑別力
    openEditor();
    typePurpose(V3);
    leaveEditor();
    cy.then(() => autoSavesUntil(2, '第二次離開應該再補一筆自動存檔', baseCreatedAt));

    openEditor();
    cy.editorField('purpose').should('contain.text', V3);

    cy.then(() => {
      restoreVersion(autoVersionId);
    });

    cy.toastText().should('include', '已還原版本');
    cy.editorField('purpose').should('contain.text', V2);
    cy.getByTestId('editor-field-leadMember').find('input').should('have.value', lead);
    cy.editorField('purpose').should('not.contain.text', V3);

    waitPurposeInDb(V2, '還原自動存檔後，資料庫應該回到 V2').then(
      (docs) => {
        expect(purposeInDb(docs), '不該還留著 V3').to.not.include(V3);
        expect(purposeInDb(docs), '也不該退回到更早的 V1').to.not.include(V1);
      },
    );
  });

  it('打完字馬上離開，自動存的版本也要有最後幾個字（這條抓到真 bug）', () => {
    // 🔒 真 bug，已修（PlanEditor.tsx 的卸載清理函式）：
    //    父層的清理先於子層，自動存檔拍下內容時，編輯器還沒把 debounce 裡的字交出來，
    //    所以教案本身是完整的，版本卻少了最後幾個字。
    const tail = '最後幾個字';
    const place = '臨時改到川堂';
    openEditor();
    typePurpose(V1);
    saveNamedVersion('基準版');
    let baseCreatedAt = 0;
    cy.dbDocsUntil<VersionDoc>(
      'planVersions',
      (docs) => docs.some((v) => v.name === '基準版'),
      { reason: '手動存檔應該產生一筆名為「基準版」的版本' },
    ).then((docs) => {
      baseCreatedAt = docs.find((v) => v.name === '基準版')!.createdAt;
    });
    closeSidebar();

    cy.editorField('purpose').click();
    // 打字和離開要在同一個瞬間發生；用 cy.click 會先讓欄位失焦並送出，就測不到了
    cy.getByTestId('editor-back').then(($back) => {
      const doc = $back[0].ownerDocument;
      const input = doc.querySelector<HTMLInputElement>('input[data-testid="editor-field-location"], [data-testid="editor-field-location"] input');
      expect(input, '地點欄位').to.not.equal(null);
      const setValue = Object.getOwnPropertyDescriptor(doc.defaultView!.HTMLInputElement.prototype, 'value')!.set!;
      setValue.call(input, place);
      input!.dispatchEvent(new (doc.defaultView as Window & typeof globalThis).Event('input', { bubbles: true }));
      const field = doc.querySelector('[data-testid="editor-field-purpose"] .tiptap') ?? doc.querySelector('[data-testid="editor-field-purpose"]');
      (field as unknown as { editor: { commands: { insertContent(text: string): boolean } } }).editor.commands.insertContent(tail);
      $back[0].click();
    });
    cy.location('pathname').should('eq', '/plans');

    waitPurposeInDb(tail, '教案本身要有最後幾個字');
    cy.then(() =>
      autoSavesUntil(1, '離開時要自動存一筆', baseCreatedAt).then((autoSaves) => {
        expect(autoSaves[0].type).to.eq('snapshot');
        expect(String(autoSaves[0].snapshot?.purpose ?? ''), '版本要有內文的最後幾個字').to.include(tail);
        expect(String(autoSaves[0].snapshot?.location ?? ''), '版本要有剛改的地點').to.include(place);
      }),
    );
  });

  it('有核取清單的版本還原後，清單要原樣回來（這條抓到真 bug）', () => {
    // 🔒 真 bug，已修（PlanEditor.tsx 的 getLiveDraft）：
    //    手動存版本時複製的是畫面，連報讀用的「Task item checkbox for …」也存進去，
    //    清單的 data-type 則不見了；一還原就把壞掉的內容寫回教案。
    const list = '<ul data-type="taskList"><li data-checked="true" data-type="taskItem"><label><input type="checkbox" checked="checked"><span></span></label><div><p>場地已借用</p></div></li></ul>';
    cy.task('db:patchDoc', { collection: 'lessonPlans', id: target(), data: { purpose: list } });
    openEditor();
    cy.editorField('purpose').should('contain.text', '場地已借用');
    saveNamedVersion('核取版');
    closeSidebar();
    typePurpose(V3);
    cy.dbDocsUntil<VersionDoc>('planVersions', (docs) => docs.some(({ name }) => name === '核取版'), {
      reason: '手動存的版本要在',
    }).then((docs) => restoreVersion(docs.find(({ name }) => name === '核取版')!.id));
    cy.toastText().should('include', '已還原版本');
    waitPurposeInDb('場地已借用', '還原後核取清單要回來').then((docs) => {
      expect(purposeInDb(docs)).to.equal(list);
    });
    cy.editorField('purpose').find('input[type="checkbox"]').should('be.checked');
  });

  // ── 3. 刪掉基準快照之後，歷史不可以跟著失效 ──────────────────

  it('把 patch 依賴的基準快照刪掉之後，舊格式自動存檔仍然還原得回來', () => {
    // #3 起新自動存檔皆為 snapshot；這裡直接用 emulator fixture 造舊格式 snapshot → patch 鏈，
    // 繼續守住刪掉基準 snapshot 時會把下一筆 patch 實體化的相容保護。
    cy.dbDocs<PlanDoc>('lessonPlans').then((plans) => {
      const original = plans.find((p) => p.id === target())!;
      const now = Date.now();
      cy.task('db:patchDoc', {
        collection: 'planVersions',
        id: 'legacy-base',
        data: {
          id: 'legacy-base',
          planId: target(),
          name: '基準版',
          createdAt: now - 20_000,
          isAuto: false,
          type: 'snapshot',
          snapshot: { ...original, purpose: V1 },
        },
      });
      cy.task('db:patchDoc', {
        collection: 'planVersions',
        id: 'legacy-patch',
        data: {
          id: 'legacy-patch',
          planId: target(),
          name: 'Auto Save - Legacy',
          createdAt: now - 10_000,
          isAuto: true,
          type: 'patch',
          delta: JSON.stringify({ purpose: [V1, V2] }),
        },
      });
    });

    openEditor();
    deleteVersionViaUi('legacy-base');

    cy.dbDocsUntil<VersionDoc>(
      'planVersions',
      (docs) => !docs.some((v) => v.id === 'legacy-base'),
      { reason: '被刪掉的基準快照應該真的從資料庫消失' },
    );

    // 再把目前內容改成 V3，這樣「還原成功」與「什麼都沒做」的結果不同
    typePurpose(V3);
    restoreVersion('legacy-patch');

    cy.toastText().should('include', '已還原版本');
    cy.editorField('purpose').should('contain.text', V2);
    cy.editorField('purpose').should('not.contain.text', V3);
    waitPurposeInDb(V2, '刪掉基準快照之後，舊格式 patch 仍然要還原得回 V2').then((docs) => {
      expect(purposeInDb(docs), '還原後不該還是 V3（那代表還原其實什麼都沒做）').to.not.include(V3);
    });
  });

  // ── 4. 只是看一下歷史，不該改到教案 ──────────────────────────

  it('只預覽歷史版本、沒按還原 → 教案一個字都不該被改到（updatedAt 也不能動）', () => {
    openEditor();
    typePurpose(V1);
    saveNamedVersion('基準版');

    cy.dbDocsUntil<VersionDoc>(
      'planVersions',
      (docs) => docs.some((v) => v.name === '基準版'),
      { reason: '要先有一筆具名版本才能預覽' },
    ).then((versions) => {
      const base = versions.find((v) => v.name === '基準版')!;
      closeSidebar();
      waitPlanSettled();

      cy.dbDocs<PlanDoc>('lessonPlans').then((before) => {
        const snapshotBefore = before.find((d) => d.id === target())!;

        // 進預覽 → 取消，全程沒有按還原
        openSidebar();
        cy.getByTestId(`version-row-${base.id}`).click();
        cy.getByTestId('editor-history-banner').should('be.visible');
        closeSidebar();
        cy.getByTestId('editor-version-cancel').click();
        cy.getByTestId('editor-history-banner').should('not.exist');

        // 這條是 O2RichEditor「補送」機制的防線。
        //
        // 進入歷史模式會把富文字欄位的編輯器整個卸載（欄位換成 DiffHighlighter），
        // 而卸載時會跑「把還在 debounce 等著送的內容補送出去」的邏輯。那個補送的
        // 判斷條件如果是「debounceTimer 這個 ref 有值」，它在第一次打字之後就
        // **永遠**成立 —— 於是每一次卸載都會多送一筆寫入。
        // 平常看不出來（寫回同樣的值），但那會讓「只是看一下歷史」變成一次真實的
        // 寫入，而且只要這期間有別人改過這個欄位，補送就會把舊草稿蓋回去。
        //
        // 所以這裡比對的是 updatedAt：它是唯一能區分「沒寫入」與「寫了同樣的值」的
        // 欄位（updatePlan 每次都會塞 Date.now()）。
        cy.dbDocsUntil<PlanDoc>(
          'lessonPlans',
          (docs) => docs.find((d) => d.id === target())?.updatedAt === snapshotBefore.updatedAt,
          { attempts: 6, reason: '只預覽版本不該產生任何寫入，updatedAt 應該原封不動' },
        ).then((docs) => {
          const after = docs.find((d) => d.id === target())!;
          expect(after.updatedAt, '只預覽版本不該讓 updatedAt 前進').to.eq(snapshotBefore.updatedAt);
          expect(after.purpose, '內容也不該被動到').to.eq(snapshotBefore.purpose);
        });
      });
    });
  });

  // ── 5. 內容沒變也要存得下具名版本 ───────────────────────────

  it('內容跟最後一筆版本一樣時，手動存檔仍然要建立具名版本（不可以只跳提示）', () => {
    // 造出「現況 === 最後一筆版本」的狀態：打字 → 離開（自動存一筆捕捉到這個內容）→ 再進來。
    // ⚠️ 這在真實使用上是**常態**，不是邊界：離開編輯器一定會自動存一筆，所以使用者
    //    下次進來看一看就按「儲存版本」時，現況幾乎總是等於最後一筆版本。
    openEditor();
    typePurpose(V1);
    leaveEditor();
    cy.dbDocsUntil<VersionDoc>(
      'planVersions',
      (docs) => docs.some((v) => v.isAuto === true && v.planId === target() && String(v.snapshot?.purpose ?? '').includes(V1)),
      { reason: '離開編輯器應該自動存一筆，讓最後一筆版本的內容等於現況' },
    );

    openEditor();
    cy.editorField('purpose').should('contain.text', V1);

    // 一個字都不改，直接存一個具名版本
    saveNamedVersion('定稿版');

    // 這一句才是重點。修好之前：toast 照跳「版本已儲存」，但 planVersions 一筆都沒多 ——
    // saveNewVersion 比對不出差異就直接 return（plans-context.tsx 的 jdp.diff 分支），
    // 而呼叫端不 await 也不看結果。使用者的書籤靜默消失。
    //
    // 手動存檔的語意是「我要幫現在這份內容下一個書籤」，跟上一筆一不一樣無關。
    cy.dbDocsUntil<VersionDoc>(
      'planVersions',
      (docs) => docs.some((v) => v.name === '定稿版'),
      { reason: '內容沒變也要存得下具名版本（這是使用者按下去真正要的東西）' },
    ).then((docs) => {
      const saved = docs.find((v) => v.name === '定稿版')!;
      expect(saved.type, '手動存檔要存成整份快照').to.eq('snapshot');
      expect(String(saved.snapshot?.purpose ?? ''), '快照內容要是當下的內容').to.include(V1);
    });

    // 重載後版本還在（不是只存在於這一次的 client state）
    cy.reload();
    cy.getByTestId('editor-title-input', { timeout: 20000 }).should('be.visible');
    openSidebar();
    cy.getByTestId('version-sidebar').should('contain.text', '定稿版');
  });

  it('並列顯示相鄰版本的差異，支援跳轉並篩選具名版本', () => {
    cy.viewport(1400, 900);
    openEditor();
    typePurpose('共同文字 舊內容');
    saveNamedVersion('第一版');
    closeSidebar();
    typePurpose('共同文字 新內容');
    saveNamedVersion('第二版');
    cy.getByTestId('version-sidebar').contains('button', '第二版').click();
    cy.getByTestId('version-sidebar').should('be.visible');
    cy.get('ins[data-version-change]').should('contain.text', '新');
    cy.get('del[data-version-change]').should('contain.text', '舊');
    cy.get('button[aria-label="下一個變更"]').click();
    cy.get('[data-version-change].outline').should('have.length', 1);
    cy.contains('label', '僅顯示已命名版本').click();
    cy.getByTestId('version-sidebar').should('contain.text', '第一版').and('contain.text', '第二版');
    cy.getByTestId('version-sidebar').should('not.contain.text', 'Auto Save');
  });

  // ── 6. 防呆：沒給名稱不該產生版本，也不該謊稱存好了 ──────────

  it('存檔沒打名稱就按確定 → 不產生具名版本，也不該出現「版本已儲存」', () => {
    openEditor();
    typePurpose(V1);

    cy.dbDocs<VersionDoc>('planVersions').then((before) => {
      openSidebar();
      cy.getByTestId('version-current-row').realHover();
      cy.getByTestId('version-save-trigger').click();
      cy.getByTestId('version-save-input').should('have.value', '');
      cy.getByTestId('version-save-confirm').click();

      // 輸入框收起來（回到「當前版本」那一行）= 這次操作真的被處理掉了，
      // 不是卡在那裡什麼都沒發生
      cy.getByTestId('version-save-input').should('not.exist');
      cy.getByTestId('version-sidebar').should('contain.text', '當前版本');

      // 沒有任何提示說存好了
      cy.get('body').should('not.contain.text', '版本已儲存');

      // 資料庫也不該多出東西。這裡刻意**不是** dbDocsUntil ——
      // 要驗的是「不該發生的事沒發生」，重試只會把等待時間拉長。
      cy.dbDocs<VersionDoc>('planVersions').should('have.length', before.length);
    });
  });
});
