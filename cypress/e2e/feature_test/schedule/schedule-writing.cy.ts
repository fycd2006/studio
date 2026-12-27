/**
 * 手機上寫流程：一打開不嚇人，少打字、少算時間
 *
 * 守的業務行為：
 *   1. 新增時只先看到名稱和時間，其他要用才展開；已填的收成一行，點了就能改。
 *   2. 同名時段用過的時長、地點、負責人能一點帶入，但不蓋掉已經填的內容。
 *   3. 不小心關掉時，剛打的內容找得回來。
 *   4. 一行就能寫完一段，貼多行就加多段，一次復原。
 *   5. 同一個人撞時間會提醒；進行中的時段能直接延長，後面跟著順延。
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
  id, startMinutes, durationMinutes, isPinned: false, isFlexible: false, title,
  assignee: '', location: '', remarks: '', color: 'none', ...extra,
});

describe('手機上寫流程', () => {
  let scenario: CampScenario;

  const savedSlots = (dayIndex: number) =>
    getScheduleDoc(scenario.campId).then((res) =>
      (res.body.fields.days.arrayValue.values[dayIndex].mapValue.fields.slots.arrayValue.values ?? []).map(
        (v: { mapValue: { fields: Record<string, Record<string, string>> } }) => {
          const f = v.mapValue.fields;
          return `${f.startMinutes.integerValue}+${f.durationMinutes.integerValue ?? '-'} ${f.title.stringValue}|${f.location.stringValue}|${f.assignee.stringValue}|${f.color.stringValue}`;
        },
      ),
    );
  const expectSaved = (dayIndex: number, expected: string[], tries = 20): void => {
    savedSlots(dayIndex).then((now) => {
      if (JSON.stringify(now) === JSON.stringify(expected) || tries === 0) {
        expect(now).to.deep.equal(expected);
        return;
      }
      cy.wait(300);
      expectSaved(dayIndex, expected, tries - 1);
    });
  };
  const openEditor = () => {
    cy.loginAs('admin');
    cy.visitApp('/schedule', { campId: scenario.campId });
    cy.getByTestId('schedule-lock-toggle').filter(':visible').first().click();
    cy.getByTestId('schedule-admin-editor').should('be.visible');
  };
  const openDay = (id: string) => cy.getByTestId(`schedule-day-pill-${id}`).click();
  const quickAdd = () => cy.getByTestId('schedule-quick-add-input-mobile');

  beforeEach(() => {
    cy.viewport(390, 844);
    cy.resetDb();
    cy.clearCookies();
    cy.setupCampScenario({ campName: '填寫營隊' }).then((s) => {
      scenario = s;
      seedScheduleDoc(s.campId, {
        campId: s.campId,
        ownerId: 'e2e-admin',
        campNotes: '',
        updatedAt: Date.now(),
        days: [
          { id: 'd1', phase: 'camp', label: 'Day 1', campDayKey: 'Day 1', slots: [
            slot('a1', 540, 30, '報到', { location: '校門口', assignee: '接待組', color: 'ceremony' }),
            slot('a2', 570, 45, '點心時間', { location: '中庭', assignee: '生活組' }),
          ] },
          { id: 'd2', phase: 'camp', label: 'Day 2', campDayKey: 'Day 2', slots: [
            slot('b1', 540, 30, '晨操', { location: '操場', assignee: '活動長' }),
            slot('b2', 600, 60, '小隊時間', { location: '教室', assignee: '隊輔' }),
          ] },
        ],
      });
    });
  });

  afterEach(() => {
    if (!scenario) return;
    deleteScheduleDoc(scenario.campId);
    cy.cleanupCampScenario(scenario.scenarioId);
  });

  it('新增時只先看到名稱和時間；打幾個字就能帶入用過的內容，接著寫下一段', () => {
    openEditor();
    openDay('d2');
    cy.getByTestId('schedule-mobile-add-slot').click();

    cy.getByTestId('schedule-sheet-title').should('be.focused');
    // 第一眼只有名稱、開始時間、時長三個輸入框
    cy.getByTestId('schedule-slot-sheet').find('input:visible, textarea:visible, select:visible').should('have.length', 3);
    cy.getByTestId('schedule-slot-sheet').invoke('outerHeight').should('be.lessThan', 844 * 0.6);

    cy.getByTestId('schedule-sheet-title').type('點心');
    cy.getByTestId('schedule-suggest-title-chip').first().should('contain.text', '點心時間').click();
    cy.getByTestId('schedule-sheet-title').should('have.value', '點心時間').and('be.focused');
    cy.getByTestId('schedule-sheet-duration').should('have.value', '45');
    cy.getByTestId('schedule-row-location').should('contain.text', '中庭');
    cy.getByTestId('schedule-row-assignee').should('contain.text', '生活組');

    cy.getByTestId('schedule-sheet-save-next').click();
    cy.getByTestId('schedule-sheet-title').should('have.value', '').and('be.focused').type('1230 闖關 90分');
    cy.getByTestId('schedule-quick-entry-chip').should('contain.text', '12:30–14:00').click();
    cy.getByTestId('schedule-sheet-title').should('have.value', '闖關');
    cy.getByTestId('schedule-row-color').should('contain.text', '活動');

    // 地點點選就好，不用打字
    cy.getByTestId('schedule-add-location').click();
    cy.getByTestId('schedule-suggest-location').contains('button', '操場').click();
    cy.getByTestId('schedule-sheet-save').click();

    expectSaved(1, [
      '540+30 晨操|操場|活動長|none',
      '600+60 小隊時間|教室|隊輔|none',
      '660+45 點心時間|中庭|生活組|none',
      '750+90 闖關|操場||activity',
    ]);
  });

  it('修改時先說會影響後面幾段；不小心關掉可以繼續編輯', () => {
    openEditor();
    openDay('d2');
    cy.getByTestId('schedule-card-b1').find('[role="button"]').first().click();
    // 已經填好的不變成一排輸入框，也不搶焦點
    cy.getByTestId('schedule-sheet-title').should('not.be.focused');
    cy.getByTestId('schedule-row-location').should('contain.text', '操場');
    cy.getByTestId('schedule-suggest-title').should('not.exist');

    cy.getByTestId('schedule-sheet-duration').focus();
    cy.getByTestId('schedule-duration-chip-60').click();
    cy.getByTestId('schedule-sheet-impact').should('contain.text', '後面 1 段會順延 30 分鐘');

    cy.getByTestId('schedule-row-location').click();
    cy.focused().should('have.attr', 'aria-label', '地點').clear().type('體育館');
    cy.get('[role="dialog"]').find('button[aria-label="關閉"]').click();
    cy.toastText().should('contain', '還沒儲存');
    cy.getByTestId('schedule-sheet-resume').click();
    cy.getByTestId('schedule-sheet-duration').should('have.value', '60');
    cy.getByTestId('schedule-row-location').should('contain.text', '體育館');
    cy.getByTestId('schedule-sheet-save').click();

    expectSaved(1, ['540+60 晨操|體育館|活動長|none', '630+60 小隊時間|教室|隊輔|none']);
  });

  it('一行寫完一段、貼多行加多段，復原一次收回', () => {
    openEditor();
    openDay('d2');
    quickAdd().type('1300 破冰活動 60分 @草地 #活動長');
    cy.getByTestId('schedule-quick-add-preview').filter(':visible').should('contain.text', '13:00–14:00').and('contain.text', '草地');
    quickAdd().type('{enter}').should('have.value', '').and('be.focused');
    // 沒寫時間就接在最後，沒寫的內容用同名時段補上
    quickAdd().type('點心時間{enter}');
    const two = [
      '540+30 晨操|操場|活動長|none',
      '600+60 小隊時間|教室|隊輔|none',
      '780+60 破冰活動|草地|活動長|activity',
      '840+45 點心時間|中庭|生活組|none',
    ];
    expectSaved(1, two);

    quickAdd().then(($el) => {
      const data = new DataTransfer();
      data.setData('text/plain', '1500 分組討論 30分\n\n1530 成果發表 60分 @禮堂\n收拾場地');
      $el[0].dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    });
    cy.toastText().should('contain', '已加入 3 段');
    cy.get('[data-testid^="schedule-card-"]').should('have.length', 7);
    cy.getByTestId('schedule-undo-btn').click();
    cy.get('[data-testid^="schedule-card-"]').should('have.length', 4);
    expectSaved(1, two);
  });

  it('同一個人撞時間會提醒；進行中的時段延長 5 分，後面跟著順延', () => {
    const now = new Date();
    const minute = now.getHours() * 60 + now.getMinutes();
    const start = Math.max(0, minute - 10);
    cy.then(() =>
      seedScheduleDoc(scenario.campId, {
        campId: scenario.campId, ownerId: 'e2e-admin', campNotes: '', updatedAt: Date.now(),
        days: [{ id: 'd1', phase: 'camp', label: 'Day 1', campDayKey: 'Day 1', date: isoToday(), slots: [
          slot('a1', start, 60, '科學闖關', { assignee: '小美、阿德' }),
          slot('a2', start, 60, '器材準備', { assignee: '阿德' }),
          slot('a3', start + 60, 30, '集合'),
        ] }],
      }),
    );
    openEditor();
    cy.getByTestId('schedule-card-a2').should('contain.text', '阿德同時排在「科學闖關」');
    cy.getByTestId('schedule-card-a3').should('not.contain.text', '同時排在');
    cy.getByTestId('schedule-extend-live').filter(':visible').first().click();
    cy.toastText().should('contain', '已延長 5 分').and('contain', '後面 1 段');
    expectSaved(0, [
      `${start}+65 科學闖關||小美、阿德|none`,
      `${start}+60 器材準備||阿德|none`,
      `${start + 65}+30 集合|||none`,
    ]);
  });
});
