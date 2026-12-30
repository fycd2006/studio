import { defineConfig } from 'cypress';
import { VERSION_HISTORY } from './src/data/version-history';
import * as fs from 'fs';
import * as path from 'path';
import {
  cleanupCampScenario,
  countAll,
  countByScenario,
  disposeFirestore,
  getDocs,
  keepTouchingPlan,
  patchDoc,
  deleteDocById,
  resetFirestore,
  setupCampScenario,
  type CampScenarioOptions,
  type CollectionName,
  type FirestoreEnv,
} from './cypress/plugins/firestore';

// ── port / host 一律可用環境變數覆寫 ─────────────────────────────────────
// 同一份 repo 可能被 checkout 成多個工作區，路徑長得一模一樣卻得跑在不同 port。
// 下面全是**預設值**：
//   CYPRESS_BASE_URL                 受測畫面（Cypress 原生支援）
//   CYPRESS_firestoreEmulatorHost    Firestore emulator
//   CYPRESS_firebaseProjectId        emulator 的 project id
// 🔒 不要改成靠「資料夾叫什麼名字」判斷 —— 那種寫法只在寫的人自己電腦上成立。
const BASE_URL = process.env.CYPRESS_BASE_URL || 'http://localhost:3100';
const FIRESTORE_EMULATOR_HOST = process.env.CYPRESS_firestoreEmulatorHost || '127.0.0.1:8080';
const FIREBASE_PROJECT_ID = process.env.CYPRESS_firebaseProjectId || 'camp-plan-studio-test';

const firestoreEnv: FirestoreEnv = {
  projectId: FIREBASE_PROJECT_ID,
  emulatorHost: FIRESTORE_EMULATOR_HOST,
};

export default defineConfig({
  e2e: {
    baseUrl: BASE_URL,
    // ⚠️ 不可寫成 'cypress/e2e/**' —— e2e_fixture/ 刻意放在 e2e/ **外面**
    //    （允許 mock 的測試與不允許 mock 的測試在檔案系統上就分開，
    //      規則才掛得住），寫死在 e2e/ 底下會讓那整個資料夾被靜默略過。
    specPattern: 'cypress/{e2e,e2e_fixture}/**/*.cy.ts',
    supportFile: 'cypress/support/e2e.ts',
    fixturesFolder: 'cypress/fixtures',
    videosFolder: 'cypress/videos',
    screenshotsFolder: 'cypress/screenshots',
    video: true,
    screenshotOnRunFailure: true,
    trashAssetsBeforeRuns: true,
    viewportWidth: 1440,
    viewportHeight: 900,

    // Firestore 的即時監聽（onSnapshot）第一次連線要跟 emulator 握手，
    // 本機冷啟動偶爾超過 4 秒的預設值。拉長只影響等待上限，不會讓測試變鬆。
    defaultCommandTimeout: 12000,
    requestTimeout: 15000,
    responseTimeout: 15000,
    pageLoadTimeout: 60000,

    retries: { runMode: 0, openMode: 0 },

    env: {
      firestoreEmulatorHost: FIRESTORE_EMULATOR_HOST,
      firebaseProjectId: FIREBASE_PROJECT_ID,
      // 登入帳密：對應 src/app/api/auth/login/route.ts 的 STUDIO_* 環境變數。
      // ⚠️ 這裡放的是**本機測試用**的值；scripts/e2e.sh 會用同一組啟動 dev server，
      //    兩邊必須一致，否則 cy.loginAs 會拿到 401 而症狀看起來像「登入壞了」。
      adminUsername: process.env.CYPRESS_adminUsername || 'e2e-admin',
      adminPassword: process.env.CYPRESS_adminPassword || 'e2e-admin-pw',
      crewUsername: process.env.CYPRESS_crewUsername || 'e2e-crew',
      crewPassword: process.env.CYPRESS_crewPassword || 'e2e-crew-pw',
    },

    setupNodeEvents(on, config) {
      on('task', {
        /** 清空 cypress/downloads 目錄，避免上一條測試殘留影響檔名判定。 */
        'downloads:clear': () => {
          const dir = config.downloadsFolder;
          if (fs.existsSync(dir)) {
            fs.rmSync(dir, { recursive: true, force: true });
          }
          fs.mkdirSync(dir, { recursive: true });
          return null;
        },

        /** 列出 cypress/downloads 目錄內容（不存在時回傳空陣列）。 */
        'downloads:list': () => {
          const dir = config.downloadsFolder;
          return fs.existsSync(dir) ? fs.readdirSync(dir) : [];
        },

        /** 輪詢等待下載目錄出現符合條件且寫入完成的檔案，並回傳名稱與 base64。 */
        'downloads:waitForFile': async (args: { pattern: string; timeoutMs?: number }) => {
          const dir = config.downloadsFolder;
          const timeoutMs = args.timeoutMs ?? 15000;
          const deadline = Date.now() + timeoutMs;
          const regex = new RegExp(args.pattern);

          while (Date.now() < deadline) {
            if (fs.existsSync(dir)) {
              const files = fs
                .readdirSync(dir)
                .filter((name) => !name.endsWith('.crdownload') && !name.endsWith('.tmp'));
              const matched = files.find((name) => regex.test(name));
              if (matched) {
                const fullPath = path.join(dir, matched);
                const buf = fs.readFileSync(fullPath);
                if (buf.length > 0) {
                  return {
                    fileName: matched,
                    size: buf.length,
                    base64: buf.toString('base64'),
                    allFiles: files,
                  };
                }
              }
            }
            await new Promise((r) => setTimeout(r, 200));
          }

          const existing = fs.existsSync(dir) ? fs.readdirSync(dir) : [];
          throw new Error(
            `在 ${timeoutMs}ms 內找不到符合 /${args.pattern}/ 的下載檔案。目前目錄內容: ${JSON.stringify(existing)}`,
          );
        },
        /** 整個 emulator 清空。回傳各集合殘留筆數（支援呼叫端自證）。 */
        'db:reset': () => resetFirestore(firestoreEnv),

        /** 一次建齊這支 spec 需要的世界，回傳所有 id。 */
        'db:setupCampScenario': (options: CampScenarioOptions = {}) =>
          setupCampScenario(firestoreEnv, options),

        /** 依 scenarioId 反向刪整組 + 重查自證（{ deleted, remaining }）。 */
        'db:cleanupCampScenario': (scenarioId: string) =>
          cleanupCampScenario(firestoreEnv, scenarioId),

        'db:countAll': () => countAll(firestoreEnv),
        'db:countByScenario': (scenarioId: string) => countByScenario(firestoreEnv, scenarioId),

        /** 繞過 UI 直接讀 Firestore —— 只用於驗「畫面上的操作真的寫進資料庫」。 */
        'db:getDocs': (collection: CollectionName) => getDocs(firestoreEnv, collection),

        /** 繞過 UI 改一筆資料 —— 只用於造「UI 做不到的狀態」。 */
        'db:patchDoc': (args: { collection: CollectionName; id: string; data: Record<string, unknown> }) =>
          patchDoc(firestoreEnv, args),

        /** 背景持續改另一份教案，模擬多人同時編輯。 */
        'db:keepTouchingPlan': (args: { id: string; durationMs: number }) =>
          keepTouchingPlan(firestoreEnv, args),

        /** 繞過 UI 刪一筆資料 —— 只用於造「UI 做不到的壞狀態」（找不到要刪的就 throw）。 */
        'db:deleteDoc': (args: { collection: CollectionName; id: string }) =>
          deleteDocById(firestoreEnv, args),

        /**
         * src/data/version-history.ts 的第一筆 id。
         *
         * 為什麼測試需要它：WhatsNewDialog（最新更新通知）只在
         * localStorage.lastSeenReleaseId !== VERSION_HISTORY[0].id 時跳出來，
         * 而測試每支都從乾淨的 localStorage 開始 → 它每次都會跳，
         * 蓋住整個畫面，讓第一個 cy.type() 報「element is being covered by
         * another element」—— 看起來像被測的輸入框壞了。
         * 把真正的最新 id 預先寫進去才是乾淨的做法（寫假值會讓它走
         * 「找不到這個 id」分支、照樣跳出來）。
         */
        'app:latestReleaseId': () => VERSION_HISTORY[0].id,

        log: (message: string) => {
          console.log(message);
          return null;
        },
      });

      on('after:run', async () => {
        await disposeFirestore();
      });
    },
  },
});
