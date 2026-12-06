// How-to tips: which pages have one, for whom, and where their text lives.
// No imports, so the tests can run it.

export const HELP_AUDIENCES = ["student", "staff", "parent"] as const;
export type HelpAudience = (typeof HELP_AUDIENCES)[number];

export const HELP_PAGES = {
  announcements: ["student", "staff"],
  approvals: ["staff"],
  clubs: ["student", "staff"],
  dashboard: ["student", "staff"],
  events: ["student", "staff"],
  family: ["parent"],
  inviteCodes: ["staff"],
  portfolio: ["student"],
  schedule: ["student"],
  students: ["staff"],
  surveys: ["student", "staff"],
} as const satisfies Record<string, readonly HelpAudience[]>;

export type HelpPage = keyof typeof HELP_PAGES;

// The order pages appear on the Help page.
export const HELP_PAGE_ORDER: HelpPage[] = [
  "dashboard",
  "events",
  "clubs",
  "schedule",
  "portfolio",
  "surveys",
  "announcements",
  "approvals",
  "students",
  "inviteCodes",
  "family",
];

// Each tip has a title and up to this many short steps.
export const HELP_STEP_COUNT = 3;

// A link to a how-to video for each audience. Empty until one is recorded;
// the Help page shows the video section only when there is a link.
export const HELP_VIDEO_URLS: Record<HelpAudience, string> = {
  parent: "",
  staff: "",
  student: "",
};

export function helpAudienceFor(role: string | null | undefined): HelpAudience | null {
  if (role === "student") return "student";
  if (role === "teacher" || role === "school_admin") return "staff";
  if (role === "parent") return "parent";
  return null;
}

export function hasHelpTip(page: HelpPage, audience: HelpAudience) {
  return (HELP_PAGES[page] as readonly HelpAudience[]).includes(audience);
}

// Dictionary keys: help.tips.<page>.<audience>.title / .step1 … .step3
export function helpTipKey(page: HelpPage, audience: HelpAudience) {
  return `help.tips.${page}.${audience}`;
}

// Where a dismissed tip is remembered in the browser. The version lets a
// rewritten tip show again.
export const HELP_STORAGE_PREFIX = "sah.tip.v1.";

export function helpStorageKey(page: HelpPage, audience: HelpAudience) {
  return `${HELP_STORAGE_PREFIX}${page}.${audience}`;
}
