/**
 * 行政中心 — 道具頁的版面
 *
 * 守的業務行為：
 *   - 手機不用橫向捲動，分類、名稱、數量、備註和勾選同時看得到，往下捲分類也還在。
 *   - 「活動道具」「教學道具」解鎖後整頁直接能改，新增、刪除都在畫面上。
 *   - 打完字馬上勾選、鎖定或換分頁，剛打的字不可以不見。
 *   - 「活動道具」「教學道具」的兩個勾選是採買用的：社團已有、待購買。
 *   - 「全營期道具」是核對用的總表：每一項確認兩次，解鎖後只能勾選，版面要跟鎖定時一模一樣。
 */

import type { CampScenario } from '../../../plugins/firestore';

type PlanDoc = {
  id: string;
  isPropsPacked?: boolean;
  isPreDepartureChecked?: boolean;
  props?: Array<{ id: string; name: string; remarks?: string; isFromClub?: boolean; isToPurchase?: boolean }>;
};
type CampDoc = { id: string; campItems?: Array<{ id: string; name: string; isPacked?: boolean; isChecked?: boolean }> };

const CATEGORY = '第一天晚上大地遊戲';
const LONG_NAME = '防水戶外用超大型彩色塑膠布（含固定繩與營釘）';
const LONG_REMARKS = '請向器材組借用，使用後務必擦乾再歸還，若有破損請先拍照回報';
const LONG_ITEM = '全營共用的大型急救箱與備用藥品補充包（含冰敷袋）';

const PLANS = (['activity', 'teaching'] as const).map((groupId) => ({
  groupId,
  category: groupId,
  scheduledName: CATEGORY,
  activityName: '尋找失落的寶藏大冒險',
  members: '王小明、陳大華、林美麗',
  props: [
    { id: `${groupId}-long`, name: LONG_NAME, quantity: '12', unit: '大箱', remarks: LONG_REMARKS },
    { id: `${groupId}-short`, name: '童軍繩', quantity: '3', unit: '條', remarks: '' },
  ],
}));

const EDITABLE_TABS = ['activity', 'teaching'] as const;

/** 目前的分頁內容，手機和電腦是同一份清單。 */
const panel = () => cy.get('[role="tabpanel"][data-state="active"]');

/** 打字欄位至少要放得下約 6 個字，內容也不可以被高度切掉。 */
const expectReadableFields = () =>
  panel().should(($panel) => {
    const fields = $panel.find('textarea').toArray() as HTMLTextAreaElement[];
    expect(fields.length, '解鎖後要有可編輯的欄位').to.be.greaterThan(0);
    fields.filter((el) => el.value.length > 6).forEach((el) => {
      const { paddingLeft, paddingRight, fontSize } = getComputedStyle(el);
      const chars = (el.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight)) / parseFloat(fontSize);
      expect(chars, `「${el.value}」一行放得下的字數`).to.be.at.least(6);
      expect(el.scrollHeight, `「${el.value}」不可以被切掉`).to.be.at.most(el.clientHeight + 1);
    });
  });

/** 沒有橫向捲動時，按鈕就要整顆在畫面裡。 */
const expectOnScreen = ($el: JQuery<HTMLElement>) => {
  const rect = $el[0].getBoundingClientRect();
  const win = $el[0].ownerDocument.defaultView!;
  expect(rect.left, '按鈕左緣').to.be.at.least(0);
  expect(rect.right, '按鈕右緣').to.be.at.most(win.innerWidth);
};

describe('行政中心 — 道具總覽手機版面', () => {
  let scenario: CampScenario;

  beforeEach(() => {
    cy.resetDb();
    cy.clearCookies();
    cy.viewport(375, 812);
    cy.setupCampScenario({
      campName: 'E2E 手機道具',
      plans: PLANS,
      campItems: [{ usage: '醫護組', name: LONG_ITEM }],
    }).then((s) => {
      scenario = s;
      cy.loginAs('admin');
      cy.visitApp('/admin?tab=props', { campId: s.campId });
    });
  });

  afterEach(() => {
    cy.cleanupCampScenario(scenario.scenarioId);
  });

  /** 手機清單裡所有看得到的內容都在畫面寬度內，整頁也不能橫向捲動。 */
  const expectFitsWidth = () =>
    cy.getByTestId('props-list').should(($list) => {
      const doc = $list[0].ownerDocument.documentElement;
      expect(doc.scrollWidth, '整頁寬度').to.be.at.most(doc.clientWidth);
      const parts = $list.find('textarea, button, [data-testid^="prop-row-"] > *').toArray();
      expect(parts.length).to.be.greaterThan(0);
      parts.forEach((el) => {
        const r = el.getBoundingClientRect();
        expect(r.left, el.outerHTML.slice(0, 60)).to.be.at.least(0);
        expect(r.right, el.outerHTML.slice(0, 60)).to.be.at.most(doc.clientWidth);
      });
    });

  it('P0 · 手機不用橫向捲動就看得到名稱、數量、備註和勾選；解鎖後內容仍看得完整', () => {
    EDITABLE_TABS.forEach((tab) => {
      cy.getByTestId(`admin-props-tab-${tab}`).click();
      panel().should('contain.text', LONG_NAME).and('contain.text', LONG_REMARKS).and('contain.text', CATEGORY);
      expectFitsWidth();
      // 沒有備註的短道具只佔一行，一個畫面才看得到很多項
      cy.getByTestId(`prop-row-${tab}-short`).invoke('outerHeight').should('be.at.most', 40);
    });
    cy.getByTestId('admin-lock-toggle').click();
    EDITABLE_TABS.forEach((tab) => {
      cy.getByTestId(`admin-props-tab-${tab}`).click();
      expectReadableFields();
      expectFitsWidth();
    });
    cy.getByTestId('admin-props-tab-all-props').click();
    panel().should('contain.text', LONG_REMARKS);
    expectFitsWidth();

    // 常見的窄手機：操作列也要整條放得下，匯出按鈕不可以被切掉
    cy.viewport(360, 740);
    expectFitsWidth();
    cy.getByTestId('admin-action-bar').should(($bar) => {
      const scroller = $bar[0].parentElement!;
      expect(scroller.scrollWidth, '操作列內容寬度').to.be.at.most(scroller.clientWidth);
    });
  });

  it('P0b · 往下捲的時候，分類一直看得到，而且不會被操作列蓋住', () => {
    cy.viewport(375, 480);
    cy.getByTestId('admin-props-tab-activity').click();
    cy.contains('[data-testid="props-band"]', CATEGORY).as('band');
    cy.window().then((win) => win.scrollTo(0, 100));
    cy.window().its('scrollY').should('eq', 100);
    cy.get('@band').should(($band) => {
      // 有底色、會蓋住內容的是最外層那一塊，不是裡面放按鈕的容器
      const doc = $band[0].ownerDocument;
      let bar = doc.querySelector<HTMLElement>('[data-testid="admin-action-bar"]')!;
      while (doc.defaultView!.getComputedStyle(bar).position !== 'sticky') bar = bar.parentElement!;
      const gap = $band[0].getBoundingClientRect().top - bar.getBoundingClientRect().bottom;
      expect(gap, '分類列緊接在操作列下面，不重疊也沒有縫').to.be.within(-1, 1);
    });
  });

  it('P1 · 不用橫向捲動就能新增與刪除，改名稱會存檔', () => {
    const planId = scenario.planIds[0];
    const propsOf = (docs: PlanDoc[]) => docs.find((d) => d.id === planId)?.props ?? [];

    // Cypress 按之前預設會把元素捲到最上面，「＋」就被固定的分類列蓋住；真人按的時候頁面不會動
    cy.getByTestId('admin-lock-toggle').click({ scrollBehavior: false });
    cy.window().its('scrollY').should('eq', 0);

    panel().find('button[title="在此教案新增一項道具"]').first().should(expectOnScreen).click({ scrollBehavior: false });
    cy.dbDocsUntil<PlanDoc>('lessonPlans', (docs) => propsOf(docs).length === 3).then((docs) => {
      expect(propsOf(docs).map((p) => p.name)).to.deep.eq([LONG_NAME, '童軍繩', '新道具']);
    });

    panel().find('button[title="刪除此道具"]').eq(1).should(expectOnScreen).click({ scrollBehavior: false });
    cy.dbDocsUntil<PlanDoc>('lessonPlans', (docs) => propsOf(docs).length === 2).then((docs) => {
      expect(propsOf(docs).map((p) => p.name)).to.deep.eq([LONG_NAME, '新道具']);
    });

    panel().find('textarea[placeholder="輸入道具名稱..."]').eq(1)
      .clear().type('手電筒').should('have.value', '手電筒').blur();
    cy.dbDocsUntil<PlanDoc>('lessonPlans', (docs) => propsOf(docs)[1]?.name === '手電筒').then((docs) => {
      expect(propsOf(docs)[1]?.name).to.eq('手電筒');
    });
  });

  it('P1b · 打完字馬上勾選、鎖定或換分頁，剛打的字都要存進去', () => {
    const planId = scenario.planIds[0];
    const short = (docs: PlanDoc[]) => docs.find((d) => d.id === planId)?.props?.find((p) => p.id === 'activity-short');
    const type = (text: string) =>
      cy.getByTestId('prop-row-activity-short').find('textarea[placeholder="輸入道具名稱..."]').clear().type(text).should('have.value', text);
    const expectSaved = (name: string) =>
      cy.dbDocsUntil<PlanDoc>('lessonPlans', (docs) => short(docs)?.name === name, { reason: `要存到「${name}」` });

    cy.getByTestId('admin-lock-toggle').click();

    type('麻繩');
    cy.getByTestId('prop-row-activity-short').find('[role="checkbox"]').first().click();
    cy.dbDocsUntil<PlanDoc>('lessonPlans', (docs) => short(docs)?.isFromClub === true).then((docs) => {
      expect(short(docs)?.name, '勾選不可以把剛改的名稱蓋回去').to.eq('麻繩');
    });

    // iPhone 點按鈕不會讓輸入框失焦，所以只送 click 事件，不移動焦點
    type('棉繩');
    cy.getByTestId('admin-props-tab-teaching').trigger('click');
    expectSaved('棉繩');

    cy.getByTestId('admin-props-tab-activity').click();
    type('尼龍繩');
    cy.getByTestId('admin-lock-toggle').trigger('click');
    expectSaved('尼龍繩');
    cy.getByTestId('prop-row-activity-short').should('contain.text', '尼龍繩').find('textarea').should('not.exist');
  });

  it('P1c · 營期其他物品：打完名稱馬上勾選，兩個都要存進去', () => {
    const itemId = scenario.campItemIds[0];
    cy.getByTestId('admin-props-tab-all-props').click();
    cy.getByTestId('admin-lock-toggle').click();
    cy.getByTestId('camp-items-edit').click();
    cy.getByTestId(`camp-item-name-${itemId}`).clear().type('急救箱').should('have.value', '急救箱');
    cy.getByTestId(`camp-item-row-${itemId}`).find('[role="checkbox"]').first().click();
    cy.dbDocsUntil<CampDoc>('camps', (docs) =>
      docs.find((d) => d.id === scenario.campId)?.campItems?.[0]?.isPacked === true,
    ).then((docs) => {
      expect(docs.find((d) => d.id === scenario.campId)?.campItems?.[0]?.name, '勾選不可以把剛改的名稱蓋回去').to.eq('急救箱');
    });
  });

  /** 分類列、每一列以及勾選鈕的位置與大小。 */
  const layoutOf = ($panel: JQuery<HTMLElement>) => {
    const origin = $panel[0].getBoundingClientRect();
    const parts = '[role="checkbox"], [data-testid="props-band"], [data-testid^="prop-row-"], [data-testid^="props-plan-"], [data-testid^="camp-item-"]:not([data-testid$="edit"])';
    return $panel.find(parts).toArray().map((el) => {
      const r = el.getBoundingClientRect();
      return [r.left - origin.left, r.top - origin.top, r.width, r.height].map(Math.round).join(',');
    });
  };

  /** 進道具頁時左右留白有收合動畫，完全貼齊左緣才算停下來，太早量會差到 1px 以上。 */
  const waitForSettledPanel = () =>
    panel().should(($p) => expect($p[0].getBoundingClientRect().left, '內容貼齊左緣').to.eq(0));

  [
    { name: '手機', size: [375, 812] as const },
    { name: '桌面', size: [1440, 900] as const },
  ].forEach(({ name, size }) => {
    it(`P2 · ${name}：全營期道具解鎖後版面不變、只能勾選，勾了會存檔`, () => {
      const planId = scenario.planIds[0];
      const itemId = scenario.campItemIds[0];

      cy.viewport(size[0], size[1]);
      cy.reload(); // 用這個尺寸重新載入，跟真的在這種裝置上打開一樣
      cy.window().then(win => win.scrollTo(0, 0));
      cy.getByTestId('admin-props-tab-all-props').click({ scrollBehavior: false });
      panel().should('contain.text', LONG_NAME).and('contain.text', LONG_ITEM);
      panel().find('[role="checkbox"]').should('have.length', 6).and('be.disabled');
      // The new panel also animates vertically. A left edge of zero alone does not
      // mean its fractional row positions have settled. Keep both measurements at the top.
      cy.document().then(doc => doc.fonts.ready);
      waitForSettledPanel();
      panel().should($p => {
        for (const node of [$p[0], ...$p.parents().toArray()]) {
          expect(node.getAnimations().filter(a => a.playState === 'running'), '進場動畫已完成').to.be.empty;
        }
      });
      cy.window().its('scrollY').should('eq', 0);

      panel().then(($panel) => {
        const locked = layoutOf($panel);
        // 比較同一個捲動位置。Cypress 預設會把已可見的按鈕捲到頂端，連帶移動 sticky 分類列。
        cy.getByTestId('admin-lock-toggle').should('be.visible').click({ scrollBehavior: false });
        panel().find('[role="checkbox"]').should('have.length', 6).and('be.enabled');
        cy.window().its('scrollY').should('eq', 0);
        panel().should(($t) => {
          expect(layoutOf($t), '解鎖前後每一列的位置與大小').to.deep.eq(locked);
        });
      });
      panel().find('textarea, input[type="text"]').should('not.exist');
      panel().contains('button', /新增|刪除/).should('not.exist');
      panel().find('button[title*="新增"], button[title*="刪除"]').should('not.exist');

      // 第一列的「第一次確認」與營期物品的「第二次確認」各勾一個
      const firstConfirmation = () => panel().find('[role="checkbox"]').first();
      firstConfirmation().should('be.visible').click({ scrollBehavior: false });
      cy.getByTestId(`camp-item-row-${itemId}`).find('[role="checkbox"]').last().click();
      firstConfirmation().should('have.attr', 'data-state', 'checked');
      cy.dbDocsUntil<PlanDoc>('lessonPlans', (docs) => docs.find((d) => d.id === planId)?.isPropsPacked === true)
        .then((docs) => {
          const plan = docs.find((d) => d.id === planId);
          expect(plan?.isPreDepartureChecked ?? false, '另一格不該跟著勾').to.eq(false);
          expect(plan?.props?.map((p) => p.name), '道具內容不該被改到').to.deep.eq([LONG_NAME, '童軍繩']);
        });
      cy.dbDocsUntil<CampDoc>('camps', (docs) =>
        docs.find((d) => d.id === scenario.campId)?.campItems?.[0]?.isChecked === true,
      ).then((docs) => {
        expect(docs.find((d) => d.id === scenario.campId)?.campItems?.[0]?.isPacked ?? false).to.eq(false);
      });
    });
  });

  it('P2b · 桌面：活動道具解鎖後整頁能改，每一列的位置和大小都不變', () => {
    cy.viewport(1440, 900);
    cy.reload();
    cy.getByTestId('admin-props-tab-activity').click();
    panel().should('contain.text', LONG_NAME).find('[role="checkbox"]').should('have.length', 4).and('be.disabled');
    waitForSettledPanel();
    panel().then(($panel) => {
      const locked = layoutOf($panel);
      cy.getByTestId('admin-lock-toggle').click();
      panel().find('textarea').should('have.length', 2 + 2 * 4); // 分類、負責人＋兩項道具各四欄（教案名稱維持可點開預覽、不可編輯）
      panel().should(($p) => expect(layoutOf($p), '解鎖前後每一列的位置與大小').to.deep.eq(locked));
    });
    cy.getByTestId(`props-plan-${scenario.planIds[0]}`)
      .find('button[aria-haspopup="dialog"]')
      .should('contain.text', '尋找失落的寶藏大冒險')
      .click();
    cy.getByTestId('plan-preview-body').should('be.visible');
    cy.get('body').type('{esc}');
    cy.getByTestId('plan-preview-body').should('not.exist');
  });

  /** 進度列的文字，去掉空白才不會受排版影響。 */
  const expectProgress = (parts: string[]) =>
    cy.getByTestId('props-progress').should(($el) => {
      const text = $el.text().replace(/\s/g, '');
      parts.forEach((part) => expect(text).to.contain(part));
    });

  it('P4 · 活動道具是採買清點：先勾社團已有，再勾待購買，進度跟著算', () => {
    const planId = scenario.planIds[0];
    const propsOf = (docs: PlanDoc[]) => docs.find((d) => d.id === planId)?.props ?? [];
    const check = (row: string, label: string) =>
      cy.getByTestId(`prop-row-activity-${row}`).find(`[role="checkbox"][aria-label$="${label}"]`);

    EDITABLE_TABS.forEach((tab) => {
      cy.getByTestId(`admin-props-tab-${tab}`).click();
      cy.getByTestId('props-band').should('contain.text', '社團已有').and('contain.text', '待購買');
      panel().should('not.contain.text', '確認').and('not.contain.text', '已打包');
    });

    cy.getByTestId('admin-props-tab-activity').click();
    cy.getByTestId('admin-lock-toggle').click();
    expectProgress(['社團已有0', '待購買0', '還有2項沒清點']);

    check('short', '社團已有').click();
    expectProgress(['社團已有1', '待購買0', '還有1項沒清點']);
    cy.getByTestId('prop-row-activity-short').should('have.attr', 'data-state', 'done');

    check('long', '待購買').click();
    expectProgress(['社團已有1', '待購買1', '全部清點完了']);
    cy.getByTestId('props-band').should('contain.text', '清點 2/2');

    // 社團有一些但不夠：兩格都勾，仍然算要買
    check('short', '待購買').click();
    cy.getByTestId('prop-row-activity-short').should('have.attr', 'data-state', 'todo');

    cy.dbDocsUntil<PlanDoc>('lessonPlans', (docs) => propsOf(docs)[1]?.isToPurchase === true).then((docs) => {
      expect(propsOf(docs).map((p) => [p.isFromClub ?? false, p.isToPurchase ?? false])).to.deep.eq([[false, true], [true, true]]);
    });
  });

  it('P4b · 全營期道具要確認兩次才算完成', () => {
    cy.getByTestId('admin-props-tab-all-props').click();
    cy.getByTestId('admin-lock-toggle').click();
    panel().should('not.contain.text', '社團已有').and('not.contain.text', '待購買');
    expectProgress(['第一次確認0/3', '第二次確認0/3', '還差3項']);

    const row = () => cy.getByTestId(`props-plan-${scenario.planIds[0]}`);
    row().find('[role="checkbox"][aria-label$="第一次確認"]').click();
    expectProgress(['第一次確認1/3', '第二次確認0/3', '還差3項']);
    row().find('[role="checkbox"][aria-label$="第二次確認"]').click();
    expectProgress(['第一次確認1/3', '第二次確認1/3', '還差2項']);
    cy.getByTestId('props-band').first().should('contain.text', '活動組').and('contain.text', '完成 1/1');
  });

  it('P4d · 鎖定時按勾選會提示先解鎖；解鎖後按下去馬上變色', () => {
    const box = () => cy.getByTestId('prop-row-activity-short').find('[role="checkbox"]').first();
    // 按鈕本身是停用的，真人按的位置會落到外層
    box().should('be.disabled').parent().click();
    cy.contains('目前是鎖定狀態').should('be.visible');
    box().should('have.attr', 'data-state', 'unchecked');

    cy.getByTestId('admin-lock-toggle').click({ scrollBehavior: false });
    // 存檔排在下一個 setTimeout 才開始。這裡只等 microtask，所以量到的是「存檔之前」就變色，
    // 跟電腦快慢無關。
    box().should('be.enabled').then(async ($box) => {
      $box[0].click();
      await Promise.resolve();
      await Promise.resolve();
      expect($box[0].dataset.state, '還沒開始存檔就已經變色').to.eq('checked');
    });
    cy.dbDocsUntil<PlanDoc>('lessonPlans', (docs) =>
      docs.find((d) => d.id === scenario.planIds[0])?.props?.[1]?.isFromClub === true);
  });

  it('P4e · 分類前的標記用該組別的顏色：活動橘、教學綠，其他物品灰', () => {
    const ORANGE = 'rgb(249, 115, 22)';
    const GREEN = 'rgb(16, 185, 129)';
    const colors = () => cy.getByTestId('props-band-marker').then(($markers) =>
      $markers.toArray().map((el) => getComputedStyle(el).backgroundColor));

    cy.getByTestId('admin-props-tab-activity').click();
    colors().should('deep.equal', [ORANGE]);
    cy.getByTestId('admin-props-tab-teaching').click();
    colors().should('deep.equal', [GREEN]);
    cy.getByTestId('admin-props-tab-all-props').click();
    colors().should((all) => {
      expect(all.slice(0, 2)).to.deep.equal([ORANGE, GREEN]);
      expect(all, '其他物品的標記').to.have.length(3);
      expect([ORANGE, GREEN]).not.to.include(all[2]);
    });
  });

  it('P5 · 兩指可以縮放道具清單：分類列仍固定、不用左右滑，按一下還原', () => {
    const pinch = (from: number, to: number) =>
      cy.getByTestId('prop-row-activity-long').then(($row) => {
        const el = $row[0];
        const win = el.ownerDocument.defaultView!;
        const { top } = el.getBoundingClientRect();
        const send = (type: string, gap: number | null) => {
          const touches = gap === null ? [] : [-1, 1].map((side, identifier) =>
            new win.Touch({ identifier, target: el, clientX: 187 + (side * gap) / 2, clientY: top + 10 }));
          el.dispatchEvent(new win.TouchEvent(type, { bubbles: true, cancelable: true, touches, targetTouches: touches }));
        };
        send('touchstart', from);
        send('touchmove', to);
        return new Promise<void>((resolve) => win.requestAnimationFrame(() => win.requestAnimationFrame(() => {
          send('touchend', null);
          resolve();
        })));
      });
    const rowHeight = () => cy.getByTestId('prop-row-activity-long').then(($row) => $row[0].getBoundingClientRect().height);

    cy.getByTestId('admin-props-tab-activity').click();
    cy.getByTestId('reflow-zoom-controls').should('not.exist');
    rowHeight().then((before) => {
      pinch(200, 140);
      cy.getByTestId('reflow-zoom-controls').should('contain.text', '70%');
      expectFitsWidth();
      rowHeight().should('be.lessThan', before);
    });

    // 放大到上限、可編輯時也不能切掉字或超出畫面
    cy.getByTestId('admin-lock-toggle').click();
    pinch(100, 300);
    // 上限依畫面寬度算（捲軸會占掉幾個像素），所以只看有沒有真的放大、而且已經到頂
    cy.getByTestId('reflow-zoom-controls').invoke('text').then(parseFloat).should('be.within', 120, 140);
    cy.get('button[aria-label="放大"]').should('be.disabled');
    expectFitsWidth();
    panel().find('textarea').should(($fields) => $fields.toArray().forEach((el) =>
      expect(el.scrollHeight, (el as HTMLTextAreaElement).value).to.be.at.most(el.clientHeight + 1)));

    cy.viewport(375, 480);
    cy.window().then((win) => win.scrollTo(0, 100));
    cy.contains('[data-testid="props-band"]', '社團已有').should(($band) => {
      let bar = $band[0].ownerDocument.querySelector<HTMLElement>('[data-testid="admin-action-bar"]')!;
      while (getComputedStyle(bar).position !== 'sticky') bar = bar.parentElement!;
      expect($band[0].getBoundingClientRect().top - bar.getBoundingClientRect().bottom, '分類列緊接在操作列下面').to.be.within(-1.5, 1.5);
    });

    cy.get('button[aria-label="還原為 100%"]').click({ scrollBehavior: false });
    cy.getByTestId('reflow-zoom-controls').should('not.exist');
  });

  it('P4c · 分頁底線停在目前這一頁下面', () => {
    (['teaching', 'all-props', 'activity'] as const).forEach((tab) => {
      cy.getByTestId(`admin-props-tab-${tab}`).click().should('have.attr', 'aria-pressed', 'true').then(($tab) => {
        cy.getByTestId('admin-props-tab-underline').should(($line) => {
          expect($line[0].getBoundingClientRect().left, `底線在「${$tab.text()}」下面`)
            .to.be.closeTo($tab[0].getBoundingClientRect().left, 1);
        });
      });
    });
  });

  it('P3 · 手機上編輯營期其他物品：不用橫向捲動就按得到編輯、刪除和新增', () => {
    cy.getByTestId('admin-props-tab-all-props').click();
    cy.getByTestId('admin-lock-toggle').click();

    // 只往下捲、不往右捲。Cypress 點擊前的自動捲動會連橫向一起捲，所以關掉。
    cy.getByTestId('camp-items-body').scrollIntoView({ offset: { top: -200, left: 0 } });
    cy.getByTestId('camp-items-edit').should(expectOnScreen).click({ scrollBehavior: false });
    expectReadableFields();
    cy.getByTestId('camp-items-add').should(expectOnScreen);
    cy.getByTestId(`camp-item-delete-${scenario.campItemIds[0]}`).should(expectOnScreen).click({ scrollBehavior: false });
    cy.dbDocsUntil<CampDoc>('camps', (docs) =>
      docs.find((d) => d.id === scenario.campId)?.campItems?.length === 0,
    ).then((docs) => {
      expect(docs.find((d) => d.id === scenario.campId)?.campItems).to.deep.eq([]);
    });
  });
});
