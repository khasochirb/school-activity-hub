import Link from "next/link";
import { AttachmentsPanel } from "../../attachments/attachments-panel";
import { getClassmatesAmong } from "@/lib/classmates/classmates";
import { ClassmatesFromClass } from "../../_components/classmates-from-class";
import { redirect } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import { canRunEvent, getCurrentEventActor } from "@/lib/auth/event-access";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { AccessibilityOptionsField } from "@/components/events/accessibility-options-field";
import { EventCalendarActions } from "@/components/events/event-calendar-actions";
import { EventPosterUploader } from "@/components/events/event-poster-uploader";
import {
  EventCompletenessChecklist,
  type EventCompletenessLabels,
} from "@/components/events/event-listing-completeness";
import { PendingSubmitButton } from "@/components/pending-submit-button";
import {
  getActivityCategoryTranslationKey,
} from "@/lib/activity-categories";
import {
  formatTranslation,
  getDictionary,
  translate,
} from "@/lib/i18n/dictionary";
import {
  formatDate,
  formatDateTime,
  formatLongDate,
  formatTime,
} from "@/lib/i18n/date-format";
import { getCurrentLocale } from "@/lib/i18n/get-locale";
import { getEventCalendarLinks } from "@/lib/events/event-calendar";
import { getEventPosterLabels } from "@/lib/events/event-poster-labels";
import { getEventPosterDeliveryUrl } from "@/lib/events/event-poster";
import {
  getEventCompletenessItemLabels,
  getEventListingCompleteness,
} from "@/lib/events/event-listing-completeness";
import {
  EVENT_ACCESSIBILITY_MAX_LENGTH,
  EVENT_ELIGIBILITY_MAX_LENGTH,
  type EventExperienceLevel,
} from "@/lib/events/event-decision-info";
import {
  formatEventCost,
  type EventCostType,
} from "@/lib/events/event-practical-details";
import { EVENT_DETAIL_SELECT } from "@/lib/events/event-selects";
import { canViewEvent } from "@/lib/events/event-visibility";
import { getServerBaseUrl } from "@/lib/server-url";
import { timeServer } from "@/lib/server-timing";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import {
  CategoryBadge,
  StatusBadge,
} from "../../_components/page-ui";
import { DetailTabs } from "../../_components/detail-tabs";
import { ActionMenu } from "../../_components/action-menu";
import { CategoryLabel, ClubAvatar, Cover } from "../../_components/clean-ui";
import {
  cancelEvent,
  cancelEventRegistration,
  joinEvent,
  updateEventDecisionInfo,
  updateEventSafety,
  updateEventSharing,
} from "../actions";
import { EventPracticalDetailsForm } from "../event-practical-details-form";
import { EventCancellationNoticeForm } from "../event-cancellation-notice-form";

type Profile = {
  id: string;
  school_id: string;
  role: "school_admin" | "teacher" | "student";
};

type EventRecord = {
  id: string;
  school_id: string;
  club_id: string | null;
  created_by_profile_id: string | null;
  title: string;
  description: string | null;
  category: string | null;
  location: string | null;
  starts_at: string;
  ends_at: string;
  capacity: number | null;
  status: string;
  submitted_at: string | null;
  approved_at: string | null;
  rejection_reason: string | null;
  created_at: string;
  updated_at: string;
  allow_connected_school_registration: boolean;
  risk_level: "low" | "medium" | "high";
  permission_required: boolean;
  permission_note: string | null;
  responsible_staff_id: string | null;
  eligibility_notes: string | null;
  experience_level: EventExperienceLevel | null;
  accessibility_notes: string | null;
  cost_type: EventCostType | null;
  cost_amount: number | string | null;
  cost_currency: string | null;
  cost_notes: string | null;
  required_materials: string | null;
  expected_commitment: string | null;
  cancellation_notice: string | null;
  poster_path: string | null;
};

type StudentRoster = {
  id: string;
};

type ClubOption = {
  id: string;
  name: string;
};

type SchoolOption = {
  id: string;
  name: string;
};

type EventShare = {
  event_id: string;
  school_id: string;
};

type ResponsibleStaffProfile = {
  full_name: string;
  id: string;
  role: "school_admin" | "teacher";
  status: "active" | "inactive";
};

type EventAttendee = {
  event_id: string;
  student_roster_id: string | null;
  attendee_profile_id: string | null;
  permission_status: EventPermissionStatus;
  status: string;
};

type EventPermissionStatus =
  | "declined"
  | "not_required"
  | "pending"
  | "received";

type Translate = (key: string) => string;
type FormatTranslate = (
  key: string,
  values: Record<string, string | number>,
) => string;

export default async function EventDetailPage({
  params,
}: {
  params: Promise<{ eventId: string }>;
}) {
  const locale = await getCurrentLocale();
  const dictionary = getDictionary(locale);
  const t = (key: string) => translate(dictionary, key);
  const tf = (key: string, values: Record<string, string | number>) =>
    formatTranslation(dictionary, key, values);
  const { eventId } = await params;
  const actor = await getCurrentEventActor();

  if (!actor) {
    redirect("/login");
  }
  if (!actor.profile && !actor.isPlatformAdmin) {
    redirect("/dashboard");
  }

  const supabase = await createClient();
  const admin = createAdminClient();
  const event = await getEventById(supabase, eventId);

  if (!event) {
    redirect("/events");
  }

  const profile: Profile = actor.profile ?? {
    id: actor.userId,
    role: "school_admin",
    school_id: event.school_id,
  };
  const isPlatformAdmin = actor.isPlatformAdmin;
  const isStaff = isPlatformAdmin || profile.role === "school_admin" || profile.role === "teacher";
  const isOwnSchoolEvent = !isPlatformAdmin && event.school_id === profile.school_id;
  // School admins manage every activity in their school; a teacher only the
  // ones they run.
  const canManageEvent = isPlatformAdmin || (isStaff && isOwnSchoolEvent && (await canRunEvent(actor, event)));
  const eventContextSchoolId = isPlatformAdmin ? event.school_id : profile.school_id;
  const [currentStudent, connectedSchoolIds, eventShares] = await Promise.all([
    isPlatformAdmin ? Promise.resolve(null) : getCurrentStudent(admin, profile),
    getConnectedSchoolIds(admin, eventContextSchoolId),
    getEventShares(isPlatformAdmin ? supabase : admin, [event.id]),
  ]);
  const sharedSchoolIds = eventShares.map((share) => share.school_id);
  const canView = isPlatformAdmin || canViewEvent({
    connectedSchoolIds,
    event,
    profile,
    sharedSchoolIds,
  });

  if (!canView) {
    redirect("/events");
  }

  const [
    attendees,
    club,
    ownerSchool,
    connectedSchools,
    responsibleStaff,
    eligibleResponsibleStaff,
    canEditPosterResult,
  ] = await Promise.all([
    getEventAttendees(isPlatformAdmin ? supabase : admin, [event.id]),
    event.club_id ? getClubById(admin, event.school_id, event.club_id) : null,
    isOwnSchoolEvent && !isPlatformAdmin
      ? Promise.resolve(null)
      : getSchoolById(admin, event.school_id),
    canManageEvent && connectedSchoolIds.length
      ? getSchoolsById(admin, connectedSchoolIds)
      : Promise.resolve([]),
    event.responsible_staff_id
      ? getResponsibleStaffById(admin, event.responsible_staff_id)
      : Promise.resolve(null),
    canManageEvent
      ? isPlatformAdmin
        ? getPlatformResponsibleStaff(supabase, event.school_id)
        : getEligibleResponsibleStaff(admin, profile, event.responsible_staff_id)
      : Promise.resolve([]),
    supabase.rpc("current_user_can_edit_event_poster", {
      target_event_id: event.id,
    }),
  ]);
  const canEditPoster = canEditPosterResult.data === true;
  const registeredCount = attendees.length;
  // Classmates from the student's own class who are going.
  const classmatesGoing =
    currentStudent && profile.school_id
      ? await getClassmatesAmong(
          admin,
          { profileId: profile.id, schoolId: profile.school_id },
          attendees
            .filter((attendee) => attendee.event_id === event.id && attendee.student_roster_id)
            .map((attendee) => attendee.student_roster_id as string),
        )
      : [];
  const isFull =
    event.capacity !== null && registeredCount >= event.capacity;
  const currentRegistration = getCurrentRegistration(
    attendees,
    profile,
    currentStudent,
  );
  const ownerSchoolName = isOwnSchoolEvent
    ? t("events.card.mySchool")
    : ownerSchool?.name ?? t("events.fallback.connectedSchool");
  const calendarLinks = getEventCalendarLinks(
    {
      description: event.description,
      endsAt: event.ends_at,
      id: event.id,
      location: event.location,
      cancellationNotice: event.cancellation_notice,
      startsAt: event.starts_at,
      title: event.title,
    },
    await getServerBaseUrl(),
  );
  const costLabel = formatEventCost(
    {
      costAmount: event.cost_amount,
      costCurrency: event.cost_currency,
      costType: event.cost_type,
    },
    locale,
    {
      free: t("events.practicalDetails.free"),
      notSpecified: t("events.practicalDetails.costNotSpecified"),
      variable: t("events.practicalDetails.variableCost"),
    },
  );
  const completeness = getEventListingCompleteness({
    accessibilityNotes: event.accessibility_notes,
    category: event.category,
    costAmount: event.cost_amount,
    costCurrency: event.cost_currency,
    costNotes: event.cost_notes,
    costType: event.cost_type,
    description: event.description,
    eligibilityNotes: event.eligibility_notes,
    endsAt: event.ends_at,
    experienceLevel: event.experience_level,
    expectedCommitment: event.expected_commitment,
    location: event.location,
    requiredMaterials: event.required_materials,
    responsibleAdultRequired: true,
    responsibleStaffId: event.responsible_staff_id,
    startsAt: event.starts_at,
  });
  const completenessLabels: EventCompletenessLabels = {
    detailsCompleted: t("events.completeness.detailsCompleted"),
    listingCompleteness: t("events.completeness.listingCompleteness"),
    missingInformation: t("events.completeness.missingInformation"),
    needsMoreDetails: t("events.completeness.needsMoreDetails"),
    readyToPublish: t("events.completeness.readyToPublish"),
  };

  return (
    <div className="cl-page">
      <Link className="cl-back" href="/events" prefetch={false}>
        ← {t("events.title")}
      </Link>

      <section className="cl-evhero">
        <div className="cl-evcover">
          {event.poster_path ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              alt={t("events.poster.alt").replace("{event}", event.title)}
              src={getEventPosterDeliveryUrl(event.id, event.poster_path)}
            />
          ) : (
            <Cover
              category={event.category}
              className="absolute inset-0"
              imageUrl={null}
              initials={getHeroInitials(club?.name ?? ownerSchoolName ?? event.title)}
            />
          )}
        </div>
        <div className="cl-evinfo">
          <CategoryLabel
            category={event.category}
            label={event.category ? categoryLabel(event.category, t) : null}
          />
          <h1>{event.title}</h1>
          <p>
            {formatLongDate(event.starts_at, locale)} · {formatTime(event.starts_at, locale)}–
            {formatTime(event.ends_at, locale)}
          </p>
          <p className="cl-evcount">
            <b>{registeredCount}</b> {t("dashboard.home.goingCount")}
            {event.capacity
              ? ` · ${tf("events.detail.spotsLeft", {
                  count: Math.max(event.capacity - registeredCount, 0),
                })}`
              : ""}
          </p>
          {currentStudent ? (
            <ClassmatesFromClass
              label={tf("events.classmates.going", { count: classmatesGoing.length })}
              names={classmatesGoing}
            />
          ) : null}
          <EventBadges
            clubName={club?.name ?? null}
            event={event}
            ownerSchoolName={ownerSchoolName}
            permissionStatus={currentRegistration?.permission_status}
            registrationStatus={currentRegistration?.status}
            sharedSchoolIds={sharedSchoolIds}
            showOwner={!isOwnSchoolEvent}
            t={t}
            tf={tf}
          />
          {isPlatformAdmin ? (
            <StatusBadge variant="warning">
              {t("events.platform.mode")}: {ownerSchoolName}
            </StatusBadge>
          ) : null}
        </div>
        {canManageEvent ? (
          <span className="cl-evmenu">
            <ActionMenu
              items={[
                { href: `/events/${event.id}/attendance`, label: t("dashboard.home.attendanceQr") },
                { href: "#manage", label: t("events.detail.tabs.manage") },
              ]}
              label={t("common.moreActions")}
            />
          </span>
        ) : null}
      </section>

      <div className="cl-facts">
        <div className="cl-card">
          <span>{t("events.detail.facts.when")}</span>
          <b>
            {formatInZone(event.starts_at, locale, { weekday: "long" })},{" "}
            {formatTime(event.starts_at, locale)}
          </b>
        </div>
        <div className="cl-card">
          <span>{t("events.detail.facts.where")}</span>
          <b>{event.location || "-"}</b>
        </div>
        <div className="cl-card">
          <span>{t("events.practicalDetails.cost")}</span>
          <b>{costLabel}</b>
        </div>
        <div className="cl-card">
          <span>{t("events.detail.facts.level")}</span>
          <b>{experienceLevelLabel(event.experience_level, t)}</b>
        </div>
      </div>

      <section className="event-detail-split">
        <div className="min-w-0">
          <DetailTabs
            label={t("events.detail.tabs.label")}
            tabs={[
              {
                content: (
                  <div className="detail-tab-stack">
                    {event.cancellation_notice ? (
                      <div className="event-schedule-notice" role="status">
                        <h2 className="text-sm font-semibold">
                          {t("events.supervisionSchedule.importantScheduleUpdate")}
                        </h2>
                        <p className="mt-2 whitespace-pre-line break-words text-sm leading-6">
                          {event.cancellation_notice}
                        </p>
                      </div>
                    ) : null}
                    <p className="cl-evabout">
                      {event.description || t("events.detail.noDescription")}
                    </p>
                    <AttachmentsPanel ownerId={event.id} ownerType="event" />
                    {club ? (
                      <Link className="cl-card cl-row" href={`/clubs/${club.id}`} prefetch={false}>
                        <ClubAvatar category={event.category} name={club.name} size={48} />
                        <span className="cl-grow">
                          <span className="cl-row-sub">{t("events.card.hostedBy")}</span>
                          <span className="cl-row-title">{club.name}</span>
                        </span>
                        <svg aria-hidden="true" fill="none" stroke="currentColor" strokeLinecap="round" strokeWidth="1.9" viewBox="0 0 24 24">
                          <path d="M9 6l6 6-6 6" />
                        </svg>
                      </Link>
                    ) : (
                      <div className="cl-card cl-row">
                        <span className="cl-grow">
                          <span className="cl-row-sub">{t("events.card.hostedBy")}</span>
                          <span className="cl-row-title">{ownerSchoolName}</span>
                        </span>
                      </div>
                    )}
                  </div>
                ),
                id: "about",
                label: t("events.detail.tabs.about"),
              },
              {
                content: (
                  <div className="detail-tab-stack">
                    <article className="section-card section-card-padded">
                      <h2 className="section-title">{t("events.detail.eventInformation")}</h2>
                      <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
                        <DetailItem label={t("events.form.startsAt")}>
                          {formatDateTime(event.starts_at, locale)}
                        </DetailItem>
                        <DetailItem label={t("events.form.endsAt")}>
                          {formatDateTime(event.ends_at, locale)}
                        </DetailItem>
                        <DetailItem label={t("events.card.location")}>
                          {event.location || "-"}
                        </DetailItem>
                        <DetailItem label={t("events.card.eventType")}>
                          {club ? t("events.fallback.clubEvent") : t("events.card.schoolEvent")}
                        </DetailItem>
                        {club ? (
                          <DetailItem label={t("events.form.club")}>{club.name}</DetailItem>
                        ) : null}
                        <DetailItem label={t("events.card.hostedBy")}>
                          {ownerSchoolName}
                        </DetailItem>
                        <DetailItem label={t("filters.category")}>
                          {event.category ? categoryLabel(event.category, t) : "-"}
                        </DetailItem>
                        <DetailItem label={t("filters.status")}>
                          {eventStatusLabel(event.status, t)}
                        </DetailItem>
                      </dl>
                    </article>
                    <article className="section-card section-card-padded">
                      <h2 className="section-title">{t("events.formGroups.whoCanAttend")}</h2>
                      <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
                        <DetailItem label={t("events.decisionInfo.responsibleAdult")}>
                          {responsibleStaff?.status === "active"
                            ? `${responsibleStaff.full_name} (${staffRoleLabel(
                                responsibleStaff.role,
                                t,
                              )})`
                            : t("events.decisionInfo.responsibleNotSpecified")}
                        </DetailItem>
                        <DetailItem label={t("events.decisionInfo.experienceLevel")}>
                          {experienceLevelLabel(event.experience_level, t)}
                        </DetailItem>
                        <DetailItem label={t("events.decisionInfo.eligibility")}>
                          {event.eligibility_notes ??
                            t("events.decisionInfo.eligibilityNotSpecified")}
                        </DetailItem>
                        <DetailItem
                          label={t("events.decisionInfo.accessibilityInformation")}
                        >
                          {event.accessibility_notes ??
                            t("events.decisionInfo.accessibilityNotProvided")}
                        </DetailItem>
                      </dl>
                    </article>
                    <article className="section-card section-card-padded">
                      <h2 className="section-title">{t("events.formGroups.practicalDetails")}</h2>
                      <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
                        <DetailItem label={t("events.practicalDetails.cost")}>
                          {costLabel}
                        </DetailItem>
                        <DetailItem
                          label={t("events.practicalDetails.requiredMaterials")}
                        >
                          {event.required_materials ??
                            t("events.practicalDetails.materialsNotSpecified")}
                        </DetailItem>
                        <DetailItem
                          label={t("events.practicalDetails.expectedCommitment")}
                        >
                          {event.expected_commitment ??
                            t("events.practicalDetails.commitmentNotSpecified")}
                        </DetailItem>
                        {event.cost_notes ? (
                          <DetailItem label={t("events.practicalDetails.costNotes")}>
                            {event.cost_notes}
                          </DetailItem>
                        ) : null}
                      </dl>
                    </article>

                    <article className="section-card section-card-padded">
                      <h2 className="section-title">{t("events.detail.timeline")}</h2>
                      <dl className="mt-3 grid gap-3 text-sm">
                        <DetailItem label={t("filters.status")}>
                          {eventStatusLabel(event.status, t)}
                        </DetailItem>
                        <DetailItem label={t("events.detail.createdAt")}>
                          {formatDate(event.created_at, locale)}
                        </DetailItem>
                        <DetailItem label={t("events.detail.submittedAt")}>
                          {event.submitted_at ? formatDate(event.submitted_at, locale) : "-"}
                        </DetailItem>
                        <DetailItem label={t("events.detail.approvedAt")}>
                          {event.approved_at ? formatDate(event.approved_at, locale) : "-"}
                        </DetailItem>
                      </dl>
                      {event.rejection_reason ? (
                        <div className="mt-3 rounded-md border border-[var(--border)] bg-[var(--card-soft)] p-3">
                          <h3 className="text-sm font-semibold text-zinc-950">
                            {t("events.detail.rejectionReason")}
                          </h3>
                          <p className="mt-2 text-sm leading-6 text-zinc-700">
                            {event.rejection_reason}
                          </p>
                        </div>
                      ) : null}
                    </article>
                  </div>
                ),
                id: "details",
                label: t("events.detail.tabs.details"),
              },
              {
                content: (
                  <div className="detail-tab-stack">
                    <article className="section-card section-card-padded">
                      <h2 className="section-title">{t("events.formGroups.safetyPermissions")}</h2>
                      <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">
                        <DetailItem label={t("events.card.safety")}>
                          {riskLabel(event.risk_level, t)}
                        </DetailItem>
                        <DetailItem label={t("events.card.permission")}>
                          {event.permission_required
                            ? t("events.permission.mayBeRequired")
                            : t("events.permission.notRequired")}
                        </DetailItem>
                      </dl>
                      {event.permission_note ? (
                        <div className="mt-3 rounded-md border border-[var(--border)] bg-[var(--card-soft)] p-3">
                          <h3 className="text-sm font-semibold text-zinc-950">
                            {t("events.permission.note")}
                          </h3>
                          <p className="mt-2 whitespace-pre-line text-sm leading-6 text-zinc-700">
                            {event.permission_note}
                          </p>
                        </div>
                      ) : null}
                    </article>
                  </div>
                ),
                id: "safety",
                label: t("events.detail.tabs.safety"),
              },
              ...(canManageEvent
                ? [
                    {
                      content: (
                        <div className="detail-tab-stack">
                          <EventCompletenessChecklist
                            itemLabels={getEventCompletenessItemLabels(t)}
                            labels={completenessLabels}
                            result={completeness}
                          />
                          {canEditPoster ? (
                            <EventPosterUploader
                              currentPosterUrl={
                                event.poster_path
                                  ? getEventPosterDeliveryUrl(event.id, event.poster_path)
                                  : null
                              }
                              eventId={event.id}
                              eventTitle={event.title}
                              labels={getEventPosterLabels(t)}
                            />
                          ) : null}
                          <article className="section-card section-card-padded">
                            <h2 className="section-title">{t("events.supervisionSchedule.scheduleChangeNotice")}</h2>
                            <EventCancellationNoticeForm
                              event={event}
                              labels={{
                                guidance: t(
                                  "events.supervisionSchedule.scheduleNoticeGuidance",
                                ),
                                label: t(
                                  "events.supervisionSchedule.scheduleChangeNotice",
                                ),
                                placeholder: t(
                                  "events.supervisionSchedule.scheduleNoticePlaceholder",
                                ),
                                save: t("common.save"),
                                saving: t("common.saving"),
                              }}
                            />
                          </article>
                          <article className="section-card section-card-padded">
                            <h2 className="section-title">{t("events.formGroups.whoCanAttend")}</h2>
                            <DecisionInfoForm
                              event={event}
                              responsibleStaffOptions={eligibleResponsibleStaff}
                              t={t}
                            />
                          </article>
                          <article className="section-card section-card-padded">
                            <h2 className="section-title">{t("events.formGroups.practicalDetails")}</h2>
                            <p className="mb-3 max-w-2xl text-xs leading-5 text-zinc-500">
                              {t("events.practicalDetails.privacyGuidance")}
                            </p>
                            <EventPracticalDetailsForm
                              event={event}
                              labels={{
                                amount: t("events.practicalDetails.amount"),
                                cost: t("events.practicalDetails.cost"),
                                costNotes: t("events.practicalDetails.costNotes"),
                                costNotesPlaceholder: t(
                                  "events.practicalDetails.costNotesPlaceholder",
                                ),
                                currency: t("events.practicalDetails.currency"),
                                expectedCommitment: t(
                                  "events.practicalDetails.expectedCommitment",
                                ),
                                expectedCommitmentPlaceholder: t(
                                  "events.practicalDetails.commitmentPlaceholder",
                                ),
                                free: t("events.practicalDetails.free"),
                                notSpecified: t(
                                  "events.practicalDetails.costNotSpecified",
                                ),
                                paid: t("events.practicalDetails.paid"),
                                requiredMaterials: t(
                                  "events.practicalDetails.requiredMaterials",
                                ),
                                requiredMaterialsPlaceholder: t(
                                  "events.practicalDetails.materialsPlaceholder",
                                ),
                                save: t("events.actions.savePracticalDetails"),
                                saving: t("common.saving"),
                                variable: t("events.practicalDetails.variableCost"),
                              }}
                            />
                          </article>
                          <article className="section-card section-card-padded">
                            <h2 className="section-title">{t("events.formGroups.safetyPermissions")}</h2>
                            <SafetyForm event={event} t={t} />
                          </article>
                          {canManageEvent && event.status === "approved" ? (
                          <article className="section-card section-card-padded">
                            <h2 className="section-title">{t("events.detail.sharing")}</h2>
                            <p className="section-description">
                              {sharingLabel(event, sharedSchoolIds, t, tf)}
                            </p>
                            <div className="mt-4 border-t border-[var(--border)] pt-4">
                              <SharingForm
                                connectedSchools={connectedSchools}
                                event={event}
                                sharedSchoolIds={sharedSchoolIds}
                                t={t}
                              />
                            </div>
                          </article>
                          ) : null}
                          {canManageEvent && event.status === "approved" ? (
                          <article className="section-card section-card-padded">
                            <h2 className="section-title">{t("events.detail.management")}</h2>
                            <p className="section-description">{t("events.detail.staffTools")}</p>
                            <form action={cancelEvent} className="mt-3">
                              <input name="event_id" type="hidden" value={event.id} />
                              <ConfirmSubmitButton
                                cancelLabel={t("common.cancel")}
                                className="btn btn-secondary min-h-10 w-full px-3"
                                confirmDescription={t("feedback.cannotBeUndone")}
                                confirmLabel={t("feedback.confirm")}
                                confirmTitle={t("feedback.cancelEvent")}
                                pendingLabel={t("events.actions.cancelling")}
                              >
                                {t("events.actions.cancel")}
                              </ConfirmSubmitButton>
                            </form>
                          </article>
                          ) : null}
                        </div>
                      ),
                      id: "manage",
                      label: t("events.detail.tabs.manage"),
                    },
                  ]
                : []),
            ]}
          />
        </div>

        <aside className="event-detail-side">
          <div className="cl-card cl-panel">
            <p className="cl-panel-big">
              {costLabel} ·{" "}
              {event.eligibility_notes ?? t("events.detail.openToAll")}
            </p>
            <p className="text-sm text-[var(--muted)]">
              {event.capacity
                ? tf("events.detail.spotsLeft", {
                    count: Math.max(event.capacity - registeredCount, 0),
                  })
                : tf("events.registration.count", { count: registeredCount })}
              {currentRegistration && event.permission_required
                ? ` · ${permissionLabel(currentRegistration.permission_status, t)}`
                : ""}
            </p>
            <PrimaryActionPanel
              currentRegistration={currentRegistration}
              currentStudent={currentStudent}
              event={event}
              isFull={isFull}
              isOwnSchoolEvent={canManageEvent}
              isStaff={isStaff}
              t={t}
              userSchoolId={profile.school_id}
            />
            <EventCalendarActions
              calendarDownloadUrl={calendarLinks.calendarDownloadUrl}
              googleCalendarUrl={calendarLinks.googleCalendarUrl}
              labels={{
                addToCalendar: t("events.calendarActions.add"),
                downloadCalendarFile: t("events.calendarActions.download"),
                googleCalendar: t("events.calendarActions.google"),
                registeredSuggestion: t(
                  "events.calendarActions.registeredSuggestion",
                ),
              }}
              showRegisteredSuggestion={
                currentRegistration?.status === "registered" ||
                currentRegistration?.status === "attended"
              }
            />
          </div>
        </aside>
      </section>
    </div>
  );
}

function EventBadges({
  clubName,
  event,
  ownerSchoolName,
  permissionStatus,
  registrationStatus,
  sharedSchoolIds,
  showOwner,
  t,
  tf,
}: {
  clubName: string | null;
  event: EventRecord;
  ownerSchoolName: string;
  permissionStatus: EventPermissionStatus | undefined;
  registrationStatus: string | undefined;
  sharedSchoolIds: string[];
  showOwner: boolean;
  t: Translate;
  tf: FormatTranslate;
}) {
  return (
    <div className="mt-3 flex flex-wrap gap-2">
      <StatusBadge status={event.status}>
        {eventStatusLabel(event.status, t)}
      </StatusBadge>
      {registrationStatus ? (
        <StatusBadge
          variant={
            registrationStatus === "registered" ||
            registrationStatus === "attended"
              ? "success"
              : "default"
          }
        >
          {registrationStatus === "attended"
            ? t("events.detail.youHaveCheckedIn")
            : t("events.registration.youAreRegistered")}
        </StatusBadge>
      ) : null}
      {clubName ? <StatusBadge>{clubName}</StatusBadge> : null}
      {event.category ? (
        <CategoryBadge category={event.category}>
          {categoryLabel(event.category, t)}
        </CategoryBadge>
      ) : null}
      <StatusBadge variant={riskBadgeVariant(event.risk_level)}>
        {riskLabel(event.risk_level, t)}
      </StatusBadge>
      {event.permission_required ? (
        <StatusBadge variant="warning">
          {t("events.permission.required")}
        </StatusBadge>
      ) : null}
      {registrationStatus && event.permission_required ? (
        <StatusBadge variant={permissionBadgeVariant(permissionStatus)}>
          {permissionLabel(permissionStatus, t)}
        </StatusBadge>
      ) : null}
      <StatusBadge variant={sharedSchoolIds.length ? "info" : "default"}>
        {sharingLabel(event, sharedSchoolIds, t, tf)}
      </StatusBadge>
      {showOwner ? (
        <StatusBadge variant="info">{ownerSchoolName}</StatusBadge>
      ) : null}
    </div>
  );
}

function PrimaryActionPanel({
  currentRegistration,
  currentStudent,
  event,
  isFull,
  isOwnSchoolEvent,
  isStaff,
  t,
  userSchoolId,
}: {
  currentRegistration: CurrentRegistration | undefined;
  currentStudent: StudentRoster | null;
  event: EventRecord;
  isFull: boolean;
  isOwnSchoolEvent: boolean;
  isStaff: boolean;
  t: Translate;
  userSchoolId: string;
}) {
  if (isStaff && isOwnSchoolEvent) {
    if (event.status !== "approved") {
      return null;
    }

    return (
      <Link
        className="btn btn-primary min-h-10 w-full px-3"
        href={`/events/${event.id}/attendance`}
        prefetch={false}
      >
        {t("events.actions.attendanceQr")}
      </Link>
    );
  }

  if (isStaff && event.school_id === userSchoolId) {
    // Another teacher's activity in this school: nothing to do here.
    return null;
  }

  if (isStaff) {
    return (
      <span className="inline-flex min-h-10 w-full items-center justify-center rounded-md bg-zinc-100 px-3 text-sm font-medium text-zinc-700">
        {t("events.sharing.sharedEvent")}
      </span>
    );
  }

  if (!currentStudent) {
    return null;
  }

  if (currentRegistration?.status === "registered") {
    return (
      <form action={cancelEventRegistration} className="w-full">
        <input name="event_id" type="hidden" value={event.id} />
        <PendingSubmitButton
          className="btn btn-secondary min-h-12 w-full px-4 text-base sm:min-h-10 sm:text-sm"
          pendingLabel={t("events.actions.cancelling")}
          toastMessage={t("events.actions.cancelling")}
        >
          {t("events.actions.cancelMyRegistration")}
        </PendingSubmitButton>
      </form>
    );
  }

  if (currentRegistration?.status === "attended") {
    return (
      <span className="inline-flex min-h-11 w-full items-center justify-center rounded-md bg-emerald-50 px-3 text-sm font-medium text-emerald-700">
        {t("events.detail.youHaveCheckedIn")}
      </span>
    );
  }

  if (!canCurrentStudentRegister(event, currentStudent, userSchoolId)) {
    return (
      <span className="inline-flex min-h-11 w-full items-center justify-center rounded-md bg-zinc-100 px-3 text-sm font-medium text-zinc-700">
        {t("events.registration.unavailable")}
      </span>
    );
  }

  return (
    <div className="flex w-full flex-col gap-2">
      {event.permission_required ? (
        <p className="rounded-md bg-amber-50 p-3 text-sm leading-6 text-amber-800">
          {t("events.permission.studentNotice")}
        </p>
      ) : null}
      <form action={joinEvent} className="w-full">
        <input name="event_id" type="hidden" value={event.id} />
        <PendingSubmitButton
          className="btn btn-primary min-h-12 w-full px-4 text-base disabled:cursor-not-allowed disabled:bg-zinc-400 sm:min-h-10 sm:text-sm"
          disabled={isFull}
          pendingLabel={t("events.actions.joining")}
          toastMessage={t("events.actions.joining")}
        >
          {isFull ? t("events.actions.eventFull") : t("events.actions.join")}
        </PendingSubmitButton>
      </form>
    </div>
  );
}
function DetailItem({
  children,
  label,
}: {
  children: React.ReactNode;
  label: string;
}) {
  return (
    <div>
      <dt className="text-zinc-500">{label}</dt>
      <dd className="mt-1 font-medium text-zinc-900">{children}</dd>
    </div>
  );
}

type CurrentRegistration = {
  permission_status: EventPermissionStatus;
  status: string;
};

function SafetyForm({ event, t }: { event: EventRecord; t: Translate }) {
  return (
    <form action={updateEventSafety} className="compact-form flex flex-col gap-3">
      <input name="event_id" type="hidden" value={event.id} />
      <label className="flex flex-col gap-1 text-sm font-medium text-zinc-700">
        {t("events.form.riskLevel")}
        <select
          className="h-10 cursor-pointer rounded-md border border-zinc-300 bg-white px-2 text-sm outline-none transition focus:border-zinc-900"
          defaultValue={event.risk_level}
          name="risk_level"
        >
          <option value="low">{t("events.risk.low")}</option>
          <option value="medium">{t("events.risk.medium")}</option>
          <option value="high">{t("events.risk.high")}</option>
        </select>
      </label>
      <label className="flex items-center gap-2 text-sm text-zinc-700">
        <input
          className="h-4 w-4 cursor-pointer"
          defaultChecked={event.permission_required}
          name="permission_required"
          type="checkbox"
          value="true"
        />
        {t("events.form.permissionRequired")}
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium text-zinc-700">
        {t("events.form.permissionNote")}
        <textarea
          className="min-h-20 rounded-md border border-zinc-300 px-2 py-2 text-sm outline-none transition focus:border-zinc-900"
          defaultValue={event.permission_note ?? ""}
          name="permission_note"
        />
      </label>
      <PendingSubmitButton
        className="btn btn-secondary min-h-10 px-3"
        pendingLabel={t("common.saving")}
        toastMessage={t("common.saving")}
      >
        {t("events.actions.saveSafety")}
      </PendingSubmitButton>
    </form>
  );
}

function DecisionInfoForm({
  event,
  responsibleStaffOptions,
  t,
}: {
  event: EventRecord;
  responsibleStaffOptions: ResponsibleStaffProfile[];
  t: Translate;
}) {
  return (
    <form
      action={updateEventDecisionInfo}
      className="compact-form flex flex-col gap-3"
    >
      <input name="event_id" type="hidden" value={event.id} />
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex min-w-0 flex-col gap-1 text-sm font-medium text-zinc-700">
          <span className="break-words">
            {t("events.decisionInfo.responsibleAdult")}
          </span>
          <select
            className="h-10 max-w-full cursor-pointer rounded-md border border-zinc-300 bg-white px-2 text-sm outline-none transition focus:border-zinc-900"
            defaultValue={event.responsible_staff_id ?? ""}
            name="responsible_staff_id"
          >
            <option value="">{t("common.notSpecified")}</option>
            {responsibleStaffOptions.map((staff) => (
              <option key={staff.id} value={staff.id}>
                {staff.full_name} ({staffRoleLabel(staff.role, t)})
              </option>
            ))}
          </select>
          <span className="break-words text-xs font-normal leading-5 text-zinc-500">
            {t("events.decisionInfo.responsibleAdultHelp")}
          </span>
        </label>
        <label className="flex min-w-0 flex-col gap-1 text-sm font-medium text-zinc-700">
          <span className="break-words">
            {t("events.decisionInfo.experienceLevel")}
          </span>
          <select
            className="h-10 max-w-full cursor-pointer rounded-md border border-zinc-300 bg-white px-2 text-sm outline-none transition focus:border-zinc-900"
            defaultValue={event.experience_level ?? ""}
            name="experience_level"
          >
            <option value="">{t("common.notSpecified")}</option>
            <option value="beginner_friendly">
              {t("events.experience.beginnerFriendly")}
            </option>
            <option value="prior_experience_recommended">
              {t("events.experience.priorExperienceRecommended")}
            </option>
          </select>
        </label>
      </div>
      <label className="flex flex-col gap-1 text-sm font-medium text-zinc-700">
        {t("events.decisionInfo.eligibility")}
        <textarea
          className="min-h-20 rounded-md border border-zinc-300 px-2 py-2 text-sm outline-none transition focus:border-zinc-900"
          defaultValue={event.eligibility_notes ?? ""}
          maxLength={EVENT_ELIGIBILITY_MAX_LENGTH}
          name="eligibility_notes"
          placeholder={t("events.decisionInfo.eligibilityPlaceholder")}
        />
      </label>
      <AccessibilityOptionsField
        customLabel={t("common.custom")}
        description={t("events.decisionInfo.accessibilityGuidance")}
        initialValue={event.accessibility_notes ?? ""}
        label={t("events.decisionInfo.accessibilityInformation")}
        maxLength={EVENT_ACCESSIBILITY_MAX_LENGTH}
        name="accessibility_notes"
        notSpecifiedLabel={t("common.notSpecified")}
        options={[
          {
            id: "wheelchair",
            label: t("events.presets.wheelchairAccessibleLocation"),
          },
          { id: "seating", label: t("events.presets.seatingAvailable") },
          { id: "washroom", label: t("events.presets.accessibleWashroom") },
          { id: "quiet", label: t("events.presets.quietEnvironment") },
        ]}
        placeholder={t("events.decisionInfo.accessibilityPlaceholder")}
      />
      <PendingSubmitButton
        className="btn btn-secondary min-h-10 px-3"
        pendingLabel={t("common.saving")}
        toastMessage={t("common.saving")}
      >
        {t("events.actions.saveDecisionInfo")}
      </PendingSubmitButton>
    </form>
  );
}

function SharingForm({
  connectedSchools,
  event,
  sharedSchoolIds,
  t,
}: {
  connectedSchools: SchoolOption[];
  event: EventRecord;
  sharedSchoolIds: string[];
  t: Translate;
}) {
  const sharedSchoolIdSet = new Set(sharedSchoolIds);

  return (
    <form action={updateEventSharing} className="compact-form flex flex-col gap-3">
      <input name="event_id" type="hidden" value={event.id} />
      {connectedSchools.length ? (
        <fieldset className="rounded-md border border-zinc-200 p-3">
          <legend className="px-1 text-xs font-medium text-zinc-600">
            {t("events.sharing.shareWith")}
          </legend>
          <div className="flex flex-col gap-2">
            {connectedSchools.map((school) => (
              <label
                className="flex items-center gap-2 text-sm text-zinc-700"
                key={school.id}
              >
                <input
                  className="h-4 w-4 cursor-pointer"
                  defaultChecked={sharedSchoolIdSet.has(school.id)}
                  name="share_school_ids"
                  type="checkbox"
                  value={school.id}
                />
                {school.name}
              </label>
            ))}
          </div>
        </fieldset>
      ) : (
        <p className="text-sm text-zinc-500">
          {t("events.sharing.noConnections")}
        </p>
      )}
      <label className="flex items-center gap-2 text-sm text-zinc-700">
        <input
          className="h-4 w-4 cursor-pointer"
          defaultChecked={event.allow_connected_school_registration}
          name="allow_connected_registration"
          type="checkbox"
          value="true"
        />
        {t("events.sharing.allowConnectedRegistration")}
      </label>
      <PendingSubmitButton
        className="btn btn-secondary min-h-10 px-3 disabled:cursor-not-allowed disabled:bg-zinc-100 disabled:text-zinc-400"
        disabled={!connectedSchools.length && !sharedSchoolIds.length}
        pendingLabel={t("common.saving")}
        toastMessage={t("common.saving")}
      >
        {t("events.actions.saveSharing")}
      </PendingSubmitButton>
    </form>
  );
}

function canCurrentStudentRegister(
  event: EventRecord,
  currentStudent: StudentRoster | null,
  userSchoolId: string,
) {
  return (
    Boolean(currentStudent) &&
    event.status === "approved" &&
    new Date(event.starts_at).getTime() >= Date.now() &&
    (event.school_id === userSchoolId ||
      event.allow_connected_school_registration)
  );
}

async function getEventById(
  admin: SupabaseClient,
  eventId: string,
) {
  const { data: event } = await timeServer("events.detail.query.event", () =>
    admin
      .from("events")
      .select(EVENT_DETAIL_SELECT)
      .eq("id", eventId)
      .maybeSingle<EventRecord>(),
  );

  return event;
}

async function getPlatformResponsibleStaff(
  supabase: Awaited<ReturnType<typeof createClient>>,
  schoolId: string,
) {
  const { data, error } = await supabase.rpc(
    "get_platform_event_staff_options",
    { target_school_id: schoolId },
  );

  if (error) {
    console.error("events.detail.query.platform-staff failed", {
      code: error.code,
      schoolId,
    });
    return [];
  }

  return (data ?? []) as ResponsibleStaffProfile[];
}

async function getCurrentStudent(
  admin: ReturnType<typeof createAdminClient>,
  profile: Profile,
) {
  if (profile.role !== "student") {
    return null;
  }

  const { data: student } = await timeServer(
    "events.detail.query.current-student",
    () =>
      admin
        .from("student_rosters")
        .select("id")
        .eq("profile_id", profile.id)
        .eq("school_id", profile.school_id)
        .eq("status", "active")
        .maybeSingle<StudentRoster>(),
  );

  return student;
}

async function getClubById(
  admin: ReturnType<typeof createAdminClient>,
  schoolId: string,
  clubId: string,
) {
  const { data: club } = await timeServer("events.detail.query.club", () =>
    admin
      .from("clubs")
      .select("id, name")
      .eq("id", clubId)
      .eq("school_id", schoolId)
      .maybeSingle<ClubOption>(),
  );

  return club;
}

async function getSchoolById(
  admin: ReturnType<typeof createAdminClient>,
  schoolId: string,
) {
  const { data: school } = await timeServer("events.detail.query.school", () =>
    admin
      .from("schools")
      .select("id, name")
      .eq("id", schoolId)
      .maybeSingle<SchoolOption>(),
  );

  return school;
}

async function getSchoolsById(
  admin: ReturnType<typeof createAdminClient>,
  schoolIds: string[],
) {
  const { data: schools } = await timeServer(
    "events.detail.query.schools-by-id",
    () =>
      admin
        .from("schools")
        .select("id, name")
        .in("id", schoolIds)
        .returns<SchoolOption[]>(),
  );

  return schools ?? [];
}

async function getResponsibleStaffById(
  admin: ReturnType<typeof createAdminClient>,
  staffId: string,
) {
  const { data: staff } = await timeServer(
    "events.detail.query.responsible-staff",
    () =>
      admin
        .from("profiles")
        .select("id, full_name, role, status")
        .eq("id", staffId)
        .in("role", ["school_admin", "teacher"])
        .maybeSingle<ResponsibleStaffProfile>(),
  );

  return staff;
}

async function getEligibleResponsibleStaff(
  admin: ReturnType<typeof createAdminClient>,
  profile: Profile,
  currentResponsibleStaffId: string | null,
) {
  let query = admin
    .from("profiles")
    .select("id, full_name, role, status")
    .eq("school_id", profile.school_id)
    .eq("status", "active")
    .in("role", ["school_admin", "teacher"])
    .order("full_name", { ascending: true });

  if (profile.role === "teacher") {
    query = query.in(
      "id",
      Array.from(
        new Set(
          [profile.id, currentResponsibleStaffId].filter(
            (staffId): staffId is string => Boolean(staffId),
          ),
        ),
      ),
    );
  }

  const { data: staff } = await timeServer(
    "events.detail.query.eligible-responsible-staff",
    () => query.returns<ResponsibleStaffProfile[]>(),
  );

  return staff ?? [];
}

async function getConnectedSchoolIds(
  admin: ReturnType<typeof createAdminClient>,
  schoolId: string,
) {
  const { data: connections } = await timeServer(
    "events.detail.query.connected-school-ids",
    () =>
      admin
        .from("school_connections")
        .select("requester_school_id, receiver_school_id")
        .eq("status", "approved")
        .or(
          [
            `requester_school_id.eq.${schoolId}`,
            `receiver_school_id.eq.${schoolId}`,
          ].join(","),
        )
        .returns<
          Array<{
            requester_school_id: string;
            receiver_school_id: string;
          }>
        >(),
  );

  return (connections ?? []).map((connection) =>
    connection.requester_school_id === schoolId
      ? connection.receiver_school_id
      : connection.requester_school_id,
  );
}

async function getEventShares(
  client: Awaited<ReturnType<typeof createClient>>,
  eventIds: string[],
) {
  const { data: shares } = await timeServer(
    "events.detail.query.event-shares",
    () =>
      client
        .from("event_school_shares")
        .select("event_id, school_id")
        .in("event_id", eventIds)
        .returns<EventShare[]>(),
  );

  return shares ?? [];
}

async function getEventAttendees(
  client: Awaited<ReturnType<typeof createClient>>,
  eventIds: string[],
) {
  const { data: attendees } = await timeServer(
    "events.detail.query.event-attendees",
    () =>
      client
        .from("event_attendees")
        .select(
          "event_id, student_roster_id, attendee_profile_id, permission_status, status",
        )
        .in("event_id", eventIds)
        .in("status", ["registered", "attended"])
        .returns<EventAttendee[]>(),
  );

  return attendees ?? [];
}

function getCurrentRegistration(
  attendees: EventAttendee[],
  profile: Profile,
  currentStudent: StudentRoster | null,
): CurrentRegistration | undefined {
  const attendee = attendees.find(
    (item) =>
      item.attendee_profile_id === profile.id ||
      item.student_roster_id === currentStudent?.id,
  );

  return attendee
    ? {
        permission_status: attendee.permission_status,
        status: attendee.status,
      }
    : undefined;
}

function riskBadgeVariant(riskLevel: EventRecord["risk_level"]) {
  if (riskLevel === "high") {
    return "danger";
  }

  return riskLevel === "medium" ? "warning" : "success";
}

function riskLabel(riskLevel: EventRecord["risk_level"], t: Translate) {
  if (riskLevel === "high") {
    return t("events.risk.high");
  }

  return riskLevel === "medium"
    ? t("events.risk.medium")
    : t("events.risk.low");
}

function experienceLevelLabel(
  experienceLevel: EventExperienceLevel | null,
  t: Translate,
) {
  if (experienceLevel === "beginner_friendly") {
    return t("events.experience.beginnerFriendly");
  }

  if (experienceLevel === "prior_experience_recommended") {
    return t("events.experience.priorExperienceRecommended");
  }

  return t("events.decisionInfo.experienceNotSpecified");
}

function staffRoleLabel(
  role: ResponsibleStaffProfile["role"],
  t: Translate,
) {
  return role === "school_admin"
    ? t("roles.schoolAdmin")
    : t("roles.teacher");
}

function eventStatusLabel(status: string, t: Translate) {
  if (status === "approved") {
    return t("status.approved");
  }

  if (status === "canceled") {
    return t("status.canceled");
  }

  if (status === "draft") {
    return t("status.draft");
  }

  if (status === "pending_approval") {
    return t("status.pendingApproval");
  }

  if (status === "rejected") {
    return t("status.rejected");
  }

  return status;
}

function permissionBadgeVariant(
  permissionStatus: EventPermissionStatus | undefined,
) {
  if (permissionStatus === "received") {
    return "success";
  }

  if (permissionStatus === "declined") {
    return "danger";
  }

  return permissionStatus === "pending" ? "warning" : "default";
}

function permissionLabel(
  permissionStatus: EventPermissionStatus | undefined,
  t: Translate,
) {
  if (permissionStatus === "received") {
    return t("events.permission.status.received");
  }

  if (permissionStatus === "declined") {
    return t("events.permission.status.declined");
  }

  if (permissionStatus === "pending") {
    return t("events.permission.status.pending");
  }

  return t("events.permission.status.notRequired");
}

function sharingLabel(
  event: EventRecord,
  sharedSchoolIds: string[],
  t: Translate,
  tf: FormatTranslate,
) {
  if (!sharedSchoolIds.length) {
    return t("events.detail.internalEvent");
  }

  if (event.allow_connected_school_registration && sharedSchoolIds.length > 1) {
    return tf("events.sharing.sharedManyRegistration", {
      count: sharedSchoolIds.length,
    });
  }

  if (sharedSchoolIds.length === 1) {
    return event.allow_connected_school_registration
      ? t("events.sharing.sharedOneRegistration")
      : t("events.sharing.sharedOne");
  }

  return tf("events.sharing.sharedMany", { count: sharedSchoolIds.length });
}

function categoryLabel(category: string, t: Translate) {
  const key = getActivityCategoryTranslationKey(category);

  return key ? t(key) : category;
}

function getHeroInitials(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return (words.length > 1 ? words[0][0] + words[1][0] : name.slice(0, 2)).toUpperCase();
}

function formatInZone(
  value: string,
  locale: string,
  options: Intl.DateTimeFormatOptions,
) {
  return new Intl.DateTimeFormat(locale === "mn" ? "mn-MN" : "en-US", options).format(
    new Date(value),
  );
}
