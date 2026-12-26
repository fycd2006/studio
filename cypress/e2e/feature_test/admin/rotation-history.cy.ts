import type { CampScenario } from '../../../plugins/firestore';

type Table = { id: string; title: string; stations: Array<{location: string}> };

describe('管理員的輪站表與協作復原', () => {
  let scenario: CampScenario;
  beforeEach(() => {
    cy.resetDb();
    cy.clearCookies();
    cy.setupCampScenario({
      plans: [1,2,3].map(n => ({ scheduledName: '大地遊戲', activityName: '活動' + n, location: '地點' + n })),
    }).then(s => { scenario = s; });
    cy.loginAs('admin');
  });
  afterEach(() => {
    cy.visit('/plans');
    cy.location('pathname').should('eq', '/plans');
    cy.cleanupCampScenario(scenario.scenarioId);
  });

  it('產生輪站表並同步地點，復原和重做都不影響另一位管理員新增的表', () => {
    cy.viewport(1440, 900);
    cy.visitApp('/admin?tab=tables', { campId: scenario.campId });
    cy.getByTestId('admin-lock-toggle').filter(':visible').click();
    cy.getByTestId('rotation-open-wizard').click();
    cy.getByTestId('rotation-next').click();
    const location = '操場東側';
    cy.getByTestId('rotation-edit-' + scenario.planIds[0]).click();
    cy.getByTestId('rotation-location-' + scenario.planIds[0]).clear().type(location).should('have.value', location);
    cy.getByTestId('rotation-next').click();
    cy.getByTestId('rotation-sync-plans').should('have.attr', 'data-state', 'checked');
    cy.getByTestId('rotation-generate').click();
    cy.toastText().should('include', '闖關表排好了');
    cy.dbDocs<{ id: string; location: string }>('lessonPlans').then(plans => {
      expect(plans.find(p => p.id === scenario.planIds[0])?.location).to.eq(location);
    });
    let generated: Table;
    const other = 'collaborator';
    cy.dbDocs<Table>('rotationTables').then(tables => {
      expect(tables).to.have.length(1);
      generated = tables[0];
      expect(generated.stations.some(s => s.location === location)).to.eq(true);
      cy.task('db:patchDoc', { collection: 'rotationTables', id: other,
        data: { ...generated, id: other, title: '協作者新增的表' } });
    });
    cy.getByTestId('rotation-tab-' + other).should('be.visible');
    cy.getByTestId('admin-export-trigger').filter(':visible').click();
    cy.getByTestId('rotation-undo').click();
    cy.dbDocsUntil<Table>('rotationTables', rows => rows.length === 1 && rows[0].id === other);
    cy.getByTestId('rotation-active-title').should('contain.text','協作者新增的表');
    cy.getByTestId('admin-export-trigger').filter(':visible').click();
    cy.getByTestId('rotation-redo').click();
    cy.dbDocsUntil<Table>('rotationTables', rows =>
      rows.length === 2 && rows.some(t => t.id === generated.id) && rows.some(t => t.id === other));
    cy.reload();
    cy.getByTestId('rotation-tab-' + other).should('be.visible');
    cy.then(() => cy.getByTestId('rotation-tab-' + generated.id).should('be.visible'));
  });
});
