import type { CampScenario } from '../../../plugins/firestore';

type Table = { id: string; day: string; title: string; stations: Array<{ id: string; location: string }>; teamOrders: unknown[]; rounds: Array<{ cells: string[] }> };

/**
 * 一鍵排關：第一次用的人照三步走就能排完，看到的預覽就是存進去的表；
 * 排過的活動再打開，直接帶入上次的設定。
 */
describe('一鍵排關', () => {
  let scenario: CampScenario;
  const plan = (n: number) => scenario.planIds[n];

  beforeEach(() => {
    cy.resetDb();
    cy.clearCookies();
    cy.setupCampScenario({
      plans: [
        ...[1, 2, 3, 4].map((n) => ({ scheduledName: '闖關', activityName: '關卡' + n, location: n === 4 ? '' : '地點' + n })),
        { scheduledName: '晚會', activityName: '營火' },
      ],
    }).then((s) => { scenario = s; });
    cy.loginAs('admin');
  });
  afterEach(() => cy.cleanupCampScenario(scenario.scenarioId));

  const previewCells = () =>
    cy.getByTestId('rotation-preview').find('td').then(($cells) =>
      Cypress._.map($cells.get(), (cell) => cell.innerText.trim().replace('休息', '—')));

  const createFirstTable = () => {
    cy.getByTestId('rotation-category-闖關').should('have.attr', 'aria-pressed', 'true');
    cy.getByTestId('rotation-day-3').click();
    cy.getByTestId('rotation-next').click();
    cy.getByTestId('rotation-step-2').should('contain.text', '地點待填');
    cy.getByTestId('rotation-station-' + plan(3)).should('have.attr', 'data-state', 'checked');
    cy.getByTestId('rotation-team-more').click();
    cy.getByTestId('rotation-team-count').should('have.text', '6');
    cy.getByTestId('rotation-station-' + plan(2)).click();
    cy.getByTestId('rotation-next').click();
    cy.getByTestId('rotation-summary').should('contain.text', '每隊都會走完 3 關').and('contain.text', '另有 1 關沒參加');
  };

  it('手機上走完三步：預覽就是存進去的表，排完停在那一天的新表', () => {
    cy.viewport(390, 844);
    cy.visitApp('/admin?tab=tables', { campId: scenario.campId });
    cy.getByTestId('admin-lock-toggle').filter(':visible').click();
    cy.getByTestId('mobile-rotation-wizard').should('contain.text', '一鍵排關').click();
    createFirstTable();

    previewCells().then((cells) => {
      cy.getByTestId('rotation-generate').should('have.text', '一鍵排關').click();
      cy.getByTestId('rotation-generate').should('not.exist');
      cy.dbDocsUntil<Table>('rotationTables', (rows) => rows.length === 1).then(([table]) => {
        expect(table.day).to.eq('Day 3');
        expect(table.stations.map((s) => s.id)).to.deep.eq([plan(0), plan(1), plan(3)]);
        expect(table.teamOrders).to.have.length(6);
        expect(table.rounds.flatMap((r) => r.cells)).to.deep.eq(cells);
        cy.getByTestId('mobile-rotation-title').should('have.text', 'Day 3 闖關輪轉表').and('be.visible');
      });
    });
  });

  it('排過的活動再打開回到第 1 步，自動標記並略過已排關卡；全排過時可一鍵全選重排', () => {
    cy.viewport(1440, 900);
    cy.visitApp('/admin?tab=tables', { campId: scenario.campId });
    cy.getByTestId('admin-lock-toggle').filter(':visible').click();
    cy.getByTestId('rotation-open-wizard').click();
    createFirstTable();
    cy.getByTestId('rotation-generate').click();
    cy.dbDocsUntil<Table>('rotationTables', (rows) => rows.length === 1).then(([first]) => {
      cy.getByTestId('rotation-generate').should('not.exist');
      cy.getByTestId('rotation-open-wizard').click();
      // 回到第 1 步而非停在最後一頁，並提示剩餘未排關卡
      cy.getByTestId('rotation-step-1').should('be.visible');
      cy.getByTestId('rotation-category-闖關').should('contain.text', '剩 1 關未排');
      cy.getByTestId('rotation-next').click();
      // 沿用隊數，但自動勾選未排的 plan(2)，取消勾選已排的 plan(0,1,3)
      cy.getByTestId('rotation-team-count').should('have.text', '6');
      cy.getByTestId('rotation-station-' + plan(2)).should('have.attr', 'data-state', 'checked');
      [0, 1, 3].forEach((n) => {
        cy.getByTestId('rotation-station-' + plan(n)).should('have.attr', 'data-state', 'unchecked');
      });
      cy.getByTestId('rotation-step-2').should('contain.text', '已排 Day 3');
      cy.getByTestId('rotation-next').click();
      cy.getByTestId('rotation-summary').should('contain.text', '每隊都會走完 1 關');
      cy.getByTestId('rotation-notes').should('contain.text', '原本的不會動');
      cy.getByTestId('rotation-advanced').click();
      cy.getByTestId('rotation-title').type('第二張').should('have.value', '第二張');
      cy.getByTestId('rotation-generate').click();
      cy.dbDocsUntil<Table>('rotationTables', (rows) => rows.length === 2).then((rows) => {
        expect(rows.find((t) => t.id === first.id)).to.deep.eq(first);
      });
      cy.getByTestId('rotation-active-title').should('contain.text', '第二張');
      // 全部 4 關都排過後再打開：顯示「已全排」，點「全部勾選」才啟用下一步
      cy.getByTestId('rotation-open-wizard').click();
      cy.getByTestId('rotation-category-闖關').should('contain.text', '已全排').click();
      cy.getByTestId('rotation-next').click();
      cy.getByTestId('rotation-next').should('be.disabled');
      cy.getByTestId('rotation-select-all-scheduled').click();
      cy.getByTestId('rotation-next').should('be.enabled');
    });
  });

  it('關卡全部取消就不能往下，換活動會重新帶入那個活動的關卡', () => {
    cy.viewport(1440, 900);
    cy.visitApp('/admin?tab=tables', { campId: scenario.campId });
    cy.getByTestId('admin-lock-toggle').filter(':visible').click();
    cy.getByTestId('rotation-open-wizard').click();
    cy.getByTestId('rotation-next').click();
    [0, 1, 2, 3].forEach((n) => cy.then(() => cy.getByTestId('rotation-station-' + plan(n)).click()));
    cy.getByTestId('rotation-next').should('be.disabled');
    cy.getByTestId('rotation-back').click();
    cy.getByTestId('rotation-category-晚會').click();
    cy.getByTestId('rotation-next').click();
    cy.getByTestId('rotation-step-2').should('contain.text', '營火').and('not.contain.text', '關卡1');
    cy.getByTestId('rotation-next').should('be.enabled');
  });
});
