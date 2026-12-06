"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isUuid } from "@/lib/clubs/club-profile";
import { logServerError } from "@/lib/errors/server-error";
import { getDictionary, translate } from "@/lib/i18n/dictionary";
import { getCurrentLocale } from "@/lib/i18n/get-locale";
import { notify } from "@/lib/notifications/notify";
import { SURVEY_COLUMNS, canCreateSurveys, canManageSurvey, getSurveyActor, loadSurvey } from "@/lib/surveys/survey-access";
import {
  SURVEY_LIMITS,
  collectSurveyAnswers,
  parseAudience,
  parseSurveyQuestions,
  surveyAcceptsAnswers,
  surveyAsks,
  type SurveyRow,
} from "@/lib/surveys/survey-form";
import { createAdminClient } from "@/lib/supabase/admin";

export type SurveyActionState = { message: string; questionId?: string; success: boolean };

async function t(key: string) {
  return translate(getDictionary(await getCurrentLocale()), key);
}

function fail(message: string, questionId?: string): SurveyActionState {
  return { message, questionId, success: false };
}

// Creates a survey or saves changes to one. Questions can change only while
// nobody has answered yet; after that, only the wording around them.
export async function saveSurvey(_state: SurveyActionState, formData: FormData): Promise<SurveyActionState> {
  const actor = await getSurveyActor();

  if (!canCreateSurveys(actor) || !actor) return fail(await t("surveys.errors.notAllowed"));

  const surveyId = String(formData.get("survey_id") ?? "");
  const title = String(formData.get("title") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim();
  const audience = parseAudience(formData.get("audience"));
  const anonymous = formData.get("anonymous") === "on";
  const closesOn = String(formData.get("closes_on") ?? "").trim();
  const grades = formData
    .getAll("grades")
    .map((value) => Number(value))
    .filter((value) => Number.isInteger(value) && value >= 1 && value <= 12);

  if (!title) return fail(await t("surveys.errors.titleRequired"));
  if (title.length > SURVEY_LIMITS.title) return fail(await t("surveys.errors.titleTooLong"));
  if (description.length > SURVEY_LIMITS.description) return fail(await t("surveys.errors.descriptionTooLong"));
  if (!audience) return fail(await t("surveys.errors.invalidForm"));

  // "Closes on" is a day: the survey stays open to the end of it (Ulaanbaatar).
  let closesAt: string | null = null;

  if (closesOn) {
    const end = /^\d{4}-\d{2}-\d{2}$/.test(closesOn) ? new Date(`${closesOn}T23:59:59+08:00`) : null;

    if (!end || Number.isNaN(end.getTime()) || end.getTime() < Date.now()) {
      return fail(await t("surveys.errors.badCloseDate"));
    }

    closesAt = end.toISOString();
  }

  const parsed = parseSurveyQuestions(String(formData.get("questions") ?? ""), randomUUID);
  // "Save and open": a draft goes straight to the people it asks.
  const thenOpen = formData.get("then") === "open";

  if (parsed.error) return fail(await t(`surveys.errors.${parsed.error}`));

  const admin = createAdminClient();
  const fields = {
    anonymous,
    audience,
    closes_at: closesAt,
    description: description || null,
    grades: audience !== "staff" && grades.length ? Array.from(new Set(grades)).sort((a, b) => a - b) : null,
    title,
    updated_at: new Date().toISOString(),
  };

  if (surveyId) {
    const survey = isUuid(surveyId) ? await loadSurvey(surveyId, actor.schoolId) : null;

    if (!survey || !canManageSurvey(actor, survey)) return fail(await t("surveys.errors.notAllowed"));

    const { count } = await admin
      .from("survey_responses")
      .select("id", { count: "exact", head: true })
      .eq("survey_id", survey.id);
    const locked = (count ?? 0) > 0;
    // Once answers exist, the questions and anonymity stay as they were.
    const { error } = await admin
      .from("surveys")
      .update(locked ? { ...fields, anonymous: survey.anonymous } : { ...fields, questions: parsed.questions })
      .eq("id", survey.id);

    if (error) {
      logServerError("Survey save failed", error, { surveyId: survey.id });
      return fail(await t("surveys.errors.saveFailed"));
    }

    if (thenOpen && survey.status === "draft") await openDraft(admin, survey.id, actor.id);

    revalidatePath("/surveys");
    revalidatePath(`/surveys/${survey.id}`);
    redirect(`/surveys/${survey.id}?saved=1`);
  }

  const { data, error } = await admin
    .from("surveys")
    .insert({
      ...fields,
      created_by_profile_id: actor.id,
      questions: parsed.questions,
      school_id: actor.schoolId,
      status: "draft",
    })
    .select("id")
    .single<{ id: string }>();

  if (error || !data) {
    logServerError("Survey create failed", error);
    return fail(await t("surveys.errors.saveFailed"));
  }

  if (thenOpen) await openDraft(admin, data.id, actor.id);

  revalidatePath("/surveys");
  redirect(`/surveys/${data.id}?saved=1`);
}

// Opens a draft and tells everyone it asks.
async function openDraft(admin: ReturnType<typeof createAdminClient>, surveyId: string, senderId: string) {
  const now = new Date().toISOString();
  const { data, error } = await admin
    .from("surveys")
    .update({ closed_at: null, opened_at: now, status: "open", updated_at: now })
    .eq("id", surveyId)
    .eq("status", "draft")
    .select(SURVEY_COLUMNS)
    .maybeSingle<SurveyRow>();

  if (error) {
    logServerError("Survey open failed", error, { surveyId });
    return;
  }

  if (data) {
    await notifyAudience(admin, data, senderId);
    revalidatePath("/dashboard");
  }
}

// Open (and notify everyone it asks), close, or reopen a survey.
export async function setSurveyStatus(formData: FormData) {
  const actor = await getSurveyActor();
  const surveyId = String(formData.get("survey_id") ?? "");
  const next = String(formData.get("status") ?? "");

  if (!actor || !isUuid(surveyId) || !["open", "closed"].includes(next)) return;

  const survey = await loadSurvey(surveyId, actor.schoolId);

  if (!survey || !canManageSurvey(actor, survey) || !survey.questions.length) return;

  const admin = createAdminClient();
  const now = new Date().toISOString();
  const firstOpening = next === "open" && survey.status === "draft";
  // Reopening a survey whose closing day has passed clears that day.
  const reopenPastClose = next === "open" && survey.closes_at && new Date(survey.closes_at).getTime() <= Date.now();
  const { error } = await admin
    .from("surveys")
    .update({
      closed_at: next === "closed" ? now : null,
      ...(reopenPastClose ? { closes_at: null } : {}),
      ...(firstOpening ? { opened_at: now } : {}),
      status: next,
      updated_at: now,
    })
    .eq("id", survey.id);

  if (error) {
    logServerError("Survey status change failed", error, { surveyId: survey.id });
    return;
  }

  if (firstOpening) await notifyAudience(admin, survey, actor.id);

  revalidatePath("/surveys");
  revalidatePath(`/surveys/${survey.id}`);
  revalidatePath("/dashboard");
}

async function notifyAudience(
  admin: ReturnType<typeof createAdminClient>,
  survey: SurveyRow,
  senderId: string,
) {
  const recipients = new Set<string>();

  if (survey.audience !== "students") {
    const { data } = await admin
      .from("profiles")
      .select("id")
      .eq("school_id", survey.school_id)
      .eq("status", "active")
      .in("role", ["school_admin", "teacher"])
      .returns<Array<{ id: string }>>();
    (data ?? []).forEach((row) => recipients.add(row.id));
  }

  if (survey.audience !== "staff") {
    const { data } = await admin
      .from("student_rosters")
      .select("profile_id, grade_level")
      .eq("school_id", survey.school_id)
      .eq("status", "active")
      .not("profile_id", "is", null)
      .returns<Array<{ grade_level: string | null; profile_id: string }>>();
    (data ?? [])
      .filter((row) => surveyAsks(survey, { grade: Number.parseInt(row.grade_level ?? "", 10) || null, role: "student" }))
      .forEach((row) => recipients.add(row.profile_id));
  }

  recipients.delete(senderId);

  const rows = Array.from(recipients).map((recipientProfileId) => ({
    data: { title: survey.title },
    kind: "survey_opened" as const,
    link: `/surveys/${survey.id}`,
    recipientProfileId,
    schoolId: survey.school_id,
  }));

  for (let start = 0; start < rows.length; start += 500) {
    await notify(admin, rows.slice(start, start + 500));
  }
}

export async function deleteSurvey(formData: FormData) {
  const actor = await getSurveyActor();
  const surveyId = String(formData.get("survey_id") ?? "");

  if (!actor || !isUuid(surveyId)) return;

  const survey = await loadSurvey(surveyId, actor.schoolId);

  if (!survey || !canManageSurvey(actor, survey)) return;

  const { error } = await createAdminClient().from("surveys").delete().eq("id", survey.id);

  if (error) {
    logServerError("Survey delete failed", error, { surveyId: survey.id });
    return;
  }

  revalidatePath("/surveys");
  redirect("/surveys");
}

// One person's answers. Each person answers once; in an anonymous survey the
// answers carry no name, no class and no time of day.
export async function submitSurveyResponse(_state: SurveyActionState, formData: FormData): Promise<SurveyActionState> {
  const actor = await getSurveyActor();
  const surveyId = String(formData.get("survey_id") ?? "");

  if (!actor || !isUuid(surveyId)) return fail(await t("surveys.errors.notAllowed"));

  const survey = await loadSurvey(surveyId, actor.schoolId);

  if (!survey || !surveyAsks(survey, actor)) return fail(await t("surveys.errors.notAllowed"));
  if (!surveyAcceptsAnswers(survey)) return fail(await t("surveys.errors.closed"));

  const collected = collectSurveyAnswers(survey.questions, (name) => formData.getAll(name).map(String));

  if (collected.error) return fail(await t(`surveys.errors.${collected.error}`), collected.questionId);

  const admin = createAdminClient();
  // Claim the one answer this person may give first, so a double submit
  // cannot record two.
  const { error: claimError } = await admin
    .from("survey_respondents")
    .insert({ profile_id: actor.id, school_id: actor.schoolId, survey_id: survey.id });

  if (claimError) {
    return fail(await t(claimError.code === "23505" ? "surveys.errors.alreadyAnswered" : "surveys.errors.saveFailed"));
  }

  const { error } = await admin.from("survey_responses").insert({
    answers: collected.answers,
    grade_level: actor.grade,
    homeroom: survey.anonymous ? null : actor.homeroom,
    profile_id: survey.anonymous ? null : actor.id,
    role: actor.role,
    school_id: actor.schoolId,
    survey_id: survey.id,
  });

  if (error) {
    await admin.from("survey_respondents").delete().eq("survey_id", survey.id).eq("profile_id", actor.id);
    logServerError("Survey response failed", error, { surveyId: survey.id });
    return fail(await t("surveys.errors.saveFailed"));
  }

  revalidatePath("/surveys");
  revalidatePath(`/surveys/${survey.id}`);
  revalidatePath("/dashboard");

  return { message: await t("surveys.answer.thanks"), success: true };
}
