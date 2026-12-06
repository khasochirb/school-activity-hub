import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import {
  HELP_PAGES,
  HELP_PAGE_ORDER,
  HELP_STEP_COUNT,
  HELP_STORAGE_PREFIX,
  hasHelpTip,
  helpAudienceFor,
  helpStorageKey,
  helpTipKey,
} from "../src/lib/help/help-tips.ts";
import { en } from "../src/lib/i18n/dictionaries/en.ts";
import { mn } from "../src/lib/i18n/dictionaries/mn.ts";

function read(path) {
  return readFileSync(join(process.cwd(), path), "utf8");
}

function lookup(dictionary, key) {
  return key.split(".").reduce((node, part) => (node && typeof node === "object" ? node[part] : undefined), dictionary);
}

test("every tip has a title and at least one step in English and Mongolian", () => {
  for (const [page, audiences] of Object.entries(HELP_PAGES)) {
    for (const audience of audiences) {
      const base = helpTipKey(page, audience);

      for (const [name, dictionary] of [["en", en], ["mn", mn]]) {
        assert.equal(typeof lookup(dictionary, `${base}.title`), "string", `${name} ${base}.title`);
        assert.equal(typeof lookup(dictionary, `${base}.step1`), "string", `${name} ${base}.step1`);
      }

      // Both languages have the same steps.
      for (let step = 1; step <= HELP_STEP_COUNT; step += 1) {
        assert.equal(
          typeof lookup(en, `${base}.step${step}`),
          typeof lookup(mn, `${base}.step${step}`),
          `${base}.step${step} in both languages`,
        );
      }
    }
  }
});

test("the Help page lists every page once", () => {
  assert.deepEqual([...HELP_PAGE_ORDER].sort(), Object.keys(HELP_PAGES).sort());
  assert.equal(new Set(HELP_PAGE_ORDER).size, HELP_PAGE_ORDER.length);
});

test("roles map to the right audience", () => {
  assert.equal(helpAudienceFor("student"), "student");
  assert.equal(helpAudienceFor("teacher"), "staff");
  assert.equal(helpAudienceFor("school_admin"), "staff");
  assert.equal(helpAudienceFor("parent"), "parent");
  assert.equal(helpAudienceFor("super_admin"), null);
  assert.equal(helpAudienceFor(null), null);
  assert.equal(hasHelpTip("approvals", "student"), false);
  assert.equal(hasHelpTip("family", "parent"), true);
});

test("a closed tip is remembered per page and audience", () => {
  assert.equal(helpStorageKey("events", "staff"), `${HELP_STORAGE_PREFIX}events.staff`);
  assert.notEqual(helpStorageKey("events", "staff"), helpStorageKey("events", "student"));
});

test("each page with a tip shows it", () => {
  const files = {
    announcements: "src/app/(admin)/announcements/page.tsx",
    approvals: "src/app/(admin)/approvals/page.tsx",
    clubs: "src/app/(admin)/clubs/page.tsx",
    dashboard: "src/app/(admin)/dashboard/page.tsx",
    events: "src/app/(admin)/events/page.tsx",
    family: "src/app/family/page.tsx",
    inviteCodes: "src/app/(admin)/invite-codes/page.tsx",
    portfolio: "src/app/(admin)/portfolio/page.tsx",
    schedule: "src/app/(admin)/schedule/page.tsx",
    students: "src/app/(admin)/students/page.tsx",
    surveys: "src/app/(admin)/surveys/page.tsx",
  };

  assert.deepEqual(Object.keys(files).sort(), Object.keys(HELP_PAGES).sort());

  for (const [page, file] of Object.entries(files)) {
    assert.match(read(file), new RegExp(`<PageTip page="${page}" />`), file);
  }
});

test("the Help page is in the menu and parents get no link to it", () => {
  assert.match(read("src/app/(admin)/_components/app-shell.tsx"), /href: "\/help".*labelKey: "nav.help"/);
  assert.match(read("src/components/help/page-tip.tsx"), /helpHref=\{audience === "parent" \? null : "\/help"\}/);
  assert.equal(typeof en.nav.help, "string");
  assert.equal(typeof mn.nav.help, "string");
});
