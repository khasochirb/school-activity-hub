import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { isSchoolAdminRole, teacherRunsEvent } from "../src/lib/auth/teacher-scope.ts";

const read = (path) => readFileSync(path, "utf8");
const MIGRATION = "supabase/migrations/202612070001_narrow_teacher_access.sql";

const TEACHER = "t-1";
const advised = new Set(["club-a"]);

test("a teacher runs activities they created, lead, or that belong to a club they supervise", () => {
  const event = (overrides) => ({
    club_id: null,
    created_by_profile_id: "someone-else",
    responsible_staff_id: null,
    ...overrides,
  });

  assert.equal(teacherRunsEvent(TEACHER, event({ created_by_profile_id: TEACHER }), advised), true);
  assert.equal(teacherRunsEvent(TEACHER, event({ responsible_staff_id: TEACHER }), advised), true);
  assert.equal(teacherRunsEvent(TEACHER, event({ club_id: "club-a" }), advised), true);
  assert.equal(teacherRunsEvent(TEACHER, event({ club_id: "club-b" }), advised), false);
  assert.equal(teacherRunsEvent(TEACHER, event({}), advised), false);
  assert.equal(teacherRunsEvent(TEACHER, event({ club_id: "club-a" }), new Set()), false);
});

test("only school_admin counts as a school admin", () => {
  assert.equal(isSchoolAdminRole("school_admin"), true);
  for (const role of ["teacher", "student", "parent", null, undefined, ""]) {
    assert.equal(isSchoolAdminRole(role), false);
  }
});

test("the database narrows the school-wide manage check to school admins", () => {
  const sql = read(MIGRATION);
  const manage = sql.slice(sql.indexOf("function public.current_user_can_manage_school"));
  const body = manage.slice(0, manage.indexOf("$$;"));

  assert.match(body, /current_profile_role\(\) = 'school_admin'/);
  assert.doesNotMatch(body, /'teacher'/);
  // The old meaning survives under an honest name for read-only staff policies.
  assert.match(sql, /function public\.current_user_is_school_staff/);
  assert.match(sql, /function public\.current_user_advises_club/);
  assert.match(sql, /function public\.current_user_teaches_event_row/);
  // Teachers no longer rewrite student profiles.
  assert.match(sql, /drop policy if exists "Teachers can update student profiles"/);
  // Every function this migration defines pins its search path.
  const defined = sql.match(/create or replace function/g)?.length ?? 0;
  const pinned = sql.match(/set search_path = pg_catalog, public/g)?.length ?? 0;
  assert.ok(defined > 0 && pinned >= defined, `${pinned} of ${defined} pinned`);
  assert.match(read("supabase/schema.sql"), /202612070001_narrow_teacher_access/);
});

test("school-admin pages and actions refuse teachers", () => {
  for (const path of [
    "src/app/(admin)/students/page.tsx",
    "src/app/(admin)/students/actions.ts",
    "src/app/(admin)/invite-codes/page.tsx",
    "src/app/(admin)/invite-codes/actions.ts",
  ]) {
    assert.match(read(path), /role !== "school_admin"/, path);
  }
  for (const path of [
    "src/app/(admin)/site/actions.ts",
    "src/app/(admin)/site/cover-actions.ts",
    "src/app/(admin)/site/site-editor-data.ts",
  ]) {
    assert.match(read(path), /\.eq\("role", "school_admin"\)/, path);
  }
  assert.match(read("src/app/(admin)/approvals/actions.ts"), /isEventAdminActor/);
  assert.match(read("src/app/(admin)/approvals/page.tsx"), /isEventAdminActor/);
});

test("event actions check that a teacher runs the activity", () => {
  const actions = read("src/app/(admin)/events/actions.ts");
  for (const name of ["cancelEvent", "updateEventSafety", "updateEventDecisionInfo", "updateEventSharing"]) {
    const start = actions.indexOf(`export async function ${name}(`);
    assert.ok(start >= 0, name);
    const body = actions.slice(start, actions.indexOf("\nexport ", start + 1));
    assert.match(body, /actorRunsEventId\(actor, eventId\)/, name);
  }
  const attendance = read("src/app/(admin)/events/[eventId]/attendance/actions.ts");
  assert.ok((attendance.match(/actorRunsEventId\(actor, eventId\)/g) ?? []).length >= 3);
  assert.match(read("src/app/(admin)/events/[eventId]/attendance/page.tsx"), /actorRunsEventId/);
  assert.match(read("src/app/print/permission/[eventId]/page.tsx"), /actorRunsEventId/);
});

test("a teacher's home shows only their own activities and no admin work", () => {
  const dashboard = read("src/app/(admin)/dashboard/page.tsx");

  assert.match(dashboard, /getTeacherScope\(admin, profile\.school_id, profile\.id\)/);
  assert.match(dashboard, /getUpcomingEvents\(admin, schoolId, now, teacherScope\?\.eventIds\)/);
  assert.match(dashboard, /getRecentCheckins\(admin, schoolId, teacherScope\?\.eventIds\)/);
  assert.match(dashboard, /teacherScope \? 0 : getPendingApprovalEventCount/);
  assert.match(dashboard, /\{isAdmin \? <NextSteps/);
  assert.match(dashboard, /const reportsHref = isAdmin \? "\/reports" : "\/events"/);
});

test("teachers' navigation leaves out school-admin pages", () => {
  const shell = read("src/app/(admin)/_components/app-shell.tsx");
  const teacher = shell.slice(shell.indexOf("  teacher: ["), shell.indexOf("  school_admin: ["));

  for (const href of ["/approvals", "/reports", "/students", "/invite-codes", "/site", "/club-requests"]) {
    assert.ok(!teacher.includes(`"${href}"`), href);
  }
  assert.ok(teacher.includes('"/events"') && teacher.includes('"/clubs"'));
});

test("outside their own clubs and activities, teachers see no student details", () => {
  const sql = read(MIGRATION);
  const policy = (name) => {
    const start = sql.indexOf(`create policy "${name}"`);
    assert.ok(start >= 0, name);
    return sql.slice(start, sql.indexOf(";", start));
  };

  // A teacher reads students only through their own clubs and activities.
  const helper = sql.slice(sql.indexOf("function public.current_user_teaches_student(target_roster_id uuid)"));
  const helperBody = helper.slice(0, helper.indexOf("$$;"));
  for (const table of ["club_memberships", "club_join_requests", "club_leave_requests", "event_attendees"]) {
    assert.match(helperBody, new RegExp(`public\\.${table}`), table);
  }
  assert.match(helperBody, /c\.advisor_profile_id = auth\.uid\(\)/);
  assert.match(helperBody, /current_user_teaches_event_row\(/);

  // Profiles: admins the whole school, teachers the staff plus their own students.
  const profiles = policy("Profiles are visible to self and school staff");
  assert.match(profiles, /current_user_can_manage_school\(school_id\)/);
  assert.match(profiles, /role in \('school_admin', 'teacher'\)/);
  assert.match(profiles, /current_user_teaches_student_profile\(id\)/);
  assert.doesNotMatch(profiles, /using \(id = auth\.uid\(\) or public\.current_user_is_school_staff\(school_id\)\)/);

  // Rosters: no longer readable to every staff member.
  const rosters = policy("Rosters are visible to staff and the roster student");
  assert.doesNotMatch(rosters, /current_user_is_school_staff/);
  assert.match(rosters, /current_user_teaches_student\(id\)/);

  // Staff-only portfolio entries: admins and the student's own teachers.
  const portfolio = sql.slice(sql.indexOf("function public.current_user_can_view_portfolio_entry"));
  const portfolioBody = portfolio.slice(0, portfolio.indexOf("$$;"));
  assert.doesNotMatch(portfolioBody, /current_profile_is_staff\(\)/);
  assert.match(portfolioBody, /current_user_teaches_student\(e\.student_roster_id\)/);
  assert.match(read("supabase/schema.sql"), /function public\.current_user_teaches_student_profile/);
});

test("only school admins are pointed to the Students page from portfolios", () => {
  assert.match(read("src/app/(admin)/portfolio/page.tsx"), /viewer\.role === "school_admin" \?/);
  assert.match(
    read("src/app/(admin)/portfolio/students/[rosterId]/page.tsx"),
    /viewer\.role !== "school_admin" \? undefined/,
  );
});
