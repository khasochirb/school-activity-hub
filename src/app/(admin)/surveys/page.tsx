import Link from "next/link";
import { redirect } from "next/navigation";
import { formatDate } from "@/lib/i18n/date-format";
import { formatTranslation, getDictionary, translate } from "@/lib/i18n/dictionary";
import { getCurrentLocale } from "@/lib/i18n/get-locale";
import { SURVEY_COLUMNS, canCreateSurveys, canManageSurvey, getSurveyActor } from "@/lib/surveys/survey-access";
import { surveyAcceptsAnswers, surveyAsks, type SurveyRow } from "@/lib/surveys/survey-form";
import { createAdminClient } from "@/lib/supabase/admin";
import { PageHead } from "../_components/clean-ui";
import { PageTip } from "@/components/help/page-tip";

// Surveys: the ones waiting for this person's answer, the ones they answered,
// and, for staff, the ones they run.
export default async function SurveysPage() {
  const actor = await getSurveyActor();

  if (!actor) redirect("/login");

  const locale = await getCurrentLocale();
  const dictionary = getDictionary(locale);
  const t = (key: string) => translate(dictionary, key);
  const admin = createAdminClient();
  const [{ data: surveyData }, { data: answeredData }] = await Promise.all([
    admin
      .from("surveys")
      .select(`${SURVEY_COLUMNS}, created_at`)
      .eq("school_id", actor.schoolId)
      .order("created_at", { ascending: false })
      .limit(200)
      .returns<Array<SurveyRow & { created_at: string }>>(),
    admin
      .from("survey_respondents")
      .select("survey_id")
      .eq("profile_id", actor.id)
      .returns<Array<{ survey_id: string }>>(),
  ]);
  const surveys = surveyData ?? [];
  const answered = new Set((answeredData ?? []).map((row) => row.survey_id));
  const asked = surveys.filter((survey) => survey.status !== "draft" && surveyAsks(survey, actor));
  const toAnswer = asked.filter((survey) => !answered.has(survey.id) && surveyAcceptsAnswers(survey));
  const done = asked.filter((survey) => answered.has(survey.id));
  const managed = surveys.filter((survey) => canManageSurvey(actor, survey));
  const counts = new Map<string, number>();

  if (managed.length) {
    const { data } = await admin
      .from("survey_respondents")
      .select("survey_id")
      .in(
        "survey_id",
        managed.map((survey) => survey.id),
      )
      .returns<Array<{ survey_id: string }>>();

    (data ?? []).forEach((row) => counts.set(row.survey_id, (counts.get(row.survey_id) ?? 0) + 1));
  }

  const statusLabel = (survey: SurveyRow) =>
    survey.status === "open" && !surveyAcceptsAnswers(survey)
      ? t("surveys.status.ended")
      : t(`surveys.status.${survey.status}`);
  const closes = (survey: SurveyRow) =>
    survey.closes_at && surveyAcceptsAnswers(survey)
      ? formatTranslation(dictionary, "surveys.closesOn", { date: formatDate(survey.closes_at, locale) })
      : null;

  return (
    <div className="cl-page">
      <PageHead
        action={
          canCreateSurveys(actor) ? (
            <Link className="btn btn-primary" href="/surveys/new">
              {t("surveys.new")}
            </Link>
          ) : null
        }
        subtitle={t("surveys.subtitle")}
        title={t("surveys.title")}
      />
      <PageTip page="surveys" />

      <section className="cl-sec">
        <header>
          <h2>{t("surveys.toAnswer")}</h2>
        </header>
        {toAnswer.length ? (
          <div className="cl-card cl-rows">
            {toAnswer.map((survey) => (
              <Link className="cl-row" href={`/surveys/${survey.id}`} key={survey.id} prefetch={false}>
                <span className="survey-dot" aria-hidden="true" />
                <span className="cl-grow">
                  <span className="cl-row-title">{survey.title}</span>
                  <span className="cl-row-sub">
                    {formatTranslation(dictionary, "surveys.questionCount", { count: survey.questions.length })}
                    {closes(survey) ? ` · ${closes(survey)}` : ""}
                    {survey.anonymous ? ` · ${t("surveys.anonymousShort")}` : ""}
                  </span>
                </span>
                <span className="btn btn-secondary min-h-9 px-3">{t("surveys.answerNow")}</span>
              </Link>
            ))}
          </div>
        ) : (
          <p className="cl-card cl-empty">{t("surveys.nothingToAnswer")}</p>
        )}
      </section>

      {managed.length ? (
        <section className="cl-sec">
          <header>
            <h2>{t("surveys.yours")}</h2>
          </header>
          <div className="cl-card cl-rows">
            {managed.map((survey) => (
              <Link className="cl-row" href={`/surveys/${survey.id}`} key={survey.id} prefetch={false}>
                <span className="cl-grow">
                  <span className="cl-row-title">{survey.title}</span>
                  <span className="cl-row-sub">
                    {t(`surveys.audiences.${survey.audience}`)} ·{" "}
                    {formatTranslation(dictionary, "surveys.responseCount", { count: counts.get(survey.id) ?? 0 })}
                    {closes(survey) ? ` · ${closes(survey)}` : ""}
                    {survey.status === "draft" ? ` · ${t("surveys.draftHidden")}` : ""}
                  </span>
                </span>
                <span className="badge survey-status" data-status={survey.status}>
                  {statusLabel(survey)}
                </span>
              </Link>
            ))}
          </div>
        </section>
      ) : canCreateSurveys(actor) ? (
        <p className="cl-card cl-empty">{t("surveys.noneYet")}</p>
      ) : null}

      {done.length ? (
        <section className="cl-sec">
          <header>
            <h2>{t("surveys.answered")}</h2>
          </header>
          <div className="cl-card cl-rows">
            {done.map((survey) => (
              <Link className="cl-row" href={`/surveys/${survey.id}`} key={survey.id} prefetch={false}>
                <span className="cl-grow">
                  <span className="cl-row-title">{survey.title}</span>
                  <span className="cl-row-sub">{t("surveys.youAnswered")}</span>
                </span>
                <span className="badge badge-success">✓</span>
              </Link>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
