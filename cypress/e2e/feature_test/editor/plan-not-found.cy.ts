/**
 * 打開不存在的教案：先跟伺服器確認，確認完就停止載入動畫。
 * 守的是「一直播載入動畫，使用者不知道教案已經沒了」。
 */
describe('找不到教案', () => {
  beforeEach(() => {
    cy.resetDb();
  });

  it('不存在的教案顯示找不到，不再播放載入動畫，並能回到總覽', () => {
    cy.setupCampScenario({
      campName: 'E2E 找不到教案',
      plans: [{ activityName: '存在的教案', groupId: 'activity' }],
    }).then(() => {
      cy.loginAs('admin');
      cy.visit('/plans/no-such-plan');
      cy.getByTestId('editor-plan-not-found').should('be.visible');
      cy.getByTestId('logo-loader').should('not.exist');
      cy.contains('button', '返回教案總覽').click();
      cy.location('pathname').should('eq', '/plans');
    });
  });
});
