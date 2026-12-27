/**
 * 流程表存不進雲端時：不能說成功，也不能把打好的字弄丟。
 * 放在 e2e_fixture 是因為要擋掉往 Firestore 的寫入。
 */

import type { CampScenario } from '../plugins/firestore';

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


const slot = (
  id: string,
  startMinutes: number,
  durationMinutes: number | null,
  title: string,
  extra: Record<string, unknown> = {},
) => ({
  id,
  startMinutes,
  durationMinutes,
  isPinned: false,
  isFlexible: false,
  title,
  assignee: '',
  location: '',
  remarks: '',
  color: 'none',
  ...extra,
});

const cell = (rowIndex: number, column: string) =>
  cy.get(`[data-schedule-cell="${rowIndex}:${column}"]`);

/** 等到資料庫真的出現預期內容 */
const expectSaved = (campId: string, check: (raw: string) => boolean, tries = 12): void => {
  getScheduleDoc(campId).then((res) => {
    if (check(JSON.stringify(res.body))) return;
    expect(tries, '流程已寫入資料庫').to.be.greaterThan(0);
    cy.wait(400);
    expectSaved(campId, check, tries - 1);
  });
};


const seedDoc = (campId: string) =>
  seedScheduleDoc(campId, {
    campId,
    ownerId: 'e2e-admin',
    campNotes: '集合前十分鐘到位',
    updatedAt: Date.now(),
    days: [
      {
        id: 'day-1',
        phase: 'camp',
        label: 'Day 1',
        campDayKey: 'Day 1',
        date: isoToday(),
        venue: '主場地大禮堂',
        slots: [
          slot('s1', 540, 30, '報到', { location: '校門口', assignee: '接待組', remarks: '帶名冊' }),
          slot('s2', 570, 60, '始業式', { assignee: '總召' }),
          slot('s3', 630, 60, '破冰活動'),
        ],
      },
      { id: 'day-2', phase: 'camp', label: 'Day 2', campDayKey: 'Day 2', slots: [slot('x1', 540, 30, '晨操')] },
    ],
  });

describe('流程表存檔失敗', () => {
  let scenario: CampScenario;
  let blocked = false;

  beforeEach(() => {
    blocked = false;
    cy.viewport(1280, 800);
    cy.resetDb();
    cy.clearCookies();
    cy.setupCampScenario({ campName: 'E2E 存檔失敗' }).then((s) => {
      scenario = s;
      seedDoc(s.campId);
    });
    cy.intercept({ method: 'POST', url: /documents:commit/ }, (req) => {
      if (!blocked) return req.continue();
      req.reply({ statusCode: 403, body: { error: { code: 403, status: 'PERMISSION_DENIED', message: 'blocked' } } });
    }).as('commit');
    cy.loginAs('admin');
    cy.then(() => cy.visitApp('/schedule', { campId: scenario.campId }));
    cy.getByTestId('schedule-lock-toggle').filter(':visible').first().click();
    cell(0, 'title').should('have.value', '報到');
  });

  afterEach(() => {
    blocked = false;
    if (scenario?.campId) {
      deleteScheduleDoc(scenario.campId);
      cy.cleanupCampScenario(scenario.scenarioId);
    }
  });

  it('打字存不進去會保留，重新整理也還在，按重試就存好', () => {
    cy.then(() => { blocked = true; });
    cell(0, 'remarks').focus().type('{moveToEnd}和筆');
    cy.getByTestId('schedule-sync-error').should('be.visible');
    cell(0, 'remarks').should('have.value', '帶名冊和筆');
    cy.getByTestId('schedule-retry-sync-btn').should('be.visible');

    cy.visitApp('/schedule', { campId: scenario.campId });
    cy.getByTestId('schedule-lock-toggle').filter(':visible').first().click();
    cell(0, 'remarks').should('have.value', '帶名冊和筆');
    cy.getByTestId('schedule-retry-sync-btn').should('be.visible');

    cy.then(() => { blocked = false; });
    cy.getByTestId('schedule-retry-sync-btn').click();
    cy.getByTestId('schedule-sync-error').should('not.exist');
    expectSaved(scenario.campId, (raw) => raw.includes('帶名冊和筆'));
  });

  it('新增一天、搬到別天失敗時說失敗，畫面回到原樣，沒有按了沒反應的重試', () => {
    cy.then(() => { blocked = true; });
    cy.getByTestId('schedule-add-day-btn').click();
    cy.toastText().should('contain', '失敗');
    cy.get('[data-testid^="schedule-day-pill-"]').should('have.length', 2);
    cy.getByTestId('schedule-retry-sync-btn').should('not.exist');

    cy.getByTestId('schedule-row-s3').find('[aria-label="詳細編輯"]').click();
    cy.getByTestId('schedule-add-more').click();
    cy.getByTestId('schedule-slot-sheet').find('select').last().select('day-2');
    cy.getByTestId('schedule-slot-sheet').contains('button', /^\s*移動\s*$/).click();
    cy.toastText().should('contain', '搬移失敗');
    cell(2, 'title').should('have.value', '破冰活動');
    cy.getByTestId('schedule-undo-btn').should('be.disabled');

    cy.then(() => { blocked = false; });
    cy.getByTestId('schedule-row-s3').find('[aria-label="詳細編輯"]').click();
    cy.getByTestId('schedule-add-more').click();
    cy.getByTestId('schedule-slot-sheet').find('select').last().select('day-2');
    cy.getByTestId('schedule-slot-sheet').contains('button', /^\s*移動\s*$/).click();
    cy.toastText().should('contain', '已移動');
    cy.getByTestId('schedule-row-s3').should('not.exist');
    cy.getByTestId('schedule-sync-error').should('not.exist');
  });
});
