/**
 * Android App 的更新提醒
 *
 * 守的業務行為：手機上的 App 太舊、一定要重裝時，使用者按一下就能下載新版；
 * 只有網站更新時不能叫人重裝。
 *
 * 放在 e2e_fixture/ 是因為它偽造平台：Cypress 開不了 Capacitor 的 App，
 * 這裡用 `onBeforeLoad` 放一個假的 androidBridge，並假造 GitHub 的回應。
 * 測不到的部分要用真手機確認：按下載會不會交給瀏覽器、裝完版本有沒有變。
 */
import type { CampScenario } from '../plugins/firestore';
import { ANDROID_SHELL_VERSION } from '../../src/lib/apk-update';

const insideApp = (version: string) => (win: Cypress.AUTWindow) => {
  Object.assign(win, {
    androidBridge: {},
    Capacitor: {
      PluginHeaders: [{ name: 'App', methods: [
        { name: 'getInfo', rtype: 'promise' },
        { name: 'addListener', rtype: 'callback' },
        { name: 'removeListener', rtype: 'callback' },
      ] }],
      nativePromise: cy.stub().as('getInfo').resolves({ name: 'CD CAMP', id: 'tw.edu.ntut.cdcamp', build: '1', version }),
      nativeCallback: () => 'listener',
    },
  });
};

describe('Android App 更新提醒', () => {
  let scenario: CampScenario;

  beforeEach(() => {
    cy.viewport(390, 844);
    cy.resetDb();
    cy.clearCookies();
    cy.setupCampScenario({ plans: [{ scheduledName: '晚會', activityName: '營火' }] }).then((s) => { scenario = s; });
    cy.loginAs('crew');
    cy.intercept('GET', 'https://api.github.com/repos/**/releases/latest', {
      body: { tag_name: 'v99.0.0', assets: [{ name: 'NTUT-CD-Camp-android.apk' }] },
    }).as('release');
  });
  afterEach(() => cy.cleanupCampScenario(scenario.scenarioId));

  const visit = (path: string, version: string) =>
    cy.visitApp(path, { campId: scenario.campId, role: 'crew', onBeforeLoad: insideApp(version) });

  it('舊版 App 會看到更新，按下去接著說明怎麼安裝；按稍後就不再跳，設定頁還找得到', () => {
    visit('/', '2.6.1');
    cy.getByTestId('apk-update-prompt').should('be.visible').and('contain.text', 'v99.0.0');
    // 只擋掉離開測試頁，點擊本身照常發生
    cy.getByTestId('apk-update-download')
      .should('have.attr', 'href').and('match', /releases\/latest\/download\/.+\.apk$/);
    cy.getByTestId('apk-update-download').should('not.have.attr', 'download');
    cy.document().then((doc) => doc.addEventListener('click', (e) => e.preventDefault(), { once: true }));
    cy.getByTestId('apk-update-download').click();
    cy.getByTestId('apk-update-prompt').should('contain.text', '點開檔案安裝').and('contain.text', '重新下載');

    cy.getByTestId('apk-update-prompt').find('[aria-label="稍後再說"]').click();
    cy.getByTestId('apk-update-prompt').should('not.exist');

    visit('/settings', '2.6.1');
    cy.getByTestId('settings-mobile-apk-download')
      .should('be.visible').and('contain.text', '更新 Android App').and('contain.text', 'v99.0.0');
    cy.getByTestId('apk-update-prompt').should('not.exist');
  });

  it('App 本身是新的就不提醒，也不去查 GitHub', () => {
    visit('/settings', ANDROID_SHELL_VERSION);
    cy.contains('button', '登出系統').should('be.visible');
    cy.get('@getInfo').should('have.been.calledWith', 'App', 'getInfo');
    cy.getByTestId('settings-mobile-apk-download').should('not.exist');
    cy.getByTestId('apk-update-prompt').should('not.exist');
    cy.get('@release.all').should('have.length', 0);

    visit('/settings?tab=preferences', ANDROID_SHELL_VERSION);
    cy.getByTestId('settings-android-apk').should('contain.text', '目前已使用 App');
  });
});
