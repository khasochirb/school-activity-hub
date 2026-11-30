"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { getCurrentActiveSchoolProfile } from "@/lib/auth/sensitive-workflows";
import { isClubMediaMimeType, type ClubMediaMimeType, type ClubMediaValidationCode } from "@/lib/clubs/club-media";
import { logServerError } from "@/lib/errors/server-error";
import { getDictionary, translate } from "@/lib/i18n/dictionary";
import { getCurrentLocale } from "@/lib/i18n/get-locale";
import { identityImageExtension, inspectIdentityImage } from "@/lib/site/identity-image";
import {
  IDENTITY_IMAGE_RULES,
  buildIdentityImagePath,
  identityImageUrl,
  isControlledIdentityImagePath,
  isIdentityImageKind,
  parseIdentityInput,
  type IdentityImageKind,
} from "@/lib/site/school-identity";
import { SITE_COVER_BUCKET } from "@/lib/site/site-cover";
import { createAdminClient } from "@/lib/supabase/admin";

export type SchoolIdentityState = { field?: string; message: string; success: boolean };

export type IdentityImageCode = ClubMediaValidationCode | "editDenied" | "removeFailed" | "saveFailed" | "uploadFailed";

export type IdentityImageResult =
  | { ok: true; path?: string; uploadToken?: string; url?: string | null }
  | { code: IdentityImageCode; ok: false };

type SchoolRef = { hero_path: string | null; id: string; logo_path: string | null; slug: string };

// A school admin of an active school, for their own school only. The school
// row is then written with the service role: signed-in users may update only
// name and province on schools (column-level grant).
async function identityAccess(): Promise<SchoolRef | null> {
  const profile = await getCurrentActiveSchoolProfile();

  if (!profile || profile.role !== "school_admin") return null;

  const { data } = await createAdminClient()
    .from("schools")
    .select("id, slug, logo_path, hero_path")
    .eq("id", profile.school_id)
    .eq("status", "active")
    .maybeSingle<SchoolRef>();

  return data ?? null;
}

async function t(key: string) {
  return translate(getDictionary(await getCurrentLocale()), key);
}

function revalidateIdentity(school: SchoolRef) {
  // The name, logo and colour show on every page of the app and the site.
  revalidatePath("/", "layout");
  revalidatePath(`/s/${school.slug}`, "layout");
}

export async function saveSchoolIdentity(_state: SchoolIdentityState, formData: FormData): Promise<SchoolIdentityState> {
  const school = await identityAccess();

  if (!school) return { message: await t("settings.identity.errors.notAllowed"), success: false };

  const parsed = parseIdentityInput((name) => formData.get(name));

  if (!parsed.ok) {
    return { field: parsed.field, message: await t(`settings.identity.errors.${parsed.error}`), success: false };
  }

  const { error } = await createAdminClient()
    .from("schools")
    .update({ ...parsed.value, updated_at: new Date().toISOString() })
    .eq("id", school.id);

  if (error) {
    logServerError("School identity save failed", error, { schoolId: school.id });
    return { message: await t("settings.identity.errors.saveFailed"), success: false };
  }

  revalidateIdentity(school);

  return { message: await t("settings.identity.saved"), success: true };
}

export async function prepareIdentityImageUpload(input: {
  kind: string;
  mimeType: string;
  size: number;
}): Promise<IdentityImageResult> {
  if (!isIdentityImageKind(input.kind)) return { code: "editDenied", ok: false };
  if (!isClubMediaMimeType(input.mimeType)) return { code: "invalidType", ok: false };
  if (!Number.isSafeInteger(input.size) || input.size < 1 || input.size > IDENTITY_IMAGE_RULES[input.kind].maxBytes) {
    return { code: "tooLarge", ok: false };
  }

  const school = await identityAccess();

  if (!school) return { code: "editDenied", ok: false };

  const path = buildIdentityImagePath(
    school.id,
    input.kind,
    randomUUID(),
    identityImageExtension(input.mimeType as ClubMediaMimeType),
  );
  const { data, error } = await createAdminClient()
    .storage.from(SITE_COVER_BUCKET)
    .createSignedUploadUrl(path, { upsert: false });

  if (error || !data?.token) {
    logServerError("School identity upload preparation failed", error, { kind: input.kind });
    return { code: "uploadFailed", ok: false };
  }

  return { ok: true, path, uploadToken: data.token };
}

export async function finalizeIdentityImageUpload(input: { kind: string; path: string }): Promise<IdentityImageResult> {
  if (!isIdentityImageKind(input.kind)) return { code: "editDenied", ok: false };

  const kind: IdentityImageKind = input.kind;
  const school = await identityAccess();

  if (!school || !isControlledIdentityImagePath(input.path, school.id, kind)) return { code: "editDenied", ok: false };

  const admin = createAdminClient();
  const { data: image, error: downloadError } = await admin.storage.from(SITE_COVER_BUCKET).download(input.path);
  const expected = input.path.endsWith(".png") ? "image/png" : input.path.endsWith(".webp") ? "image/webp" : "image/jpeg";

  if (downloadError || !image) {
    await removeObject(input.path);
    return { code: "uploadFailed", ok: false };
  }

  // Check the uploaded bytes, not the browser's claim.
  const inspection = inspectIdentityImage(await image.arrayBuffer(), expected, kind);

  if (!inspection.ok) {
    await removeObject(input.path);
    return inspection;
  }

  const column = kind === "logo" ? "logo_path" : "hero_path";
  const { error } = await admin
    .from("schools")
    .update({ [column]: input.path, updated_at: new Date().toISOString() })
    .eq("id", school.id);

  if (error) {
    await removeObject(input.path);
    logServerError("School identity image save failed", error, { kind });
    return { code: "saveFailed", ok: false };
  }

  const previous = school[column];

  if (previous && previous !== input.path && isControlledIdentityImagePath(previous, school.id, kind)) {
    await removeObject(previous);
  }

  revalidateIdentity(school);

  return { ok: true, url: identityImageUrl(school.slug, kind, input.path) };
}

export async function removeIdentityImage(input: { kind: string }): Promise<IdentityImageResult> {
  if (!isIdentityImageKind(input.kind)) return { code: "editDenied", ok: false };

  const kind: IdentityImageKind = input.kind;
  const school = await identityAccess();

  if (!school) return { code: "editDenied", ok: false };

  const column = kind === "logo" ? "logo_path" : "hero_path";
  const { error } = await createAdminClient()
    .from("schools")
    .update({ [column]: null, updated_at: new Date().toISOString() })
    .eq("id", school.id);

  if (error) {
    logServerError("School identity image removal failed", error, { kind });
    return { code: "removeFailed", ok: false };
  }

  const previous = school[column];

  if (previous && isControlledIdentityImagePath(previous, school.id, kind)) await removeObject(previous);

  revalidateIdentity(school);

  return { ok: true, url: null };
}

export async function discardIdentityImageUpload(input: { kind: string; path: string }) {
  if (!isIdentityImageKind(input.kind)) return;

  const school = await identityAccess();
  const current = school ? (input.kind === "logo" ? school.logo_path : school.hero_path) : null;

  if (school && current !== input.path && isControlledIdentityImagePath(input.path, school.id, input.kind)) {
    await removeObject(input.path);
  }
}

async function removeObject(path: string) {
  const { error } = await createAdminClient().storage.from(SITE_COVER_BUCKET).remove([path]);

  if (error) logServerError("School identity image cleanup failed", error);
}
