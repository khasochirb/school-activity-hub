"use server";

import { revalidatePath } from "next/cache";
import { requirePlatformAdmin } from "@/lib/auth/platform-admin";
import { isUuid } from "@/lib/clubs/club-profile";
import { logServerError } from "@/lib/errors/server-error";
import { parseFeedbackStatus } from "@/lib/feedback/feedback-form";
import { createAdminClient } from "@/lib/supabase/admin";

export async function setFeedbackStatus(formData: FormData) {
  await requirePlatformAdmin();

  const id = String(formData.get("feedback_id") ?? "");
  const status = parseFeedbackStatus(formData.get("status"));

  if (!isUuid(id) || !status) return;

  const { error } = await createAdminClient()
    .from("platform_feedback")
    .update({ status, updated_at: new Date().toISOString() })
    .eq("id", id);

  if (error) logServerError("Feedback status change failed", error, { id });

  revalidatePath("/super-admin/feedback");
}
