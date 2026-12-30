/**
 * 營隊流程表 (/schedule) — 管理員鎖定檢視模式（精簡 ⇄ 完整）與雙手勢細節檢視
 *
 * 守的業務行為：
 *   1. 手機管理員預設精簡（只顯示時間與標題），共通備忘折疊、衝突警示保留，且無舊版「組員視角」鈕。
 *   2. 精簡模式支援「短點展開／收回細節」與「長按 Peek、放開收回（不誤觸展開）」。
 *   3. 切換「精簡 ⇄ 完整」會寫入 localStorage 並在重載後保留；解鎖編輯時隱藏模式切換。
 *   4. 桌面管理員預設完整表格，可切換精簡並保留；匯出選單同時提供完整版與隊員版。
 *   5. 組員（crew）完全隔離，看不到切換鈕、管理員細節與共通備忘。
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

function isoToday(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

describe('流程表檢視模式（精簡 ⇄ 完整 / 短點＋長按 Peek）', () => {
  let scenario: CampScenario;

  const seed = (campId: string) =>
    seedScheduleDoc(campId, {
      campId,
      ownerId: 'e2e-admin',
      campNotes: '管理員共通備忘XYZ',
      updatedAt: Date.now(),
      days: [
        {
          id: 'day-1',
          phase: 'camp',
          label: 'Day 1',
          campDayKey: 'Day 1',
          date: isoToday(),
          slots: [
            {
              id: 'slot-1',
              startMinutes: 540,
              durationMinutes: 45,
              isPinned: true,
              isFlexible: false,
              title: '科學闖關開幕',
              assignee: '王大明負責人',
              location: '綜合科館大廳',
              remarks: '記得帶哨子與對講機',
              color: 'teaching',
              subItems: [
                {
                  id: 'sub-1',
                  title: 'Walk 轉場',
                  assignee: '機動組',
                  location: '一樓走廊',
                  remarks: '兩列前進',
                },
              ],
            },
            {
              id: 'slot-2',
              startMinutes: 570,
              durationMinutes: 30,
              isPinned: false,
              isFlexible: false,
              title: '器材點檢',
              assignee: '器材長',
              location: '器材室',
              remarks: '與開幕重疊測試',
              color: 'activity',
            },
          ],
        },
      ],
    });

  beforeEach(() => {
    cy.resetDb();
    cy.clearCookies();
    cy.window().then((win) => {
      win.localStorage.removeItem('schedule-admin-view-mode');
    });
    cy.setupCampScenario({ campName: 'E2E 流程檢視模式' }).then((s) => {
      scenario = s;
      seed(s.campId);
    });
  });

  afterEach(() => {
    if (scenario?.campId) {
      deleteScheduleDoc(scenario.campId);
      cy.cleanupCampScenario(scenario.scenarioId);
    }
  });

  it('手機管理員預設精簡：支援短點展開、長按 Peek 放開收回、切完整並記憶、解鎖隱藏切換', () => {
    cy.viewport(390, 844);
    cy.loginAs('admin');
    cy.visitApp('/schedule', { campId: scenario.campId });

    cy.getByTestId('schedule-preview-crew-btn').should('not.exist');
    cy.getByTestId('schedule-view-mode-compact').should('have.attr', 'aria-pressed', 'true');
    cy.getByTestId('schedule-admin-compact-view').should('be.visible');
    cy.getByTestId('schedule-conflict-summary').should('be.visible');

    // 預設精簡不直接露出細節；共通備忘預設折疊
    cy.getByTestId('schedule-compact-slot-slot-1')
      .should('have.attr', 'data-expanded', 'false')
      .and('contain.text', '09:00')
      .and('contain.text', '科學闖關開幕')
      .and('not.contain.text', '綜合科館大廳')
      .and('not.contain.text', '王大明負責人')
      .and('not.contain.text', '記得帶哨子與對講機');

    cy.getByTestId('schedule-camp-notes-toggle')
      .should('have.attr', 'aria-expanded', 'false')
      .click()
      .should('have.attr', 'aria-expanded', 'true');
    cy.getByTestId('schedule-admin-compact-view').should('contain.text', '管理員共通備忘XYZ');

    // 短點展開 / 收回細節
    cy.getByTestId('schedule-compact-trigger-slot-1').click();
    cy.getByTestId('schedule-compact-slot-slot-1').should('have.attr', 'data-expanded', 'true');
    cy.getByTestId('schedule-compact-detail-slot-1')
      .should('be.visible')
      .and('contain.text', '綜合科館大廳')
      .and('contain.text', '王大明負責人')
      .and('contain.text', '記得帶哨子與對講機')
      .and('contain.text', 'Walk 轉場');

    cy.getByTestId('schedule-compact-trigger-slot-1').click();
    cy.getByTestId('schedule-compact-slot-slot-1').should('have.attr', 'data-expanded', 'false');
    cy.getByTestId('schedule-compact-detail-slot-1').should('not.exist');

    // 長按 Peek、放開收回，且不誤觸短點展開
    cy.getByTestId('schedule-compact-trigger-slot-1').trigger('pointerdown', {
      pointerId: 1,
      pointerType: 'touch',
      clientX: 150,
      clientY: 300,
      button: 0,
    });
    cy.wait(400);
    cy.getByTestId('schedule-peek-popover')
      .should('be.visible')
      .and('contain.text', '綜合科館大廳')
      .and('contain.text', '王大明負責人')
      .and('contain.text', '記得帶哨子與對講機');

    cy.getByTestId('schedule-compact-trigger-slot-1').trigger('pointerup', {
      pointerId: 1,
      pointerType: 'touch',
      clientX: 150,
      clientY: 300,
      button: 0,
    });
    cy.getByTestId('schedule-peek-popover').should('not.exist');
    cy.getByTestId('schedule-compact-slot-slot-1').should('have.attr', 'data-expanded', 'false');

    // 切換「完整」並驗證持久化
    cy.getByTestId('schedule-view-mode-full').click().should('have.attr', 'aria-pressed', 'true');
    cy.getByTestId('schedule-admin-editor').should('be.visible');
    cy.getByTestId('schedule-card-slot-1').should('contain.text', '綜合科館大廳');

    cy.reload();
    cy.getByTestId('schedule-view-mode-full').should('have.attr', 'aria-pressed', 'true');
    cy.getByTestId('schedule-admin-editor').should('be.visible');

    // 切回精簡後解鎖 → 隱藏切換鈕並進入編輯器；再鎖定 → 回到精簡
    cy.getByTestId('schedule-view-mode-compact').click();
    cy.getByTestId('schedule-admin-compact-view').should('be.visible');
    cy.getByTestId('schedule-lock-toggle').filter(':visible').first().click();
    cy.getByTestId('schedule-view-mode-group').should('not.exist');
    cy.getByTestId('schedule-admin-editor').should('be.visible');

    cy.getByTestId('schedule-lock-toggle').filter(':visible').first().click();
    cy.getByTestId('schedule-view-mode-group').should('be.visible');
    cy.getByTestId('schedule-admin-compact-view').should('be.visible');
  });

  it('桌面管理員預設完整表格，可切換精簡並記憶；匯出選單含完整版與隊員版', () => {
    cy.viewport(1280, 800);
    cy.loginAs('admin');
    cy.visitApp('/schedule', { campId: scenario.campId });

    cy.getByTestId('schedule-view-mode-full').should('have.attr', 'aria-pressed', 'true');
    cy.getByTestId('schedule-row-slot-1').should('be.visible').and('contain.text', '綜合科館大廳');

    cy.getByTestId('schedule-export-btn').click();
    cy.getByTestId('schedule-export-docx').should('be.visible');
    cy.getByTestId('schedule-export-xlsx').should('be.visible');
    cy.getByTestId('schedule-export-crew-docx').should('be.visible');
    cy.getByTestId('schedule-export-crew-xlsx').should('be.visible');
    cy.get('body').type('{esc}');

    cy.getByTestId('schedule-view-mode-compact').click();
    cy.getByTestId('schedule-admin-compact-view').should('be.visible');

    cy.reload();
    cy.getByTestId('schedule-view-mode-compact').should('have.attr', 'aria-pressed', 'true');
    cy.getByTestId('schedule-admin-compact-view').should('be.visible');
  });

  it('組員完全隔離：無檢視模式切換、無管理員細節與共通備忘', () => {
    cy.viewport(390, 844);
    cy.loginAs('crew');
    cy.visitApp('/schedule', { campId: scenario.campId });

    cy.getByTestId('schedule-crew-view').should('be.visible');
    cy.getByTestId('schedule-view-mode-group').should('not.exist');
    cy.get('body')
      .should('not.contain.text', '綜合科館大廳')
      .and('not.contain.text', '王大明負責人')
      .and('not.contain.text', '記得帶哨子與對講機')
      .and('not.contain.text', '管理員共通備忘XYZ');
  });
});
