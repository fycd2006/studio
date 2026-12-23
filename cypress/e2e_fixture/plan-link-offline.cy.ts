import type { CampScenario } from '../plugins/firestore';

/**
 * 沒有網路時打開這台裝置沒存過的教案：不能說「找不到」，教案其實還在。
 * 放在 e2e_fixture 是因為要擋掉往 Firestore 的連線。
 */
describe('沒有網路時打開教案連結', () => {
  let scenario: CampScenario;

  beforeEach(() => {
    cy.resetDb();
    cy.clearCookies();
    cy.setupCampScenario({
      campName: 'E2E 主營隊',
      plans: [{ activityName: '主營隊的教案', groupId: 'activity' }],
      extraCamps: [{ name: 'E2E 另一個營隊', planNames: ['別的營隊的教案'] }],
    }).then((created) => { scenario = created; });
  });

  afterEach(() => {
    cy.visit('/plans');
    cy.location('pathname').should('eq', '/plans');
    cy.cleanupCampScenario(scenario.scenarioId);
  });

  it('說明連不上網路，不說找不到；恢復後按重試就打開', () => {
    let offline = false;
    const [main, other] = scenario.camps;
    cy.loginAs('crew');
    cy.visitApp('/plans', { campId: main.id });
    cy.contains('主營隊的教案').should('be.visible');

    cy.intercept({ url: /:8080\/google\.firestore/ }, (req) => (offline ? req.destroy() : req.continue()))
      .then(() => { offline = true; });
    // 不能用 cy.visit：重新載入會連營隊清單都拿不到，走不到這一頁
    cy.window().then((win) => {
      (win as unknown as { next: { router: { push: (url: string) => void } } }).next.router.push(`/plans/${other.planIds[0]}`);
    });

    cy.getByTestId('editor-plan-offline', { timeout: 30000 }).should('be.visible').and('contain.text', '連不上網路');
    cy.getByTestId('editor-plan-not-found').should('not.exist');

    cy.then(() => { offline = false; });
    cy.getByTestId('editor-plan-retry').click();
    cy.getByTestId('editor-title-input').should('have.value', '別的營隊的教案');
  });
});
