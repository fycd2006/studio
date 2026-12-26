/**
 * 教案編輯器：手繪藍圖
 *
 * 守的業務行為：
 *   1. 畫一筆會存進資料庫，重新整理後還在。
 *   2. 復原／重做有效，而且切到「文字描述」再切回來，復原紀錄不能消失。
 *   3. 箭頭接在圖形上，移動圖形時箭頭要跟著走；複製「隊員1」會變成「隊員2」。
 *   4. 暗色模式畫的線，匯出到白底的 Word 要看得到。
 *
 * 對應實作：src/components/FabricCanvas.tsx、src/components/PlanEditor.tsx
 */

import JSZip from 'jszip';
import type { CampScenario } from '../../../plugins/firestore';

interface PlanDoc {
  id: string;
  canvasData?: string | null;
}

describe('教案編輯器：手繪藍圖 (admin)', () => {
  let scenario: CampScenario;
  const target = () => scenario.planIds[0];

  beforeEach(() => {
    cy.resetDb();
    cy.clearCookies();
    cy.task('downloads:clear');
    cy.setupCampScenario({
      campName: 'E2E 藍圖營隊',
      plans: [{ scheduledName: '活動一', activityName: '傳球接力', groupId: 'activity', order: 0 }],
    }).then((s) => {
      scenario = s;
    });
    cy.loginAs('admin');
  });

  afterEach(() => {
    // 先離開編輯器再清資料（理由見 field-persistence.cy.ts 的 afterEach）
    cy.visit('/plans');
    cy.location('pathname').should('eq', '/plans');
    cy.cleanupCampScenario(scenario.scenarioId);
  });

  const openEditor = (theme: 'light' | 'dark') => {
    cy.visitApp(`/plans/${target()}`, {
      campId: scenario.campId,
      onBeforeLoad: (win) => win.localStorage.setItem('theme', theme),
    });
    cy.getByTestId('editor-title-input', { timeout: 20000 }).should('be.visible');
    // 沒真的切到主題的話，暗色那條測試會失去鑑別力
    cy.get('html').should(theme === 'dark' ? 'have.class' : 'not.have.class', 'dark');
  };
  const show = (mode: '手繪藍圖' | '文字描述') =>
    cy.contains('button', new RegExp(`^${mode}$`)).click();
  const tool = (name: string) => cy.get(`[aria-label="手繪工具"] button[aria-label="${name}"]`);

  const objectTool = (name: string) => cy.get(`[aria-label="選取物件的工具"] button[aria-label="${name}"]`);
  const undo = () => cy.get('button[aria-label="復原"]:visible');
  const redo = () => cy.get('button[aria-label="重做"]:visible');

  const drag = (...points: Array<[number, number]>) => {
    const options = { button: 0, eventConstructor: 'MouseEvent', force: true };
    const [first] = points;
    const last = points[points.length - 1];
    // fabric 在 mousedown 之後才把 mousemove / mouseup 掛到 document，事件會冒泡上去
    const canvas = () => cy.get('[aria-label="手繪藍圖畫布"] canvas.upper-canvas');
    canvas().scrollIntoView();
    canvas().trigger('mousedown', first[0], first[1], options);
    points.slice(1).forEach(([x, y]) => canvas().trigger('mousemove', x, y, options));
    canvas().trigger('mouseup', last[0], last[1], options);
  };
  const drawStroke = () => {
    tool('畫筆').click().should('have.attr', 'aria-pressed', 'true');
    drag([80, 80], [140, 110], [240, 160]);
  };

  interface Drawn { type: string; text?: string; path?: Array<[string, number, number]> }
  const objects = (docs: PlanDoc[]): Drawn[] =>
    JSON.parse(docs.find((d) => d.id === target())?.canvasData || '{"objects":[]}').objects;
  const waitObjects = (count: number, reason: string) =>
    cy
      .dbDocsUntil<PlanDoc>('lessonPlans', (docs) => objects(docs).length === count, { reason })
      .then((docs) => expect(objects(docs), reason).to.have.length(count));

  it('畫一筆 → 存進資料庫；切走再回來仍可復原；重新整理後還在', () => {
    openEditor('light');
    show('手繪藍圖');
    drawStroke();
    waitObjects(1, '畫完一筆，資料庫應該有一個物件');

    undo().click();
    waitObjects(0, '復原後應該清空');
    redo().click();
    waitObjects(1, '重做後線條應該回來');

    show('文字描述');
    cy.get('[aria-label="手繪藍圖畫布"]').should('not.exist');
    show('手繪藍圖');
    undo().should('be.enabled').click();
    waitObjects(0, '切走再回來，復原紀錄不能消失');
    redo().click();
    waitObjects(1, '重做後線條應該回來');

    cy.reload();
    // 有藍圖的教案會直接開在手繪藍圖；畫布上真的要有顏色，不能只有外框
    cy.get('[aria-label="手繪藍圖畫布"] canvas.lower-canvas', { timeout: 20000 }).should(($canvas) => {
      const canvas = $canvas[0] as HTMLCanvasElement;
      const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
      expect(data.some((value, i) => i % 4 === 3 && value > 0), '線條應該畫在畫布上').to.eq(true);
    });
  });

  it('箭頭跟著圖形走；複製隊員會自動加一號', () => {
    openEditor('light');
    show('手繪藍圖');
    tool('圓形').click();
    drag([90, 120]);
    objectTool('修改文字').click();
    cy.focused().type('隊員1');
    drag([400, 350]); // 點空白處結束打字
    waitObjects(2, '一個圓和裡面的字');

    tool('方塊').click();
    drag([300, 90], [340, 110], [380, 150]);
    tool('箭頭').click();
    drag([90, 120], [200, 120], [340, 120]);
    waitObjects(4, '圓、字、方塊、箭頭');

    const arrowEnd = (docs: PlanDoc[]) => objects(docs).find(({ type }) => type === 'path')?.path?.[1] ?? ['', 0, 0];
    cy.dbDocsUntil<PlanDoc>('lessonPlans', (docs) => arrowEnd(docs)[2] > 0, { reason: '箭頭要存進去' }).then((before) => {
      tool('選取和移動').click();
      drag([340, 120], [340, 160], [340, 260]);
      cy.dbDocsUntil<PlanDoc>('lessonPlans', (docs) => arrowEnd(docs)[2] > arrowEnd(before)[2] + 60, {
        reason: '方塊往下移，箭頭尾端要跟著往下',
      }).then((docs) => expect(arrowEnd(docs)[2]).to.be.gt(arrowEnd(before)[2] + 60));
    });

    drag([90, 120]);
    objectTool('複製一個').click();
    waitObjects(6, '複製圓形時，裡面的字也要一起複製');
    cy.dbDocsUntil<PlanDoc>('lessonPlans', (docs) => objects(docs).some(({ text }) => text === '隊員2'), {
      reason: '複製品應該是下一號',
    }).then((docs) => expect(objects(docs).map(({ text }) => text)).to.include('隊員2'));
  });

  it('暗色模式畫的線，匯出到白底的 Word 要看得到', () => {
    openEditor('dark');
    show('手繪藍圖');
    drawStroke();
    waitObjects(1, '畫完一筆，資料庫應該有一個物件');

    cy.getByTestId('editor-export-trigger').click();
    cy.getByTestId('editor-export-word').should('be.visible').click();
    cy.toastText().should('include', '匯出成功');
    cy.task<{ base64: string }>('downloads:waitForFile', { pattern: '\\.docx$' }).then(async ({ base64 }) => {
      const zip = await JSZip.loadAsync(base64, { base64: true });
      const media = Object.keys(zip.files).filter((name) => /^word\/media\/./.test(name));
      expect(media, 'Word 裡應該有藍圖').to.have.length(1);
      const bitmap = await createImageBitmap(await zip.file(media[0])!.async('blob'));
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const context = canvas.getContext('2d')!;
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0);
      const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
      const luminance = (v: number) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
      let darkest = 1;
      for (let i = 0; i < data.length; i += 4) {
        darkest = Math.min(
          darkest,
          0.2126 * luminance(data[i]) + 0.7152 * luminance(data[i + 1]) + 0.0722 * luminance(data[i + 2]),
        );
      }
      // WCAG 對圖形的最低對比是 3:1
      expect(1.05 / (darkest + 0.05), '線條和白底的對比').to.be.gte(3);
    });
  });
});
