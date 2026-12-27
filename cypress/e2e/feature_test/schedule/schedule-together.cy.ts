/**
 * 兩個人同時編輯同一份流程，以及組員匯出的內容
 *
 * 守的業務行為：
 *   1. 我正在打字時別人也存檔，兩邊的修改都要留下；復原只收回自己的修改。
 *   2. 組員匯出的檔案只有畫面上看得到的時間與項目。
 */

import * as XLSX from 'xlsx';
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

/** 另一位總召存檔：讀目前的雲端版本、改一處、寫回去 */
const otherPersonEdits = (campId: string, from: string, to: string) =>
  getScheduleDoc(campId).then((res) => {
    const text = JSON.stringify(res.body.fields);
    expect(text).to.contain(from);
    const fields = JSON.parse(text.split(from).join(to));
    fields.updatedAt = { integerValue: String(Date.now()) };
    return cy.request({
      method: 'PATCH',
      url: emulatorDocUrl('campSchedules', campId),
      headers: { Authorization: 'Bearer owner' },
      body: { fields },
    });
  });

describe('兩人同時編輯流程', () => {
  let scenario: CampScenario;

  beforeEach(() => {
    cy.viewport(1280, 800);
    cy.resetDb();
    cy.clearCookies();
    cy.setupCampScenario({ campName: 'E2E 同時編輯' }).then((s) => {
      scenario = s;
      seedDoc(s.campId);
    });
  });

  afterEach(() => {
    if (scenario?.campId) {
      deleteScheduleDoc(scenario.campId);
      cy.cleanupCampScenario(scenario.scenarioId);
    }
  });

  it('我改時間、對方改項目名稱，兩邊都留下；復原只收回我的', () => {
    cy.loginAs('admin');
    cy.visitApp('/schedule', { campId: scenario.campId });
    cy.getByTestId('schedule-lock-toggle').filter(':visible').first().click();
    cell(2, 'title').should('have.value', '破冰活動');

    // 對方先改，我馬上接著改，不等畫面更新
    otherPersonEdits(scenario.campId, '破冰活動', '破冰大風吹');
    cell(1, 'time').clear().type('940{enter}');
    cell(2, 'title').should('have.value', '破冰大風吹');
    cell(2, 'time').should('have.value', '10:40');
    expectSaved(scenario.campId, (raw) => raw.includes('破冰大風吹') && raw.includes('"580"') && raw.includes('"640"'));

    // 我停在備註格打到一半，對方改別格：我的字與游標都不受影響
    cell(0, 'remarks').focus().type('{moveToEnd}和筆', { delay: 60 });
    otherPersonEdits(scenario.campId, '總召', '副總召');
    cell(0, 'remarks').type('、膠帶', { delay: 120 });
    cell(0, 'remarks').should('have.focus').and('have.value', '帶名冊和筆、膠帶');
    cell(1, 'assignee').should('have.value', '副總召');
    expectSaved(scenario.campId, (raw) => raw.includes('帶名冊和筆、膠帶') && raw.includes('副總召'));

    // 復原到底：我的都收回，對方的還在
    cell(0, 'remarks').blur();
    cy.getByTestId('schedule-undo-btn').click();
    cy.getByTestId('schedule-undo-btn').click();
    cell(1, 'time').should('have.value', '09:30');
    cell(2, 'title').should('have.value', '破冰大風吹');
    cell(1, 'assignee').should('have.value', '副總召');
    expectSaved(scenario.campId, (raw) => raw.includes('破冰大風吹') && raw.includes('副總召') && raw.includes('"570"') && !raw.includes('膠帶'));
  });

  it('詳細編輯面板開著時，對方改同一段的別格，儲存後兩邊都在', () => {
    cy.loginAs('admin');
    cy.visitApp('/schedule', { campId: scenario.campId });
    cy.getByTestId('schedule-lock-toggle').filter(':visible').first().click();
    cy.getByTestId('schedule-row-s1').find('[aria-label="詳細編輯"]').click();
    cy.getByTestId('schedule-sheet-title').clear().type('報到與領名牌');
    otherPersonEdits(scenario.campId, '校門口', '光華館門口');
    // 等對方的修改真的到了畫面上再儲存
    cy.get('[data-schedule-cell="0:location"]').should('have.value', '光華館門口');
    cy.getByTestId('schedule-sheet-title').should('have.value', '報到與領名牌');
    cy.getByTestId('schedule-sheet-save').click();
    cell(0, 'title').should('have.value', '報到與領名牌');
    cell(0, 'location').should('have.value', '光華館門口');
    expectSaved(scenario.campId, (raw) => raw.includes('報到與領名牌') && raw.includes('光華館門口'));
  });

  it('組員匯出的 Excel 只有時間與項目', () => {
    cy.task('downloads:clear');
    cy.loginAs('crew');
    cy.visitApp('/schedule', { campId: scenario.campId });
    cy.getByTestId('schedule-crew-view').should('be.visible');
    cy.getByTestId('schedule-export-btn').click();
    cy.contains('[role="menuitem"]', 'Excel').click();
    cy.task<{ base64: string }>('downloads:waitForFile', { pattern: '\\.xlsx$' }).then((file) => {
      const wb = XLSX.read(file.base64, { type: 'base64' });
      const text = wb.SheetNames.map((n) => XLSX.utils.sheet_to_csv(wb.Sheets[n])).join('\n');
      expect(text).to.contain('報到').and.to.contain('09:00');
      for (const hidden of ['校門口', '接待組', '帶名冊', '總召', '主場地', '集合前', '負責人', '地點', '備註']) {
        expect(text).not.to.contain(hidden);
      }
    });
  });
});
