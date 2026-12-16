import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import ts from "typescript";

function loadHelper() {
  const source = readFileSync(
    join(process.cwd(), "src/lib/supabase/fetch-all-rows.ts"),
    "utf8",
  );
  const output = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const runtimeModule = { exports: {} };
  new Function("exports", "module", output)(runtimeModule.exports, runtimeModule);
  return runtimeModule.exports;
}

const { chunk, fetchAllRows } = loadHelper();

function fakeTable(total, cap = 1000) {
  const rows = Array.from({ length: total }, (_, index) => index);
  const calls = [];
  const fetchPage = async (from, to) => {
    calls.push([from, to]);
    return { data: rows.slice(from, Math.min(to + 1, from + cap)), error: null };
  };
  return { calls, fetchPage };
}

test("reads past the 1000-row cap", async () => {
  const { calls, fetchPage } = fakeTable(2345);
  const { data, error } = await fetchAllRows(fetchPage);

  assert.equal(error, null);
  assert.equal(data.length, 2345);
  assert.deepEqual(calls, [[0, 999], [1000, 1999], [2000, 2999]]);
});

test("an exact multiple of the page size ends on an empty page", async () => {
  const { calls, fetchPage } = fakeTable(1000);
  const { data } = await fetchAllRows(fetchPage);

  assert.equal(data.length, 1000);
  assert.equal(calls.length, 2);
});

test("stops and reports the first error", async () => {
  let call = 0;
  const { data, error } = await fetchAllRows(async () => {
    call += 1;
    return call === 1
      ? { data: Array(1000).fill(1), error: null }
      : { data: null, error: { message: "boom" } };
  });

  assert.equal(data.length, 1000);
  assert.deepEqual(error, { message: "boom" });
});

test("chunk splits ids into groups", () => {
  assert.deepEqual(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assert.deepEqual(chunk([], 2), []);
});
