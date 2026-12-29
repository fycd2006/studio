// 設計規範棘輪檢查：npm run check:design
//
// 只降不升的預算制：不要求一次修完所有歷史設計債，但防止新的違規回流。
// 每修完一頁或一個 PR，就把這裡對應的 max 往下鎖緊。
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";

const LAYOUT_FILE = "src/app/layout.tsx";
const MAX_GOOGLE_FONTS = 2;

const RULES = [
  {
    name: "transition-all",
    max: 0,
    pattern: /\btransition-all\b|transition:\s*all\b/g,
  },
  {
    name: "font-mono",
    max: 6,
    pattern: /\bfont-mono\b/g,
  },
  {
    name: "architectural-tag",
    max: 0,
    pattern: /\barchitectural-tag\b/g,
  },
  {
    name: "bare-outline-none",
    max: 0,
    pattern: /(?<![\w:-])outline-none(?![\w-])/g,
  },
  {
    name: "layout-transition",
    max: 0,
    pattern: /\btransition-\[[^\]]*\b(?:width|height|top|right|bottom|left|margin|padding|grid-template-columns|grid-template-rows)\b[^\]]*\]/g,
  },
  {
    name: "nonstandard-color-opacity",
    max: 0,
    pattern: /(?<![\w-])(?:text-(?!(?:xs|sm|base|lg|xl|[2-9]xl)\/)|(?:bg|border|ring|from|via|to|fill|stroke|shadow)-)(?:[\w-]+|\[(?:#[\da-fA-F]+|(?:rgba?|hsla?|oklch|oklab)\([^\]]+\)|color:[^\]]+)\])\/(?!(?:100|[1-9]?[05])(?![\w.-]))\d+(?:\.\d+)?(?![\w.-])/g,
  },
  {
    name: "micro-text-sub12",
    max: 0,
    pattern: /\btext-\[(?:[0-9]|1[01])(?:\.\d+)?px\]/g,
  },
  {
    name: "uppercase-tracked",
    max: 0,
    pattern: /(?:uppercase[^\n"'`]*tracking-|tracking-[^\n"'`]*uppercase)/g,
  },
  {
    name: "idle-pulse",
    max: 0,
    pattern: /(?<![.\w-])animate-(?:pulse|bounce|ping)(?![\w-])/g,
    exclude: new Set(["src/components/ui/skeleton.tsx"]),
  },
];

const gitFiles = execFileSync(
  "git",
  ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
  { encoding: "utf8", maxBuffer: 1 << 26 },
)
  .split("\0")
  .filter(
    (file) =>
      file &&
      existsSync(file) &&
      /^src\/(?:app|components|lib|pages)\/.*\.(?:js|jsx|ts|tsx|css|mdx)$/.test(file),
  );

let failed = false;

// 硬不變量：Google Fonts 匯入數量 <= 2
const layoutSource = readFileSync(LAYOUT_FILE, "utf8");
const fontImportMatch = layoutSource.match(
  /import\s*\{([^}]+)\}\s*from\s*["']next\/font\/google["']/,
);
const importedFonts = fontImportMatch
  ? fontImportMatch[1]
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
  : [];

if (importedFonts.length > MAX_GOOGLE_FONTS) {
  failed = true;
  console.error(
    `✘ google-fonts: ${importedFonts.length} / ${MAX_GOOGLE_FONTS}（${importedFonts.join(", ")}）`,
  );
} else {
  console.log(
    `✔ google-fonts: ${importedFonts.length} / ${MAX_GOOGLE_FONTS}（${importedFonts.join(", ")}）`,
  );
}

// 只降不升棘輪
const fileContents = new Map(
  gitFiles.map((file) => [file, readFileSync(file, "utf8").split(/\r?\n/)]),
);

for (const rule of RULES) {
  let total = 0;
  const byFile = new Map();

  for (const [file, lines] of fileContents) {
    if (rule.exclude?.has(file)) continue;
    let fileCount = 0;
    const sampleLines = [];
    for (let i = 0; i < lines.length; i++) {
      const regex = new RegExp(rule.pattern.source, rule.pattern.flags);
      const matches = lines[i].match(regex);
      if (matches?.length) {
        fileCount += matches.length;
        if (sampleLines.length < 3) sampleLines.push(i + 1);
      }
    }
    if (fileCount > 0) {
      total += fileCount;
      byFile.set(file, { count: fileCount, sampleLines });
    }
  }

  if (total > rule.max) {
    failed = true;
    console.error(`✘ ${rule.name}: ${total} / ${rule.max}（超出預算 ${total - rule.max}）`);
    const topFiles = [...byFile.entries()]
      .sort((a, b) => b[1].count - a[1].count)
      .slice(0, 5);
    for (const [file, info] of topFiles) {
      console.error(`    ${file} (${info.count}) — L${info.sampleLines.join(", L")}`);
    }
  } else if (total < rule.max && Number.isFinite(rule.max)) {
    console.log(
      `✔ ${rule.name}: ${total} / ${rule.max}（已減少 ${rule.max - total}，可收緊門檻）`,
    );
  } else {
    console.log(`✔ ${rule.name}: ${total} / ${rule.max}`);
  }
}

if (failed) {
  console.error("\n✘ 設計規範檢查未通過");
  process.exit(1);
}
console.log("\n✔ 設計規範棘輪檢查通過");
