/**
 * Firestore 安全規則回歸測試（直打 Firestore Emulator REST API）
 *
 * 守的業務行為：
 *   - 啟用中的管理員（admin）：對 lessonPlans 擁有 read / create / update / delete 權限
 *   - 啟用中的隊輔（crew）：可 read 與 update 既有 lessonPlans，但不可 create 或 delete（擋 403）
 *   - 停用成員（status: 'disabled'）、無使用者檔案者、未登入者：全部拒絕（403）
 *
 * 對應實作：firestore.rules（match /lessonPlans/{planId}）
 */

import type { CampScenario } from '../../plugins/firestore';

const getFirestoreBase = () => {
  const host = String(Cypress.env('firestoreEmulatorHost') || '127.0.0.1:8080');
  const projectId = String(Cypress.env('firebaseProjectId') || 'camp-plan-studio-test');
  expect(host, 'Firestore emulator 必須指向本機 loopback').to.match(/^(?:127\.0\.0\.1|localhost):\d+$/);
  return `http://${host}/v1/projects/${projectId}/databases/(default)/documents`;
};

const collectionUrl = () => `${getFirestoreBase()}/lessonPlans`;
const planUrl = (id: string) => `${collectionUrl()}/${id}`;

const authHeaders = (idToken?: string): Record<string, string> =>
  idToken ? { Authorization: `Bearer ${idToken}` } : {};

const fsFields = (data: { id: string; campId: string; activityName: string; ownerId?: string }) => ({
  fields: {
    id: { stringValue: data.id },
    campId: { stringValue: data.campId },
    activityName: { stringValue: data.activityName },
    ...(data.ownerId ? { ownerId: { stringValue: data.ownerId } } : {}),
  },
});

const firestoreReq = (
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  url: string,
  options: { idToken?: string; body?: Cypress.RequestBody } = {},
) =>
  cy.request({
    method,
    url,
    headers: authHeaders(options.idToken),
    body: options.body,
    failOnStatusCode: false,
    log: false,
  });

describe('Firestore Rules：lessonPlans 讀寫刪權限矩陣', () => {
  let scenario: CampScenario;

  beforeEach(() => {
    cy.resetDb();
    cy.setupCampScenario({
      campName: 'E2E Rules 營隊',
      plans: [{ scheduledName: '大地遊戲', activityName: '原始教案', groupId: 'activity', order: 0 }],
    }).then((s) => {
      scenario = s;
    });
  });

  afterEach(() => {
    if (scenario) cy.cleanupCampScenario(scenario.scenarioId);
  });

  it('未登入者無法讀取、列表、建立、更新或刪除 lessonPlans', () => {
    const planId = scenario.planIds[0];
    const newId = `unauth-plan-${Date.now()}`;

    firestoreReq('GET', collectionUrl()).its('status').should('eq', 403);
    firestoreReq('GET', planUrl(planId)).its('status').should('eq', 403);
    firestoreReq('PATCH', `${planUrl(planId)}?updateMask.fieldPaths=activityName`, {
      body: { fields: { activityName: { stringValue: '未授權修改' } } },
    })
      .its('status')
      .should('eq', 403);
    firestoreReq('PATCH', planUrl(newId), {
      body: fsFields({ id: newId, campId: scenario.campId, activityName: '未授權新增' }),
    })
      .its('status')
      .should('eq', 403);
    firestoreReq('DELETE', planUrl(planId)).its('status').should('eq', 403);

    cy.dbDocs<{ id: string; activityName: string }>('lessonPlans').then((docs) => {
      expect(docs).to.have.length(1);
      expect(docs[0].activityName).to.eq('原始教案');
    });
  });

  it('啟用中的 crew 可讀與更新既有教案（含完整覆寫還原），但不可建立或刪除', () => {
    const planId = scenario.planIds[0];
    const newId = `crew-blocked-${Date.now()}`;

    cy.task('db:patchDoc', {
      collection: 'lessonPlans',
      id: planId,
      data: { ownerId: 'e2e-admin' },
    });

    cy.getEmulatorIdToken('crew').then((crewToken) => {
      // 讀既有與列表
      firestoreReq('GET', collectionUrl(), { idToken: crewToken }).its('status').should('eq', 200);
      firestoreReq('GET', planUrl(planId), { idToken: crewToken }).its('status').should('eq', 200);

      // 局部更新（共編）
      firestoreReq('PATCH', `${planUrl(planId)}?updateMask.fieldPaths=activityName`, {
        idToken: crewToken,
        body: { fields: { activityName: { stringValue: '隊輔局部更新' } } },
      })
        .its('status')
        .should('eq', 200);

      // 完整覆寫既有文件（對應版本還原路徑）
      firestoreReq('PATCH', planUrl(planId), {
        idToken: crewToken,
        body: fsFields({
          id: planId,
          campId: scenario.campId,
          activityName: '隊輔還原更新',
          ownerId: 'e2e-admin',
        }),
      })
        .its('status')
        .should('eq', 200);

      // 禁止建立新教案（含透過 PATCH 新文件 ID 與 POST collection）
      firestoreReq('PATCH', planUrl(newId), {
        idToken: crewToken,
        body: fsFields({ id: newId, campId: scenario.campId, activityName: '隊輔偷建' }),
      })
        .its('status')
        .should('eq', 403);

      firestoreReq('POST', `${getFirestoreBase()}/lessonPlans?documentId=${newId}`, {
        idToken: crewToken,
        body: fsFields({ id: newId, campId: scenario.campId, activityName: '隊輔偷建POST' }),
      })
        .its('status')
        .should('eq', 403);

      // 禁止刪除既有教案
      firestoreReq('DELETE', planUrl(planId), { idToken: crewToken })
        .its('status')
        .should('eq', 403);

      cy.dbDocs<{ id: string; activityName: string }>('lessonPlans').then((docs) => {
        expect(docs).to.have.length(1);
        expect(docs[0].id).to.eq(planId);
        expect(docs[0].activityName).to.eq('隊輔還原更新');
      });
    });
  });

  it('啟用中的 admin 可完整 read / create / update / delete lessonPlans', () => {
    const createdId = `admin-created-${Date.now()}`;

    cy.getEmulatorIdToken('admin').then((adminToken) => {
      firestoreReq('PATCH', planUrl(createdId), {
        idToken: adminToken,
        body: fsFields({ id: createdId, campId: scenario.campId, activityName: '管理員新增' }),
      })
        .its('status')
        .should('eq', 200);

      firestoreReq('GET', collectionUrl(), { idToken: adminToken }).its('status').should('eq', 200);
      firestoreReq('GET', planUrl(createdId), { idToken: adminToken }).its('status').should('eq', 200);

      firestoreReq('PATCH', `${planUrl(createdId)}?updateMask.fieldPaths=activityName`, {
        idToken: adminToken,
        body: { fields: { activityName: { stringValue: '管理員更新' } } },
      })
        .its('status')
        .should('eq', 200);

      firestoreReq('DELETE', planUrl(createdId), { idToken: adminToken })
        .its('status')
        .should('eq', 200);

      cy.dbDocs<{ id: string }>('lessonPlans').then((docs) => {
        expect(docs.map((d) => d.id)).to.deep.eq([scenario.planIds[0]]);
      });
    });
  });

  it('停用成員（crew 與 admin）與缺乏 users 檔案的帳號皆被拒絕讀寫刪與列表', () => {
    const planId = scenario.planIds[0];
    const newId = `disabled-blocked-${Date.now()}`;
    const disabledAdminNewId = `disabled-admin-blocked-${Date.now()}`;
    const missingNewId = `missing-profile-blocked-${Date.now()}`;

    cy.getEmulatorIdToken('crew').then((crewToken) => {
      // 停用隊輔
      cy.task('db:patchDoc', {
        collection: 'users',
        id: 'e2e-crew',
        data: { status: 'disabled' },
      });

      firestoreReq('GET', collectionUrl(), { idToken: crewToken }).its('status').should('eq', 403);
      firestoreReq('GET', planUrl(planId), { idToken: crewToken }).its('status').should('eq', 403);
      firestoreReq('PATCH', `${planUrl(planId)}?updateMask.fieldPaths=activityName`, {
        idToken: crewToken,
        body: { fields: { activityName: { stringValue: '停用偷改' } } },
      })
        .its('status')
        .should('eq', 403);
      firestoreReq('PATCH', planUrl(newId), {
        idToken: crewToken,
        body: fsFields({ id: newId, campId: scenario.campId, activityName: '停用偷建' }),
      })
        .its('status')
        .should('eq', 403);
      firestoreReq('DELETE', planUrl(planId), { idToken: crewToken }).its('status').should('eq', 403);

      // 刪除 users 檔案（模擬缺少 profile）
      cy.task('db:deleteDoc', { collection: 'users', id: 'e2e-crew' });

      firestoreReq('GET', collectionUrl(), { idToken: crewToken }).its('status').should('eq', 403);
      firestoreReq('GET', planUrl(planId), { idToken: crewToken }).its('status').should('eq', 403);
      firestoreReq('PATCH', `${planUrl(planId)}?updateMask.fieldPaths=activityName`, {
        idToken: crewToken,
        body: { fields: { activityName: { stringValue: '無檔偷改' } } },
      })
        .its('status')
        .should('eq', 403);
      firestoreReq('PATCH', planUrl(missingNewId), {
        idToken: crewToken,
        body: fsFields({ id: missingNewId, campId: scenario.campId, activityName: '無檔偷建' }),
      })
        .its('status')
        .should('eq', 403);
      firestoreReq('POST', `${collectionUrl()}?documentId=${missingNewId}`, {
        idToken: crewToken,
        body: fsFields({ id: missingNewId, campId: scenario.campId, activityName: '無檔偷建POST' }),
      })
        .its('status')
        .should('eq', 403);
      firestoreReq('DELETE', planUrl(planId), { idToken: crewToken }).its('status').should('eq', 403);
    });

    // 停用管理員（確認 activeAdmin() 有同時檢查 status == 'active'）
    cy.getEmulatorIdToken('admin').then((adminToken) => {
      cy.task('db:patchDoc', {
        collection: 'users',
        id: 'e2e-admin',
        data: { status: 'disabled' },
      });

      firestoreReq('GET', collectionUrl(), { idToken: adminToken }).its('status').should('eq', 403);
      firestoreReq('GET', planUrl(planId), { idToken: adminToken }).its('status').should('eq', 403);
      firestoreReq('PATCH', `${planUrl(planId)}?updateMask.fieldPaths=activityName`, {
        idToken: adminToken,
        body: { fields: { activityName: { stringValue: '停用管理員偷改' } } },
      })
        .its('status')
        .should('eq', 403);
      firestoreReq('PATCH', planUrl(disabledAdminNewId), {
        idToken: adminToken,
        body: fsFields({ id: disabledAdminNewId, campId: scenario.campId, activityName: '停用管理員偷建' }),
      })
        .its('status')
        .should('eq', 403);
      firestoreReq('POST', `${collectionUrl()}?documentId=${disabledAdminNewId}`, {
        idToken: adminToken,
        body: fsFields({ id: disabledAdminNewId, campId: scenario.campId, activityName: '停用管理員偷建POST' }),
      })
        .its('status')
        .should('eq', 403);
      firestoreReq('DELETE', planUrl(planId), { idToken: adminToken }).its('status').should('eq', 403);

      cy.dbDocs<{ id: string; activityName: string }>('lessonPlans').then((docs) => {
        expect(docs).to.have.length(1);
        expect(docs[0].activityName).to.eq('原始教案');
      });
    });
  });
});
