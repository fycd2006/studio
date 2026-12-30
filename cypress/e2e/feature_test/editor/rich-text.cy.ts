/**
 * 教案編輯器：富文字格式與貼上
 *
 * 守兩件業務行為：
 *   1. 使用者按 Cmd/Ctrl+B / I / U 加上的格式，要真的存成 HTML 並在重載後還在。
 *      （教案會被匯出成 Word / PDF，格式掉了等於交付物壞了。）
 *   2. 從外部（Google Docs / 網頁）貼進來的內容，格式留著、**可執行的東西被拿掉**。
 *      這是 O2RichEditor.tsx:53 的 sanitizeHtml 唯一被呼叫到的地方（只在貼上時跑）。
 *
 * 對應實作：src/components/O2RichEditor.tsx
 */

import type { CampScenario } from '../../../plugins/firestore';

interface PlanDoc {
  id: string;
  purpose: string;
  content: string;
}

describe('教案編輯器：富文字格式與貼上 (admin)', () => {
  let scenario: CampScenario;
  const target = () => scenario.planIds[0];

  beforeEach(() => {
    cy.resetDb();
    cy.clearCookies();
    cy.setupCampScenario({
      campName: 'E2E 富文字營隊',
      plans: [{ scheduledName: '大地遊戲', activityName: '富文字教案', groupId: 'activity', order: 0 }],
    }).then((s) => {
      scenario = s;
    });
    cy.loginAs('admin');
  });

  afterEach(() => {
    // 先離開編輯器再清資料（理由見 field-persistence.cy.ts 的 afterEach）
    cy.visit('/plans');
    cy.location('pathname').should('eq', '/plans');
    cy.cleanupCampScenario(scenario.scenarioId);
  });

  const openEditor = () => {
    cy.visitApp(`/plans/${target()}`, { campId: scenario.campId });
    cy.getByTestId('editor-title-input', { timeout: 20000 }).should('be.visible');
  };

  const planInDb = (docs: PlanDoc[]) => docs.find((d) => d.id === target());

  it('選取文字後按 Cmd/Ctrl+B → 存成粗體 HTML，重載後還是粗體', () => {
    openEditor();
    cy.typeInEditorField('purpose', '這段要變粗體');

    // 全選這個欄位的內容再下指令（execCommand 吃的是目前的選取範圍）
    // 修飾鍵要看平台：O2RichEditor.tsx:467 吃的是 `e.ctrlKey || e.metaKey`，
    // 寫死 {cmd} 的話在 Linux / Windows 上永遠不會觸發，而紅的訊息會說
    // 「找不到 <b>」，看起來像粗體功能壞了。
    const mod = Cypress.platform === 'darwin' ? '{cmd}' : '{ctrl}';
    cy.editorField('purpose').type('{selectall}');
    cy.editorField('purpose').type(`${mod}b`);

    // 使用者視角：畫面上真的出現粗體元素
    cy.editorField('purpose').find('b, strong').should('contain.text', '這段要變粗體');

    // 資料庫：存進去的是帶標籤的 HTML，不是純文字
    cy.dbDocsUntil<PlanDoc>(
      'lessonPlans',
      (docs) => /<(b|strong)>/i.test(planInDb(docs)?.purpose ?? ''),
      {
        reason:
          '粗體要存成 <b>/<strong>。只存到純文字 → execCommand 沒作用在選取範圍上（檢查 {selectall} 的焦點）',
      },
    ).then((docs) => {
      expect(planInDb(docs)!.purpose, '粗體內容仍應包含原文').to.include('這段要變粗體');
    });

    // 持久化：重載後仍是粗體（不是只有當下那一次 render 看起來對）
    cy.reload();
    cy.getByTestId('editor-title-input', { timeout: 20000 }).should('be.visible');
    cy.editorField('purpose').find('b, strong').should('contain.text', '這段要變粗體');
  });

  it('貼上外部 HTML：格式留著，<script> / onerror / javascript: 被拿掉', () => {
    // 這段模擬從網頁複製過來的內容：一段合法格式 + 三種可執行的東西
    const pasted =
      '<p><b>合法粗體</b> 與一般文字</p>' +
      '<script>window.__xssFromPaste = true;<\/script>' +
      '<img src="x" onerror="window.__xssFromPaste = true" />' +
      '<a href="javascript:window.__xssFromPaste = true">看起來正常的連結</a>';

    openEditor();

    cy.editorField('content').click();
    cy.window().then((win) => {
      const dataTransfer = new win.DataTransfer();
      dataTransfer.setData('text/html', pasted);
      cy.editorField('content').trigger('paste', { clipboardData: dataTransfer });
    });

    // ① 使用者視角：該留的留下來了（證明貼上這件事真的發生了，排除「什麼都沒貼進去」的假通過）
    cy.editorField('content').should('contain.text', '合法粗體');
    cy.editorField('content').find('b, strong').should('exist');

    // ② 該拿掉的拿掉了 —— 黑名單斷言，全部放在同一個 should 裡
    cy.editorField('content').should(($el) => {
      const html = $el.html();
      expect(html, '<script> 不該被貼進來').to.not.match(/<script/i);
      expect(html, 'on* 事件屬性不該被貼進來').to.not.match(/\son\w+\s*=/i);
      expect(html, 'javascript: 連結不該被貼進來').to.not.match(/javascript:/i);
    });

    // ③ 真的沒有被執行（屬性被清掉 ≠ 沒執行過，兩件事都要驗）
    cy.window().its('__xssFromPaste').should('be.undefined');

    // ④ 資料庫裡存的也是清乾淨的版本（畫面乾淨但存了髒的 → 下次載入就執行了）
    cy.dbDocsUntil<PlanDoc>('lessonPlans', (docs) => (planInDb(docs)?.content ?? '').includes('合法粗體'), {
      reason: '貼上的內容應落地',
    }).then((docs) => {
      const stored = planInDb(docs)!.content;
      expect(stored, '資料庫裡不該有 <script>').to.not.match(/<script/i);
      expect(stored, '資料庫裡不該有 on* 事件屬性').to.not.match(/\son\w+\s*=/i);
      expect(stored, '資料庫裡不該有 javascript: 連結').to.not.match(/javascript:/i);
    });

    // ⑤ 重載後也不該執行（存進去的東西會被直接 innerHTML 塞回畫面）
    cy.reload();
    cy.getByTestId('editor-title-input', { timeout: 20000 }).should('be.visible');
    cy.editorField('content').should('contain.text', '合法粗體');
    cy.window().its('__xssFromPaste').should('be.undefined');
  });

  it('資料庫既有惡意 HTML：編輯器載入、重載與預覽視窗皆不執行也不留下危險標籤', () => {
    const marker = '資料庫合法粗體';
    const storedHtml =
      `<p><b>${marker}</b> 與一般文字</p>` +
      '<script>window.__xssFromDb = true;<\/script>' +
      '<img src="x" onerror="window.__xssFromDb = true" />' +
      '<svg onload="window.__xssFromDb = true"></svg>' +
      '<a href="javascript:window.__xssFromDb = true">看起來正常的連結</a>' +
      '<iframe srcdoc="<script>parent.__xssFromDb = true;<\/script>"></iframe>';

    const assertSafeRoot = (getRoot: () => Cypress.Chainable<JQuery<HTMLElement>>) => {
      getRoot().find('b, strong').should('be.visible').and('contain.text', marker);
      getRoot().should(($el) => {
        expect($el.find('script, svg, iframe, object, embed, [srcdoc]'), '不可有可執行的元素').to.have.length(0);
        $el.find('*').each((_, el) => {
          for (const attr of Array.from(el.attributes)) {
            expect(attr.name, '不可有事件屬性').not.to.match(/^on/i);
          }
        });
        $el.find('a[href]').each((_, link) => {
          expect((link as HTMLAnchorElement).protocol, '不可有 JavaScript 連結').not.to.eq('javascript:');
        });
      });
      cy.window().should((win) => {
        expect(Reflect.get(win, '__xssFromDb')).to.be.undefined;
      });
    };

    const assertStoredHtmlUnchanged = () => {
      cy.dbDocs<PlanDoc>('lessonPlans').then((docs) => {
        expect(planInDb(docs)?.content, '資料庫應仍維持原始惡意樣本').to.eq(storedHtml);
      });
    };

    // 繞過貼上消毒，直接把惡意 HTML 寫進 Firestore emulator
    cy.task('db:patchDoc', {
      collection: 'lessonPlans',
      id: target(),
      data: { content: storedHtml },
    });

    openEditor();
    assertSafeRoot(() => cy.editorField('content'));
    assertStoredHtmlUnchanged();

    cy.reload();
    cy.getByTestId('editor-title-input', { timeout: 20000 }).should('be.visible');
    assertSafeRoot(() => cy.editorField('content'));
    assertStoredHtmlUnchanged();

    // 預覽視窗（PlanPreviewDialog，走 parseEditorHtml + dangerouslySetInnerHTML）
    cy.visitApp('/admin?tab=props', { campId: scenario.campId });
    cy.getByTestId(`props-plan-${target()}`, { timeout: 20000 })
      .find('button[aria-haspopup="dialog"]')
      .should('be.visible')
      .click();
    cy.getByTestId('plan-preview-body').should('be.visible');
    assertSafeRoot(() => cy.getByTestId('plan-preview-body'));
    assertStoredHtmlUnchanged();
  });
  it('工具列依游標顯示格式，連續換字型、字級和字色時保留原本選取', () => {
    cy.viewport(1400, 900);
    openEditor();
    const field = cy.editorField('purpose');
    field.click();
    cy.window().then((win) => {
      const data = new win.DataTransfer();
      data.setData('text/html', '<p style="text-align:center"><span style="font-family:Microsoft JhengHei;font-size:18px">這段文字</span></p>');
      cy.editorField('purpose').trigger('paste', { clipboardData: data });
    });
    cy.editorField('purpose').contains('這段文字').then(($text) => {
      const element = $text[0];
      element.closest<HTMLElement>('[contenteditable]')?.focus();
      const range = element.ownerDocument.createRange();
      range.selectNodeContents(element);
      element.ownerDocument.getSelection()?.removeAllRanges();
      element.ownerDocument.getSelection()?.addRange(range);
    });
    const button = (label: string) => cy.get('button[aria-label="' + label + '"]:visible');
    button('字型 微軟正黑體').should('be.visible').click();
    cy.contains('button', /^Arial$/).click();
    cy.window().should((win) => expect(win.getSelection()?.toString()).to.eq('這段文字'));
    // 對齊收成一個下拉，按鈕名稱直接說出目前的對齊方式
    button('對齊方式 置中對齊').should('be.visible');
    button('字級 18px').click();
    cy.contains('button', /^24px$/).click();
    cy.window().should((win) => expect(win.getSelection()?.toString()).to.eq('這段文字'));
    button('字級 24px').should('be.visible');
    button('文字顏色').click();
    button('字色 #e11d48').click();
    cy.window().should((win) => expect(win.getSelection()?.toString()).to.eq('這段文字'));
    cy.dbDocsUntil<PlanDoc>('lessonPlans', (docs) => {
      const stored = planInDb(docs)?.purpose ?? '';
      return stored.includes('Arial') && stored.includes('24px') && /(?:225, 29, 72|#e11d48)/i.test(stored);
    }, { reason: '三次工具列設定都應作用於同一段文字' });
  });

  const tableTool = (name: string) =>
    cy.get(`[role="toolbar"][aria-label="表格工具"] button[aria-label="${name}"]`);

  it('表格跳格、合併、分割與插入欄後維持格內文字', () => {
    cy.viewport(1400, 900);
    openEditor();
    cy.editorField('purpose').click().type('表格：{enter}');
    cy.get('button[aria-label="插入表格"]:visible').click();
    // 插入表格改成點格子選大小，格子上沒有文字，名稱在 aria-label
    cy.get('button[aria-label="2 × 2"]:visible').click();
    cy.editorField('purpose').find('td').should('have.length', 4);
    // 插入表格後游標就在第一格，直接用鍵盤走。不要用 click 或 realClick 點儲存格：
    // 兩種都實測過會間歇性點不進去（游標跑到表格下面，或焦點沒進編輯器）。
    cy.editorField('purpose').should('have.focus');
    cy.realPress('a');
    cy.realPress('Tab');
    cy.realPress('b');
    cy.editorField('purpose').find('td').eq(1).should('contain.text', 'b');
    cy.realPress(['Shift', 'Tab']);
    // 表格不在畫面內時工具列會收起來，而 Cypress 會把它捲到頂欄後面，所以先捲回來
    cy.editorField('purpose').find('table').scrollIntoView({ offset: { top: -300, left: 0 } });
    tableTool('更多表格功能').click();
    tableTool('合併右側儲存格').click();
    cy.editorField('purpose').find('td').eq(0).should('have.attr', 'colspan', '2').and('contain.text', 'b');
    tableTool('更多表格功能').click();
    tableTool('分割儲存格').click();
    cy.editorField('purpose').find('td').should('have.length', 4);
    tableTool('右方插入欄').click();
    cy.editorField('purpose').find('td').should('have.length', 6);
    // 等待寫入完成再結束測試，避免未存檔離開保護擋住下一條測試卸載頁面
    cy.dbDocsUntil<PlanDoc>(
      'lessonPlans',
      (docs) => (planInDb(docs)?.purpose?.match(/<td\b/gi) ?? []).length === 6,
      { reason: '插入欄後的 6 格表格應先存進資料庫' },
    );
    cy.contains('已儲存至雲端').should('be.visible');
  });

  it('插入流程表 → 標題寫好、游標在第一格；刪掉表格後復原一次就回來', () => {
    cy.viewport(1400, 900);
    openEditor();
    cy.editorField('purpose').click().type('流程：{enter}');
    cy.get('button[aria-label="插入表格"]:visible').click();
    cy.contains('button', '流程表').click();
    cy.editorField('purpose').find('th').should(($th) =>
      expect($th.toArray().map((th) => th.textContent)).to.deep.eq(['時間', '內容', '帶領人', '備註']));
    cy.realPress('9');
    cy.editorField('purpose').find('td').eq(0).should('contain.text', '9');
    // 新增列後不用再點一次，直接打字就在新的那一列
    tableTool('下方插入列').click();
    cy.realPress('n');
    cy.editorField('purpose').find('tr').should('have.length', 5).eq(2).find('td').eq(0).should('contain.text', 'n');

    tableTool('刪除表格').click();
    cy.editorField('purpose').find('table').should('not.exist');
    cy.get('button[aria-label="復原"]:visible').click();
    cy.editorField('purpose').find('tr').should('have.length', 5).eq(2).find('td').eq(0).should('contain.text', 'n');
    cy.dbDocsUntil<PlanDoc>('lessonPlans', (docs) => /帶領人/.test(planInDb(docs)?.purpose ?? ''),
      { reason: '流程表應該存進資料庫' });
  });

  it('在表格按右鍵 → 選單打開時，整個畫面只有工具列那一個「刪除表格」', () => {
    cy.viewport(1400, 900);
    openEditor();
    cy.editorField('purpose').click();
    cy.get('button[aria-label="插入表格"]:visible').click();
    cy.contains('button', '流程表').click();
    // 畫面一捲動選單就會關，所以先捲到定位、點進儲存格，再原地按右鍵
    cy.editorField('purpose').find('td').eq(0).scrollIntoView({ offset: { top: -300, left: 0 } }).click({ scrollBehavior: false });
    tableTool('刪除表格').should('be.visible');
    cy.editorField('purpose').find('td').eq(0).rightclick({ scrollBehavior: false });
    cy.contains('button', '刪除目前列').should('be.visible');
    cy.get('button').should(($buttons) => {
      const shown = $buttons.toArray().filter((el) =>
        el.getClientRects().length > 0 && `${el.getAttribute('aria-label') ?? ''}${el.textContent}`.includes('刪除表格'));
      expect(shown.length, '「刪除表格」按鈕數量').to.eq(1);
    });
    cy.dbDocsUntil<PlanDoc>('lessonPlans', (docs) => /帶領人/.test(planInDb(docs)?.purpose ?? ''),
      { reason: '表格應該存進資料庫' });
    // 還沒存完就離開會跳出確認視窗，卡住收尾
    cy.contains('已儲存至雲端').should('be.visible');
  });
});
