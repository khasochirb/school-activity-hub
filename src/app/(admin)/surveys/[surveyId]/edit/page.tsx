import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { isUuid } from "@/lib/clubs/club-profile";
import { getDictionary, translate } from "@/lib/i18n/dictionary";
import { getCurrentLocale } from "@/lib/i18n/get-locale";
import { canManageSurvey, getSurveyActor, loadSurvey } from "@/lib/surveys/survey-access";
import { createAdminClient } from "@/lib/supabase/admin";
import { PageHead } from "../../../_components/clean-ui";
import { closesOnValue, surveyBuilderLabels } from "../../builder-labels";
import { SurveyBuilder } from "../../survey-builder";

export default async function EditSurveyPage({ params }: { params: Promise<{ surveyId: string }> }) {
  const actor = await getSurveyActor();

  if (!actor) redirect("/login");

  const { surveyId } = await params;
  const survey = isUuid(surveyId) ? await loadSurvey(surveyId, actor.schoolId) : null;

  if (!survey || !canManageSurvey(actor, survey)) notFound();

  const dictionary = getDictionary(await getCurrentLocale());
  const t = (key: string) => translate(dictionary, key);
  const { count } = await createAdminClient()
    .from("survey_responses")
    .select("id", { count: "exact", head: true })
    .eq("survey_id", survey.id);

  return (
    <div className="cl-page survey-page">
      <Link className="survey-back" href={`/surveys/${survey.id}`} prefetch={false}>
        ← {survey.title}
      </Link>
      <PageHead title={t("surveys.builder.editTitle")} />
      <div className="cl-card survey-builder-card">
        <SurveyBuilder
          initial={{
            anonymous: survey.anonymous,
            isDraft: survey.status === "draft",
            audience: survey.audience,
            closesOn: closesOnValue(survey.closes_at),
            description: survey.description ?? "",
            grades: survey.grades ?? [],
            id: survey.id,
            questions: survey.questions,
            title: survey.title,
          }}
          labels={surveyBuilderLabels(t)}
          locked={(count ?? 0) > 0}
        />
      </div>
    </div>
  );
}
