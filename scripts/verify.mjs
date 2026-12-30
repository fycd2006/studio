// 一鍵驗證：npm run verify
//
// 本機與 CI 跑的是同一支，避免「本機過了、CI 才紅」。
// 各項檢查互不相依，所以同時執行；全部跑完才結束，一次看到所有問題。
import { spawn } from "node:child_process";

const node = process.execPath;
const checks = [
  ["型別（主專案）", ["node_modules/typescript/bin/tsc", "--noEmit"]],
  ["型別（cypress）", ["node_modules/typescript/bin/tsc", "--noEmit", "-p", "cypress/tsconfig.json"]],
  ["Lint", ["node_modules/next/dist/bin/next", "lint", "--max-warnings", "63"]],
  ["單元測試", ["--run", "test:unit"]],
  ["文件路徑", ["scripts/check-docs.mjs"]],
  ["版本一致性", ["scripts/generate-changelog.js", "--check"]],
  ["設計規範棘輪", ["scripts/check-design-ratchet.mjs"]],
  ["程式碼反模式棘輪", ["scripts/check-code-ratchet.mjs"]],
];

function run([name, args]) {
  const startedAt = performance.now();
  return new Promise((resolve) => {
    const child = spawn(node, args, { stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));
    child.on("error", (error) => resolve({ name, ok: false, output: String(error), seconds: 0 }));
    child.on("close", (code) => {
      const seconds = (performance.now() - startedAt) / 1000;
      console.log(`${code === 0 ? "✔" : "✘"} ${name}（${seconds.toFixed(1)}s）`);
      resolve({ name, ok: code === 0, output });
    });
  });
}

const failed = (await Promise.all(checks.map(run))).filter((result) => !result.ok);
for (const { name, output } of failed) console.error(`\n── ${name} ──\n${output.trim()}`);
console.log(failed.length ? `\n✘ ${failed.length} 項沒過` : "\n✔ 全部通過");
process.exit(failed.length ? 1 : 0);
