import { redirect } from "next/navigation";
import { actorRunsEventId, getCurrentEventActor, isEventStaffActor } from "@/lib/auth/event-access";
import { isUuid } from "@/lib/clubs/club-profile";
import { formatDate, formatDateTime, formatTime } from "@/lib/i18n/date-format";
import { formatTranslation, getDictionary, translate } from "@/lib/i18n/dictionary";
import { getCurrentLocale } from "@/lib/i18n/get-locale";
import { createAdminClient } from "@/lib/supabase/admin";
import { PrintButton } from "../../clubs/print-button";

type EventRow = {
  description: string | null;
  ends_at: string;
  id: string;
  location: string | null;
  permission_note: string | null;
  permission_required: boolean;
  school_id: string;
  starts_at: string;
  title: string;
};

type Roster = {
  first_name: string;
  grade_level: string | null;
  homeroom: string | null;
  id: string;
  last_name: string;
};

// Paper permission letters for an activity that needs a parent's permission:
// one page per signed-up student whose parent hasn't approved yet (all of
// them with ?all=1), or one blank letter. For families without a parent
// account; the teacher records the signed slips on the attendance page.
// Outside the app shell so only the letters print.
export default async function PermissionLettersPage({
  params,
  searchParams,
}: {
  params: Promise<{ eventId: string }>;
  searchParams: Promise<{ all?: string; blank?: string }>;
}) {
  const actor = await getCurrentEventActor();

  if (!actor) redirect("/login");
  if (!isEventStaffActor(actor)) redirect("/dashboard");

  const { eventId } = await params;
  const query = await searchParams;

  if (!isUuid(eventId)) redirect("/events");
  if (!(await actorRunsEventId(actor, eventId))) redirect(`/events/${eventId}`);

  const admin = createAdminClient();
  let eventQuery = admin
    .from("events")
    .select("id, school_id, title, description, location, starts_at, ends_at, permission_required, permission_note")
    .eq("id", eventId);

  if (!actor.isPlatformAdmin && actor.profile) eventQuery = eventQuery.eq("school_id", actor.profile.school_id);

  const { data: event } = await eventQuery.maybeSingle<EventRow>();

  if (!event) redirect("/events");

  const locale = await getCurrentLocale();
  const dictionary = getDictionary(locale);
  const t = (key: string) => translate(dictionary, key);
  const tf = (key: string, values: Record<string, string | number>) => formatTranslation(dictionary, key, values);
  const wantAll = query.all === "1";
  const [{ data: school }, { data: attendees }] = await Promise.all([
    admin
      .from("schools")
      .select("name, official_name")
      .eq("id", event.school_id)
      .maybeSingle<{ name: string; official_name: string | null }>(),
    query.blank === "1"
      ? Promise.resolve({ data: [] as Array<{ permission_status: string; student_roster_id: string | null }> })
      : admin
          .from("event_attendees")
          .select("student_roster_id, permission_status")
          .eq("event_id", event.id)
          .eq("school_id", event.school_id)
          .eq("status", "registered")
          .not("student_roster_id", "is", null)
          .returns<Array<{ permission_status: string; student_roster_id: string | null }>>(),
  ]);
  const rosterIds = (attendees ?? [])
    .filter((row) => wantAll || row.permission_status !== "received")
    .map((row) => row.student_roster_id!)
    .filter(Boolean);
  const { data: rosterData } = rosterIds.length
    ? await admin
        .from("student_rosters")
        .select("id, first_name, last_name, grade_level, homeroom")
        .eq("school_id", event.school_id)
        .in("id", rosterIds)
        .returns<Roster[]>()
    : { data: [] as Roster[] };
  const students = [...(rosterData ?? [])].sort(
    (a, b) =>
      (a.homeroom ?? "").localeCompare(b.homeroom ?? "") ||
      a.last_name.localeCompare(b.last_name) ||
      a.first_name.localeCompare(b.first_name),
  );
  const letters: Array<Roster | null> = students.length ? students : [null];
  const schoolName = school?.official_name || school?.name || "";
  const sameDay = formatDate(event.starts_at, locale) === formatDate(event.ends_at, locale);
  const when = sameDay
    ? `${formatDateTime(event.starts_at, locale)} – ${formatTime(event.ends_at, locale)}`
    : `${formatDateTime(event.starts_at, locale)} – ${formatDateTime(event.ends_at, locale)}`;

  return (
    <main className="permission-print">
      <div className="permission-print-bar">
        <div>
          <b>{t("permissionLetter.barTitle")}</b>
          <p>
            {students.length
              ? tf("permissionLetter.barCount", { count: students.length })
              : t("permissionLetter.barBlank")}
          </p>
          {event.permission_required ? null : <p className="permission-print-warn">{t("permissionLetter.notRequired")}</p>}
        </div>
        <PrintButton label={t("permissionLetter.print")} />
      </div>

      {letters.map((student, index) => (
        <article className="permission-letter" key={student?.id ?? `blank-${index}`}>
          <header>
            <p className="permission-letter-school">{schoolName}</p>
            <h1>{t("permissionLetter.title")}</h1>
          </header>

          <dl className="permission-letter-facts">
            <div>
              <dt>{t("permissionLetter.student")}</dt>
              <dd>{student ? `${student.last_name} ${student.first_name}` : <span className="permission-line" />}</dd>
            </div>
            <div>
              <dt>{t("permissionLetter.class")}</dt>
              <dd>
                {student
                  ? [student.grade_level ? tf("permissionLetter.grade", { grade: student.grade_level }) : null, student.homeroom]
                      .filter(Boolean)
                      .join(" · ") || "—"
                  : <span className="permission-line" />}
              </dd>
            </div>
            <div>
              <dt>{t("permissionLetter.activity")}</dt>
              <dd>
                <b>{event.title}</b>
              </dd>
            </div>
            <div>
              <dt>{t("permissionLetter.when")}</dt>
              <dd>{when}</dd>
            </div>
            {event.location ? (
              <div>
                <dt>{t("permissionLetter.where")}</dt>
                <dd>{event.location}</dd>
              </div>
            ) : null}
          </dl>

          {event.permission_note ? (
            <section className="permission-letter-note">
              <h2>{t("permissionLetter.note")}</h2>
              <p>{event.permission_note}</p>
            </section>
          ) : event.description ? (
            <section className="permission-letter-note">
              <h2>{t("permissionLetter.about")}</h2>
              <p>{event.description}</p>
            </section>
          ) : null}

          <section className="permission-letter-answer">
            <p>{t("permissionLetter.statement")}</p>
            <p className="permission-letter-choice">
              <span>☐ {t("permissionLetter.allow")}</span>
              <span>☐ {t("permissionLetter.notAllow")}</span>
            </p>
          </section>

          <dl className="permission-letter-sign">
            {(["parentName", "relation", "phone", "signature", "date"] as const).map((key) => (
              <div key={key}>
                <dt>{t(`permissionLetter.${key}`)}</dt>
                <dd>
                  <span className="permission-line" />
                </dd>
              </div>
            ))}
          </dl>

          <footer>{t("permissionLetter.return")}</footer>
        </article>
      ))}
    </main>
  );
}
