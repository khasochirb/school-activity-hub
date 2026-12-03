import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const read = (path) => readFileSync(join(process.cwd(), path), "utf8");

test("the password checklist uses the server's minimum length", () => {
  const form = read("src/app/join/join-form.tsx");
  const actions = read("src/app/join/actions.ts");
  const clientMin = Number(form.match(/PASSWORD_MIN_LENGTH = (\d+);/)?.[1]);
  const serverMin = Number(actions.match(/password\.length < (\d+)\)/)?.[1]);

  assert.equal(clientMin, 8);
  assert.equal(serverMin, clientMin);
  for (const path of ["src/lib/i18n/dictionaries/en.ts", "src/lib/i18n/dictionaries/mn.ts"]) {
    const rule = read(path).match(/passwordRuleLength: "([^"]+)"/)?.[1] ?? "";
    assert.match(rule, new RegExp(`\\b${clientMin}\\b`), `${path} rule names ${clientMin}`);
  }
});

test("join shows the password rules live and a show toggle on both fields", () => {
  const form = read("src/app/join/join-form.tsx");

  assert.match(form, /<PasswordRule met=\{longEnough\}/);
  assert.match(form, /<PasswordRule met=\{matches\}/);
  assert.equal(form.match(/<PasswordField\b/g)?.length, 2);
  assert.match(form, /type=\{visible \? "text" : "password"\}/);
  assert.match(form, /aria-pressed=\{visible\}/);
});

test("the invite code field gives an instruction, not a code that looks typed in", () => {
  for (const path of ["src/lib/i18n/dictionaries/en.ts", "src/lib/i18n/dictionaries/mn.ts"]) {
    const placeholder = read(path).match(/inviteCodePlaceholder: "([^"]+)"/)?.[1] ?? "";
    assert.doesNotMatch(placeholder, /[A-Z]{4}-[A-Z]{4}/);
    assert.match(read(path), /inviteCodeFormat: "[^"]*ABCD-EFGH-IJ"/);
  }
  assert.match(read("src/app/join/join-form.tsx"), /id="join-code-format"/);
});

test("a parent code on the student page links to the parent sign-up", () => {
  const actions = read("src/app/join/actions.ts");
  const form = read("src/app/join/join-form.tsx");

  assert.match(actions, /parentCode: inviteError === t\("auth\.join\.errors\.parentCode"\)/);
  assert.match(form, /state\.parentCode \?/);
  assert.match(form, /href="\/join\/parent"/);
});

test("the sign-in side panel has no button-like pill that does nothing", () => {
  const shell = read("src/components/auth-shell.tsx");

  assert.doesNotMatch(shell, /auth-panel-join/);
  assert.doesNotMatch(shell, /clubs\.actions\.join/);
  assert.doesNotMatch(read("src/app/globals.css"), /\.auth-panel-join/);
});

test("home offers one sign-in for everyone, a registered-student line and a parent link", () => {
  const home = read("src/app/page.tsx");

  assert.doesNotMatch(home, /landing\.staffSignIn/);
  assert.match(home, /href="\/login">\s*\{t\("landing\.signIn"\)\}/);
  assert.match(home, /t\("auth\.alreadyRegistered"\)/);
  assert.match(home, /href="\/join\/parent"/);
});

test("join links back to sign in", () => {
  const page = read("src/app/join/page.tsx");

  assert.match(page, /t\("auth\.alreadyRegistered"\)[\s\S]*href="\/login"/);
});

test("phone sign-in pages start near the top instead of centring the form", () => {
  const shell = read("src/components/auth-shell.tsx");

  assert.match(shell, /<section className="mx-auto w-full max-w-md pb-10 pt-6 sm:my-auto sm:py-10">/);
});
