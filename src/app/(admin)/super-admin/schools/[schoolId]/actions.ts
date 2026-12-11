"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { parseActivityCategory } from "@/lib/activity-categories";
import { createPlatformAuditLog } from "@/lib/audit/platform-audit";
import { requirePlatformAdmin } from "@/lib/auth/platform-admin";
import {
  formatTranslation,
  getDictionary,
  translate,
} from "@/lib/i18n/dictionary";
import { getCurrentLocale } from "@/lib/i18n/get-locale";
import { toSlug } from "@/lib/slug";
import { createAdminClient } from "@/lib/supabase/admin";

const SCHOOL_STATUS_VALUES = ["active", "archived"] as const;
const PROFILE_STATUS_VALUES = ["active", "inactive"] as const;

type SchoolStatus = (typeof SCHOOL_STATUS_VALUES)[number];
type ProfileStatus = (typeof PROFILE_STATUS_VALUES)[number];

type ServerI18n = {
  t: (key: string) => string;
  tf: (key: string, values: Record<string, string | number>) => string;
};

type SchoolRow = {
  id: string;
  name: string;
  province: string | null;
  slug: string;
  status: SchoolStatus;
};

type SchoolAdminRow = {
  full_name: string;
  id: string;
  status: ProfileStatus;
};

export async function updatePlatformSchool(formData: FormData) {
  const platformAdmin = await requirePlatformAdmin();

  const i18n = await getServerI18n();
  const schoolId = String(formData.get("school_id") ?? "").trim();
  const name = String(formData.get("name") ?? "").trim();
  const province = String(formData.get("province") ?? "").trim();
  const statusInput = String(formData.get("status") ?? "").trim();
  const status = parseSchoolStatus(statusInput);

  if (!isUuid(schoolId)) {
    redirect("/super-admin/schools");
  }

  if (!name) {
    redirectWithMessage(
      schoolId,
      "error",
      i18n.t("superAdmin.schoolDetail.errors.nameRequired"),
    );
  }

  if (!status) {
    redirectWithMessage(
      schoolId,
      "error",
      i18n.t("superAdmin.schoolDetail.errors.invalidStatus"),
    );
  }

  const admin = createAdminClient();
  const { data: previousSchool } = await admin
    .from("schools")
    .select("id, name, slug, province, status")
    .eq("id", schoolId)
    .maybeSingle<SchoolRow>();

  const { error } = await admin
    .from("schools")
    .update({
      name,
      province: province || null,
      status,
      updated_at: new Date().toISOString(),
    })
    .eq("id", schoolId);

  if (error) {
    redirectWithMessage(
      schoolId,
      "error",
      i18n.tf("superAdmin.schoolDetail.errors.updateFailed", {
        error: i18n.t("common.somethingWentWrong"),
      }),
    );
  }

  await createPlatformAuditLog({
    action: "platform.school.updated",
    actor: platformAdmin,
    metadata: {
      new_name: name,
      new_province: province || null,
      new_status: status,
      previous_name: previousSchool?.name ?? null,
      previous_province: previousSchool?.province ?? null,
      previous_status: previousSchool?.status ?? null,
      school_slug: previousSchool?.slug ?? null,
    },
    targetId: schoolId,
    targetSchoolId: schoolId,
    targetType: "school",
  });

  revalidateSchoolPages(schoolId);
  redirectWithMessage(
    schoolId,
    "success",
    i18n.t("superAdmin.schoolDetail.success.updated"),
  );
}

export async function createPlatformSchoolAdmin(formData: FormData) {
  const platformAdmin = await requirePlatformAdmin();

  const i18n = await getServerI18n();
  const schoolId = String(formData.get("school_id") ?? "").trim();
  const fullName = String(formData.get("full_name") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");

  if (!isUuid(schoolId)) {
    redirect("/super-admin/schools");
  }

  if (!fullName) {
    redirectWithMessage(
      schoolId,
      "error",
      i18n.t("superAdmin.schoolDetail.errors.adminFullNameRequired"),
    );
  }

  if (!email) {
    redirectWithMessage(
      schoolId,
      "error",
      i18n.t("superAdmin.schoolDetail.errors.adminEmailRequired"),
    );
  }

  if (password.length < 8) {
    redirectWithMessage(
      schoolId,
      "error",
      i18n.t("auth.errors.passwordMinLength"),
    );
  }

  const admin = createAdminClient();
  const { data: school } = await admin
    .from("schools")
    .select("id, name, slug, province, status")
    .eq("id", schoolId)
    .maybeSingle<SchoolRow>();

  if (!school) {
    redirectWithMessage(
      schoolId,
      "error",
      i18n.t("superAdmin.schoolDetail.errors.schoolNotFound"),
    );
  }

  const { data: authData, error: authError } =
    await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: {
        full_name: fullName,
      },
    });

  if (authError || !authData.user) {
    redirectWithMessage(
      schoolId,
      "error",
      isExistingAuthUserError(authError?.message)
        ? i18n.t("superAdmin.schoolDetail.errors.adminAlreadyExists")
        : i18n.tf("superAdmin.schoolDetail.errors.adminCreateFailed", {
            error: authError?.message ?? i18n.t("common.error"),
          }),
    );
  }

  const { error: profileError } = await admin.from("profiles").insert({
    id: authData.user.id,
    school_id: schoolId,
    role: "school_admin",
    status: "active",
    full_name: fullName,
  });

  if (profileError) {
    await admin.auth.admin.deleteUser(authData.user.id);

    redirectWithMessage(
      schoolId,
      "error",
      profileError.code === "23505"
        ? i18n.t("superAdmin.schoolDetail.errors.adminAlreadyExists")
        : i18n.tf("superAdmin.schoolDetail.errors.adminProfileFailed", {
            error: i18n.t("common.somethingWentWrong"),
          }),
    );
  }

  await createPlatformAuditLog({
    action: "platform.school_admin.created",
    actor: platformAdmin,
    metadata: {
      school_name: school.name,
      school_slug: school.slug,
      target_admin_email: email,
    },
    targetId: authData.user.id,
    targetSchoolId: schoolId,
    targetType: "profile",
  });

  revalidateSchoolPages(schoolId);
  redirectWithMessage(
    schoolId,
    "success",
    i18n.t("superAdmin.schoolDetail.success.adminCreated"),
  );
}

export async function updatePlatformSchoolAdminStatus(formData: FormData) {
  const platformAdmin = await requirePlatformAdmin();

  const i18n = await getServerI18n();
  const schoolId = String(formData.get("school_id") ?? "").trim();
  const profileId = String(formData.get("profile_id") ?? "").trim();
  const statusInput = String(formData.get("status") ?? "").trim();
  const status = parseProfileStatus(statusInput);

  if (!isUuid(schoolId) || !isUuid(profileId) || !status) {
    redirect("/super-admin/schools");
  }

  if (profileId === platformAdmin.id && status === "inactive") {
    redirectWithMessage(
      schoolId,
      "error",
      i18n.t("superAdmin.schoolDetail.errors.cannotDeactivateSelf"),
    );
  }

  const admin = createAdminClient();
  const { data: previousAdminProfile } = await admin
    .from("profiles")
    .select("id, full_name, status")
    .eq("id", profileId)
    .eq("school_id", schoolId)
    .eq("role", "school_admin")
    .maybeSingle<SchoolAdminRow>();

  const { error } = await admin
    .from("profiles")
    .update({
      status,
      updated_at: new Date().toISOString(),
    })
    .eq("id", profileId)
    .eq("school_id", schoolId)
    .eq("role", "school_admin");

  if (error) {
    redirectWithMessage(
      schoolId,
      "error",
      i18n.tf("superAdmin.schoolDetail.errors.adminStatusFailed", {
        error: i18n.t("common.somethingWentWrong"),
      }),
    );
  }

  await createPlatformAuditLog({
    action:
      status === "active"
        ? "platform.school_admin.reactivated"
        : "platform.school_admin.deactivated",
    actor: platformAdmin,
    metadata: {
      new_status: status,
      previous_status: previousAdminProfile?.status ?? null,
      target_admin_name: previousAdminProfile?.full_name ?? null,
    },
    targetId: profileId,
    targetSchoolId: schoolId,
    targetType: "profile",
  });

  revalidateSchoolPages(schoolId);
  redirectWithMessage(
    schoolId,
    "success",
    status === "active"
      ? i18n.t("superAdmin.schoolDetail.success.adminReactivated")
      : i18n.t("superAdmin.schoolDetail.success.adminDeactivated"),
  );
}

// A club for a school that is not the platform admin's own. The same rules as a
// school's staff creating one; it belongs to no person until the school assigns
// a leader. Written with the service role after the platform-admin check.
export async function createPlatformClub(formData: FormData) {
  const platformAdmin = await requirePlatformAdmin();

  const i18n = await getServerI18n();
  const schoolId = String(formData.get("school_id") ?? "").trim();
  const name = String(formData.get("name") ?? "").trim();
  const description = String(formData.get("description") ?? "").trim();
  const categoryInput = String(formData.get("category") ?? "").trim();
  const category = parseActivityCategory(categoryInput);

  if (!isUuid(schoolId)) {
    redirect("/super-admin/schools");
  }

  if (!name) {
    redirectWithMessage(schoolId, "error", i18n.t("clubs.errors.nameRequired"));
  }

  if (categoryInput && !category) {
    redirectWithMessage(schoolId, "error", i18n.t("clubs.errors.invalidCategory"));
  }

  const slug = toSlug(name);

  if (slug.length < 3) {
    redirectWithMessage(schoolId, "error", i18n.t("clubs.errors.nameTooShort"));
  }

  const admin = createAdminClient();
  const { data: school } = await admin
    .from("schools")
    .select("id")
    .eq("id", schoolId)
    .eq("status", "active")
    .maybeSingle<{ id: string }>();

  if (!school) {
    redirectWithMessage(schoolId, "error", i18n.t("superAdmin.schoolDetail.errors.schoolNotFound"));
  }

  const { data: club, error } = await admin
    .from("clubs")
    .insert({
      category: category || null,
      created_by_profile_id: null,
      description: description || null,
      name,
      school_id: schoolId,
      slug,
      status: "active",
    })
    .select("id")
    .maybeSingle<{ id: string }>();

  if (error || !club) {
    redirectWithMessage(
      schoolId,
      "error",
      i18n.t(
        error?.code === "23505"
          ? "clubs.errors.duplicateName"
          : "superAdmin.schoolDetail.clubs.createFailed",
      ),
    );
  }

  await createPlatformAuditLog({
    action: "platform.club.created",
    actor: platformAdmin,
    metadata: { club_name: name },
    targetId: club.id,
    targetSchoolId: schoolId,
    targetType: "club",
  });

  revalidateClubPages(schoolId, club.id);
  redirectWithMessage(schoolId, "success", i18n.t("clubs.success.created"));
}

// Archive or restore a club of this school. Archiving keeps the members and
// everything the club has done; restoring brings it back as it was.
export async function updatePlatformClubStatus(formData: FormData) {
  const platformAdmin = await requirePlatformAdmin();

  const i18n = await getServerI18n();
  const schoolId = String(formData.get("school_id") ?? "").trim();
  const clubId = String(formData.get("club_id") ?? "").trim();
  const status = parseSchoolStatus(String(formData.get("status") ?? "").trim());

  if (!isUuid(schoolId) || !isUuid(clubId) || !status) {
    redirect("/super-admin/schools");
  }

  const admin = createAdminClient();
  const { data: club, error } = await admin
    .from("clubs")
    .update({ status })
    .eq("id", clubId)
    .eq("school_id", schoolId)
    .eq("status", status === "active" ? "archived" : "active")
    .select("id, name")
    .maybeSingle<{ id: string; name: string }>();

  // No row: another school's club, or one already in that state.
  if (error || !club) {
    redirectWithMessage(schoolId, "error", i18n.t("superAdmin.schoolDetail.clubs.statusFailed"));
  }

  await createPlatformAuditLog({
    action: status === "active" ? "platform.club.restored" : "platform.club.archived",
    actor: platformAdmin,
    metadata: { club_name: club.name },
    targetId: club.id,
    targetSchoolId: schoolId,
    targetType: "club",
  });

  revalidateClubPages(schoolId, club.id);
  redirectWithMessage(
    schoolId,
    "success",
    i18n.t(
      status === "active"
        ? "superAdmin.schoolDetail.clubs.restored"
        : "superAdmin.schoolDetail.clubs.archived",
    ),
  );
}

// A teacher account for a school that is not the platform admin's own. The same
// rules as the school admin's own staff page.
export async function createPlatformTeacher(formData: FormData) {
  const platformAdmin = await requirePlatformAdmin();

  const i18n = await getServerI18n();
  const schoolId = String(formData.get("school_id") ?? "").trim();
  const fullName = String(formData.get("full_name") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");

  if (!isUuid(schoolId)) {
    redirect("/super-admin/schools");
  }

  if (!fullName) {
    redirectWithMessage(schoolId, "error", i18n.t("staff.errors.fullNameRequired"));
  }

  if (!email) {
    redirectWithMessage(schoolId, "error", i18n.t("staff.errors.emailRequired"));
  }

  if (password.length < 8) {
    redirectWithMessage(schoolId, "error", i18n.t("staff.errors.passwordMinLength"));
  }

  const admin = createAdminClient();
  const { data: school } = await admin
    .from("schools")
    .select("id")
    .eq("id", schoolId)
    .eq("status", "active")
    .maybeSingle<{ id: string }>();

  if (!school) {
    redirectWithMessage(schoolId, "error", i18n.t("superAdmin.schoolDetail.errors.schoolNotFound"));
  }

  const { data: authData, error: authError } = await admin.auth.admin.createUser({
    email,
    email_confirm: true,
    password,
    user_metadata: { full_name: fullName },
  });

  if (authError || !authData.user) {
    redirectWithMessage(
      schoolId,
      "error",
      i18n.t(
        isExistingAuthUserError(authError?.message)
          ? "superAdmin.schoolDetail.errors.adminAlreadyExists"
          : "staff.errors.teacherCreateFailed",
      ),
    );
  }

  const { error: profileError } = await admin.from("profiles").insert({
    full_name: fullName,
    id: authData.user.id,
    role: "teacher",
    school_id: schoolId,
    status: "active",
  });

  if (profileError) {
    // No account without a profile.
    await admin.auth.admin.deleteUser(authData.user.id);
    redirectWithMessage(schoolId, "error", i18n.t("staff.errors.teacherCreateFailed"));
  }

  await createPlatformAuditLog({
    action: "platform.teacher.created",
    actor: platformAdmin,
    metadata: { teacher_name: fullName },
    targetId: authData.user.id,
    targetSchoolId: schoolId,
    targetType: "profile",
  });

  revalidateTeacherPages(schoolId);
  redirectWithMessage(schoolId, "success", i18n.t("staff.success.created"));
}

// Only a teacher of this school, and only from the other state. School admins
// have their own action; students are not reachable from here.
export async function updatePlatformTeacherStatus(formData: FormData) {
  const platformAdmin = await requirePlatformAdmin();

  const i18n = await getServerI18n();
  const schoolId = String(formData.get("school_id") ?? "").trim();
  const profileId = String(formData.get("profile_id") ?? "").trim();
  const status = parseProfileStatus(String(formData.get("status") ?? "").trim());

  if (!isUuid(schoolId) || !isUuid(profileId) || !status) {
    redirect("/super-admin/schools");
  }

  if (profileId === platformAdmin.id) {
    redirectWithMessage(
      schoolId,
      "error",
      i18n.t("superAdmin.schoolDetail.errors.cannotDeactivateSelf"),
    );
  }

  const admin = createAdminClient();
  const { data: teacher, error } = await admin
    .from("profiles")
    .update({ status })
    .eq("id", profileId)
    .eq("school_id", schoolId)
    .eq("role", "teacher")
    .eq("status", status === "active" ? "inactive" : "active")
    .select("id, full_name")
    .maybeSingle<{ full_name: string; id: string }>();

  if (error || !teacher) {
    redirectWithMessage(schoolId, "error", i18n.t("superAdmin.schoolDetail.teachers.statusFailed"));
  }

  await createPlatformAuditLog({
    action: status === "active" ? "platform.teacher.reactivated" : "platform.teacher.deactivated",
    actor: platformAdmin,
    metadata: { teacher_name: teacher.full_name },
    targetId: teacher.id,
    targetSchoolId: schoolId,
    targetType: "profile",
  });

  revalidateTeacherPages(schoolId);
  redirectWithMessage(
    schoolId,
    "success",
    i18n.t(
      status === "active"
        ? "superAdmin.schoolDetail.teachers.reactivated"
        : "superAdmin.schoolDetail.teachers.deactivated",
    ),
  );
}

function revalidateTeacherPages(schoolId: string) {
  revalidateSchoolPages(schoolId);
  revalidatePath("/staff");
}

function revalidateClubPages(schoolId: string, clubId: string) {
  revalidateSchoolPages(schoolId);
  revalidatePath("/clubs");
  revalidatePath(`/clubs/${clubId}`);
}

function parseSchoolStatus(status: string): SchoolStatus | null {
  return SCHOOL_STATUS_VALUES.includes(status as SchoolStatus)
    ? (status as SchoolStatus)
    : null;
}

function parseProfileStatus(status: string): ProfileStatus | null {
  return PROFILE_STATUS_VALUES.includes(status as ProfileStatus)
    ? (status as ProfileStatus)
    : null;
}

// Marks a school as an official partner (agreement signed), or removes the
// mark. Its public page and sign-in page then show the official badge.
export async function setSchoolOfficialPartner(formData: FormData) {
  const platformAdmin = await requirePlatformAdmin();
  const i18n = await getServerI18n();
  const schoolId = String(formData.get("school_id") ?? "").trim();
  const official = formData.get("official") === "true";

  if (!isUuid(schoolId)) {
    redirect("/super-admin/schools");
  }

  const admin = createAdminClient();
  const { data: school, error } = await admin
    .from("schools")
    .update({ partnered_at: official ? new Date().toISOString() : null, updated_at: new Date().toISOString() })
    .eq("id", schoolId)
    .select("slug")
    .maybeSingle<{ slug: string }>();

  if (error || !school) {
    redirectWithMessage(
      schoolId,
      "error",
      i18n.tf("superAdmin.schoolDetail.errors.updateFailed", {
        error: i18n.t("common.somethingWentWrong"),
      }),
    );
  }

  await createPlatformAuditLog({
    action: official ? "platform.school.marked_official" : "platform.school.unmarked_official",
    actor: platformAdmin,
    metadata: { school_slug: school.slug },
    targetId: schoolId,
    targetSchoolId: schoolId,
    targetType: "school",
  });

  revalidateSchoolPages(schoolId);
  revalidatePath(`/s/${school.slug}`, "layout");
  revalidatePath("/settings");
  redirectWithMessage(
    schoolId,
    "success",
    i18n.t(official ? "superAdmin.schoolDetail.official.marked" : "superAdmin.schoolDetail.official.unmarked"),
  );
}

function revalidateSchoolPages(schoolId: string) {
  revalidatePath("/super-admin");
  revalidatePath("/super-admin/schools");
  revalidatePath(`/super-admin/schools/${schoolId}`);
  revalidatePath("/super-admin/audit-log");
}

function redirectWithMessage(
  schoolId: string,
  type: "error" | "success",
  message: string,
): never {
  redirect(
    `/super-admin/schools/${schoolId}?${type}=${encodeURIComponent(message)}`,
  );
}

function isExistingAuthUserError(message: string | undefined) {
  return Boolean(
    message && /already|exists|registered|duplicate/i.test(message),
  );
}

function isUuid(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    value,
  );
}

async function getServerI18n(): Promise<ServerI18n> {
  const locale = await getCurrentLocale();
  const dictionary = getDictionary(locale);
  const t = (key: string) => translate(dictionary, key);
  const tf = (key: string, values: Record<string, string | number>) =>
    formatTranslation(dictionary, key, values);

  return { t, tf };
}
