// A school's official identity: the name, crest, colour, motto and contact
// details shown on its public site, its sign-in page and inside the app.
// No imports, so the tests can run it directly.

export type SchoolIdentity = {
  address: string | null;
  brand_color: string | null;
  email: string | null;
  facebook_url: string | null;
  founded_year: number | null;
  hero_path: string | null;
  logo_path: string | null;
  motto: string | null;
  official_name: string | null;
  partnered_at: string | null;
  phone: string | null;
  principal_name: string | null;
  short_name: string | null;
  website_url: string | null;
};

export const SCHOOL_IDENTITY_COLUMNS =
  "official_name, short_name, motto, founded_year, principal_name, address, phone, email, website_url, facebook_url, brand_color, logo_path, hero_path, partnered_at";

// The fields a school admin edits as text. Each with its longest length.
export const IDENTITY_TEXT_FIELDS = {
  address: 300,
  email: 120,
  facebook_url: 200,
  motto: 160,
  official_name: 200,
  phone: 40,
  principal_name: 120,
  short_name: 60,
  website_url: 200,
} as const;

export type IdentityTextField = keyof typeof IDENTITY_TEXT_FIELDS;

export type IdentityInput = { [K in IdentityTextField]: string | null } & {
  brand_color: string | null;
  founded_year: number | null;
};

export type IdentityError =
  | "badColor"
  | "badEmail"
  | "badFacebook"
  | "badWebsite"
  | "badYear"
  | "tooLong";

export const DEFAULT_BRAND_COLOR = "#1f3a93";

// Turn a submitted form into clean values, or name the first problem.
export function parseIdentityInput(
  read: (name: string) => unknown,
  thisYear = new Date().getFullYear(),
): { ok: true; value: IdentityInput } | { error: IdentityError; field: string; ok: false } {
  const value = {} as IdentityInput;

  for (const [field, max] of Object.entries(IDENTITY_TEXT_FIELDS) as Array<[IdentityTextField, number]>) {
    const text = String(read(field) ?? "")
      .replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "")
      .replace(/[ \t]+/g, " ")
      .trim();

    if (text.length > max) return { error: "tooLong", field, ok: false };
    value[field] = text || null;
  }

  if (value.website_url) {
    const url = normalizeUrl(value.website_url);
    if (!url) return { error: "badWebsite", field: "website_url", ok: false };
    value.website_url = url;
  }

  if (value.facebook_url) {
    const url = normalizeUrl(value.facebook_url);
    const host = url ? new URL(url).hostname.replace(/^(www|m)\./, "") : "";
    if (!url || !["facebook.com", "fb.com"].includes(host)) {
      return { error: "badFacebook", field: "facebook_url", ok: false };
    }
    value.facebook_url = url.replace(/^http:/, "https:");
  }

  if (value.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.email)) {
    return { error: "badEmail", field: "email", ok: false };
  }

  const yearText = String(read("founded_year") ?? "").trim();
  if (yearText) {
    const year = Number(yearText);
    if (!Number.isInteger(year) || year < 1800 || year > thisYear) {
      return { error: "badYear", field: "founded_year", ok: false };
    }
    value.founded_year = year;
  } else {
    value.founded_year = null;
  }

  const color = String(read("brand_color") ?? "").trim().toLowerCase();
  if (color && !/^#[0-9a-f]{6}$/.test(color)) return { error: "badColor", field: "brand_color", ok: false };
  value.brand_color = color && color !== DEFAULT_BRAND_COLOR ? color : null;

  return { ok: true, value };
}

// Only http(s) links, with the scheme added when someone types "school.mn".
export function normalizeUrl(raw: string): string | null {
  const text = raw.trim();
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`;

  try {
    const url = new URL(withScheme);
    if (!["http:", "https:"].includes(url.protocol) || !url.hostname.includes(".")) return null;
    return url.toString().slice(0, 200);
  } catch {
    return null;
  }
}

// The name to show: the full official name where there is room, the short
// name in tight places (the app's top bar).
export function schoolDisplayName(school: { name: string; official_name?: string | null }) {
  return school.official_name?.trim() || school.name;
}

export function schoolShortName(school: { name: string; short_name?: string | null }) {
  return school.short_name?.trim() || school.name;
}

export function schoolInitials(name: string) {
  const words = name
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((word) => word && !/^\d+$/.test(word));

  return (words.slice(0, 2).map((word) => word[0]).join("") || name.slice(0, 1)).toUpperCase();
}

// A brand colour, plus the text colour that stays readable on it and a
// darker shade for hover and the footer.
export function brandPalette(color: string | null) {
  const base = color && /^#[0-9a-f]{6}$/i.test(color) ? color.toLowerCase() : DEFAULT_BRAND_COLOR;
  const [r, g, b] = [1, 3, 5].map((index) => parseInt(base.slice(index, index + 2), 16));
  const channel = (value: number) => {
    const c = value / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
  const shade = (value: number) => Math.round(value * 0.62).toString(16).padStart(2, "0");

  return {
    base,
    dark: `#${shade(r)}${shade(g)}${shade(b)}`,
    // White on the colour unless the colour is light enough that black reads better.
    ink: luminance > 0.38 ? "#111827" : "#ffffff",
  };
}

// Storage: <school>/identity/<logo|hero>/<uuid>.<jpg|png|webp> in site-media.
export const IDENTITY_IMAGE_RULES = {
  hero: { maxBytes: 5 * 1024 * 1024, minHeight: 560, minWidth: 1000 },
  logo: { maxBytes: 2 * 1024 * 1024, minHeight: 160, minWidth: 160 },
} as const;

export type IdentityImageKind = keyof typeof IDENTITY_IMAGE_RULES;

const FILE_ID = "[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}";

export function isIdentityImageKind(value: unknown): value is IdentityImageKind {
  return value === "logo" || value === "hero";
}

export function buildIdentityImagePath(schoolId: string, kind: IdentityImageKind, fileId: string, extension: string) {
  return `${schoolId}/identity/${kind}/${fileId}.${extension}`;
}

export function isControlledIdentityImagePath(path: string, schoolId: string, kind: IdentityImageKind) {
  const school = schoolId.replace(/[^0-9a-f-]/gi, "");

  return school === schoolId && new RegExp(`^${school}/identity/${kind}/${FILE_ID}\\.(jpg|png|webp)$`).test(path);
}

// The file name changes on every upload, so it doubles as a cache-busting version.
export function identityImageUrl(schoolSlug: string, kind: IdentityImageKind, path: string | null) {
  if (!path) return null;

  return `/s/${schoolSlug}/${kind}?v=${encodeURIComponent(path.split("/").at(-1) ?? "")}`;
}
