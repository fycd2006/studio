// 程式碼反模式棘輪檢查：npm run check:code
//
// 只降不升的預算制：不靠散文提醒，改以 TypeScript Compiler API 精確掃描程式碼，
// 避免已修過的反模式回流。註解與字串字面量不會被誤判為呼叫或 JSX 屬性。
// 限制：總量預算制允許舊違規換成新違規，縮減時請同步下調 max。
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import ts from "typescript";

export const RULES = [
  {
    name: "reversed-tailwind-state-descendant",
    max: 0,
    // Tailwind v3 會把 data-[state=closed]:[&_*]: 編譯成 *[data-state="closed"]（後代需自帶 state），
    // 正確寫法為 [&_*]:data-[state=closed]:（見 EmberDrawDialog.tsx）。排除 group-/peer-data-[state=...]。
  },
  {
    name: "ts-suppression",
    max: 0,
    // 禁止以 @ts-ignore / @ts-nocheck / @ts-expect-error 壓掉型別錯誤（@ts-check 允許）。
  },
  {
    name: "native-blocking-dialog",
    max: 1,
    // 禁止新增 window/globalThis/self 或未遮蔽的 confirm/alert/prompt 阻塞對話框。
    // 目前唯一基線：src/components/AppShell.tsx:98。
  },
  {
    name: "dangerously-set-inner-html",
    max: 11,
    // 鎖定 JSX dangerouslySetInnerHTML 基線；不涵蓋 spread props 與 React.createElement()。
  },
];

const DATA_STATE_VARIANT_PATTERN = /^data-\[state=[^\]\s]+\]$/;
const DESCENDANT_VARIANT_PATTERN = /^\[&(?:_|>|\s)/;
const TS_SUPPRESSION_PATTERN = /^\s*(?:\/{2,}|\/\*+|\*)?\s*@ts-(?:ignore|nocheck|expect-error)\b/;
const GLOBAL_OBJECTS = new Set(["window", "globalThis", "self"]);
const DIALOG_NAMES = new Set(["confirm", "alert", "prompt"]);

function getScriptKind(filename) {
  const ext = path.extname(filename).toLowerCase();
  if (ext === ".tsx") return ts.ScriptKind.TSX;
  if (ext === ".jsx") return ts.ScriptKind.JSX;
  if (ext === ".js" || ext === ".mjs" || ext === ".cjs") return ts.ScriptKind.JS;
  return ts.ScriptKind.TS;
}

function getLine(sourceFile, pos) {
  return sourceFile.getLineAndCharacterOfPosition(pos).line + 1;
}

function unwrapParens(node) {
  let current = node;
  while (ts.isParenthesizedExpression(current) || ts.isNonNullExpression(current)) {
    current = current.expression;
  }
  return current;
}

function getStaticStringValue(node) {
  const inner = unwrapParens(node);
  if (ts.isStringLiteral(inner) || ts.isNoSubstitutionTemplateLiteral(inner)) {
    return inner.text;
  }
  return null;
}

/**
 * 依 bracket 深度切開 Tailwind variant，避免 [&_a[href]] 或中繼 hover: 漏判。
 * @param {string} token
 * @returns {string[]}
 */
function splitTopLevelVariants(token) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < token.length; i++) {
    const ch = token[i];
    if (ch === "[") depth++;
    else if (ch === "]" && depth > 0) depth--;
    else if (ch === ":" && depth === 0) {
      parts.push(token.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(token.slice(start));
  return parts;
}

function isReversedStateDescendantToken(token) {
  const variants = splitTopLevelVariants(token).slice(0, -1);
  let seenState = false;
  for (const variant of variants) {
    if (DATA_STATE_VARIANT_PATTERN.test(variant)) {
      seenState = true;
    } else if (seenState && DESCENDANT_VARIANT_PATTERN.test(variant)) {
      return true;
    }
  }
  return false;
}

function getRawStringSpan(node, sourceFile) {
  const start = node.getStart(sourceFile) + 1;
  if (ts.isTemplateHead(node) || ts.isTemplateMiddle(node)) {
    return [start, node.getEnd() - 2];
  }
  return [start, node.getEnd() - 1];
}

function collectDeclaredNames(sourceFile) {
  /** @type {Map<ts.Node, Set<string>>} */
  const scopes = new Map();

  function getScope(node) {
    let set = scopes.get(node);
    if (!set) {
      set = new Set();
      scopes.set(node, set);
    }
    return set;
  }

  function addBindingName(scopeSet, name) {
    if (!name) return;
    if (ts.isIdentifier(name)) {
      scopeSet.add(name.text);
      return;
    }
    if (ts.isObjectBindingPattern(name) || ts.isArrayBindingPattern(name)) {
      for (const el of name.elements) {
        if (ts.isBindingElement(el)) addBindingName(scopeSet, el.name);
      }
    }
  }

  function visit(node, currentScope, currentFunctionScope) {
    let nextScope = currentScope;
    let nextFunctionScope = currentFunctionScope;

    if (ts.isImportDeclaration(node) && node.importClause) {
      const rootScope = getScope(sourceFile);
      if (node.importClause.name) rootScope.add(node.importClause.name.text);
      const named = node.importClause.namedBindings;
      if (named) {
        if (ts.isNamespaceImport(named)) {
          rootScope.add(named.name.text);
        } else if (ts.isNamedImports(named)) {
          for (const spec of named.elements) rootScope.add(spec.name.text);
        }
      }
    }

    if (ts.isFunctionLike(node)) {
      // 只有 function declaration 會綁定到外層作用域；object method / getter / setter 不可污染外層
      if (ts.isFunctionDeclaration(node) && node.name && ts.isIdentifier(node.name)) {
        getScope(currentScope).add(node.name.text);
      }
      nextScope = node;
      nextFunctionScope = node;
      const fnScope = getScope(node);
      if (ts.isFunctionExpression(node) && node.name && ts.isIdentifier(node.name)) {
        fnScope.add(node.name.text);
      }
      for (const param of node.parameters) {
        addBindingName(fnScope, param.name);
      }
    } else if (ts.isClassStaticBlockDeclaration(node)) {
      // ES2022 class static block 建立獨立的 var 與 let/const 作用域
      nextScope = node;
      nextFunctionScope = node;
    } else if (
      ts.isBlock(node) ||
      ts.isCaseBlock(node) ||
      ts.isCatchClause(node) ||
      ts.isForStatement(node) ||
      ts.isForOfStatement(node) ||
      ts.isForInStatement(node)
    ) {
      nextScope = node;
      if (ts.isCatchClause(node) && node.variableDeclaration) {
        addBindingName(getScope(node), node.variableDeclaration.name);
      }
    } else if (ts.isClassDeclaration(node) && node.name) {
      getScope(currentScope).add(node.name.text);
    } else if (ts.isVariableDeclaration(node)) {
      const list = node.parent;
      const isVar =
        ts.isVariableDeclarationList(list) &&
        (list.flags & ts.NodeFlags.BlockScoped) === 0;
      addBindingName(getScope(isVar ? currentFunctionScope : currentScope), node.name);
    }

    ts.forEachChild(node, (child) => visit(child, nextScope, nextFunctionScope));
  }

  visit(sourceFile, sourceFile, sourceFile);

  function isShadowed(node, identifier) {
    let current = node.parent;
    while (current) {
      const set = scopes.get(current);
      if (set?.has(identifier)) return true;
      current = current.parent;
    }
    return false;
  }

  return isShadowed;
}

/**
 * 掃描單一檔案並回傳各規則命中之行號列表。
 * @param {string} filename
 * @param {string} source
 * @returns {Record<string, number[]>}
 */
export function scanSource(filename, source) {
  const sourceFile = ts.createSourceFile(
    filename,
    source,
    ts.ScriptTarget.Latest,
    true,
    getScriptKind(filename),
  );

  /** @type {Record<string, number[]>} */
  const hits = Object.fromEntries(RULES.map((rule) => [rule.name, []]));
  const isShadowed = collectDeclaredNames(sourceFile);
  const seenComments = new Set();

  function checkCommentRange(range) {
    const key = `${range.pos}:${range.end}`;
    if (seenComments.has(key)) return;
    seenComments.add(key);

    const text = source.slice(range.pos, range.end);
    const lines = text.split(/\r?\n/);
    const startLine = getLine(sourceFile, range.pos);
    for (let i = 0; i < lines.length; i++) {
      if (TS_SUPPRESSION_PATTERN.test(lines[i])) {
        hits["ts-suppression"].push(startLine + i);
      }
    }
  }

  function collectComments(node) {
    const leading = ts.getLeadingCommentRanges(source, node.getFullStart());
    if (leading) for (const range of leading) checkCommentRange(range);
    const trailing = ts.getTrailingCommentRanges(source, node.getEnd());
    if (trailing) for (const range of trailing) checkCommentRange(range);
    // 用 getChildren() 走遍所有 token（含 `{`、`;` 等標點），避免 forEachChild 漏掉緊跟標點的註解
    const children = node.getChildren(sourceFile);
    for (const child of children) collectComments(child);
  }

  function checkClassSpan(rawStart, rawEnd) {
    if (rawEnd <= rawStart) return;
    const rawText = source.slice(rawStart, rawEnd);
    // 保留 raw 偏移量以對齊 CRLF 行號；遇到 \\ 視為跳脫反斜線本身，\n / \t 等視為分隔符
    const sepPattern = /\\\\|\\(?:[nrtfv]|\r?\n)|\s+/g;
    let cursor = 0;
    let sep;
    const checkToken = (start, end) => {
      if (end <= start) return;
      if (isReversedStateDescendantToken(rawText.slice(start, end))) {
        hits["reversed-tailwind-state-descendant"].push(getLine(sourceFile, rawStart + start));
      }
    };
    while ((sep = sepPattern.exec(rawText)) !== null) {
      if (sep[0] === "\\\\") continue;
      checkToken(cursor, sep.index);
      cursor = sep.index + sep[0].length;
    }
    checkToken(cursor, rawText.length);
  }

  function isNativeDialogCall(node) {
    const callee = unwrapParens(node.expression);
    if (ts.isIdentifier(callee)) {
      return DIALOG_NAMES.has(callee.text) && !isShadowed(callee, callee.text);
    }
    if (ts.isPropertyAccessExpression(callee)) {
      const obj = unwrapParens(callee.expression);
      return (
        ts.isIdentifier(obj) &&
        GLOBAL_OBJECTS.has(obj.text) &&
        !isShadowed(obj, obj.text) &&
        DIALOG_NAMES.has(callee.name.text)
      );
    }
    if (ts.isElementAccessExpression(callee)) {
      const obj = unwrapParens(callee.expression);
      const key = getStaticStringValue(callee.argumentExpression);
      return (
        ts.isIdentifier(obj) &&
        GLOBAL_OBJECTS.has(obj.text) &&
        !isShadowed(obj, obj.text) &&
        key !== null &&
        DIALOG_NAMES.has(key)
      );
    }
    return false;
  }

  function visit(node) {
    if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node)
    ) {
      // 只掃描靜態樣式字串，排除 import/export specifier
      const isModuleSpecifier =
        (ts.isImportDeclaration(node.parent) || ts.isExportDeclaration(node.parent)) &&
        node.parent.moduleSpecifier === node;
      if (!isModuleSpecifier) {
        const [rawStart, rawEnd] = getRawStringSpan(node, sourceFile);
        checkClassSpan(rawStart, rawEnd);
      }
    }

    if (ts.isCallExpression(node) && isNativeDialogCall(node)) {
      hits["native-blocking-dialog"].push(getLine(sourceFile, node.getStart(sourceFile)));
    }

    if (
      ts.isJsxAttribute(node) &&
      node.name.getText(sourceFile) === "dangerouslySetInnerHTML"
    ) {
      hits["dangerously-set-inner-html"].push(getLine(sourceFile, node.getStart(sourceFile)));
    }

    ts.forEachChild(node, visit);
  }

  collectComments(sourceFile);
  visit(sourceFile);

  for (const lines of Object.values(hits)) lines.sort((a, b) => a - b);
  return hits;
}

function main() {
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
        /^src\/(?:app|components|lib|pages)\/.*\.(?:js|jsx|ts|tsx)$/.test(file),
    );

  let failed = false;

  /** @type {Map<string, { total: number, byFile: Map<string, number[]> }>} */
  const totals = new Map(RULES.map((rule) => [rule.name, { total: 0, byFile: new Map() }]));

  for (const file of gitFiles) {
    const source = readFileSync(file, "utf8");
    const result = scanSource(file, source);
    for (const rule of RULES) {
      const lines = result[rule.name];
      if (lines.length > 0) {
        const entry = totals.get(rule.name);
        entry.total += lines.length;
        entry.byFile.set(file, lines);
      }
    }
  }

  for (const rule of RULES) {
    const entry = totals.get(rule.name);
    if (entry.total > rule.max) {
      failed = true;
      console.error(`✘ ${rule.name}: ${entry.total} / ${rule.max}（超出預算 ${entry.total - rule.max}）`);
      const topFiles = [...entry.byFile.entries()]
        .sort((a, b) => b[1].length - a[1].length)
        .slice(0, 5);
      for (const [file, lines] of topFiles) {
        console.error(`    ${file} (${lines.length}) — L${lines.slice(0, 5).join(", L")}`);
      }
    } else if (entry.total < rule.max) {
      console.log(`✔ ${rule.name}: ${entry.total} / ${rule.max}（已減少 ${rule.max - entry.total}，可收緊門檻）`);
    } else {
      console.log(`✔ ${rule.name}: ${entry.total} / ${rule.max}`);
    }
  }

  if (failed) {
    console.error("\n✘ 程式碼反模式檢查未通過");
    process.exit(1);
  }
  console.log(`\n✔ 程式碼反模式棘輪檢查通過（掃描 ${gitFiles.length} 個檔案）`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main();
}
