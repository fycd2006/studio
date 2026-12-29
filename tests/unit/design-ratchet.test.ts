import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = readFileSync(
  new URL("../../scripts/check-design-ratchet.mjs", import.meta.url),
  "utf8",
);

function rule(name: string): RegExp {
  const start = source.indexOf(`name: "${name}"`);
  assert.notEqual(start, -1);

  const line = source.slice(start)
    .split(/\r?\n/)
    .find((value) => value.trim().startsWith("pattern: /"));

  assert.ok(line);
  const match = line.trim().match(/^pattern: \/(.*)\/g,$/);
  assert.ok(match);

  return new RegExp(match[1]);
}

test("outline utility 必須完整匹配", () => {
  const pattern = rule("bare-outline-none");

  assert.equal(pattern.test("outline-none"), true);
  assert.equal(pattern.test("outline-none-custom"), false);
  assert.equal(pattern.test("focus:outline-none"), false);
  assert.equal(pattern.test("focus-visible:outline-none"), false);
});

test("idle animation 必須完整匹配", () => {
  const pattern = rule("idle-pulse");

  assert.equal(pattern.test("animate-pulse"), true);
  assert.equal(pattern.test("animate-bounce"), true);
  assert.equal(pattern.test("animate-ping"), true);
  assert.equal(pattern.test("animate-pulse-soft"), false);
  assert.equal(pattern.test("animate-bounce-short"), false);
});

test("顏色透明度與字級行高分開判斷", () => {
  const pattern = rule("nonstandard-color-opacity");

  for (const value of [
    "bg-primary/20",
    "bg-black/25",
    "bg-black/[0.48]",
    "bg-[#FFFEFB]/[0.96]",
    "text-sm/6",
    "text-[14px]/6",
    "my-bg-white/37",
    "text-white/100",
    "ring-foreground/0",
  ]) {
    assert.equal(pattern.test(value), false, value);
  }

  for (const value of [
    "text-white/37",
    "border-red-500/101",
    "ring-foreground/9",
    "bg-[#123456]/37",
    "bg-[rgb(0,0,0)]/37",
    "bg-[color:var(--brand)]/37",
    "shadow-black/37",
    "bg-black/20.5",
  ]) {
    assert.equal(pattern.test(value), true, value);
  }
});
