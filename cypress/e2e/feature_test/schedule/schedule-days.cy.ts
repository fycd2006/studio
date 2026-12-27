/**
 * 選日期：匯入的長名稱也看得完，點日期就設定好
 *
 * 守的業務行為：
 *   1. 匯入的日期名稱很長，手機上仍一次看到所有日期，不用左右滑，字不被切掉。
 *   2. 長說明在選到那天時才顯示；存的原始名稱不被改掉。
 *   3. 新增一天自動接下一個日期；點日期就帶入階段，取錯可以馬上改。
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

// 名稱格式與 src/lib/schedule-import.ts 從 Word 讀進來的整行標題相同
const importedDays = () => [
  { id: 't1', phase: 'training', label: '01/21 Day 01 北科四教', date: '2026-01-21', slots: [slot('t1a', 540, 60, '試教')] },
  { id: 't2', phase: 'training', label: '01/22 Day 02 北科四教', date: '2026-01-22', slots: [slot('t2a', 540, 60, '驗收')] },
  { id: 't3', phase: 'training', label: '行前集訓 2026/01/23 總彩排與器材裝車', date: '2026-01-23', slots: [slot('t3a', 540, 60, '總彩排')] },
  { id: 's1', phase: 'stationing', label: '01/24 Day 00 (駐站)', date: '2026-01-24', slots: [slot('s1a', 540, 60, '場佈')] },
  { id: 'd1', phase: 'camp', campDayKey: 'Day 1', label: '01/25第一天', date: '2026-01-25', slots: [slot('d1a', 540, 60, '報到')] },
  { id: 'd2', phase: 'camp', campDayKey: 'Day 2', label: '01/26第二天', date: '2026-01-26', slots: [slot('d2a', 540, 60, '闖關')] },
];

describe('選擇流程日期', () => {
  let scenario: CampScenario;

  const savedDays = () =>
    getScheduleDoc(scenario.campId).then((res) =>
      res.body.fields.days.arrayValue.values.map(
        (v: { mapValue: { fields: Record<string, { stringValue?: string }> } }) => {
          const f = v.mapValue.fields;
          return `${f.date?.stringValue ?? '-'}|${f.phase.stringValue}|${f.campDayKey?.stringValue ?? '-'}|${f.label.stringValue}`;
        },
      ),
    );
  const expectDay = (index: number, expected: string, tries = 20): void => {
    savedDays().then((now: string[]) => {
      if (now[index] === expected || tries === 0) {
        expect(now[index]).to.equal(expected);
        return;
      }
      cy.wait(300);
      expectDay(index, expected, tries - 1);
    });
  };
  const openEditor = () => {
    cy.loginAs('admin');
    cy.visitApp('/schedule', { campId: scenario.campId });
    cy.getByTestId('schedule-lock-toggle').filter(':visible').first().click();
    cy.getByTestId('schedule-admin-editor').should('be.visible');
  };

  beforeEach(() => {
    cy.viewport(390, 844);
    cy.resetDb();
    cy.clearCookies();
    cy.setupCampScenario({ campName: '日期營隊' }).then((s) => {
      scenario = s;
      cy.request({
        method: 'PATCH',
        url: `${emulatorDocUrl('camps', s.campId)}?${[
          'trainingStartDate', 'trainingEndDate', 'siteStartDate', 'siteEndDate', 'campStartDate', 'campEndDate',
        ].map((f) => `updateMask.fieldPaths=${f}`).join('&')}`,
        headers: { Authorization: 'Bearer owner' },
        body: {
          fields: {
            trainingStartDate: { stringValue: '2026-01-21' },
            trainingEndDate: { stringValue: '2026-01-23' },
            siteStartDate: { stringValue: '2026-01-24' },
            siteEndDate: { stringValue: '2026-01-24' },
            campStartDate: { stringValue: '2026-01-25' },
            campEndDate: { stringValue: '2026-01-28' },
          },
        },
      });
      seedScheduleDoc(s.campId, {
        campId: s.campId, ownerId: 'e2e-admin', campNotes: '', updatedAt: Date.now(), days: importedDays(),
      });
    });
  });

  afterEach(() => {
    if (!scenario) return;
    deleteScheduleDoc(scenario.campId);
    cy.cleanupCampScenario(scenario.scenarioId);
  });

  it('匯入的長名稱在小手機也一次看完、不用左右滑，選到那天才顯示說明', () => {
    openEditor();
    [320, 360, 390].forEach((width) => {
      cy.viewport(width, 844);
      cy.get('[data-testid^="schedule-day-pill-"]').should('have.length', 6).should(($pills) => {
        $pills.each((_, el) => {
          const box = el.getBoundingClientRect();
          expect(box.left, `${width} 寬：${el.textContent} 左緣`).to.be.at.least(0);
          expect(box.right, `${width} 寬：${el.textContent} 右緣`).to.be.at.most(width);
          expect(box.height, '好按').to.be.at.least(44);
          el.querySelectorAll('span').forEach((span) => {
            if (!span.classList.contains('sr-only') && span.getClientRects().length > 0) {
              expect(span.getBoundingClientRect().right, `${width} 寬：${el.textContent} 的字沒有超出按鈕`).to.be.at.most(box.right + 0.5);
            }
          });
        });
      });
      cy.get('[role="tablist"]').should(($t) => expect($t[0].scrollWidth).to.be.at.most($t[0].clientWidth + 1));
    });

    cy.getByTestId('schedule-day-pill-t3').click();
    cy.getByTestId('schedule-day-pill-t3').should('contain.text', '五 1/23').and('contain.text', '集訓3').and('not.contain.text', '總彩排');
    cy.getByTestId('schedule-day-description').should('be.visible').and('have.text', '總彩排與器材裝車');
    cy.getByTestId('schedule-day-pill-d1').click();
    cy.getByTestId('schedule-day-pill-d1').should('contain.text', 'Day 1');
    cy.getByTestId('schedule-day-description').should('not.exist');
    cy.then(() => expectDay(2, '2026-01-23|training|-|行前集訓 2026/01/23 總彩排與器材裝車'));
  });

  it('新增一天接下一個日期；改日期時階段跟著換，匯入的名稱不變', () => {
    openEditor();
    cy.getByTestId('schedule-add-day-btn').click();
    cy.toastText().should('contain', '1/27');
    cy.get('[data-testid^="schedule-day-pill-"]').should('have.length', 7);
    cy.then(() => expectDay(6, '2026-01-27|camp|Day 3|Day 3'));

    cy.contains('button', '改日期').click();
    cy.getByTestId('schedule-date-chip-2026-01-28').should('be.visible').click();
    cy.then(() => expectDay(6, '2026-01-28|camp|Day 4|Day 4'));

    // 匯入的日期取錯：點另一天就好，名稱照留
    cy.getByTestId('schedule-day-pill-s1').click();
    cy.getByTestId('schedule-date-chip-2026-01-27').click();
    cy.then(() => expectDay(3, '2026-01-27|camp|Day 3|01/24 Day 00 (駐站)'));
  });

  it('組員在手機上日期只占一排，左右換天或展開全部；管理員仍一次看到所有日期', () => {
    cy.loginAs('crew');
    cy.visitApp('/schedule', { campId: scenario.campId });
    cy.getByTestId('schedule-crew-view').should('be.visible');
    [320, 390].forEach((width) => {
      cy.viewport(width, 844);
      cy.getByTestId('schedule-day-current').should('be.visible').and(($b) => {
        expect($b[0].scrollWidth, `${width} 寬沒有截字`).to.be.at.most($b[0].clientWidth + 1);
      });
      cy.get('[data-testid^="schedule-day-pill-"]:visible').should('not.exist');
      cy.document().should((d) => expect(d.documentElement.scrollWidth).to.be.at.most(width));
    });

    cy.getByTestId('schedule-day-current').click();
    cy.getByTestId('schedule-all-day-t1').should('be.visible').click();
    cy.getByTestId('schedule-day-current').should('contain.text', '三 1/21').and('contain.text', '集訓1');
    cy.getByTestId('schedule-day-prev').should('be.disabled');
    cy.getByTestId('schedule-crew-view').should('contain.text', '試教');
    cy.getByTestId('schedule-day-next').click();
    cy.getByTestId('schedule-day-current').should('contain.text', '四 1/22');
    cy.getByTestId('schedule-crew-view').should('contain.text', '驗收');

    // 平板和電腦放得下，直接看到全部
    cy.viewport(768, 1024);
    cy.get('[data-testid^="schedule-day-pill-"]:visible').should('have.length', 6);
    cy.getByTestId('schedule-day-current').should('not.be.visible');
  });
});
