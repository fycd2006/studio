import type { CampScenario } from '../../../plugins/firestore';

/**
 * 用連結打開教案，但它不在目前選定的營隊裡。
 *
 * 守的是「教案明明還在，畫面卻說找不到」：網站只訂閱目前營隊的教案，所以別的
 * 營隊的連結要先切過去；進不去或真的沒了，才說明原因，不能一直播載入動畫。
 */
const OWN = '主營隊的教案';
const OTHER = '別的營隊的教案';
const LOCKED = '鎖定營隊的教案';

describe('用連結打開教案', () => {
  let scenario: CampScenario;

  beforeEach(() => {
    cy.resetDb();
    cy.clearCookies();
    cy.setupCampScenario({
      campName: 'E2E 主營隊',
      plans: [{ activityName: OWN, groupId: 'activity' }],
      extraCamps: [
        { name: 'E2E 另一個營隊', planNames: [OTHER] },
        { name: 'E2E 鎖定的營隊', isLocked: true, planNames: [LOCKED] },
      ],
    }).then((created) => { scenario = created; });
  });

  afterEach(() => {
    cy.visit('/plans');
    cy.location('pathname').should('eq', '/plans');
    cy.cleanupCampScenario(scenario.scenarioId);
  });

  const activeCampShouldBe = (index: number) =>
    cy.window().its('localStorage').invoke('getItem', 'activeCampId')
      .should('eq', scenario.camps[index].id);

  it('教案在另一個營隊：切過去並打開，總覽也停在那個營隊', () => {
    const [main, other] = scenario.camps;
    cy.loginAs('crew');
    cy.visitApp(`/plans/${other.planIds[0]}`, { campId: main.id });

    cy.getByTestId('editor-title-input').should('have.value', OTHER);
    cy.toastText().should('include', other.name);
    activeCampShouldBe(1);

    cy.visit('/plans');
    cy.contains(OTHER).should('be.visible');
    cy.contains(OWN).should('not.exist');
  });

  it('營隊已鎖定：crew 看不到內容也不切換，admin 打得開', () => {
    const [main, , locked] = scenario.camps;
    cy.loginAs('crew');
    cy.visitApp(`/plans/${locked.planIds[0]}`, { campId: main.id });

    cy.getByTestId('editor-plan-locked').should('be.visible');
    cy.getByTestId('logo-loader').should('not.exist');
    cy.getByTestId('editor-title-input').should('not.exist');
    // 鎖定的營隊不會出現在 crew 的清單，這裡也不透露名稱
    cy.get('body').should('not.contain.text', locked.name).and('not.contain.text', LOCKED);
    activeCampShouldBe(0);

    cy.loginAs('admin');
    cy.visitApp(`/plans/${locked.planIds[0]}`, { campId: main.id });
    cy.getByTestId('editor-title-input').should('have.value', LOCKED);
  });

  it('教案不存在：說找不到，並能回到原本營隊的總覽', () => {
    cy.loginAs('admin');
    cy.visitApp('/plans/no-such-plan', { campId: scenario.campId });

    cy.getByTestId('editor-plan-not-found').should('be.visible').and('contain.text', '找不到這份教案');
    cy.getByTestId('logo-loader').should('not.exist');
    activeCampShouldBe(0);

    cy.getByTestId('editor-plan-back').click();
    cy.location('pathname').should('eq', '/plans');
    cy.contains(OWN).should('be.visible');
  });
});
