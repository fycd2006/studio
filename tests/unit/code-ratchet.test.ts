import test from "node:test";
import assert from "node:assert/strict";
import { scanSource } from "../../scripts/check-code-ratchet.mjs";

test("reversed-tailwind-state-descendant 只抓反向寫法且排除 group-/peer-", () => {
  const sample = [
    `const ok1 = "[&_*]:data-[state=closed]:pointer-events-none";`,
    `const ok2 = "group-data-[state=closed]:[&_*]:opacity-0 peer-data-[state=open]:[&>*]:flex";`,
    `const ok3 = "dark:group-data-[state=open]:[&_*]:block";`,
    `const bad1 = "data-[state=closed]:[&_*]:pointer-events-none";`,
    `const bad2 = "foo dark:data-[state=open]:[&>*]:flex data-[state=closed]:[&__svg]:hidden";`,
    `const bad3 = \`p-2 \${true ? "a" : "b"} data-[state=active]:[&_*]:text-primary\`;`,
    `const bad4 = "data-[state=open]:hover:[&_*]:hidden data-[state=open]:[&_a[href]]:hidden";`,
    `const bad5 = \`ok`,
    `  data-[state=closed]:[&_*]:opacity-0\`;`,
    `const bad6 = "foo\\ndata-[state=open]:[&_*]:hidden";`,
    `// data-[state=closed]:[&_*]:pointer-events-none`,
  ].join("\r\n");

  const hits = scanSource("sample.tsx", sample);
  assert.deepEqual(hits["reversed-tailwind-state-descendant"], [4, 5, 5, 6, 7, 7, 9, 10]);
});

test("ts-suppression 抓真實註解指令（含標點後與純註解檔）並忽略字串與 @ts-check", () => {
  const sample = [
    `// @ts-check`,
    `const doc = "// @ts-ignore";`,
    `const prose = "do not use @ts-nocheck here";`,
    `// @ts-ignore legacy`,
    `function f() { // @ts-ignore`,
    `  missing();`,
    `}`,
    `/*`,
    ` * @ts-expect-error deliberate`,
    ` */`,
    `const x = 1; // @ts-nocheck`,
  ].join("\n");

  const hits = scanSource("sample.ts", sample);
  assert.deepEqual(hits["ts-suppression"], [4, 5, 9, 11]);
  assert.deepEqual(scanSource("only-comment.ts", "// @ts-nocheck\n")["ts-suppression"], [1]);
});

test("native-blocking-dialog 精準區分全域呼叫、區域遮蔽與物件方法", () => {
  const sample = [
    `window.confirm("ok?");`,
    `globalThis.alert?.("hi");`,
    `self["prompt"]("name");`,
    `window["confirm"]("bracket");`,
    `prompt("bare");`,
    `promptEvent.prompt();`,
    `const ui = { confirm() {} };`,
    `confirm("not-shadowed-by-method");`,
    `function f(window: { confirm: (m: string) => boolean }) { return window.confirm("local"); }`,
    `function g() { if (true) { var alert = () => {}; } alert("hoisted-var"); }`,
    `function h() { const fn = function prompt() {}; prompt("outer-not-shadowed"); }`,
    `switch (1) { case 1: const alert = () => {}; break; }`,
    `alert("global-after-switch");`,
    `class C { static { var window = {}; } }`,
    `window.alert("global-after-static");`,
    `const s = "window.alert('no')";`,
    `// window.confirm('comment')`,
  ].join("\n");

  const hits = scanSource("sample.ts", sample);
  assert.deepEqual(hits["native-blocking-dialog"], [1, 2, 3, 4, 5, 8, 11, 13, 15]);
});

test("dangerously-set-inner-html 透過 JSX AST 偵測（含多行與排除註解字串）", () => {
  const sample = [
    `const label = "dangerouslySetInnerHTML";`,
    `// <div dangerouslySetInnerHTML={{ __html: "" }} />`,
    `export function Demo() {`,
    `  return (`,
    `    <>`,
    `      <div dangerouslySetInnerHTML={{ __html: "a" }} />`,
    `      <span`,
    `        dangerouslySetInnerHTML={{ __html: "b" }}`,
    `      />`,
    `    </>`,
    `  );`,
    `}`,
  ].join("\n");

  const hits = scanSource("sample.tsx", sample);
  assert.deepEqual(hits["dangerously-set-inner-html"], [6, 8]);
});
