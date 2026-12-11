import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const read = (path) => readFileSync(join(process.cwd(), path), "utf8");

function reactivateAction() {
  const actions = read("src/app/(admin)/students/actions.ts");
  const start = actions.indexOf("export async function markStudentActive");
  assert.ok(start >= 0, "markStudentActive exists");
  const next = actions.indexOf("\nexport ", start + 1);
  return actions.slice(start, next === -1 ? undefined : next);
}

test("only school admins can reactivate a student", () => {
  const action = reactivateAction();

  assert.match(action, /if \(!profile \|\| profile\.role !== "school_admin"\) \{\s+redirect\("\/dashboard"\)/);
  assert.match(
    read("src/app/(admin)/students/page.tsx"),
    /canReactivate=\{profile\.role === "school_admin"\}/,
  );
});

test("reactivation only moves inactive students, never graduated or withdrawn", () => {
  assert.match(reactivateAction(), /\.update\(\{ status: "active" \}\)[\s\S]*\.eq\("status", "inactive"\)/);
  assert.match(
    read("src/app/(admin)/students/page.tsx"),
    /if \(student\.status !== "inactive" \|\| !canReactivate\) \{\s+return null;/,
  );
});
