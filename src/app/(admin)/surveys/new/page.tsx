import Link from "next/link";
import { redirect } from "next/navigation";
import { getDictionary, translate } from "@/lib/i18n/dictionary";
import { getCurrentLocale } from "@/lib/i18n/get-locale";
import { canCreateSurveys, getSurveyActor } from "@/lib/surveys/survey-access";
import { PageHead } from "../../_components/clean-ui";
import { surveyBuilderLabels } from "../builder-labels";
import { SurveyBuilder } from "../survey-builder";

export default async function NewSurveyPage() {
  const actor = await getSurveyActor();

  if (!actor) redirect("/login");
  if (!canCreateSurveys(actor)) redirect("/surveys");

  const dictionary = getDictionary(await getCurrentLocale());
  const t = (key: string) => translate(dictionary, key);

  return (
    <div className="cl-page survey-page">
      <Link className="survey-back" href="/surveys" prefetch={false}>
        ← {t("surveys.title")}
      </Link>
      <PageHead subtitle={t("surveys.builder.newSubtitle")} title={t("surveys.new")} />
      <div className="cl-card survey-builder-card">
        <SurveyBuilder
          initial={{
            anonymous: false,
            isDraft: true,
            audience: "students",
            closesOn: "",
            description: "",
            grades: [],
            id: null,
            questions: [],
            title: "",
          }}
          labels={surveyBuilderLabels(t)}
          locked={false}
        />
      </div>
    </div>
  );
}
