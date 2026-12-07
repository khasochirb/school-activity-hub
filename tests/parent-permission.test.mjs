import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const read = (path) => readFileSync(join(process.cwd(), path), "utf8");

test("turning permission on later asks for it from students already signed up", () => {
  const actions = read("src/app/(admin)/events/actions.ts");
  const safety = actions.slice(actions.indexOf("export async function updateEventSafety"), actions.indexOf("export async function updateEventDecisionInfo"));

  assert.match(safety, /if \(permissionRequired\) \{/);
  assert.match(safety, /\.update\(\{ permission_status: "pending" \}\)/);
  // Only those not asked yet: answers already given are kept.
  assert.match(safety, /\.eq\("permission_status", "not_required"\)/);
  assert.match(safety, /\.eq\("status", "registered"\)/);
});

test("parents see what waits for their answer and the teacher's note", () => {
  const page = read("src/app/family/page.tsx");
  assert.match(page, /family\.permission\.waitingTitle/);
  assert.match(page, /event\.permissionNote/);
  assert.match(read("src/lib/family/family-data.ts"), /permission_note/);
});

test("printed letters are for staff only and never cross schools", () => {
  const letters = read("src/app/print/permission/[eventId]/page.tsx");
  assert.match(letters, /if \(!isEventStaffActor\(actor\)\) redirect\("\/dashboard"\)/);
  assert.match(letters, /eventQuery = eventQuery\.eq\("school_id", actor\.profile\.school_id\)/);
  // Rosters are read only within the event's school.
  assert.match(letters, /\.from\("student_rosters"\)[\s\S]*?\.eq\("school_id", event\.school_id\)/);
  assert.match(read("src/app/(admin)/events/[eventId]/attendance/page.tsx"), /\/print\/permission\/\$\{event\.id\}/);
  assert.match(read("src/app/globals.css"), /\.permission-letter \{[^}]*\}[\s\S]*@media print \{[\s\S]*break-after: page/);
});

test("both dictionaries carry the letter text", () => {
  for (const file of ["en", "mn"]) {
    const text = read(`src/lib/i18n/dictionaries/${file}.ts`);
    assert.match(text, /  permissionLetter: \{/);
    assert.match(text, /waitingTitle:/);
    assert.match(text, /noteFromTeacher:/);
  }
});
