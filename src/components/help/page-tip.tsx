import { getCurrentActiveSchoolProfile } from "@/lib/auth/sensitive-workflows";
import {
  HELP_STEP_COUNT,
  hasHelpTip,
  helpAudienceFor,
  helpStorageKey,
  helpTipKey,
  type HelpPage,
} from "@/lib/help/help-tips";
import { getDictionary, translate } from "@/lib/i18n/dictionary";
import { getCurrentLocale } from "@/lib/i18n/get-locale";
import { PageTipCard } from "./page-tip-card";

// The tip for this page, worded for the signed-in person's role. Nothing for
// someone the page has no tip for (or a platform admin without a school role).
export async function PageTip({ page }: { page: HelpPage }) {
  const profile = await getCurrentActiveSchoolProfile();
  const audience = helpAudienceFor(profile?.role);

  if (!audience || !hasHelpTip(page, audience)) return null;

  const dictionary = getDictionary(await getCurrentLocale());
  const t = (key: string) => translate(dictionary, key);
  const base = helpTipKey(page, audience);
  const steps = Array.from({ length: HELP_STEP_COUNT }, (_, index) => `${base}.step${index + 1}`)
    .map((key) => ({ key, text: t(key) }))
    .filter((step) => step.text !== step.key)
    .map((step) => step.text);

  return (
    <PageTipCard
      closeLabel={t("help.gotIt")}
      helpHref={audience === "parent" ? null : "/help"}
      helpLabel={t("help.allTips")}
      steps={steps}
      storageKey={helpStorageKey(page, audience)}
      title={t(`${base}.title`)}
    />
  );
}
