import { AuthShell } from "@/components/auth-shell";
import { redirect } from "next/navigation";
import { getDictionary, translate } from "@/lib/i18n/dictionary";
import { safeNextPath } from "@/lib/auth/safe-next-path";
import { getCurrentLocale } from "@/lib/i18n/get-locale";
import { timeServer } from "@/lib/server-timing";
import { hasAnySchool } from "@/lib/supabase/bootstrap";
import { createClient } from "@/lib/supabase/server";
import { getPublicSchool } from "@/lib/site/school-site";
import { schoolDisplayName } from "@/lib/site/school-identity";
import { OfficialBadge, SchoolCrest, siteBrandStyle } from "../s/[school]/site-view";
import { LoginForm } from "./login-form";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[]; school?: string | string[] }>;
}) {
  const query = await searchParams;
  const nextPath = safeNextPath(query.next);
  // /login?school=<slug>: the same sign-in, dressed as that school's own.
  const schoolSlug = typeof query.school === "string" ? query.school : null;
  const locale = await getCurrentLocale();
  const dictionary = getDictionary(locale);
  const t = (key: string) => translate(dictionary, key);
  const supabase = await createClient();
  const {
    data: { user },
  } = await timeServer("login.query.auth-get-user", () =>
    supabase.auth.getUser(),
  );

  if (user) {
    redirect(
      (await timeServer("login.query.has-any-school", () => hasAnySchool()))
        ? (nextPath ?? "/dashboard")
        : "/setup",
    );
  }

  const school = schoolSlug ? await getPublicSchool(schoolSlug) : null;

  return (
    <AuthShell
      description={t("auth.login.description")}
      header={
        school ? (
          <div className="login-school" style={siteBrandStyle(school)}>
            <SchoolCrest school={school} />
            <p className="login-school-name">{schoolDisplayName(school)}</p>
            {school.partnered_at ? <OfficialBadge label={t("site.public.official")} /> : null}
          </div>
        ) : null
      }
      title={t("auth.login.title")}
    >
      <LoginForm
        nextPath={nextPath}
        labels={{
          email: t("auth.login.email"),
          failed: t("auth.login.failed"),
          forgotPassword: t("auth.login.forgotPassword"),
          hidePassword: t("auth.login.hidePassword"),
          joinWithCode: t("auth.join.title"),
          password: t("auth.login.password"),
          showPassword: t("auth.login.showPassword"),
          signingIn: t("auth.login.signingIn"),
          signIn: t("auth.login.signIn"),
        }}
      />
    </AuthShell>
  );
}
