import "server-only";

import { cache } from "react";
import { getCurrentActiveSchoolProfile } from "@/lib/auth/sensitive-workflows";
import { createAdminClient } from "@/lib/supabase/admin";
import { surveyAcceptsAnswers, surveyAsks, type SurveyRow } from "./survey-form";

export const SURVEY_COLUMNS =
  "id, school_id, created_by_profile_id, title, description, audience, grades, anonymous, status, questions, closes_at";

export type SurveyActor = {
  grade: number | null;
  homeroom: string | null;
  id: string;
  name: string;
  role: "school_admin" | "student" | "teacher";
  schoolId: string;
};

// The signed-in person as a survey sees them: role, and for a student their
// grade and class from the roster.
export const getSurveyActor = cache(async (): Promise<SurveyActor | null> => {
  const profile = await getCurrentActiveSchoolProfile();

  if (!profile) return null;

  let grade: number | null = null;
  let homeroom: string | null = null;

  if (profile.role === "student") {
    const { data } = await createAdminClient()
      .from("student_rosters")
      .select("grade_level, homeroom")
      .eq("profile_id", profile.id)
      .eq("school_id", profile.school_id)
      .eq("status", "active")
      .maybeSingle<{ grade_level: string | null; homeroom: string | null }>();
    const parsed = Number.parseInt(data?.grade_level ?? "", 10);

    grade = Number.isInteger(parsed) ? parsed : null;
    homeroom = data?.homeroom ?? null;
  }

  return {
    grade,
    homeroom,
    id: profile.id,
    name: profile.full_name,
    role: profile.role,
    schoolId: profile.school_id,
  };
});

export function canCreateSurveys(actor: SurveyActor | null) {
  return actor?.role === "school_admin" || actor?.role === "teacher";
}

// School admins manage every survey of their school; a teacher manages the
// surveys they made.
export function canManageSurvey(actor: SurveyActor | null, survey: Pick<SurveyRow, "created_by_profile_id" | "school_id">) {
  if (!actor || actor.schoolId !== survey.school_id) return false;

  return actor.role === "school_admin" || (actor.role === "teacher" && survey.created_by_profile_id === actor.id);
}

export async function loadSurvey(surveyId: string, schoolId: string) {
  const { data } = await createAdminClient()
    .from("surveys")
    .select(SURVEY_COLUMNS)
    .eq("id", surveyId)
    .eq("school_id", schoolId)
    .maybeSingle<SurveyRow>();

  return data ?? null;
}

// Open surveys that ask this person and that they haven't answered yet.
export async function surveysWaitingFor(actor: SurveyActor | null) {
  if (!actor) return [];

  const admin = createAdminClient();
  const [{ data: surveys }, { data: answered }] = await Promise.all([
    admin
      .from("surveys")
      .select(SURVEY_COLUMNS)
      .eq("school_id", actor.schoolId)
      .eq("status", "open")
      .order("created_at", { ascending: false })
      .limit(50)
      .returns<SurveyRow[]>(),
    admin
      .from("survey_respondents")
      .select("survey_id")
      .eq("profile_id", actor.id)
      .returns<Array<{ survey_id: string }>>(),
  ]);
  const done = new Set((answered ?? []).map((row) => row.survey_id));

  return (surveys ?? []).filter(
    (survey) => !done.has(survey.id) && surveyAsks(survey, actor) && surveyAcceptsAnswers(survey),
  );
}
