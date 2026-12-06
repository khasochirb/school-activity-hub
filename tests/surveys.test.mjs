import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import {
  collectSurveyAnswers,
  parseAudience,
  parseSurveyQuestions,
  summarizeSurvey,
  surveyAcceptsAnswers,
  surveyAsks,
  surveyCsv,
} from "../src/lib/surveys/survey-form.ts";
import { cleanPagePath, parseFeedback, parseFeedbackStatus } from "../src/lib/feedback/feedback-form.ts";

const read = (path) => readFileSync(join(process.cwd(), path), "utf8");
let counter = 0;
const newId = () => `generated-${(counter += 1)}`;

test("survey questions are checked and get server-made ids", () => {
  assert.equal(parseSurveyQuestions("nope", newId).error, "invalidForm");
  assert.equal(parseSurveyQuestions("[]", newId).error, "noQuestions");
  assert.equal(parseSurveyQuestions(JSON.stringify([{ kind: "essay", prompt: "x" }]), newId).error, "invalidForm");
  assert.equal(parseSurveyQuestions(JSON.stringify([{ kind: "short", prompt: " " }]), newId).error, "emptyQuestion");
  assert.equal(
    parseSurveyQuestions(JSON.stringify([{ kind: "choice", options: ["A", "A", " "], prompt: "Pick" }]), newId).error,
    "needTwoOptions",
  );
  assert.equal(
    parseSurveyQuestions(JSON.stringify(Array.from({ length: 31 }, () => ({ kind: "short", prompt: "q" }))), newId).error,
    "tooManyQuestions",
  );

  const ok = parseSurveyQuestions(
    JSON.stringify([
      { id: "keep-this-id", kind: "scale", options: ["ignored"], prompt: " How happy? " },
      { id: "keep-this-id", kind: "checkbox", options: ["Mon", "Wed"], prompt: "Days", required: false },
      { id: "<script>", kind: "long", prompt: "Why" },
    ]),
    newId,
  );
  assert.deepEqual(
    ok.questions.map((q) => [q.id, q.kind, q.options, q.prompt, q.required]),
    [
      ["keep-this-id", "scale", [], "How happy?", true],
      ["generated-1", "checkbox", ["Mon", "Wed"], "Days", false],
      ["generated-2", "long", [], "Why", true],
    ],
  );
  assert.equal(parseAudience("everyone"), "everyone");
  assert.equal(parseAudience("parents"), null);
});

test("answers keep only valid values and enforce required questions", () => {
  const questions = [
    { id: "a", kind: "choice", options: ["Yes", "No"], prompt: "Q1", required: true },
    { id: "b", kind: "checkbox", options: ["X", "Y"], prompt: "Q2", required: false },
    { id: "c", kind: "scale", options: [], prompt: "Q3", required: true },
    { id: "d", kind: "short", options: [], prompt: "Q4", required: false },
  ];
  const form = (values) => (name) => values[name] ?? [];

  assert.deepEqual(collectSurveyAnswers(questions, form({ q_a: ["Maybe"], q_c: ["3"] })), {
    error: "answerRequired",
    questionId: "a",
  });
  assert.deepEqual(collectSurveyAnswers(questions, form({ q_a: ["Yes"], q_c: ["9"] })), {
    error: "answerRequired",
    questionId: "c",
  });
  assert.equal(
    collectSurveyAnswers(questions, form({ q_a: ["Yes"], q_c: ["2"], q_d: ["x".repeat(301)] })).error,
    "answerTooLong",
  );
  assert.deepEqual(collectSurveyAnswers(questions, form({ q_a: ["No"], q_b: ["Y", "Z", "Y"], q_c: ["5"] })).answers, [
    { answer: "No", question_id: "a" },
    { answer: ["Y"], question_id: "b" },
    { answer: "5", question_id: "c" },
  ]);
});

test("a survey asks exactly its audience and grades", () => {
  const student = (grade) => ({ grade, role: "student" });
  const teacher = { grade: null, role: "teacher" };

  assert.equal(surveyAsks({ audience: "students", grades: null }, student(9)), true);
  assert.equal(surveyAsks({ audience: "students", grades: null }, teacher), false);
  assert.equal(surveyAsks({ audience: "students", grades: [10, 11] }, student(9)), false);
  assert.equal(surveyAsks({ audience: "students", grades: [10, 11] }, student(null)), false);
  assert.equal(surveyAsks({ audience: "staff", grades: null }, student(9)), false);
  assert.equal(surveyAsks({ audience: "staff", grades: null }, { grade: null, role: "school_admin" }), true);
  assert.equal(surveyAsks({ audience: "everyone", grades: [12] }, teacher), true);
  assert.equal(surveyAsks({ audience: "everyone", grades: [12] }, student(12)), true);
  assert.equal(surveyAsks({ audience: "everyone", grades: null }, { grade: null, role: "parent" }), false);

  const now = Date.parse("2026-12-06T10:00:00Z");
  assert.equal(surveyAcceptsAnswers({ closes_at: null, status: "open" }, now), true);
  assert.equal(surveyAcceptsAnswers({ closes_at: "2026-12-06T09:00:00Z", status: "open" }, now), false);
  assert.equal(surveyAcceptsAnswers({ closes_at: null, status: "draft" }, now), false);
  assert.equal(surveyAcceptsAnswers({ closes_at: null, status: "closed" }, now), false);
});

test("results total each question and the CSV is spreadsheet-safe", () => {
  const questions = [
    { id: "s", kind: "scale", options: [], prompt: "Rate", required: true },
    { id: "c", kind: "checkbox", options: ["A", "B"], prompt: "Pick", required: false },
    { id: "t", kind: "short", options: [], prompt: "Why", required: false },
  ];
  const responses = [
    { answers: [{ answer: "4", question_id: "s" }, { answer: ["A", "B"], question_id: "c" }, { answer: "=cmd()", question_id: "t" }] },
    { answers: [{ answer: "5", question_id: "s" }, { answer: ["A"], question_id: "c" }] },
  ];
  const [scale, check, text] = summarizeSurvey(questions, responses);

  assert.equal(scale.average, 4.5);
  assert.equal(scale.counts["4"], 1);
  assert.deepEqual(check.counts, { A: 2, B: 1 });
  assert.equal(check.count, 2);
  assert.deepEqual(text.texts, ["=cmd()"]);

  const rows = responses.map((response) => ({
    ...response,
    grade_level: 9,
    homeroom: "9a",
    name: "Bat, Dorj",
    role: "Student",
    submitted_on: "2026-12-06",
  }));
  const labels = { class: "Class", date: "Date", grade: "Grade", name: "Name", role: "Role" };
  const anonymous = surveyCsv(questions, rows, labels);
  const named = surveyCsv(questions, rows, labels, true);

  assert.ok(anonymous.startsWith("﻿Date,Role,Grade,Class,Rate,Pick,Why\r\n"));
  assert.ok(!anonymous.includes("Bat"));
  assert.ok(anonymous.includes(",'=cmd()"));
  assert.ok(named.startsWith("﻿Date,Name,Role"));
  assert.ok(named.includes('"Bat, Dorj"'));
});

test("feedback is checked and keeps only a bare page path", () => {
  assert.equal(parseFeedback({ kind: "rant", message: "x", pagePath: null }).error, "invalidKind");
  assert.equal(parseFeedback({ kind: "idea", message: "  ", pagePath: null }).error, "messageRequired");
  assert.equal(parseFeedback({ kind: "idea", message: "x".repeat(2001), pagePath: null }).error, "messageTooLong");
  assert.deepEqual(parseFeedback({ kind: "problem", message: " Broken ", pagePath: "/events/1?code=SECRET" }), {
    kind: "problem",
    message: "Broken",
    pagePath: "/events/1",
  });
  assert.equal(cleanPagePath("https://evil.example/x"), null);
  assert.equal(cleanPagePath("//evil.example"), null);
  assert.equal(parseFeedbackStatus("done"), "done");
  assert.equal(parseFeedbackStatus("deleted"), null);
});

test("survey and feedback tables are server-only and answers are claimed once", () => {
  const migration = read("supabase/migrations/202612060001_add_surveys_and_feedback.sql");

  for (const table of ["surveys", "survey_respondents", "survey_responses", "platform_feedback"]) {
    assert.match(migration, new RegExp(`alter table public\\.${table} enable row level security`));
    assert.match(migration, new RegExp(`revoke all on public\\.${table} from anon, authenticated`));
  }
  assert.match(migration, /primary key \(survey_id, profile_id\)/);

  const actions = read("src/app/(admin)/surveys/actions.ts");
  // The one-answer claim comes before the answers are stored.
  const claim = actions.indexOf('from("survey_respondents")\n    .insert');
  assert.ok(claim > 0 && claim < actions.indexOf('from("survey_responses").insert'));
  assert.match(actions, /profile_id: survey\.anonymous \? null : actor\.id/);
  assert.match(actions, /homeroom: survey\.anonymous \? null : actor\.homeroom/);
  assert.match(read("src/lib/notifications/notify.ts"), /"survey_opened"/);

  const results = read("src/app/(admin)/surveys/[surveyId]/page.tsx");
  assert.match(results, /if \(!manage && !asks\) notFound\(\)/);
  assert.match(read("src/app/(admin)/surveys/[surveyId]/export/route.ts"), /canManageSurvey\(actor, survey\)/);
  assert.match(read("src/app/(console)/super-admin/feedback/actions.ts"), /await requirePlatformAdmin\(\)/);
});

test("both dictionaries carry the survey and feedback text", () => {
  for (const file of ["en", "mn"]) {
    const text = read(`src/lib/i18n/dictionaries/${file}.ts`);
    assert.match(text, /survey_opened:/);
    assert.match(text, /  surveys: \{/);
    assert.match(text, /  platformFeedback: \{/);
    assert.match(text, /    surveys: "/);
  }
});
