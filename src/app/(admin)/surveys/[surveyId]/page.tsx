import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { PendingSubmitButton } from "@/components/pending-submit-button";
import { isUuid } from "@/lib/clubs/club-profile";
import { formatDate } from "@/lib/i18n/date-format";
import { formatTranslation, getDictionary, translate } from "@/lib/i18n/dictionary";
import { getCurrentLocale } from "@/lib/i18n/get-locale";
import { canManageSurvey, getSurveyActor, loadSurvey } from "@/lib/surveys/survey-access";
import {
  SCALE_VALUES,
  summarizeSurvey,
  surveyAcceptsAnswers,
  surveyAsks,
  type QuestionSummary,
  type SurveyAnswer,
} from "@/lib/surveys/survey-form";
import { createAdminClient } from "@/lib/supabase/admin";
import { PageHead } from "../../_components/clean-ui";
import { deleteSurvey, setSurveyStatus } from "../actions";
import { SurveyAnswerForm } from "./answer-form";

const TEXT_SHOWN = 40;

export default async function SurveyPage({
  params,
  searchParams,
}: {
  params: Promise<{ surveyId: string }>;
  searchParams: Promise<{ saved?: string }>;
}) {
  const actor = await getSurveyActor();

  if (!actor) redirect("/login");

  const { surveyId } = await params;
  const survey = isUuid(surveyId) ? await loadSurvey(surveyId, actor.schoolId) : null;

  if (!survey) notFound();

  const manage = canManageSurvey(actor, survey);
  const asks = survey.status !== "draft" && surveyAsks(survey, actor);

  if (!manage && !asks) notFound();

  const locale = await getCurrentLocale();
  const dictionary = getDictionary(locale);
  const t = (key: string) => translate(dictionary, key);
  const fill = (key: string, values: Record<string, string | number>) => formatTranslation(dictionary, key, values);
  const admin = createAdminClient();
  const { data: mine } = await admin
    .from("survey_respondents")
    .select("survey_id")
    .eq("survey_id", survey.id)
    .eq("profile_id", actor.id)
    .maybeSingle<{ survey_id: string }>();
  const answered = Boolean(mine);
  const accepts = surveyAcceptsAnswers(survey);
  const saved = (await searchParams).saved === "1";

  const meta = [
    t(`surveys.audiences.${survey.audience}`),
    survey.grades?.length ? fill("surveys.gradesList", { grades: survey.grades.join(", ") }) : null,
    survey.anonymous ? t("surveys.anonymousShort") : t("surveys.namedShort"),
    survey.closes_at ? fill("surveys.closesOn", { date: formatDate(survey.closes_at, locale) }) : null,
  ].filter(Boolean);

  return (
    <div className="cl-page survey-page">
      <Link className="survey-back" href="/surveys" prefetch={false}>
        ← {t("surveys.title")}
      </Link>
      <PageHead
        action={
          manage ? (
            <span className="badge survey-status" data-status={survey.status}>
              {survey.status === "open" && !accepts ? t("surveys.status.ended") : t(`surveys.status.${survey.status}`)}
            </span>
          ) : null
        }
        subtitle={meta.join(" · ")}
        title={survey.title}
      />
      {survey.description ? <p className="survey-desc">{survey.description}</p> : null}
      {saved && manage ? (
        <p className="notice-box notice-success" role="status">
          {survey.status === "draft" ? t("surveys.savedDraft") : t("surveys.saved")}
        </p>
      ) : null}

      {manage ? <ManageBar accepts={accepts} survey={survey} t={t} /> : null}

      {asks ? (
        answered ? (
          <p className="notice-box notice-success survey-thanks">{t("surveys.answer.already")}</p>
        ) : accepts ? (
          <section className="cl-sec">
            {survey.anonymous ? <p className="survey-anon-note">{t("surveys.answer.anonymousNote")}</p> : null}
            <SurveyAnswerForm
              labels={{
                optional: t("surveys.answer.optional"),
                scaleHigh: t("surveys.answer.scaleHigh"),
                scaleLow: t("surveys.answer.scaleLow"),
                send: t("surveys.answer.send"),
                sending: t("surveys.answer.sending"),
              }}
              questions={survey.questions}
              surveyId={survey.id}
            />
          </section>
        ) : (
          <p className="notice-box">{t("surveys.answer.closed")}</p>
        )
      ) : null}

      {manage ? <Results survey={survey} t={t} fill={fill} locale={locale} /> : null}
    </div>
  );
}

type Survey = NonNullable<Awaited<ReturnType<typeof loadSurvey>>>;

function ManageBar({ accepts, survey, t }: { accepts: boolean; survey: Survey; t: (key: string) => string }) {
  const next = survey.status === "open" && accepts ? "closed" : "open";
  const label =
    survey.status === "draft" ? t("surveys.manage.open") : next === "closed" ? t("surveys.manage.close") : t("surveys.manage.reopen");

  return (
    <div className="survey-manage">
      <form action={setSurveyStatus}>
        <input name="survey_id" type="hidden" value={survey.id} />
        <input name="status" type="hidden" value={next} />
        <PendingSubmitButton
          className={next === "open" ? "btn btn-primary" : "btn btn-secondary"}
          pendingLabel={t("surveys.manage.working")}
        >
          {label}
        </PendingSubmitButton>
      </form>
      <Link className="btn btn-secondary" href={`/surveys/${survey.id}/edit`} prefetch={false}>
        {t("surveys.manage.edit")}
      </Link>
      {survey.status !== "draft" ? (
        <a className="btn btn-secondary" href={`/surveys/${survey.id}/export`}>
          {t("surveys.manage.export")}
        </a>
      ) : null}
      <form action={deleteSurvey} className="survey-manage-end">
        <input name="survey_id" type="hidden" value={survey.id} />
        <ConfirmSubmitButton
          cancelLabel={t("surveys.manage.cancel")}
          className="btn btn-quiet"
          confirmDescription={t("surveys.manage.deleteDescription")}
          confirmLabel={t("surveys.manage.delete")}
          confirmTitle={t("surveys.manage.deleteTitle")}
          pendingLabel={t("surveys.manage.working")}
        >
          {t("surveys.manage.delete")}
        </ConfirmSubmitButton>
      </form>
      {survey.status === "draft" ? (
        <p className="notice-box notice-warning survey-draft-note">{t("surveys.manage.draftNotice")}</p>
      ) : null}
    </div>
  );
}

async function Results({
  fill,
  locale,
  survey,
  t,
}: {
  fill: (key: string, values: Record<string, string | number>) => string;
  locale: Parameters<typeof formatDate>[1];
  survey: Survey;
  t: (key: string) => string;
}) {
  const admin = createAdminClient();
  const [{ data: responseData }, { data: respondentData }] = await Promise.all([
    admin
      .from("survey_responses")
      .select("answers")
      .eq("survey_id", survey.id)
      .order("id", { ascending: true })
      .limit(5000)
      .returns<Array<{ answers: SurveyAnswer[] }>>(),
    survey.anonymous
      ? Promise.resolve({ data: null })
      : admin
          .from("survey_responses")
          .select("grade_level, homeroom, role, submitted_on, profiles(full_name)")
          .eq("survey_id", survey.id)
          .not("profile_id", "is", null)
          .order("submitted_on", { ascending: false })
          .limit(1000)
          .returns<
            Array<{
              grade_level: number | null;
              homeroom: string | null;
              profiles: { full_name: string | null } | null;
              role: string;
              submitted_on: string;
            }>
          >(),
  ]);
  const responses = responseData ?? [];
  const summaries = summarizeSurvey(survey.questions, responses);

  return (
    <section className="cl-sec survey-results">
      <header>
        <h2>{t("surveys.results.title")}</h2>
      </header>
      <p className="survey-results-total">
        <b>{responses.length}</b> {t("surveys.results.responses")}
      </p>
      {survey.status === "draft" ? <p className="survey-manage-hint">{t("surveys.results.draftPreview")}</p> : null}
      <ol className="survey-results-list">
        {summaries.map((summary, index) => (
          <li className="cl-card survey-result" key={summary.question.id}>
            <h3>
              <span className="join-q-num">{index + 1}</span>
              {summary.question.prompt}
            </h3>
            <p className="survey-result-meta">
              {t(`surveys.kinds.${summary.kind}`)} · {fill("surveys.results.answeredBy", { count: summary.count })}
              {summary.kind === "scale" && summary.average !== null
                ? ` · ${fill("surveys.results.average", { value: summary.average })}`
                : ""}
            </p>
            <SummaryBody summary={summary} t={t} />
          </li>
        ))}
      </ol>
      {respondentData?.length ? (
        <details className="cl-card survey-who">
          <summary>{fill("surveys.results.whoAnswered", { count: respondentData.length })}</summary>
          <ul>
            {[...respondentData]
              .sort(
                (a, b) =>
                  (a.grade_level ?? 99) - (b.grade_level ?? 99) ||
                  (a.homeroom ?? "").localeCompare(b.homeroom ?? "") ||
                  (a.profiles?.full_name ?? "").localeCompare(b.profiles?.full_name ?? ""),
              )
              .map((row, index) => (
                <li key={index}>
                  <span className="survey-who-name">{row.profiles?.full_name ?? "—"}</span>
                  <span className="survey-who-class">
                    {row.role === "student"
                      ? [
                          row.grade_level !== null ? fill("surveys.builder.grade", { grade: row.grade_level }) : null,
                          row.homeroom ? `${t("surveys.export.class")}: ${row.homeroom}` : null,
                        ]
                          .filter(Boolean)
                          .join(" · ") || "—"
                      : t(row.role === "school_admin" ? "roles.schoolAdmin" : `roles.${row.role}`)}
                  </span>
                  <small>{formatDate(row.submitted_on, locale)}</small>
                </li>
              ))}
          </ul>
        </details>
      ) : null}
    </section>
  );
}

function SummaryBody({ summary, t }: { summary: QuestionSummary; t: (key: string) => string }) {
  if (summary.kind === "short" || summary.kind === "long") {
    if (!summary.texts.length) return <p className="survey-result-empty">{t("surveys.results.none")}</p>;

    return (
      <ul className="survey-texts">
        {summary.texts.slice(0, TEXT_SHOWN).map((text, index) => (
          <li key={index}>{text}</li>
        ))}
        {summary.texts.length > TEXT_SHOWN ? (
          <li className="survey-texts-more">{t("surveys.results.moreInExport")}</li>
        ) : null}
      </ul>
    );
  }

  if (!("counts" in summary)) return null;

  const { counts, count: total } = summary;
  const keys = summary.kind === "scale" ? [...SCALE_VALUES] : summary.question.options;
  const most = Math.max(1, ...keys.map((key) => counts[key] ?? 0));

  return (
    <ul className="survey-bars" data-kind={summary.kind}>
      {keys.map((key) => {
        const count = counts[key] ?? 0;
        const share = total ? Math.round((count / total) * 100) : 0;

        return (
          <li key={key}>
            <span className="survey-bar-label">{key}</span>
            <span className="survey-bar-track" aria-hidden="true">
              <span style={{ width: `${(count / most) * 100}%` }} />
            </span>
            <span className="survey-bar-value">
              {count} <small>({share}%)</small>
            </span>
          </li>
        );
      })}
    </ul>
  );
}
