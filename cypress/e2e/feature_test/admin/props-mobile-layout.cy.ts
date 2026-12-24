/**
 * 行政中心 — 道具總覽的手機版面
 *
 * 守的業務行為：手機解鎖後表格會多一欄「操作」，其他欄位不可以因此被壓窄到
 * 看不到內容，而且新增、刪除要一直在畫面上，不必先橫向捲到最右邊去找。
 */

import type { CampScenario } from '../../../plugins/firestore';

type PlanDoc = { id: string; props?: Array<{ id: string; name: string; remarks?: string }> };
type CampDoc = { id: string; campItems?: Array<{ id: string; name: string }> };

const LONG_NAME = '防水戶外用超大型彩色塑膠布（含固定繩與營釘）';
const LONG_REMARKS = '請向器材組借用，使用後務必擦乾再歸還，若有破損請先拍照回報';
const LONG_ITEM = '全營共用的大型急救箱與備用藥品補充包（含冰敷袋）';

const PLANS = (['activity', 'teaching'] as const).map((groupId) => ({
  groupId,
  category: groupId,
  scheduledName: '第一天晚上大地遊戲',
  activityName: '尋找失落的寶藏大冒險',
  members: '王小明、陳大華、林美麗',
  props: [
    { id: `${groupId}-long`, name: LONG_NAME, quantity: '12', unit: '大箱', remarks: LONG_REMARKS },
    { id: `${groupId}-short`, name: '童軍繩', quantity: '3', unit: '條', remarks: '' },
  ],
}));

const TABS = ['activity', 'teaching', 'all-props'] as const;

const table = () => cy.get('[role="tabpanel"][data-state="active"] table');

/** 打字欄位至少要放得下約 6 個字，內容也不可以被高度切掉。 */
const expectReadableFields = () =>
  table().should(($table) => {
    const fields = $table.find('textarea').toArray() as HTMLTextAreaElement[];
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

  it('P0 · 三個分頁解鎖後，長名稱與備註都看得完整', () => {
    TABS.forEach((tab) => {
      cy.getByTestId(`admin-props-tab-${tab}`).click();
      table().should('contain.text', LONG_NAME);
    });
    cy.getByTestId('admin-lock-toggle').click();
    TABS.forEach((tab) => {
      cy.getByTestId(`admin-props-tab-${tab}`).click();
      expectReadableFields();
    });
  });

  it('P1 · 不用橫向捲動就能新增與刪除，改名稱會存檔', () => {
    const planId = scenario.planIds[0];
    const propsOf = (docs: PlanDoc[]) => docs.find((d) => d.id === planId)?.props ?? [];

    cy.getByTestId('admin-lock-toggle').click();

    table().find('button[title="在此教案新增一項道具"]').first().should(expectOnScreen).click();
    cy.dbDocsUntil<PlanDoc>('lessonPlans', (docs) => propsOf(docs).length === 3).then((docs) => {
      expect(propsOf(docs).map((p) => p.name)).to.deep.eq([LONG_NAME, '童軍繩', '新道具']);
    });

    table().find('button[title="刪除此道具"]').eq(1).should(expectOnScreen).click();
    cy.dbDocsUntil<PlanDoc>('lessonPlans', (docs) => propsOf(docs).length === 2).then((docs) => {
      expect(propsOf(docs).map((p) => p.name)).to.deep.eq([LONG_NAME, '新道具']);
    });

    table().find('textarea[placeholder="輸入道具名稱..."]').eq(1)
      .clear().type('手電筒').should('have.value', '手電筒').blur();
    cy.dbDocsUntil<PlanDoc>('lessonPlans', (docs) => propsOf(docs)[1]?.name === '手電筒').then((docs) => {
      expect(propsOf(docs)[1]?.name).to.eq('手電筒');
    });
  });

  it('P2 · 全營期物品的刪除鈕在手機上不用滑鼠停留就看得到', () => {
    cy.getByTestId('admin-props-tab-all-props').click();
    cy.getByTestId('admin-lock-toggle').click();

    cy.getByTestId(`camp-item-delete-${scenario.campItemIds[0]}`).as('del').scrollIntoView();
    cy.get('@del').should('have.css', 'opacity', '1').and(expectOnScreen).click();
    cy.dbDocsUntil<CampDoc>('camps', (docs) =>
      docs.find((d) => d.id === scenario.campId)?.campItems?.length === 0,
    ).then((docs) => {
      expect(docs.find((d) => d.id === scenario.campId)?.campItems).to.deep.eq([]);
    });
  });
});
