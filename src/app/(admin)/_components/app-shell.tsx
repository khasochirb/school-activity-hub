import Link from "next/link";
import { BrandGlyph } from "@/components/brand-mark";
import { LanguageSwitcher } from "@/components/language-switcher";
import { PendingLinkIndicator } from "@/components/pending-link-indicator";
import { PendingSubmitButton } from "@/components/pending-submit-button";
import { ThemeToggle } from "@/components/theme-toggle";
import { getCurrentTheme } from "@/lib/get-theme";
import { getDictionary, translate } from "@/lib/i18n/dictionary";
import { getCurrentLocale } from "@/lib/i18n/get-locale";
import type { Locale } from "@/lib/i18n/locales";
import type { ThemePreference } from "@/lib/theme";
import { logout } from "../actions";
import {
  MobileAppNav,
  type MobileNavGroup,
  type MobileNavItem,
  type MobileNavMatch,
} from "./mobile-app-nav";
import { MobileMenuDrawer } from "./mobile-menu-drawer";
import { RouteContentTransition } from "./route-content-transition";
import { StudentTabBar } from "./student-tab-bar";
import { QuickFind } from "./quick-find";
import { TopBarClock } from "./top-bar-clock";
import { TopTabs, type TopTab } from "./top-tabs";

type Role = "school_admin" | "teacher" | "student";

type Profile = {
  fullName?: string | null;
  role: Role;
  schoolName: string | null;
  // The school's own crest and short name, shown in the top bar.
  schoolLogoUrl?: string | null;
  schoolShortName?: string | null;
  timeZone?: string | null;
} | null;

type RoleAwareNavItem = {
  href: string;
  intentPrefetch?: boolean;
  labelKey: string;
  match?: MobileNavMatch;
  platformAdminOnly?: boolean;
  roles?: Role[];
  safeguardingOnly?: boolean;
};

const staffAttendanceHref =
  "/events?view=list&scope=school&status=approved&focus=attendance";

const primaryIntentHrefs: Record<Role, ReadonlySet<string>> = {
  school_admin: new Set(["/events", "/students", "/approvals"]),
  student: new Set(["/events", "/clubs"]),
  teacher: new Set(["/events", "/clubs"]),
};

const platformPrimaryIntentHrefs = new Set(["/super-admin/schools"]);

const platformEventMobilePrimaryNav: RoleAwareNavItem[] = [
  { href: "/approvals", labelKey: "nav.approvals" },
  { href: "/events", labelKey: "nav.activities", match: "events" },
  {
    href: "/events?view=month",
    labelKey: "nav.calendar",
    match: "calendar",
    intentPrefetch: false,
  },
  {
    href: staffAttendanceHref,
    labelKey: "nav.attendance",
    match: "attendance",
  },
];

const mobilePrimaryNav: Record<Role, RoleAwareNavItem[]> = {
  student: [
    { href: "/dashboard", labelKey: "nav.dashboard" },
    { href: "/events", labelKey: "nav.activities", match: "events" },
    { href: "/schedule", labelKey: "nav.schedule" },
    { href: "/clubs", labelKey: "nav.clubs" },
    { href: "/portfolio", labelKey: "nav.portfolio" },
    { href: "/surveys", labelKey: "nav.surveys" },
    { href: "/club-requests", labelKey: "nav.clubIdeas" },
    { href: "/announcements", labelKey: "nav.announcements" },
    { href: "/safety", intentPrefetch: false, labelKey: "nav.safety" },
  ],
  teacher: [
    { href: "/dashboard", labelKey: "nav.dashboard" },
    { href: "/events", labelKey: "nav.activities", match: "events" },
    {
      href: "/events?view=month",
      labelKey: "nav.calendar",
      match: "calendar",
      intentPrefetch: false,
    },
    { href: "/clubs", labelKey: "nav.clubs" },
    {
      href: staffAttendanceHref,
      labelKey: "nav.attendance",
      match: "attendance",
    },
    { href: "/surveys", labelKey: "nav.surveys" },
    { href: "/announcements", labelKey: "nav.announcements" },
  ],
  school_admin: [
    { href: "/dashboard", labelKey: "nav.dashboard" },
    { href: "/approvals", labelKey: "nav.approvals" },
    { href: "/events", labelKey: "nav.activities", match: "events" },
    {
      href: "/events?view=month",
      labelKey: "nav.calendar",
      match: "calendar",
      intentPrefetch: false,
    },
    { href: "/students", labelKey: "nav.students" },
    { href: "/staff", labelKey: "nav.staff" },
    { href: "/reports", labelKey: "nav.reports" },
  ],
};

const mobileNavGroups: Array<{
  id: string;
  items: RoleAwareNavItem[];
  labelKey: string;
}> = [
  {
    id: "more",
    labelKey: "nav.more",
    items: [
      { href: "/clubs", labelKey: "nav.clubs", roles: ["school_admin"] },
      {
        href: "/club-requests",
        labelKey: "nav.clubRequests",
        roles: ["school_admin"],
      },
      {
        href: "/announcements",
        labelKey: "nav.announcements",
        roles: ["school_admin", "teacher"],
      },
      {
        href: "/surveys",
        labelKey: "nav.surveys",
        roles: ["school_admin", "teacher"],
      },
      {
        href: "/site",
        labelKey: "site.title",
        roles: ["school_admin"],
      },
    ],
  },
  {
    id: "people-access",
    labelKey: "nav.manage",
    items: [
      {
        href: "/students",
        labelKey: "nav.students",
        roles: ["school_admin"],
      },
      { href: "/staff", labelKey: "nav.staff", roles: ["school_admin"] },
      {
        href: "/invite-codes",
        labelKey: "nav.inviteCodes",
        roles: ["school_admin"],
      },
    ],
  },
  {
    id: "reviews-tracking",
    labelKey: "nav.operations",
    items: [
      {
        href: "/approvals",
        labelKey: "nav.approvals",
        roles: ["school_admin"],
      },
      {
        href: staffAttendanceHref,
        labelKey: "nav.attendance",
        match: "attendance",
        roles: ["school_admin", "teacher"],
      },
      {
        href: "/reports",
        labelKey: "nav.reports",
        roles: ["school_admin"],
      },
      {
        href: "/safety/reports",
        intentPrefetch: false,
        labelKey: "nav.safeguardingInbox",
        safeguardingOnly: true,
      },
    ],
  },
  {
    id: "safety-privacy",
    labelKey: "nav.safetyAndPrivacy",
    items: [
      { href: "/safety", intentPrefetch: false, labelKey: "nav.safety" },
      { href: "/privacy", intentPrefetch: false, labelKey: "nav.privacy" },
      { href: "/help", intentPrefetch: false, labelKey: "nav.help" },
      { href: "/feedback", intentPrefetch: false, labelKey: "nav.feedback" },
    ],
  },
  {
    id: "school-management",
    labelKey: "nav.schoolManagement",
    items: [
      { href: "/settings", labelKey: "nav.settings", roles: ["school_admin"] },
      {
        href: "/school-connections",
        labelKey: "nav.partnerSchools",
        roles: ["school_admin"],
      },
    ],
  },
  {
    id: "platform",
    labelKey: "nav.platform",
    items: [
      {
        href: "/super-admin",
        labelKey: "nav.platformDashboard",
        platformAdminOnly: true,
      },
      {
        href: "/super-admin/schools",
        labelKey: "nav.schools",
        platformAdminOnly: true,
      },
      {
        href: "/super-admin/sites",
        labelKey: "nav.schoolSites",
        platformAdminOnly: true,
      },
      {
        href: "/super-admin/connections",
        labelKey: "nav.platformConnections",
        platformAdminOnly: true,
      },
      {
        href: "/super-admin/feedback",
        labelKey: "nav.platformFeedback",
        platformAdminOnly: true,
      },
      {
        href: "/super-admin/audit-log",
        labelKey: "nav.auditLog",
        platformAdminOnly: true,
      },
      {
        href: "/super-admin/platform-admins",
        labelKey: "nav.platformAdmins",
        platformAdminOnly: true,
      },
    ],
  },
];

export async function AppShell({
  children,
  email,
  isPlatformAdmin,
  isSafeguardingStaff,
  profile,
  unreadNotifications = 0,
}: {
  children: React.ReactNode;
  email: string | null;
  isPlatformAdmin: boolean;
  isSafeguardingStaff: boolean;
  profile: Profile;
  unreadNotifications?: number;
}) {
  const locale = await getCurrentLocale();
  const theme = await getCurrentTheme();
  const dictionary = getDictionary(locale);
  const t = (key: string) => translate(dictionary, key);
  const mobileNavigation = getMobileNavigation(
    profile,
    isPlatformAdmin,
    isSafeguardingStaff,
    t,
  );
  const formattedRole = profile ? formatRole(profile.role, t) : t("roles.noProfile");
  const languageLabels = {
    en: t("language.en"),
    mn: t("language.mn"),
  };
  const themeLabels = {
    dark: t("theme.dark"),
    light: t("theme.light"),
    system: t("theme.system"),
  };

  const topTabs = getTopTabs(profile?.role ?? null, isPlatformAdmin, t);

  return (
    <div className="app-surface min-h-screen">
      <div className="min-w-0">
        <header className="app-topbar">
          <div className="app-topbar-inner">
            <Brand
              compact
              dashboardLabel={t("nav.dashboard")}
              logoUrl={profile?.schoolLogoUrl ?? null}
              name={profile?.schoolShortName ?? t("app.name")}
              subtitle={profile?.schoolShortName ? t("app.name") : t("app.subtitle")}
            />
            <TopTabs label={t("nav.tabs.label")} tabs={topTabs} />
            <div className="topbar-right">
              <TopBarClock locale={locale} timeZone={profile?.timeZone ?? null} />
              <QuickFind
                closeLabel={t("common.close")}
                label={t("nav.search.label")}
                placeholder={
                  profile && profile.role !== "student"
                    ? t("nav.search.placeholderStaff")
                    : t("nav.search.placeholder")
                }
                targets={[
                  ...(profile
                    ? [
                        { href: "/events", label: t("nav.search.inEvents") },
                        { href: "/clubs", label: t("nav.search.inClubs") },
                      ]
                    : []),
                  ...(profile && profile.role === "school_admin"
                    ? [{ href: "/students", label: t("nav.search.inStudents") }]
                    : []),
                ]}
              />
              {profile ? (
                <Link
                  aria-label={
                    unreadNotifications
                      ? `${t("notifications.title")} (${unreadNotifications})`
                      : t("notifications.title")
                  }
                  className="topbar-bell"
                  href="/notifications"
                  prefetch={false}
                >
                  <svg aria-hidden="true" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="1.9" viewBox="0 0 24 24">
                    <path d="M6 8a6 6 0 1 1 12 0c0 7 3 8 3 8H3s3-1 3-8" />
                    <path d="M10.3 21a1.9 1.9 0 0 0 3.4 0" />
                  </svg>
                  {unreadNotifications ? (
                    <span aria-hidden="true" className="topbar-bell-count">
                      {unreadNotifications > 9 ? "9+" : unreadNotifications}
                    </span>
                  ) : null}
                </Link>
              ) : null}
            <MobileMenuDrawer
              closeLabel={t("common.close")}
              header={
                <MobileDrawerBrand
                  appName={profile?.schoolShortName ?? t("app.name")}
                  logoUrl={profile?.schoolLogoUrl ?? null}
                  roleLabel={formattedRole}
                  schoolName={profile?.schoolName ?? null}
                />
              }
              menuLabel={t("nav.more")}
              trigger={
                <span aria-hidden="true">
                  {initialsOf(profile?.fullName ?? email ?? "")}
                </span>
              }
            >
              <div className="flex min-h-full min-w-0 max-w-full flex-col">
                <MobileAppNav
                  groups={mobileNavigation.groups}
                  label={t("nav.menu")}
                  primaryItems={mobileNavigation.primaryItems}
                />
                <div className="mt-auto border-t border-slate-200 pt-5">
                  <MobileAccount
                    email={email}
                    languageLabels={languageLabels}
                    languageLabel={t("language.label")}
                    locale={locale}
                    logoutLabel={t("nav.logout")}
                    logoutPendingLabel={t("nav.loggingOut")}
                    profileLabel={t("nav.profile")}
                    roleLabel={formattedRole}
                    switchThemeLabel={t("theme.switch")}
                    theme={theme}
                    themeLabel={t("theme.label")}
                    themeLabels={themeLabels}
                  />
                </div>
              </div>
            </MobileMenuDrawer>
            </div>
          </div>
        </header>

        <main
          className={[
            "app-main mx-auto w-full max-w-[72rem] px-4 py-5 sm:px-6 sm:py-6 lg:py-8",
            profile ? "pb-28 lg:pb-8" : "",
          ].join(" ")}
        >
          <RouteContentTransition>{children}</RouteContentTransition>
        </main>
      </div>
      {profile ? (
        <StudentTabBar
          label={t("nav.tabs.label")}
          tabs={[
            { href: "/dashboard", label: t("nav.tabs.home") },
            { href: "/events", label: t("nav.tabs.activities") },
            { href: "/clubs", label: t("nav.tabs.clubs") },
            ...(profile.role === "student"
              ? [{ href: "/portfolio" as const, label: t("nav.tabs.portfolio") }]
              : profile.role === "school_admin"
                ? [{ href: "/students" as const, label: t("nav.students") }]
                : []),
          ]}
        />
      ) : null}
    </div>
  );
}

function Brand({
  compact = false,
  dashboardLabel,
  logoUrl = null,
  name,
  subtitle,
}: {
  compact?: boolean;
  dashboardLabel: string;
  logoUrl?: string | null;
  name: string;
  subtitle: string;
}) {
  return (
    <div className="flex min-w-0 max-w-full items-center gap-3">
      {logoUrl ? (
        <Link aria-label={`${name} ${dashboardLabel}`} className="app-school-crest" href="/dashboard" prefetch={false}>
          {/* eslint-disable-next-line @next/next/no-img-element -- served by our own route */}
          <img alt="" src={logoUrl} />
        </Link>
      ) : (
        <Link
          aria-label={`${name} ${dashboardLabel}`}
          className={
            compact
              ? "brand-mark flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-xl transition"
              : "brand-mark flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl transition"
          }
          href="/dashboard"
          prefetch={false}
        >
          <BrandGlyph />
        </Link>
      )}
      <div className="brand-text min-w-0 max-w-full">
        <Link
          className={
            compact
              ? "block max-w-full cursor-pointer truncate text-base font-bold tracking-tight text-slate-950 transition hover:text-teal-800"
              : "block max-w-full cursor-pointer break-words text-base font-bold leading-snug tracking-tight text-slate-950 transition hover:text-teal-800"
          }
          href="/dashboard"
          prefetch={false}
        >
          {name}
        </Link>
        <p
          className={
            compact
              ? "mt-0.5 max-w-44 truncate text-xs leading-4 text-slate-500"
              : "mt-1 max-w-full break-words text-sm leading-5 text-slate-500"
          }
        >
          {subtitle}
        </p>
      </div>
    </div>
  );
}

function MobileAccount({
  email,
  languageLabels,
  languageLabel,
  locale,
  logoutLabel,
  logoutPendingLabel,
  profileLabel,
  roleLabel,
  switchThemeLabel,
  theme,
  themeLabel,
  themeLabels,
}: {
  email: string | null;
  languageLabels: Record<Locale, string>;
  languageLabel: string;
  locale: Locale;
  logoutLabel: string;
  logoutPendingLabel: string;
  profileLabel: string;
  roleLabel: string;
  switchThemeLabel: string;
  theme: ThemePreference;
  themeLabel: string;
  themeLabels: Record<ThemePreference, string>;
}) {
  // One account row, as in Pulse: it opens a small menu with the profile,
  // language, theme and sign-out, instead of four stacked panels.
  const initials = (email ?? "?").slice(0, 2).toUpperCase();

  return (
    <details className="drawer-account group min-w-0 max-w-full">
      <summary className="drawer-account-row">
        <span aria-hidden="true" className="drawer-avatar">{initials}</span>
        <span className="grid min-w-0 flex-1 leading-tight">
          <span className="truncate text-sm font-medium text-[var(--foreground)]">{roleLabel}</span>
          <span className="truncate text-xs text-[var(--muted)]">{email}</span>
        </span>
        <svg aria-hidden="true" className="h-4 w-4 shrink-0 text-[var(--muted)] transition-transform group-open:rotate-180" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" viewBox="0 0 24 24">
          <path d="m6 15 6-6 6 6" />
        </svg>
      </summary>
      <div className="drawer-account-menu">
        <Link className="drawer-row" href="/profile" prefetch={false}>
          <span className="min-w-0 flex-1 truncate">{profileLabel}</span>
          <PendingLinkIndicator />
        </Link>
        <div className="drawer-menu-line" />
        <div className="pill-controls grid gap-px">
        <div className="drawer-menu-setting">
          <span className="drawer-menu-label">{languageLabel}</span>
          <LanguageSwitcher compact currentLocale={locale} label={languageLabel} labels={languageLabels} />
        </div>
        <div className="drawer-menu-setting">
          <span className="drawer-menu-label">{themeLabel}</span>
          <ThemeToggle compact currentTheme={theme} label={themeLabel} labels={themeLabels} showLabel={false} switchLabel={switchThemeLabel} />
        </div>
        </div>
        <div className="drawer-menu-line" />
        <form action={logout}>
          <PendingSubmitButton
            className="drawer-row w-full text-left"
            pendingLabel={logoutPendingLabel}
            toastMessage={logoutPendingLabel}
          >
            {logoutLabel}
          </PendingSubmitButton>
        </form>
      </div>
    </details>
  );
}

function MobileDrawerBrand({
  appName,
  logoUrl,
  roleLabel,
  schoolName,
}: {
  appName: string;
  logoUrl: string | null;
  roleLabel: string;
  schoolName: string | null;
}) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      {logoUrl ? (
        <span className="app-school-crest">
          {/* eslint-disable-next-line @next/next/no-img-element -- served by our own route */}
          <img alt="" src={logoUrl} />
        </span>
      ) : (
        <span className="brand-mark flex h-10 w-10 shrink-0 items-center justify-center rounded-xl">
          <BrandGlyph />
        </span>
      )}
      <div className="min-w-0">
        <p className="break-words text-sm font-extrabold leading-snug text-slate-950">
          {appName}
        </p>
        <p className="mt-0.5 break-words text-xs font-semibold leading-snug text-slate-600">
          {schoolName ?? roleLabel}
        </p>
        {schoolName ? (
          <p className="mt-0.5 break-words text-[0.68rem] leading-snug text-slate-500">
            {roleLabel}
          </p>
        ) : null}
      </div>
    </div>
  );
}

function getMobileNavigation(
  profile: Profile,
  isPlatformAdmin: boolean,
  isSafeguardingStaff: boolean,
  t: (key: string) => string,
) {
  const primaryDefinitions = profile
    ? mobilePrimaryNav[profile.role]
    : isPlatformAdmin
      ? platformEventMobilePrimaryNav
      : [];
  const primaryItems = primaryDefinitions.map((item) =>
    toMobileNavItem(item, profile, isPlatformAdmin, t),
  );
  const primaryHrefs = new Set(primaryDefinitions.map((item) => item.href));
  const groups = mobileNavGroups
    .map<MobileNavGroup>((group) => ({
      id: group.id,
      label: t(group.labelKey),
      items: group.items
        .filter((item) =>
          isVisibleForRole(
            item,
            profile,
            isPlatformAdmin,
            isSafeguardingStaff,
          ),
        )
        .filter((item) => !primaryHrefs.has(item.href))
        .map((item) =>
          toMobileNavItem(item, profile, isPlatformAdmin, t),
        ),
    }))
    .filter((group) => group.items.length);

  return { groups, primaryItems };
}

function toMobileNavItem(
  item: RoleAwareNavItem,
  profile: Profile,
  isPlatformAdmin: boolean,
  t: (key: string) => string,
): MobileNavItem {
  return {
    href: item.href,
    intentPrefetch: shouldIntentPrefetchNavigationItem(
      item,
      profile,
      isPlatformAdmin,
    ),
    label: t(item.labelKey),
    match: item.match,
  };
}

function shouldIntentPrefetchNavigationItem(
  item: RoleAwareNavItem,
  profile: Profile,
  isPlatformAdmin: boolean,
) {
  if (item.intentPrefetch === false || item.href.includes("?")) {
    return false;
  }

  if (isPlatformAdmin) {
    return platformPrimaryIntentHrefs.has(item.href);
  }

  return profile ? primaryIntentHrefs[profile.role].has(item.href) : false;
}

function isVisibleForRole(
  item: RoleAwareNavItem,
  profile: Profile,
  isPlatformAdmin: boolean,
  isSafeguardingStaff: boolean,
) {
  if (item.platformAdminOnly) {
    return isPlatformAdmin;
  }

  if (item.safeguardingOnly && !isSafeguardingStaff) {
    return false;
  }

  if (isPlatformAdmin && item.href === "/approvals") {
    return true;
  }

  return !item.roles || (profile?.role && item.roles.includes(profile.role));
}

function formatRole(role: Role, t: (key: string) => string) {
  if (role === "school_admin") {
    return t("roles.schoolAdmin");
  }

  return role === "teacher" ? t("roles.teacher") : t("roles.student");
}

function getTopTabs(
  role: string | null,
  isPlatformAdmin: boolean,
  t: (key: string) => string,
): TopTab[] {
  if (!role && isPlatformAdmin) {
    return [
      { exact: true, href: "/super-admin", icon: "home", label: t("nav.tabs.platform") },
      { href: "/super-admin/schools", icon: "schools", label: t("nav.tabs.schools") },
      { href: "/super-admin/connections", icon: "events", label: t("nav.tabs.connections") },
      { href: "/super-admin/audit-log", icon: "audit", label: t("nav.tabs.audit") },
    ];
  }

  if (role === "student") {
    return [
      { exact: true, href: "/dashboard", icon: "home", label: t("nav.tabs.home") },
      { href: "/events", icon: "events", label: t("nav.tabs.activities") },
      { href: "/clubs", icon: "clubs", label: t("nav.tabs.clubs") },
      { href: "/portfolio", icon: "portfolio", label: t("nav.tabs.portfolio") },
    ];
  }

  // Teachers: their own clubs and activities; approvals and the student
  // list are for school admins.
  if (role === "teacher") {
    return [
      { exact: true, href: "/dashboard", icon: "home", label: t("nav.tabs.home") },
      { href: "/events", icon: "events", label: t("nav.tabs.activities") },
      { href: "/clubs", icon: "clubs", label: t("nav.tabs.clubs") },
    ];
  }

  return [
    { exact: true, href: "/dashboard", icon: "home", label: t("nav.tabs.home") },
    { href: "/approvals", icon: "approvals", label: t("nav.tabs.approvals") },
    { href: "/events", icon: "events", label: t("nav.tabs.activities") },
    { href: "/clubs", icon: "clubs", label: t("nav.tabs.clubs") },
    { href: "/students", icon: "students", label: t("nav.tabs.students") },
  ];
}

function initialsOf(value: string) {
  const words = value.replace(/@.*/, "").trim().split(/[\s._-]+/).filter(Boolean);

  if (!words.length) return "?";

  return (words.length > 1 ? words[0][0] + words[1][0] : words[0].slice(0, 2)).toUpperCase();
}
