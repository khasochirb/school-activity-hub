// Surveys (судалгаа): the rules shared by the builder, the answer page, the
// results and the server actions. No imports, so the tests can run it.

export const SURVEY_QUESTION_KINDS = ["short", "long", "choice", "checkbox", "scale"] as const;
export type SurveyQuestionKind = (typeof SURVEY_QUESTION_KINDS)[number];

export const SURVEY_AUDIENCES = ["students", "staff", "everyone"] as const;
export type SurveyAudience = (typeof SURVEY_AUDIENCES)[number];

export type SurveyStatus = "draft" | "open" | "closed";

export const SURVEY_LIMITS = {
  answerLong: 2000,
  answerShort: 300,
  description: 2000,
  option: 120,
  options: 12,
  prompt: 300,
  questions: 30,
  title: 160,
} as const;

export const SCALE_VALUES = ["1", "2", "3", "4", "5"] as const;

export type SurveyQuestion = {
  id: string;
  kind: SurveyQuestionKind;
  options: string[];
  prompt: string;
  required: boolean;
};

export type SurveyAnswer = { answer: string | string[]; question_id: string };

export type SurveyRow = {
  anonymous: boolean;
  audience: SurveyAudience;
  closes_at: string | null;
  created_by_profile_id: string | null;
  description: string | null;
  grades: number[] | null;
  id: string;
  questions: SurveyQuestion[];
  school_id: string;
  status: SurveyStatus;
  title: string;
};

export function isChoiceKind(kind: SurveyQuestionKind) {
  return kind === "choice" || kind === "checkbox";
}

export function parseAudience(value: unknown): SurveyAudience | null {
  return SURVEY_AUDIENCES.find((audience) => audience === value) ?? null;
}

// Validates the builder's JSON. Keeps ids the builder sends back for saved
// questions; `newId` names the rest. Returns an error key under surveys.errors.
export function parseSurveyQuestions(
  raw: string,
  newId: () => string,
): { error: string; questions?: undefined } | { error?: undefined; questions: SurveyQuestion[] } {
  let value: unknown;

  try {
    value = JSON.parse(raw || "[]");
  } catch {
    return { error: "invalidForm" };
  }

  if (!Array.isArray(value)) return { error: "invalidForm" };
  if (!value.length) return { error: "noQuestions" };
  if (value.length > SURVEY_LIMITS.questions) return { error: "tooManyQuestions" };

  const questions: SurveyQuestion[] = [];
  const seen = new Set<string>();

  for (const item of value) {
    if (!item || typeof item !== "object") return { error: "invalidForm" };

    const source = item as Record<string, unknown>;
    const kind = SURVEY_QUESTION_KINDS.find((option) => option === source.kind);
    const prompt = typeof source.prompt === "string" ? source.prompt.trim() : "";

    if (!kind) return { error: "invalidForm" };
    if (!prompt) return { error: "emptyQuestion" };
    if (prompt.length > SURVEY_LIMITS.prompt) return { error: "questionTooLong" };

    const options = isChoiceKind(kind)
      ? Array.from(
          new Set(
            (Array.isArray(source.options) ? source.options : [])
              .map((option) => (typeof option === "string" ? option.trim() : ""))
              .filter(Boolean),
          ),
        )
      : [];

    if (isChoiceKind(kind) && options.length < 2) return { error: "needTwoOptions" };
    if (options.length > SURVEY_LIMITS.options) return { error: "tooManyOptions" };
    if (options.some((option) => option.length > SURVEY_LIMITS.option)) return { error: "optionTooLong" };

    const given = typeof source.id === "string" && /^[a-z0-9-]{8,40}$/i.test(source.id) ? source.id : null;
    const id = given && !seen.has(given) ? given : newId();
    seen.add(id);

    questions.push({ id, kind, options, prompt, required: source.required !== false });
  }

  return { questions };
}

// Checks one person's answers. `read` returns every value sent for a field
// name (one for text, several for checkboxes).
export function collectSurveyAnswers(
  questions: SurveyQuestion[],
  read: (name: string) => string[],
): { answers?: undefined; error: string; questionId: string } | { answers: SurveyAnswer[]; error?: undefined; questionId?: undefined } {
  const answers: SurveyAnswer[] = [];

  for (const question of questions) {
    const values = read(`q_${question.id}`)
      .map((value) => value.trim())
      .filter(Boolean);
    let answer: string | string[];

    if (question.kind === "checkbox") {
      answer = Array.from(new Set(values.filter((value) => question.options.includes(value))));
    } else if (question.kind === "choice") {
      answer = question.options.includes(values[0] ?? "") ? values[0] : "";
    } else if (question.kind === "scale") {
      answer = SCALE_VALUES.find((value) => value === values[0]) ?? "";
    } else {
      answer = values[0] ?? "";
      const max = question.kind === "long" ? SURVEY_LIMITS.answerLong : SURVEY_LIMITS.answerShort;

      if (answer.length > max) return { error: "answerTooLong", questionId: question.id };
    }

    const empty = Array.isArray(answer) ? !answer.length : !answer;

    if (question.required && empty) return { error: "answerRequired", questionId: question.id };
    if (!empty) answers.push({ answer, question_id: question.id });
  }

  return { answers };
}

// Whether this person is someone the survey asks.
export function surveyAsks(
  survey: Pick<SurveyRow, "audience" | "grades">,
  person: { grade: number | null; role: string },
) {
  const isStudent = person.role === "student";
  const isStaff = person.role === "teacher" || person.role === "school_admin";

  if (survey.audience === "staff") return isStaff;
  if (!isStudent) return survey.audience === "everyone" && isStaff;
  if (!survey.grades?.length) return true;

  return person.grade !== null && survey.grades.includes(person.grade);
}

// Open, and its closing time (if any) not yet passed.
export function surveyAcceptsAnswers(survey: Pick<SurveyRow, "closes_at" | "status">, now = Date.now()) {
  return survey.status === "open" && (!survey.closes_at || new Date(survey.closes_at).getTime() > now);
}

export type QuestionSummary =
  | { average: number | null; count: number; counts: Record<string, number>; kind: "scale"; question: SurveyQuestion }
  | { count: number; counts: Record<string, number>; kind: "choice" | "checkbox"; question: SurveyQuestion }
  | { count: number; kind: "short" | "long"; question: SurveyQuestion; texts: string[] };

// Totals per question: counts for choices and the scale, the written answers
// for text questions.
export function summarizeSurvey(questions: SurveyQuestion[], responses: Array<{ answers: SurveyAnswer[] }>): QuestionSummary[] {
  return questions.map((question) => {
    const given = responses
      .map((response) => response.answers.find((answer) => answer.question_id === question.id)?.answer)
      .filter((answer): answer is string | string[] => (Array.isArray(answer) ? answer.length > 0 : Boolean(answer)));

    if (question.kind === "short" || question.kind === "long") {
      return { count: given.length, kind: question.kind, question, texts: given.map((answer) => String(answer)) };
    }

    const keys = question.kind === "scale" ? [...SCALE_VALUES] : question.options;
    const counts = Object.fromEntries(keys.map((key) => [key, 0])) as Record<string, number>;

    given.forEach((answer) => {
      (Array.isArray(answer) ? answer : [answer]).forEach((value) => {
        if (value in counts) counts[value] += 1;
      });
    });

    if (question.kind === "scale") {
      const total = given.reduce((sum, answer) => sum + Number(answer), 0);

      return { average: given.length ? Math.round((total / given.length) * 10) / 10 : null, count: given.length, counts, kind: "scale", question };
    }

    return { count: given.length, counts, kind: question.kind, question };
  });
}

// One row per response, one column per question. Spreadsheet-safe: cells
// that would start a formula get a leading apostrophe. A name column only
// when the survey is not anonymous.
export function surveyCsv(
  questions: SurveyQuestion[],
  responses: Array<{
    answers: SurveyAnswer[];
    grade_level: number | null;
    homeroom: string | null;
    name?: string | null;
    role: string;
    submitted_on: string;
  }>,
  labels: { class: string; date: string; grade: string; name: string; role: string },
  withNames = false,
) {
  const cell = (value: string) => {
    const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
    return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const header = [
    labels.date,
    ...(withNames ? [labels.name] : []),
    labels.role,
    labels.grade,
    labels.class,
    ...questions.map((question) => question.prompt),
  ];
  const rows = responses.map((response) => [
    response.submitted_on,
    ...(withNames ? [response.name ?? ""] : []),
    response.role,
    response.grade_level === null ? "" : String(response.grade_level),
    response.homeroom ?? "",
    ...questions.map((question) => {
      const answer = response.answers.find((item) => item.question_id === question.id)?.answer;
      return Array.isArray(answer) ? answer.join("; ") : (answer ?? "");
    }),
  ]);

  // A byte-order mark so Excel opens Mongolian text correctly.
  return `\ufeff${[header, ...rows].map((row) => row.map(cell).join(",")).join("\r\n")}\r\n`;
}
