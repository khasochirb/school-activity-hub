import { isUuid } from "@/lib/clubs/club-profile";
import { getDictionary, translate } from "@/lib/i18n/dictionary";
import { getCurrentLocale } from "@/lib/i18n/get-locale";
import { canManageSurvey, getSurveyActor, loadSurvey } from "@/lib/surveys/survey-access";
import { surveyCsv, type SurveyAnswer } from "@/lib/surveys/survey-form";
import { createAdminClient } from "@/lib/supabase/admin";

type ResponseRow = {
  answers: SurveyAnswer[];
  grade_level: number | null;
  homeroom: string | null;
  profiles: { full_name: string | null } | null;
  role: string;
  submitted_on: string;
};

// Every answer as a spreadsheet, for the people who run the survey.
export async function GET(_request: Request, { params }: { params: Promise<{ surveyId: string }> }) {
  const actor = await getSurveyActor();
  const { surveyId } = await params;
  const survey = actor && isUuid(surveyId) ? await loadSurvey(surveyId, actor.schoolId) : null;

  if (!actor || !survey || !canManageSurvey(actor, survey)) {
    return new Response("Not found", { status: 404 });
  }

  const dictionary = getDictionary(await getCurrentLocale());
  const t = (key: string) => translate(dictionary, key);
  const { data } = await createAdminClient()
    .from("survey_responses")
    .select("answers, grade_level, homeroom, role, submitted_on, profiles(full_name)")
    .eq("survey_id", survey.id)
    // By day, then by the random id: rows never come out in the order people
    // answered, so an anonymous sheet can't be lined up against who answered.
    .order("submitted_on", { ascending: true })
    .order("id", { ascending: true })
    .limit(10000)
    .returns<ResponseRow[]>();
  const csv = surveyCsv(
    survey.questions,
    (data ?? []).map((row) => ({
      ...row,
      name: row.profiles?.full_name ?? null,
      role: t(row.role === "school_admin" ? "roles.schoolAdmin" : `roles.${row.role}`),
    })),
    {
      class: t("surveys.export.class"),
      date: t("surveys.export.date"),
      grade: t("surveys.export.grade"),
      name: t("surveys.export.name"),
      role: t("surveys.export.role"),
    },
    !survey.anonymous,
  );
  const fileName = `survey-${survey.id.slice(0, 8)}.csv`;

  // The byte order mark tells Excel the file is UTF-8 (Cyrillic answers).
  return new Response(`\uFEFF${csv}`, {
    headers: {
      "Cache-Control": "no-store",
      "Content-Disposition": `attachment; filename="${fileName}"`,
      "Content-Type": "text/csv; charset=utf-8",
    },
  });
}
