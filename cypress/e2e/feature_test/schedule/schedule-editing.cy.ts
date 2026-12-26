/**
 * 營隊流程表 (/schedule) 的編輯操作
 *
 * 守的業務行為：
 *   1. 只是點過時間格不會改到任何時間；延後一段時，後面照推、刻意留的空檔不變。
 *   2. 打一段字只算一步復原，誤刪的時段在打字之後仍救得回來。
 *   3. 從 Excel／Word 複製的表格可以整塊貼進來；備註的換行會保留。
 *   4. 手機新增時段，按儲存才會建立，取消不留空白時段。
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

const row = (id: string) => cy.getByTestId(`schedule-row-${id}`);
const cell = (rowIndex: number, column: string) =>
  cy.get(`[data-schedule-cell="${rowIndex}:${column}"]`);

/** 依畫面順序比對每一列的「開始時間 項目」 */
const expectRows = (expected: string[]) =>
  cy.get('[data-testid^="schedule-row-"]').should(($rows) => {
    const actual = $rows.toArray().map((el) => {
      const time = el.querySelector<HTMLInputElement>('input[aria-label="開始時間"]')?.value;
      const title = el.querySelector<HTMLTextAreaElement>('[data-schedule-title-row]')?.value;
      return `${time} ${title}`;
    });
    expect(actual).to.deep.eq(expected);
  });

/** 等到資料庫真的出現預期內容 */
const expectSaved = (campId: string, check: (raw: string) => boolean, tries = 12): void => {
  getScheduleDoc(campId).then((res) => {
    if (check(JSON.stringify(res.body))) return;
    expect(tries, '流程已寫入資料庫').to.be.greaterThan(0);
    cy.wait(400);
    expectSaved(campId, check, tries - 1);
  });
};

const pasteInto = (rowIndex: number, column: string, text: string) =>
  cell(rowIndex, column)
    .focus()
    .then(($el) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', text);
      $el[0].dispatchEvent(
        new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }),
      );
    });

const ORIGINAL = ['09:00 報到', '09:30 始業式', '10:30 破冰活動', '13:00 科學闖關', '14:30 點心時間'];

describe('流程表的編輯操作', () => {
  let scenario: CampScenario;

  const openEditor = () => {
    cy.loginAs('admin');
    cy.visitApp('/schedule', { campId: scenario.campId });
    cy.getByTestId('schedule-lock-toggle').filter(':visible').first().click();
  };

  beforeEach(() => {
    cy.viewport(1280, 800);
    cy.resetDb();
    cy.clearCookies();
    cy.setupCampScenario({ campName: 'E2E 流程編輯' }).then((s) => {
      scenario = s;
      seedScheduleDoc(s.campId, {
        campId: s.campId,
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
            slots: [
              slot('s1', 540, 30, '報到'),
              slot('s2', 570, 60, '始業式'),
              slot('s3', 630, 60, '破冰活動'),
              // 11:30–13:00 是刻意留的午休
              slot('s4', 780, 90, '科學闖關', { remarks: '每關十分鐘\n雨天改室內走廊' }),
              slot('s5', 870, 30, '點心時間'),
            ],
          },
          {
            id: 'day-2',
            phase: 'camp',
            label: 'Day 2',
            campDayKey: 'Day 2',
            slots: [slot('x1', 540, 30, '晨操'), slot('x2', 840, 30, '結業式')],
          },
        ],
      });
    });
  });

  afterEach(() => {
    if (scenario?.campId) {
      deleteScheduleDoc(scenario.campId);
      cy.cleanupCampScenario(scenario.scenarioId);
    }
  });

  it('點過時間格不改時間；延後 10 分鐘時午休不變，看不懂的時間會擋下', () => {
    openEditor();
    expectRows(ORIGINAL);

    cell(1, 'time').focus();
    cell(1, 'time').blur();
    expectRows(ORIGINAL);

    cell(1, 'time').clear().type('940{enter}');
    expectRows(['09:00 報到', '09:40 始業式', '10:40 破冰活動', '13:10 科學闖關', '14:40 點心時間']);
    cell(2, 'time').should('have.focus');

    cell(0, 'time').clear().type('早上').blur();
    cell(0, 'time').should('have.attr', 'aria-invalid', 'true');
    cy.contains('[role="alert"]', '看不懂這個時間').should('be.visible');
    cell(0, 'time').type('{esc}').should('have.value', '09:00');
  });

  it('刪除、拖曳都不會動到無關時段；打字後仍能用 Ctrl+Z 救回誤刪的時段', () => {
    openEditor();
    // 筆電高度也要看得到標題與儲存鈕，不能被切掉或蓋在欄位中間
    cy.viewport(1280, 640);
    row('s4').find('button[aria-label="詳細編輯"]').click();
    cy.contains('[role="dialog"] h2', '編輯流程時段').should('be.visible');
    cy.wait(400);
    cy.getByTestId('schedule-sheet-save').then(($save) => {
      const rect = $save[0].getBoundingClientRect();
      expect(rect.bottom, '儲存鈕在畫面內').to.be.at.most(640);
      expect(rect.top, '儲存鈕在底部').to.be.greaterThan(500);
    });
    cy.getByTestId('schedule-slot-sheet').contains('button', '取消').click();
    cy.viewport(1280, 800);

    row('s2').find('button[aria-label="刪除時段"]').click();
    cy.contains('button', '確定刪除').click();
    expectRows(['09:00 報到', '10:30 破冰活動', '13:00 科學闖關', '14:30 點心時間']);

    cell(0, 'title').type('與領取名牌和營服並完成分隊', { delay: 5 });
    cell(0, 'title').type('{ctrl}z');
    cell(0, 'title').should('have.value', '報到');
    cell(0, 'title').type('{ctrl}z');
    expectRows(ORIGINAL);

    const handle = () => row('s3').find('[aria-label="拖曳調整順序"]');
    handle().focus().trigger('keydown', { keyCode: 32, which: 32 });
    cy.wait(300);
    handle().trigger('keydown', { keyCode: 38, which: 38, force: true });
    cy.wait(300);
    handle().trigger('keydown', { keyCode: 38, which: 38, force: true });
    cy.wait(300);
    handle().trigger('keydown', { keyCode: 32, which: 32, force: true });
    expectRows(['09:00 破冰活動', '10:00 報到', '10:30 始業式', '13:00 科學闖關', '14:30 點心時間']);
  });

  it('從試算表貼上整塊表格；中間插入用掉空檔；備註換行保留並寫入資料庫', () => {
    openEditor();

    row('s3').find('button[aria-label="在下方插入"]').click();
    cell(3, 'title').should('have.focus').type('午餐');
    cell(3, 'time').should('have.value', '11:30');
    cell(4, 'time').should('have.value', '13:00');

    // 最後一列按 Enter 接著新增，游標跟過去；空白列再按不會一直長
    cell(5, 'title').type('{enter}');
    cell(6, 'title').should('have.focus').type('{enter}');
    cy.get('[data-testid^="schedule-row-"]').should('have.length', 7);

    pasteInto(6, 'title', '16:00-17:00\t晚餐\t生活組\t餐廳\t素食另外放\n17:00\t營火\t活動長\t操場\t');
    cy.get('[data-testid^="schedule-row-"]').should('have.length', 8);
    cell(6, 'time').should('have.value', '16:00');
    cell(6, 'title').should('have.value', '晚餐');
    cell(6, 'assignee').should('have.value', '生活組');
    cell(6, 'location').should('have.value', '餐廳');
    cell(6, 'remarks').should('have.value', '素食另外放');
    cell(7, 'title').should('have.value', '營火');

    cell(4, 'remarks').should('have.value', '每關十分鐘\n雨天改室內走廊').type('！');
    expectSaved(
      scenario.campId,
      (raw) => raw.includes('每關十分鐘\\n雨天改室內走廊！') && raw.includes('營火'),
    );
  });

  it('手機：取消新增不留空白時段，儲存才建立；延後時午休不變', () => {
    cy.viewport(390, 844);
    openEditor();
    const cards = () => cy.get('[data-testid^="schedule-card-"]');
    cards().should('have.length', 5);

    cy.getByTestId('schedule-mobile-add-slot').click();
    cy.getByTestId('schedule-slot-sheet').should('be.visible');
    cy.getByTestId('schedule-slot-sheet').contains('button', '取消').click();
    cy.getByTestId('schedule-slot-sheet').should('not.be.visible');
    cards().should('have.length', 5);

    cy.getByTestId('schedule-mobile-add-slot').click();
    cy.getByTestId('schedule-sheet-title').type('晚點名');
    cy.getByTestId('schedule-sheet-time').clear().type('晚上');
    cy.getByTestId('schedule-sheet-save').click();
    cy.contains('[role="alert"]', '看不懂這個時間').should('be.visible');
    cy.getByTestId('schedule-sheet-time').clear().type('2130');
    cy.getByTestId('schedule-sheet-save').click();
    cards().should('have.length', 6).last().should('contain.text', '21:30').and('contain.text', '晚點名');

    cy.getByTestId('schedule-card-s2').find('[role="button"]').first().click();
    cy.getByTestId('schedule-sheet-time').clear().type('940');
    cy.getByTestId('schedule-sheet-save').click();
    cy.getByTestId('schedule-card-s4').should('contain.text', '13:10');
    cy.getByTestId('schedule-card-s5').should('contain.text', '14:40');
  });
});
