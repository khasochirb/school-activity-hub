import Link from "next/link";
import { redirect } from "next/navigation";
import { ResetTipsButton } from "@/components/help/page-tip-card";
import { getCurrentActiveSchoolProfile } from "@/lib/auth/sensitive-workflows";
import {
  HELP_PAGE_ORDER,
  HELP_STEP_COUNT,
  HELP_VIDEO_URLS,
  hasHelpTip,
  helpAudienceFor,
  helpTipKey,
} from "@/lib/help/help-tips";
import { getDictionary, translate } from "@/lib/i18n/dictionary";
import { getCurrentLocale } from "@/lib/i18n/get-locale";
import { PageHead } from "../_components/clean-ui";

const PAGE_HREFS: Record<string, string> = {
  announcements: "/announcements",
  approvals: "/approvals",
  clubs: "/clubs",
  dashboard: "/dashboard",
  events: "/events",
  inviteCodes: "/invite-codes",
  portfolio: "/portfolio",
  schedule: "/schedule",
  students: "/students",
  surveys: "/surveys",
};

// Every how-to tip for this person's role in one place, the how-to video when
// there is one, and a way to bring closed tips back.
export default async function HelpPage() {
  const profile = await getCurrentActiveSchoolProfile();
  const audience = helpAudienceFor(profile?.role);

  if (!audience) redirect("/dashboard");

  const dictionary = getDictionary(await getCurrentLocale());
  const t = (key: string) => translate(dictionary, key);
  const video = HELP_VIDEO_URLS[audience];
  const pages = HELP_PAGE_ORDER.filter((page) => hasHelpTip(page, audience) && PAGE_HREFS[page]);

  return (
    <div className="cl-page help-page">
      <PageHead
        action={<ResetTipsButton doneLabel={t("help.tipsShown")} label={t("help.showTipsAgain")} />}
        subtitle={t(`help.subtitle.${audience}`)}
        title={t("help.title")}
      />

      {video ? (
        <a className="cl-card help-video" href={video} rel="noopener noreferrer" target="_blank">
          <span aria-hidden="true" className="help-video-play">
            ▶
          </span>
          <span>
            <b>{t("help.video")}</b>
            <small>{t("help.videoHint")}</small>
          </span>
        </a>
      ) : null}

      <ol className="help-list">
        {pages.map((page) => {
          const base = helpTipKey(page, audience);
          const steps = Array.from({ length: HELP_STEP_COUNT }, (_, index) => t(`${base}.step${index + 1}`)).filter(
            (text, index) => text !== `${base}.step${index + 1}`,
          );

          return (
            <li className="cl-card help-item" key={page}>
              <header>
                <h2>{t(`${base}.title`)}</h2>
                <Link className="page-tip-link" href={PAGE_HREFS[page]} prefetch={false}>
                  {t("help.open")} →
                </Link>
              </header>
              <ol>
                {steps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
            </li>
          );
        })}
      </ol>

      <p className="help-more">
        {t("help.stillStuck")}{" "}
        <Link href="/feedback" prefetch={false}>
          {t("help.askUs")}
        </Link>
      </p>
    </div>
  );
}
