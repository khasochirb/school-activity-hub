import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/current-user";
import { cleanPagePath } from "@/lib/feedback/feedback-form";
import { getDictionary, translate } from "@/lib/i18n/dictionary";
import { getCurrentLocale } from "@/lib/i18n/get-locale";
import { PageHead } from "../_components/clean-ui";
import { FeedbackForm } from "./feedback-form";

export default async function FeedbackPage({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  if (!(await getCurrentUser())) redirect("/login");

  const dictionary = getDictionary(await getCurrentLocale());
  const t = (key: string) => translate(dictionary, key);
  // The page the person was on when they opened this one, if it was ours.
  const from = cleanPagePath((await searchParams).from) ?? (await pageFromReferrer());

  return (
    <div className="cl-page feedback-page-wrap">
      <PageHead subtitle={t("platformFeedback.subtitle")} title={t("platformFeedback.title")} />
      <div className="cl-card feedback-card">
        <FeedbackForm
          from={from}
          labels={{
            another: t("platformFeedback.another"),
            kind: t("platformFeedback.kind"),
            kinds: {
              idea: t("platformFeedback.kinds.idea"),
              other: t("platformFeedback.kinds.other"),
              problem: t("platformFeedback.kinds.problem"),
              question: t("platformFeedback.kinds.question"),
            },
            message: t("platformFeedback.message"),
            messagePlaceholder: t("platformFeedback.messagePlaceholder"),
            page: t("platformFeedback.page"),
            send: t("platformFeedback.send"),
            sending: t("platformFeedback.sending"),
          }}
        />
      </div>
      <p className="feedback-note">{t("platformFeedback.note")}</p>
    </div>
  );
}

async function pageFromReferrer() {
  const store = await headers();
  const referrer = store.get("referer");
  const host = store.get("host");

  if (!referrer || !host) return null;

  try {
    const url = new URL(referrer);

    return url.host === host && url.pathname !== "/feedback" ? cleanPagePath(url.pathname) : null;
  } catch {
    return null;
  }
}
