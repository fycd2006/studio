// 檢查給人與 AI 看的文件有沒有指向不存在的東西：npm run check:docs
//
// 規則寫錯比沒寫更糟，因為讀的人會照做。這支抓得到檔案搬走、指令改名、連結斷掉；
// 抓不到語意上的過時（例如「權限只做在前端」），那要靠改功能的人順手更新。
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 1 << 26 });

// 以 git 的清單為準，不用 existsSync：Windows 不分大小寫，會放過在 Linux 上才壞的路徑
const files = git("ls-files", "-z", "--cached", "--others", "--exclude-standard")
  .split("\0")
  .filter((file) => file && existsSync(file));
const known = new Set(files);
for (const file of files) {
  for (let dir = path.posix.dirname(file); dir !== "."; dir = path.posix.dirname(dir)) known.add(dir);
}

function isIgnored(target) {
  try {
    // 問「裡面的檔案」而不是資料夾本身，/cypress/reports/ 這種只比對資料夾的規則才對得上。
    // 不能只補一個結尾斜線：.gitignore 的 CRLF 空白行會讓那種寫法永遠回報「已忽略」
    git("check-ignore", "-q", "--no-index", `${target}/x`);
    return true; // 產出物（截圖、log、報告）本來就不在版控裡
  } catch {
    return false;
  }
}

const documents = files.filter(
  (file) =>
    /^(?:AGENTS|CLAUDE|README|DESIGN)\.md$/.test(file) ||
    /^(?:cypress|\.claude|\.github)\/.*\.md$/.test(file),
);
const scripts = JSON.parse(readFileSync("package.json", "utf8")).scripts;
const problems = [];

for (const document of documents) {
  readFileSync(document, "utf8").split(/\r?\n/).forEach((line, index) => {
    const report = (message) => problems.push(`${document}:${index + 1}  ${message}`);

    // 專案路徑。遇到 <佔位符>、*、{a,b} 就停，只檢查前面確定的部分
    for (const { 0: match, index: start } of line.matchAll(
      /(?<![\w./@-])(?:src|cypress|scripts|tests|docs|public|figma-design|\.github|\.claude)\/(?:[\w./-]|\[[\w.-]+\])+/g,
    )) {
      const partial = /[<*{$]/.test(line[start + match.length] ?? "");
      const target = partial
        ? match.slice(0, match.lastIndexOf("/"))
        : match.replace(/[.\-]+$/, "").replace(/\/$/, "");
      if (!known.has(target) && !isIgnored(target)) report(`找不到 ${target}`);
    }

    for (const [, name] of line.matchAll(/npm run (?:--silent )?([\w:-]+)/g)) {
      if (!scripts[name]) report(`package.json 沒有 ${name} 這個指令`);
    }

    for (const [, link] of line.matchAll(/\]\((?!https?:|#|mailto:)([^)#\s]+)/g)) {
      const target = path.posix.normalize(path.posix.join(path.posix.dirname(document), link)).replace(/\/$/, "");
      if (!known.has(target)) report(`連結失效 ${link}`);
    }
  });
}

if (problems.length) {
  console.error(problems.join("\n"));
  console.error(`\n✘ ${problems.length} 處過時（檢查了 ${documents.length} 份文件）`);
  process.exit(1);
}
console.log(`✔ ${documents.length} 份文件提到的路徑、指令與連結都存在`);
