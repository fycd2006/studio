import type { CampScenario } from '../../../plugins/firestore';

/**
 * 隊輔的小隊行程：打開第一眼就是「現在要去哪個地點」，換輪時自動換成下一個地點；
 * 日期預設營期當天，那天沒有表時直接告訴隊輔哪一天有。
 */
const LOCATIONS = ['操場', '綜合科館 B1 演講廳', ''];
const stations = LOCATIONS.map((location, i) => ({
  id: `s${i}`, name: `關卡${i + 1}`, location, lead: `主${i + 1}`, assistant: `副${i + 1}`,
}));
const table = (campId: string, day: string) => ({
  id: 'team-table', campId, ownerId: 'e2e-admin', title: '大地遊戲', day, stations,
  rounds: [
    { cells: ['第1小隊 vs 第2小隊', '', ''] },
    { cells: ['', '第1小隊 vs 第2小隊', ''] },
    { cells: ['', '', '第1小隊 vs 第2小隊'] },
  ],
  teamOrders: ['第1小隊', '第2小隊'].map((name, i) => ({ id: `t${i + 1}`, name, stations: ['s0', 's1', 's2'] })),
});
const isoDay = (offset: number) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

describe('小隊行程', () => {
  let scenario: CampScenario;
  const patchCamp = (data: Record<string, unknown>) =>
    cy.then(() => cy.task('db:patchDoc', { collection: 'camps', id: scenario.campId, data }));
  const seedTable = (day: string) =>
    cy.then(() => cy.task('db:patchDoc', {
      collection: 'rotationTables', id: 'team-table', data: table(scenario.campId, day),
    }));

  beforeEach(() => {
    cy.resetDb();
    cy.clearCookies();
    cy.viewport(390, 844);
    cy.setupCampScenario({ campName: '行程營隊' }).then((s) => { scenario = s; });
    cy.loginAs('crew');
  });
  afterEach(() => cy.cleanupCampScenario(scenario.scenarioId));

  it('地點是最大的字，管理員換輪後畫面自動換成下一個地點', () => {
    seedTable('Day 1');
    cy.visitApp('/admin?tab=tables', { campId: scenario.campId });
    cy.contains('button', '第1小隊').click();

    cy.getByTestId('team-now-headline').should('have.text', '操場');
    cy.getByTestId('team-now').should('contain.text', '關卡1').and('contain.text', '對手 2隊').and('contain.text', '主1');
    cy.getByTestId('team-stop-1').should('contain.text', '下一輪').and('contain.text', '綜合科館 B1 演講廳');
    cy.getByTestId('team-done-toggle').should('not.exist');

    patchCamp({ activeRoundIndex: 1 });
    cy.getByTestId('team-now-headline').should('have.text', '綜合科館 B1 演講廳');
    // 走過的收起來，按了才看得到
    cy.getByTestId('team-stop-0').should('not.exist');
    cy.getByTestId('team-done-toggle').click();
    cy.getByTestId('team-stop-0').should('contain.text', '操場');

    // 地點沒填時用關卡名頂上，並標明地點待填
    cy.getByTestId('team-stop-2').should('contain.text', '關卡3').and('contain.text', '地點待填');
    cy.getByTestId('team-stop-2').should('not.contain.text', '主3').click();
    cy.getByTestId('team-stop-2').should('contain.text', '主3');
  });

  it('營期中預設看今天；今天沒有表就列出哪一天有，按了直接過去', () => {
    // 昨天開營，今天是 Day 2；表在 Day 3
    patchCamp({ campStartDate: isoDay(-1), campEndDate: isoDay(2) });
    seedTable('Day 3');
    cy.visitApp('/admin?tab=tables', { campId: scenario.campId });

    cy.contains('Day 2 沒有闖關表').should('be.visible');
    cy.getByTestId('rotation-days-with-tables').contains('button', 'Day 3').click();
    cy.contains('button', '第1小隊').click();
    cy.getByTestId('team-now-headline').should('have.text', '操場');

    // 手動選過的日期，當天重新整理還在
    cy.reload();
    cy.getByTestId('team-now-headline').should('have.text', '操場');
  });
});
