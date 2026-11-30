import "server-only";

import { cache } from "react";
import { getDictionary, translate } from "@/lib/i18n/dictionary";
import { getCurrentLocale } from "@/lib/i18n/get-locale";
import { getPublicSite, type PublicSchool } from "@/lib/site/school-site";
import type { Metadata } from "next";
import { identityImageUrl, schoolDisplayName, schoolShortName } from "@/lib/site/school-identity";
import type { SiteLabels } from "./site-view";

// One load per request, shared by the layout-less home and page routes.
export const loadPublicSite = cache(async (slug: string) => getPublicSite(slug));

export async function getSiteLabels(school: PublicSchool): Promise<{ labels: SiteLabels; locale: Awaited<ReturnType<typeof getCurrentLocale>> }> {
  const locale = await getCurrentLocale();
  const dictionary = getDictionary(locale);
  const t = (key: string) => translate(dictionary, key);
  const fill = (key: string, values: Record<string, string>) =>
    Object.entries(values).reduce((text, [name, value]) => text.replaceAll(`{${name}}`, value), t(key));

  return {
    labels: {
      about: t("site.public.about"),
      address: t("site.public.address"),
      appName: t("app.name"),
      contact: t("site.public.contact"),
      email: t("site.public.email"),
      facebook: t("site.public.facebook"),
      founded: school.founded_year ? fill("site.public.founded", { year: String(school.founded_year) }) : null,
      official: t("site.public.official"),
      phone: t("site.public.phone"),
      poweredBy: fill("site.public.poweredBy", { app: t("app.name") }),
      principal: t("site.public.principal"),
      website: t("site.public.website"),
      clubs: t("nav.clubs"),
      home: t("nav.tabs.home"),
      noPages: t("site.public.noPages"),
      signIn: t("auth.login.signIn"),
      upcoming: t("site.public.upcoming"),
    },
    locale,
  };
}

// The browser tab and link previews carry the school's own name, crest and
// cover photo.
export function schoolSiteMetadata(school: PublicSchool, pageTitle?: string): Metadata {
  const name = schoolDisplayName(school);
  const logo = identityImageUrl(school.slug, "logo", school.logo_path);
  const hero = identityImageUrl(school.slug, "hero", school.hero_path);

  return {
    description: school.motto ?? undefined,
    icons: logo ? { apple: logo, icon: logo } : undefined,
    openGraph: {
      description: school.motto ?? undefined,
      images: hero ? [hero] : logo ? [logo] : undefined,
      siteName: name,
      title: pageTitle ? `${pageTitle} · ${name}` : name,
    },
    title: pageTitle ? `${pageTitle} · ${schoolShortName(school)}` : name,
  };
}
