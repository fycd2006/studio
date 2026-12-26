/**
 * 營隊流程表 (/schedule) 與闖關連動 E2E 測試
 *
 * 守的業務行為：
 *   1. 管理員解鎖後可新增、編輯、固定時間錨點並觸發衝突提示 (`schedule-conflict-summary`)，重載後仍保留。
 *   2. 組員視角只顯示時間與標題（不含地點、負責人、備註），且沒有解鎖切換鈕。
 *   3. 進行中的闖關時段，從首頁 `/` 會單次自動導向 `/admin?tab=tables`，
 *      關主預設 `station` 視角、非關主組員預設 `team` 視角，且返回 `/` 不會無限跳轉。
 *   4. 手機版 (390×844) 底部 dock 有 5 個分頁且 `timer` 置中、含 `mobile-dock-tab-schedule`，
 *      並可從右上選單與 `/plans` (`plans-props-link-mobile`) 進入道具總覽。
 */

import type { CampScenario } from '../../../plugins/firestore';

type FsValue =
  | { nullValue: null }
  | { booleanValue: boolean }
  | { integerValue: string }
  | { doubleValue: number }
  | { stringValue: string }
  | { arrayValue: { values?: FsValue[] } }
  | { mapValue: { fields: Record<string, FsValue> } };

function toFsValue(val: unknown): FsValue {
  if (val === null || val === undefined) return { nullValue: null };
  if (typeof val === 'boolean') return { booleanValue: val };
  if (typeof val === 'number') {
    return Number.isInteger(val) ? { integerValue: String(val) } : { doubleValue: val };
  }
  if (typeof val === 'string') return { stringValue: val };
  if (Array.isArray(val)) return { arrayValue: { values: val.map(toFsValue) } };
  const fields: Record<string, FsValue> = {};
  for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
    if (v !== undefined) fields[k] = toFsValue(v);
  }
  return { mapValue: { fields } };
}

function emulatorDocUrl(collection: string, docId: string): string {
  const host = String(Cypress.env('firestoreEmulatorHost') || '').trim();
  const projectId = String(Cypress.env('firebaseProjectId') || 'camp-plan-studio-test').trim();
  if (!host) {
    throw new Error('firestoreEmulatorHost 未設定，禁止連向非 emulator 資料庫');
  }
  return `http://${host}/v1/projects/${projectId}/databases/(default)/documents/${collection}/${encodeURIComponent(docId)}`;
}

function seedScheduleDoc(campId: string, data: Record<string, unknown>) {
  const fields: Record<string, FsValue> = {};
  for (const [k, v] of Object.entries(data)) {
    if (v !== undefined) fields[k] = toFsValue(v);
  }
  return cy
    .request({
      method: 'PATCH',
      url: emulatorDocUrl('campSchedules', campId),
      headers: { Authorization: 'Bearer owner' },
      body: { fields },
    })
    .its('status')
    .should('eq', 200);
}

function deleteScheduleDoc(campId: string) {
  return cy
    .request({
      method: 'DELETE',
      url: emulatorDocUrl('campSchedules', campId),
      headers: { Authorization: 'Bearer owner' },
      failOnStatusCode: false,
    })
    .its('status')
    .should('be.oneOf', [200, 404]);
}

function getScheduleDoc(campId: string) {
  return cy.request({
    method: 'GET',
    url: emulatorDocUrl('campSchedules', campId),
    headers: { Authorization: 'Bearer owner' },
    failOnStatusCode: false,
  });
}

function isoToday(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function nowMinutesOfDay(): number {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes();
}

describe('營隊流程表與闖關連動', () => {
  let scenario: CampScenario;

  beforeEach(() => {
    cy.resetDb();
    cy.clearCookies();
    cy.setupCampScenario({ campName: 'E2E 流程營隊' }).then((s) => {
      scenario = s;
      deleteScheduleDoc(s.campId);
    });
  });

  afterEach(() => {
    if (scenario?.campId) {
      deleteScheduleDoc(scenario.campId);
      cy.cleanupCampScenario(scenario.scenarioId);
    }
  });

  it('管理員解鎖後新增時段、固定錨點觸發衝突提示，重載後仍保留', () => {
    const today = isoToday();
    cy.viewport(1280, 800);
    seedScheduleDoc(scenario.campId, {
      campId: scenario.campId,
      ownerId: 'e2e-admin',
      campNotes: '營期共通提醒',
      updatedAt: Date.now(),
      days: [
        {
          id: 'day-1',
          phase: 'camp',
          label: 'Day 1',
          campDayKey: 'Day 1',
          date: today,
          slots: [
            {
              id: 'slot-1',
              startMinutes: 540, // 09:00
              durationMinutes: 30,
              isPinned: false,
              isFlexible: false,
              title: '始業式',
              assignee: '總召',
              location: '大禮堂',
              remarks: '集合準時',
              color: 'ceremony',
            },
            {
              id: 'slot-2',
              startMinutes: 570, // 09:30
              durationMinutes: 30,
              isPinned: false,
              isFlexible: false,
              title: '破冰活動',
              assignee: '活動長',
              location: '操場',
              remarks: '準備哨子',
              color: 'activity',
            },
          ],
        },
      ],
    });

    cy.loginAs('admin');
    cy.visitApp('/schedule', { campId: scenario.campId });

    // 預設鎖定，應先顯示精簡/唯讀編輯器且未解鎖
    cy.getByTestId('schedule-lock-toggle').should('be.visible').click();
    cy.getByTestId('schedule-admin-editor').should('be.visible');

    // 新增一個時段並確認寫入
    cy.getByTestId('schedule-add-slot-btn').click();
    cy.get('[data-testid^="schedule-row-"]').should('have.length', 3);

    // 固定第二列為錨點，再把第一列加 5 分鐘以觸發 pinned_collision
    cy.getByTestId('schedule-row-slot-2')
      .find('button[aria-label="固定錨點"]')
      .click()
      .should('have.attr', 'aria-pressed', 'true');

    cy.getByTestId('schedule-row-slot-1')
      .find('button[aria-label="加 5 分"]')
      .click();

    cy.getByTestId('schedule-conflict-summary').should('be.visible').and('contain.text', '衝突');

    // 等 debounce 寫入 Firestore emulator
    cy.wait(1000);
    getScheduleDoc(scenario.campId).then((res) => {
      expect(res.status).to.eq(200);
      const raw = JSON.stringify(res.body);
      expect(raw).to.include('始業式');
      expect(raw).to.include('slot-2');
    });

    // 重載驗證持久化
    cy.reload();
    cy.getByTestId('schedule-conflict-summary').should('be.visible');
    cy.get('[data-testid^="schedule-row-"]').should('have.length', 3);
  });

  it('組員視角僅顯示時間與標題（不含地點／負責人／備註），且無解鎖按鈕', () => {
    const today = isoToday();
    cy.viewport(1280, 800);
    seedScheduleDoc(scenario.campId, {
      campId: scenario.campId,
      ownerId: 'e2e-admin',
      campNotes: '機密備註-組員不應看到',
      updatedAt: Date.now(),
      days: [
        {
          id: 'day-1',
          phase: 'camp',
          label: 'Day 1',
          campDayKey: 'Day 1',
          date: today,
          slots: [
            {
              id: 'slot-1',
              startMinutes: 540,
              durationMinutes: 45,
              title: '科學闖關開幕',
              assignee: '王大明負責人',
              location: '綜合科館祕密教室',
              remarks: '隱藏備註內容XYZ',
              color: 'teaching',
            },
          ],
        },
      ],
    });

    cy.loginAs('crew');
    cy.visitApp('/schedule', { campId: scenario.campId });

    cy.getByTestId('schedule-crew-view').should('be.visible');
    cy.getByTestId('schedule-lock-toggle').should('not.exist');
    cy.getByTestId('schedule-crew-slot-slot-1')
      .should('contain.text', '09:00')
      .and('contain.text', '09:45')
      .and('contain.text', '科學闖關開幕')
      .and('not.contain.text', '王大明負責人')
      .and('not.contain.text', '綜合科館祕密教室')
      .and('not.contain.text', '隱藏備註內容XYZ');
    cy.get('body').should('not.contain.text', '機密備註-組員不應看到');
  });

  it('進行中闖關時段：非關主組員從 / 單次自動導向 /admin?tab=tables 並預設 team 視角', () => {
    const today = isoToday();
    const start = Math.max(0, Math.min(1380, nowMinutesOfDay() - 5));

    cy.viewport(390, 844);
    cy.task('db:patchDoc', {
      collection: 'rotationTables',
      id: 'rt-nonhost',
      data: {
        id: 'rt-nonhost',
        campId: scenario.campId,
        ownerId: 'e2e-admin',
        title: '大地遊戲',
        day: 'Day 1',
        scheduleSlotId: 'rot-slot-1',
        stations: [
          {
            id: 'st-1',
            name: '關卡一',
            location: '操場',
            lead: '其他人',
            assistant: '',
            leadAssignees: [{ name: '其他人', uid: 'other-uid' }],
            assistantAssignees: [],
          },
        ],
        rounds: [{ cells: ['第1小隊 vs 第2小隊'] }],
        teamOrders: [
          { id: 't1', name: '第1小隊', stations: ['st-1'] },
          { id: 't2', name: '第2小隊', stations: ['st-1'] },
        ],
      },
    });
    seedScheduleDoc(scenario.campId, {
      campId: scenario.campId,
      ownerId: 'e2e-admin',
      campNotes: '',
      updatedAt: Date.now(),
      days: [
        {
          id: 'day-1',
          phase: 'camp',
          label: 'Day 1',
          campDayKey: 'Day 1',
          date: today,
          slots: [
            {
              id: 'rot-slot-1',
              startMinutes: start,
              durationMinutes: 60,
              title: '大地遊戲',
              assignee: '',
              location: '',
              remarks: '',
              color: 'activity',
              rotation: {
                isRotation: true,
                linkedTableId: 'rt-nonhost',
                roundMinutes: 10,
                whistleRule: '兩短哨換關',
              },
            },
          ],
        },
      ],
    });

    cy.loginAs('crew');
    cy.visitApp('/', { campId: scenario.campId });

    cy.location('pathname', { timeout: 15000 }).should('eq', '/admin');
    cy.location('search').should('include', 'tab=tables');
    cy.get('[role="group"][aria-label="闖關表視圖"]')
      .contains('button', '小隊行程')
      .should('have.attr', 'aria-pressed', 'true');

    // 再回到首頁不可再次自動跳轉（防無限導向）
    cy.visitApp('/', { campId: scenario.campId });
    cy.wait(1000);
    cy.location('pathname').should('eq', '/');
  });

  it('進行中闖關時段：關主從 / 單次自動導向 /admin?tab=tables 並預設 station 視角', () => {
    const today = isoToday();
    const start = Math.max(0, Math.min(1380, nowMinutesOfDay() - 5));

    cy.viewport(390, 844);
    cy.task('db:patchDoc', {
      collection: 'rotationTables',
      id: 'rt-host',
      data: {
        id: 'rt-host',
        campId: scenario.campId,
        ownerId: 'e2e-admin',
        title: '科學闖關',
        day: 'Day 1',
        scheduleSlotId: 'rot-slot-host',
        stations: [
          {
            id: 'st-host',
            name: '電磁鐵關',
            location: '綜合科館',
            lead: 'e2e-crew',
            assistant: '',
            leadAssignees: [{ name: 'e2e-crew', uid: 'e2e-crew' }],
            assistantAssignees: [],
          },
        ],
        rounds: [{ cells: ['第1小隊 vs 第2小隊'] }],
        teamOrders: [
          { id: 't1', name: '第1小隊', stations: ['st-host'] },
          { id: 't2', name: '第2小隊', stations: ['st-host'] },
        ],
      },
    });
    seedScheduleDoc(scenario.campId, {
      campId: scenario.campId,
      ownerId: 'e2e-admin',
      campNotes: '',
      updatedAt: Date.now(),
      days: [
        {
          id: 'day-1',
          phase: 'camp',
          label: 'Day 1',
          campDayKey: 'Day 1',
          date: today,
          slots: [
            {
              id: 'rot-slot-host',
              startMinutes: start,
              durationMinutes: 60,
              title: '科學闖關',
              assignee: '',
              location: '',
              remarks: '',
              color: 'teaching',
              rotation: {
                isRotation: true,
                linkedTableId: 'rt-host',
                roundMinutes: 15,
              },
            },
          ],
        },
      ],
    });

    cy.loginAs('crew');
    cy.visitApp('/', { campId: scenario.campId });

    cy.location('pathname', { timeout: 15000 }).should('eq', '/admin');
    cy.location('search').should('include', 'tab=tables');
    cy.get('[role="group"][aria-label="闖關表視圖"]')
      .contains('button', '關主視圖')
      .should('have.attr', 'aria-pressed', 'true');
  });

  it('手機版 (390×844)：底部 dock 含 5 頁且 timer 置中，道具可從選單與 /plans 進入', () => {
    cy.viewport(390, 844);
    cy.loginAs('crew');
    cy.visitApp('/plans', { campId: scenario.campId });

    // 底部 dock 5 格，順序為 home / plans / timer(置中) / schedule / tables
    cy.getByTestId('mobile-dock')
      .find('nav a[data-testid^="mobile-dock-tab-"]')
      .should('have.length', 5)
      .then(($links) => {
        const ids = $links.toArray().map((el) => el.getAttribute('data-testid'));
        expect(ids).to.deep.eq([
          'mobile-dock-tab-home',
          'mobile-dock-tab-plans',
          'mobile-dock-tab-timer',
          'mobile-dock-tab-schedule',
          'mobile-dock-tab-tables',
        ]);
      });

    // 右上角選單可點道具總覽
    cy.get('button[aria-label="System Menu"]:visible').click();
    cy.get('[role="dialog"]')
      .should('be.visible')
      .contains('a', '道具總覽')
      .should('be.visible')
      .and('have.attr', 'href', '/admin?tab=props');
    cy.get('button[aria-label="關閉選單"]').click();

    // /plans 手機版也有道具總覽捷徑
    cy.getByTestId('plans-props-link-mobile')
      .should('be.visible')
      .and('have.attr', 'href', '/admin?tab=props')
      .click();
    cy.location('pathname').should('eq', '/admin');
    cy.location('search').should('include', 'tab=props');
  });
});
