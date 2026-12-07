import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import {
  brandPalette,
  buildIdentityImagePath,
  identityImageUrl,
  isControlledIdentityImagePath,
  normalizeUrl,
  parseIdentityInput,
  schoolDisplayName,
  schoolInitials,
  schoolShortName,
} from "../src/lib/site/school-identity.ts";

const read = (path) => readFileSync(join(process.cwd(), path), "utf8");
const SCHOOL = "c7279f2d-10b3-4f7e-8971-05bfc780af6c";
const FILE = "33333333-3333-4333-8333-333333333333";
const form = (values) => (name) => values[name] ?? "";

test("identity input is cleaned and checked", () => {
  const parsed = parseIdentityInput(
    form({
      brand_color: "#8B1E2D",
      email: "info@school.mn",
      facebook_url: "facebook.com/neb2school",
      founded_year: "1961",
      official_name: "  Нийслэлийн   ЕБ-ын 2 дугаар сургууль ",
      website_url: "school.mn",
    }),
    2026,
  );

  assert.equal(parsed.ok, true);
  assert.equal(parsed.value.official_name, "Нийслэлийн ЕБ-ын 2 дугаар сургууль");
  assert.equal(parsed.value.website_url, "https://school.mn/");
  assert.equal(parsed.value.facebook_url, "https://facebook.com/neb2school");
  assert.equal(parsed.value.founded_year, 1961);
  assert.equal(parsed.value.brand_color, "#8b1e2d");
  assert.equal(parsed.value.motto, null);
});

test("bad identity input names the field", () => {
  assert.deepEqual(parseIdentityInput(form({ website_url: "javascript:alert(1)" })), { error: "badWebsite", field: "website_url", ok: false });
  assert.deepEqual(parseIdentityInput(form({ facebook_url: "https://evil.example/fb" })), { error: "badFacebook", field: "facebook_url", ok: false });
  assert.deepEqual(parseIdentityInput(form({ email: "nope" })), { error: "badEmail", field: "email", ok: false });
  assert.deepEqual(parseIdentityInput(form({ founded_year: "3000" }), 2026), { error: "badYear", field: "founded_year", ok: false });
  assert.deepEqual(parseIdentityInput(form({ brand_color: "red" })), { error: "badColor", field: "brand_color", ok: false });
  assert.deepEqual(parseIdentityInput(form({ motto: "x".repeat(161) })), { error: "tooLong", field: "motto", ok: false });
  assert.equal(normalizeUrl("data:text/html,hi"), null);
});

test("names, initials and colours", () => {
  assert.equal(schoolDisplayName({ name: "Short", official_name: "Official" }), "Official");
  assert.equal(schoolDisplayName({ name: "Short", official_name: " " }), "Short");
  assert.equal(schoolShortName({ name: "Long name", short_name: "2-р сургууль" }), "2-р сургууль");
  assert.equal(schoolInitials("Нийслэлийн ерөнхий боловсролын 2 дугаар сургууль"), "НЕ");
  assert.equal(brandPalette(null).ink, "#ffffff");
  assert.equal(brandPalette("#ffd200").ink, "#111827");
  assert.equal(brandPalette("not a colour").base, "#1f3a93");
});

test("identity images only live at server-chosen paths", () => {
  const path = buildIdentityImagePath(SCHOOL, "logo", FILE, "png");
  assert.equal(isControlledIdentityImagePath(path, SCHOOL, "logo"), true);
  assert.equal(isControlledIdentityImagePath(path, SCHOOL, "hero"), false);
  assert.equal(isControlledIdentityImagePath(`${SCHOOL}/identity/logo/../x.png`, SCHOOL, "logo"), false);
  assert.equal(isControlledIdentityImagePath(path.replace(SCHOOL, "11111111-1111-4111-8111-111111111111"), SCHOOL, "logo"), false);
  assert.equal(identityImageUrl("neb-2", "logo", path), `/s/neb-2/logo?v=${FILE}.png`);
  assert.equal(identityImageUrl("neb-2", "logo", null), null);
});

test("signed-in users can no longer rewrite protected school columns", () => {
  const migration = read("supabase/migrations/202611300001_add_school_identity.sql");
  assert.match(migration, /revoke insert, update, delete, truncate on public\.schools from anon, authenticated;/);
  assert.match(migration, /grant update \(name, province\) on public\.schools to authenticated;/);
  assert.match(read("supabase/schema.sql"), /grant update \(name, province\) on public\.schools to authenticated;/);
});

test("only school admins save identity, and only platform admins mark a school official", () => {
  const actions = read("src/app/(admin)/settings/identity-actions.ts");
  assert.match(actions, /profile\.role !== "school_admin"/);
  assert.match(actions, /\.eq\("id", profile\.school_id\)/);
  assert.doesNotMatch(actions, /partnered_at/);
  const platform = read("src/app/(admin)/super-admin/schools/[schoolId]/actions.ts");
  const official = platform.slice(platform.indexOf("export async function setSchoolOfficialPartner"));
  assert.match(official, /await requirePlatformAdmin\(\)/);
  assert.match(official, /partnered_at: official \?/);
});

test("the public site, sign-in page and app wear the school's identity", () => {
  const view = read("src/app/s/[school]/site-view.tsx");
  assert.match(view, /<SchoolCrest school=\{school\} \/>/);
  assert.match(view, /school\.partnered_at \? <OfficialBadge/);
  assert.match(view, /href=\{`\/login\?school=\$\{school\.slug\}`\}/);
  assert.match(read("src/app/login/page.tsx"), /getPublicSchool\(schoolSlug\)/);
  assert.match(read("src/app/(admin)/layout.tsx"), /schoolLogoUrl:/);
  assert.match(read("src/app/(admin)/site/actions.ts"), /"visit", "logo", "hero"/);
});
