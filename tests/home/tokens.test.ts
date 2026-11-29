// tokens.css and tokens.ts (mirrored into src/theme.ts) must hold the same values.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { EVL_TOKENS } from "../../src/home/tokens.ts";

const css = readFileSync(new URL("../../src/home/tokens.css", import.meta.url), "utf8");
const rootBlock = /:root\s*\{([\s\S]*?)\}/.exec(css)?.[1] ?? "";
const declared = Object.fromEntries(
  [...rootBlock.matchAll(/(--evl-[\w-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim().replace(/\s+/g, " ")])
);

test("every token in tokens.ts is declared in tokens.css with the same value", () => {
  for (const [name, value] of Object.entries(EVL_TOKENS)) {
    assert.equal(declared[name], value, name);
  }
});

test("tokens.css declares nothing that tokens.ts lacks", () => {
  assert.deepEqual(Object.keys(declared).sort(), Object.keys(EVL_TOKENS).sort());
});

test("the brief's fixed values", () => {
  assert.equal(EVL_TOKENS["--evl-green"], "#16a34a");
  assert.equal(EVL_TOKENS["--evl-green-ink"], "#12863d");
  assert.equal(EVL_TOKENS["--evl-r-card"], "18px");
  assert.equal(EVL_TOKENS["--evl-r-pill"], "999px");
});
