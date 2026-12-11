// What a teacher may run. A school admin runs everything in their school; a
// teacher runs only the activities they created or are responsible for, and
// everything belonging to the clubs they supervise. Mirrors the database
// helpers current_user_teaches_event_row() and current_user_advises_club().
// No imports, so the tests can run it.

export type EventOwnership = {
  club_id: string | null;
  created_by_profile_id: string | null;
  responsible_staff_id: string | null;
};

export function teacherRunsEvent(
  teacherId: string,
  event: EventOwnership,
  advisedClubIds: ReadonlySet<string>,
) {
  return (
    event.created_by_profile_id === teacherId ||
    event.responsible_staff_id === teacherId ||
    (event.club_id !== null && advisedClubIds.has(event.club_id))
  );
}

export function isSchoolAdminRole(role: string | null | undefined) {
  return role === "school_admin";
}
