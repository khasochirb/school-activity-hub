import "server-only";

import { cache } from "react";
import { getCurrentUser } from "@/lib/auth/current-user";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { teacherRunsEvent, type EventOwnership } from "@/lib/auth/teacher-scope";

export type EventAccessProfile = {
  id: string;
  role: "school_admin" | "student" | "teacher";
  school_id: string;
  status: "active" | "inactive";
};

export type EventActor = {
  isPlatformAdmin: boolean;
  profile: EventAccessProfile | null;
  userId: string;
};

export const getCurrentEventActor = cache(async (): Promise<EventActor | null> => {
  const user = await getCurrentUser();

  if (!user) {
    return null;
  }

  const supabase = await createClient();
  const [profileResult, platformAdminResult] = await Promise.all([
    supabase
      .from("profiles")
      .select("id, school_id, role, status")
      .eq("id", user.id)
      .maybeSingle<EventAccessProfile>(),
    supabase
      .from("platform_admins")
      .select("profile_id")
      .eq("profile_id", user.id)
      .eq("status", "active")
      .maybeSingle<{ profile_id: string }>(),
  ]);

  const profile =
    profileResult.data?.status === "active" ? profileResult.data : null;

  return {
    // A platform admin with a school profile works as that school's admin in
    // the school pages: one school at a time, never every school at once.
    // Their platform-wide tools live in the platform console.
    isPlatformAdmin: Boolean(platformAdminResult.data) && !profile,
    profile,
    userId: user.id,
  };
});

export function isEventStaffActor(actor: EventActor) {
  return (
    actor.isPlatformAdmin ||
    actor.profile?.role === "school_admin" ||
    actor.profile?.role === "teacher"
  );
}

export function canManageEventSchool(actor: EventActor, schoolId: string) {
  return (
    actor.isPlatformAdmin ||
    (isEventStaffActor(actor) && actor.profile?.school_id === schoolId)
  );
}

// School admins (and platform admins working in a school) see and run
// everything; teachers only what they run (see canRunEvent).
export function isEventAdminActor(actor: EventActor) {
  return actor.isPlatformAdmin || actor.profile?.role === "school_admin";
}

// The clubs a teacher supervises.
export const getAdvisedClubIds = cache(async (profileId: string): Promise<Set<string>> => {
  const { data } = await createAdminClient()
    .from("clubs")
    .select("id")
    .eq("advisor_profile_id", profileId)
    .returns<Array<{ id: string }>>();

  return new Set((data ?? []).map((row) => row.id));
});

export type RunnableEvent = EventOwnership & { school_id: string };

export const RUNNABLE_EVENT_COLUMNS = "school_id, club_id, created_by_profile_id, responsible_staff_id";

// Whether this person may manage the activity: its attendance, permission
// letters, details, sharing and cancellation.
export async function canRunEvent(actor: EventActor, event: RunnableEvent) {
  if (actor.isPlatformAdmin) return true;
  if (!actor.profile || actor.profile.school_id !== event.school_id) return false;
  if (actor.profile.role === "school_admin") return true;
  if (actor.profile.role !== "teacher") return false;

  return teacherRunsEvent(actor.profile.id, event, await getAdvisedClubIds(actor.profile.id));
}

// Looks the activity up and checks canRunEvent.
export async function actorRunsEventId(actor: EventActor, eventId: string) {
  if (!eventId) return false;

  const { data } = await createAdminClient()
    .from("events")
    .select(RUNNABLE_EVENT_COLUMNS)
    .eq("id", eventId)
    .maybeSingle<RunnableEvent>();

  return data ? canRunEvent(actor, data) : false;
}
