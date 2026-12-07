"use server";

import { getCurrentUser } from "@/lib/auth/current-user";
import { getCurrentActiveSchoolProfile } from "@/lib/auth/sensitive-workflows";
import { logServerError } from "@/lib/errors/server-error";
import { parseFeedback } from "@/lib/feedback/feedback-form";
import { getDictionary, translate } from "@/lib/i18n/dictionary";
import { getCurrentLocale } from "@/lib/i18n/get-locale";
import { createAdminClient } from "@/lib/supabase/admin";

export type FeedbackActionState = { message: string; success: boolean };

const DAILY_LIMIT = 10;

// Anyone signed in can tell the platform team about a problem or an idea.
export async function sendFeedback(_state: FeedbackActionState, formData: FormData): Promise<FeedbackActionState> {
  const dictionary = getDictionary(await getCurrentLocale());
  const t = (key: string) => translate(dictionary, key);
  const user = await getCurrentUser();

  if (!user) return { message: t("platformFeedback.errors.signIn"), success: false };

  const parsed = parseFeedback({
    kind: formData.get("kind"),
    message: formData.get("message"),
    pagePath: formData.get("page_path"),
  });

  if (parsed.error) return { message: t(`platformFeedback.errors.${parsed.error}`), success: false };

  const profile = await getCurrentActiveSchoolProfile();
  const admin = createAdminClient();
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();

  if (profile) {
    const { count } = await admin
      .from("platform_feedback")
      .select("id", { count: "exact", head: true })
      .eq("profile_id", profile.id)
      .gte("created_at", since);

    if ((count ?? 0) >= DAILY_LIMIT) return { message: t("platformFeedback.errors.tooMany"), success: false };
  }

  const { error } = await admin.from("platform_feedback").insert({
    kind: parsed.kind,
    message: parsed.message,
    page_path: parsed.pagePath,
    profile_id: profile?.id ?? null,
    role: profile?.role ?? null,
    school_id: profile?.school_id ?? null,
  });

  if (error) {
    logServerError("Feedback insert failed", error);
    return { message: t("platformFeedback.errors.saveFailed"), success: false };
  }

  return { message: t("platformFeedback.thanks"), success: true };
}
