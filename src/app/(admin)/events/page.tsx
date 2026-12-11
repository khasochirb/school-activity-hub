import Link from "next/link";
import type { CSSProperties } from "react";
import { categoryColor } from "@/lib/ui/category-colors";
import { type ActionMenuItem } from "../_components/action-menu";
import { PageHead, Widget } from "../_components/clean-ui";
import { redirect } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getAdvisedClubIds, getCurrentEventActor } from "@/lib/auth/event-access";
import { teacherRunsEvent } from "@/lib/auth/teacher-scope";
import {
  ACTIVITY_CATEGORIES,
  getActivityCategoryTranslationKey,
  parseActivityCategory,
} from "@/lib/activity-categories";
import {
  formatTranslation,
  getDictionary,
  translate,
} from "@/lib/i18n/dictionary";
import {
  formatCalendarDateBadge,
  formatDate,
  formatDateTime,
  formatDayKey,
  formatTime,
  formatTimelineDay,
  formatWeekdayLong,
} from "@/lib/i18n/date-format";
import { getCurrentLocale } from "@/lib/i18n/get-locale";
import { getEventQuickViewLabels } from "@/lib/events/event-quick-view-labels";
import { getEventPosterLabels } from "@/lib/events/event-poster-labels";
import { getEventPosterDeliveryUrl } from "@/lib/events/event-poster";
import { getEventCalendarLinks } from "@/lib/events/event-calendar";
import {
  currentCalendarMonth,
  DEFAULT_EVENT_TIME_ZONE,
  eventCalendarDayKey,
  getDayQueryRange,
  getMonthCalendarQueryRange,
  isEventTimeFilterActive,
  offsetCalendarMonth,
  parseCalendarDay,
  parseCalendarMonth,
  resolveEventTimeZone,
  shouldApplyEventTimeFilter,
} from "@/lib/events/event-calendar-range";
import type { EventExperienceLevel } from "@/lib/events/event-decision-info";
import { isEventSchemaError } from "@/lib/events/event-errors";
import {
  EVENT_LIST_FILTERS,
  eventListColumnFilters,
  parseEventListFilters,
  toggleEventListFilter,
  weekDayKeys,
  type EventListFilter,
} from "@/lib/events/event-list-filters";
import {
  formatEventCost,
  type EventCostType,
} from "@/lib/events/event-practical-details";
import { EVENT_QUICK_VIEW_SELECT } from "@/lib/events/event-selects";
import {
  createServerErrorReference,
  logServerError,
} from "@/lib/errors/server-error";
import {
  getPageParam,
  getSearchParam,
  pageRange,
  pageRows,
} from "@/lib/list-filters";
import { timeServer } from "@/lib/server-timing";
import { getServerBaseUrl } from "@/lib/server-url";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import {
  CollapsibleFormSection,
  EmptyState,
  FormSectionToggleButton,
  HeaderActionLink,
  NoResultsState,
  PaginationControls,
} from "../_components/page-ui";
import { CreateEventForm } from "./create-event-form";
import {
  EventBrowser,
  type EventBrowserItem,
  type EventBrowserLabels,
} from "./event-browser";
import {
  EventCalendar,
  type EventCalendarLabels,
} from "./event-calendar";
import {
  EventWeekCalendar,
  type EventWeekLabels,
} from "./event-week-calendar";
import {
  EventsChipBar,
  EventsSearch,
  type EventsActiveFilter,
} from "./events-filters";
import { PageTip } from "@/components/help/page-tip";

type Profile = {
  id: string;
  school_id: string;
  role: "school_admin" | "teacher" | "student";
};

type ClubOption = {
  id: string;
  name: string;
};

type StudentRoster = {
  id: string;
};

type SchoolOption = {
  id: string;
  name: string;
};

type PlatformSchoolOption = SchoolOption & {
  slug: string;
  status: "active" | "archived";
};

type ResponsibleStaffProfile = {
  full_name: string;
  id: string;
  role: "school_admin" | "teacher";
  status: "active" | "inactive";
};

type Event = {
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

type EventAttendeeCountRow = {
  event_id: string;
};

type CurrentStudentEventAttendee = {
  event_id: string;
  permission_status: EventPermissionStatus;
  status: string;
};

type EventPermissionStatus =
  | "declined"
  | "not_required"
  | "pending"
  | "received";

type CurrentStudentRegistration = {
  permission_status: EventPermissionStatus;
  status: string;
};

type EventShare = {
  event_id: string;
  school_id: string;
};

type EventAudience =
  | "all"
  | "created"
  | "my-clubs"
  | "partners"
  | "registered"
  | "school";
type EventTimeFilter = "past" | "upcoming";
type EventBrowseView = "list" | "month" | "week";
type EventStatusFilter =
  | "all"
  | "approved"
  | "canceled"
  | "draft"
  | "pending_approval"
  | "rejected";

type EventsSearchParams = {
  category?: string | string[];
  cal?: string | string[];
  day?: string | string[];
  filter?: string | string[];
  month?: string | string[];
  page?: string | string[];
  q?: string | string[];
  scope?: string | string[];
  school?: string | string[];
  status?: string | string[];
  time?: string | string[];
  view?: string | string[];
  week?: string | string[];
  with?: string | string[];
};

type EventsUrlState = {
  audience: EventAudience;
  category: string | null;
  extra: EventListFilter[];
  month: string;
  searchQuery: string;
  schoolId: string;
  status: EventStatusFilter;
  time: EventTimeFilter;
  view: EventBrowseView;
  week: string;
};

type Translate = (key: string) => string;
type FormatTranslate = (
  key: string,
  values: Record<string, string | number>,
) => string;

const EVENTS_PAGE_SIZE = 40;
const CALENDAR_EVENT_LIMIT = 200;

export default async function EventsPage({
  searchParams,
}: {
  searchParams: Promise<EventsSearchParams>;
}) {
  const locale = await getCurrentLocale();
  const dictionary = getDictionary(locale);
  const t = (key: string) => translate(dictionary, key);
  const tf = (key: string, values: Record<string, string | number>) =>
    formatTranslation(dictionary, key, values);
  const params = await searchParams;
  const searchQuery = getSearchParam(params.q);
  const selectedCategory = parseActivityCategory(getSearchValue(params.category));
  const selectedTime = parseEventTime(getSearchParam(params.time));
  const selectedView = parseEventBrowseView(getSearchParam(params.view));
  const selectedWeek = parseWeekStart(getSearchParam(params.week), new Date());
  const selectedExtra = parseEventListFilters(getSearchParam(params.with));
  const page = getPageParam(params.page);
  const range = pageRange(page, EVENTS_PAGE_SIZE);
  const actor = await timeServer("events.query.actor", () => getCurrentEventActor());

  if (!actor) {
    redirect("/login");
  }
  if (!actor.profile && !actor.isPlatformAdmin) {
    redirect("/dashboard");
  }

  const supabase = await createClient();
  const admin = createAdminClient();
  const baseUrl = await getServerBaseUrl();
  const platformSchoolResult = actor.isPlatformAdmin
    ? await getPlatformEventSchools(supabase)
    : {
        errorCode: null,
        errorReference: null,
        schools: [] as PlatformSchoolOption[],
      };
  const platformSchools = platformSchoolResult.schools;
  const requestedSchoolId = getSearchParam(params.school);
  const selectedPlatformSchool = actor.isPlatformAdmin
    ? platformSchools.find((school) => school.id === requestedSchoolId) ??
      (platformSchools.length === 1 ? platformSchools[0] : null)
    : null;
  const profile: Profile = actor.profile ?? {
    id: actor.userId,
    role: "school_admin",
    school_id: selectedPlatformSchool?.id ?? "",
  };
  const isPlatformAdmin = actor.isPlatformAdmin;
  const isStaff = isPlatformAdmin || profile.role === "school_admin" || profile.role === "teacher";
  const calendarTimeZone = await getEventCalendarTimeZone(
    admin,
    selectedPlatformSchool?.id ?? profile.school_id,
  );
  const selectedMonth = parseCalendarMonth(
    getSearchParam(params.month),
    new Date(),
    calendarTimeZone,
  );
  // A day picked from the mini calendar or the home week strip: the list shows
  // just that day, past or upcoming.
  const selectedDay =
    selectedView === "list" ? parseCalendarDay(getSearchParam(params.day)) : null;
  const calendarRange =
    selectedView === "month"
      ? getMonthCalendarQueryRange(selectedMonth, calendarTimeZone)
      : selectedView === "week"
        ? getWeekQueryRange(selectedWeek)
        : selectedDay
          ? getDayQueryRange(selectedDay, calendarTimeZone)
          : null;
  // "This week" only narrows the list; the calendars and a picked day already
  // name their own dates.
  const weekRange =
    selectedExtra.includes("week") && !calendarRange
      ? getCurrentWeekRange(calendarTimeZone)
      : null;
  const selectedAudience = isPlatformAdmin
    ? "all"
    : parseEventAudience(
        getSearchValue(params.scope),
        getSearchValue(params.filter),
        profile.role,
      );
  const selectedStatus = isStaff
    ? isPlatformAdmin && !getSearchParam(params.status)
      ? "all"
      : parseEventStatus(getSearchParam(params.status))
    : "approved";
  const currentStudent = isPlatformAdmin ? null : await getCurrentStudent(admin, profile);
  const now = new Date().toISOString();
  const needsPartnerEvents = ["all", "partners", "registered"].includes(
    selectedAudience,
  );
  const [
    clubOptions,
    leaderClubOptions,
    registeredEventIds,
    currentStudentClubIds,
    connectedSchoolIds,
    responsibleStaffOptions,
  ] = await Promise.all([
    isStaff && profile.school_id
      ? getSchoolClubOptions(admin, profile.school_id)
      : Promise.resolve([]),
    !isPlatformAdmin && profile.role === "student"
      ? getLeaderClubOptions(admin, profile, currentStudent)
      : Promise.resolve([]),
    isPlatformAdmin ? Promise.resolve([]) : getCurrentStudentRegisteredEventIds(
      admin,
      profile,
      currentStudent,
    ),
    isPlatformAdmin ? Promise.resolve([]) : getCurrentStudentClubIds(admin, profile, currentStudent),
    !isPlatformAdmin && needsPartnerEvents
      ? getConnectedSchoolIds(admin, profile.school_id)
      : Promise.resolve([]),
    isStaff && profile.school_id
      ? isPlatformAdmin
        ? getPlatformEventStaff(supabase, profile.school_id)
        : getEligibleResponsibleStaff(admin, profile)
      : Promise.resolve([]),
  ]);
  const sharedEventIds = !isPlatformAdmin && needsPartnerEvents && connectedSchoolIds.length
    ? await getSharedEventIdsForSchool(admin, profile.school_id)
    : [];
  const categoryOptions = ACTIVITY_CATEGORIES;
  const categorySelectOptions = ACTIVITY_CATEGORIES.map((category) => ({
    label: categoryLabel(category, t),
    value: category,
  }));
  const createClubOptions = isStaff ? clubOptions : leaderClubOptions;
  const canCreate = isPlatformAdmin
    ? Boolean(selectedPlatformSchool)
    : isStaff || leaderClubOptions.length > 0;
  const { error: eventsError, events, hasNextPage } = await getFilteredEvents(
    // Teachers read through their own session, so row security shows them
    // approved activities plus the ones they run, not everything pending.
    isPlatformAdmin || profile.role === "teacher" ? supabase : admin,
    {
    audience: selectedAudience,
    connectedSchoolIds,
    currentStudentClubIds,
    profileId: profile.id,
    registeredEventIds,
    searchQuery,
    schoolId: profile.school_id,
    selectedCategory,
    selectedStatus,
    selectedTime,
    applyTimeFilter: shouldApplyEventTimeFilter(selectedView) && !selectedDay,
    sharedEventIds,
    isStaff,
    now,
    range,
    calendarRange,
    columnFilters: eventListColumnFilters(selectedExtra),
    weekRange,
    isPlatformAdmin,
    platformSchoolId: selectedPlatformSchool?.id ?? null,
    },
  );
  const eventsErrorReference = eventsError
    ? createServerErrorReference("EVT-LIST")
    : null;
  if (eventsError) {
    logServerError("events.query.filtered-events failed", eventsError, {
      operation: "event_list",
      platformAdmin: isPlatformAdmin,
      referenceId: eventsErrorReference,
      schemaError: isEventSchemaError(eventsError.code),
      schoolId: selectedPlatformSchool?.id ?? null,
    });
  }

  // The sidebar month card can be paged to any month (?cal=YYYY-MM); without
  // it, it shows the picked day's month, else this month.
  const todayMonth = currentCalendarMonth(new Date(), calendarTimeZone);
  const miniCalendarMonth = getSearchParam(params.cal)
    ? parseCalendarMonth(getSearchParam(params.cal), new Date(), calendarTimeZone)
    : selectedDay
      ? selectedDay.slice(0, 7)
      : todayMonth;
  const miniCalendarDays =
    selectedView === "list" && profile.school_id
      ? await getMiniCalendarDays(
          supabase,
          profile.school_id,
          miniCalendarMonth,
          calendarTimeZone,
          isStaff,
        )
      : [];
  const advisedClubIds =
    !isPlatformAdmin && profile.role === "teacher" ? await getAdvisedClubIds(profile.id) : new Set<string>();
  const eventIds = events.map((event) => event.id);
  const [
    attendeeRows,
    currentStudentAttendees,
    eventShares,
    responsibleStaffProfiles,
  ] = await Promise.all([
    eventIds.length
      ? getEventAttendeeCountRows(isPlatformAdmin ? supabase : admin, eventIds)
      : Promise.resolve([]),
    eventIds.length
      ? getCurrentStudentEventAttendees(
          admin,
          eventIds,
          profile,
          currentStudent,
        )
      : Promise.resolve([]),
    eventIds.length
      ? getEventShares(isPlatformAdmin ? supabase : admin, eventIds)
      : Promise.resolve([]),
    events.length
      ? getResponsibleStaffProfiles(admin, events)
      : Promise.resolve([]),
  ]);
  const attendeeCounts = countActiveAttendees(attendeeRows);
  const currentStudentRegistrationByEventId = mapCurrentStudentRegistrations(
    currentStudentAttendees,
  );
  const linkedClubIds = Array.from(
    new Set(
      events
        .map((event) => event.club_id)
        .filter((clubId): clubId is string => Boolean(clubId)),
    ),
  );
  const ownerSchoolIds = Array.from(
    new Set(
      events
        .map((event) => event.school_id)
        .filter((schoolId) => isPlatformAdmin || schoolId !== profile.school_id),
    ),
  );
  // One round trip for club names and school names (the user's own school
  // included, for the page subtitle) instead of three in a row.
  const [linkedClubs, ownerSchools] = await Promise.all([
    linkedClubIds.length
      ? getClubsById(admin, isPlatformAdmin ? null : profile.school_id, linkedClubIds)
      : Promise.resolve([]),
    getSchoolsById(admin, Array.from(new Set([...ownerSchoolIds, profile.school_id]))),
  ]);
  const clubNameById = new Map(linkedClubs.map((club) => [club.id, club.name]));
  const schoolNameById = new Map(
    ownerSchools.map((school) => [school.id, school.name]),
  );
  const ownSchoolName = schoolNameById.get(profile.school_id) ?? "";
  const sharedSchoolIdsByEventId = mapSharedSchoolIds(eventShares);
  const responsibleStaffById = new Map(
    responsibleStaffProfiles.map((staff) => [staff.id, staff]),
  );
  const defaultAudience = isPlatformAdmin ? "all" : defaultEventAudience(profile.role);
  const hasResultFilters = Boolean(
    searchQuery ||
      selectedCategory ||
      selectedExtra.length ||
      selectedAudience !== defaultAudience ||
      selectedStatus !== "approved" ||
      isEventTimeFilterActive(selectedView, selectedTime),
  );
  const emptyTitle =
    selectedTime === "past"
      ? t("events.empty.noPastTitle")
      : t("events.empty.noUpcomingTitle");
  const eventBrowserItems: EventBrowserItem[] = events.map((event) => {
    const posterDate = formatCalendarDateBadge(
      event.starts_at,
      locale,
      calendarTimeZone,
    );
    const attendeeCount = attendeeCounts.get(event.id) ?? 0;
    const isFull =
      event.capacity !== null &&
      attendeeCount >= event.capacity;
    const registrationStatus = currentStudentRegistrationByEventId.get(
      event.id,
    );
    const permissionStatus = registrationStatus?.permission_status;
    const isOwnSchoolEvent = event.school_id === profile.school_id;
    const canManageEvent =
      isPlatformAdmin ||
      (isStaff &&
        isOwnSchoolEvent &&
        (profile.role !== "teacher" || teacherRunsEvent(profile.id, event, advisedClubIds)));
    const isMyClubEvent = Boolean(
      event.club_id && currentStudentClubIds.includes(event.club_id),
    );
    const sharedSchoolIds =
      isOwnSchoolEvent
        ? sharedSchoolIdsByEventId.get(event.id) ?? []
        : sharedEventIds.includes(event.id)
          ? [profile.school_id]
          : [];
    const clubName = event.club_id
      ? clubNameById.get(event.club_id) ?? t("events.fallback.clubEvent")
      : null;
    const ownerSchoolName = !isPlatformAdmin && isOwnSchoolEvent
      ? t("events.card.mySchool")
      : schoolNameById.get(event.school_id) ??
        t("events.fallback.connectedSchool");
    const registrationStateLabel = currentStudent
      ? registrationStatus?.status === "attended"
        ? t("events.registration.checkedIn")
        : registrationStatus?.status === "registered"
          ? t("events.registration.youAreRegistered")
          : canCurrentStudentRegister(event, profile.school_id)
            ? t("events.registration.notJoined")
            : t("events.registration.unavailable")
      : null;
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
      baseUrl,
    );
    const responsibleStaff = event.responsible_staff_id
      ? responsibleStaffById.get(event.responsible_staff_id)
      : null;

    return {
      accessibilityLabel:
        event.accessibility_notes ??
        t("events.decisionInfo.accessibilityNotProvided"),
      attendeeCount,
      canRegister: canCurrentStudentRegister(event, profile.school_id),
      canManageEvent,
      calendarDownloadUrl: calendarLinks.calendarDownloadUrl,
      capacity: event.capacity,
      categoryLabel: event.category ? categoryLabel(event.category, t) : null,
      categoryValue: event.category,
      costLabel: formatEventCost({
        costAmount: event.cost_amount,
        costCurrency: event.cost_currency,
        costType: event.cost_type,
      }, locale, {
        free: t("events.practicalDetails.free"),
        notSpecified: t("events.practicalDetails.costNotSpecified"),
        variable: t("events.practicalDetails.variableCost"),
      }),
      costNotes: event.cost_notes,
      costType: event.cost_type,
      dateBadgeLabel: formatDate(event.starts_at, locale),
      dayKey: formatDayKey(event.starts_at, calendarTimeZone),
      dayLabel: formatTimelineDay(event.starts_at, locale, calendarTimeZone),
      weekdayLabel: formatWeekdayLong(event.starts_at, locale, calendarTimeZone),
      timeRangeLabel: `${formatTime(event.starts_at, locale, calendarTimeZone)} \u2013 ${formatTime(
        event.ends_at,
        locale,
        calendarTimeZone,
      )}`,
      dateTimeLabel: `${formatDateTime(event.starts_at, locale)} - ${formatTime(
        event.ends_at,
        locale,
      )}`,
      description: event.description,
      eligibilityLabel:
        event.eligibility_notes ?? t("events.decisionInfo.eligibilityNotSpecified"),
      expectedCommitmentLabel:
        event.expected_commitment ??
        t("events.practicalDetails.commitmentNotSpecified"),
      endsAt: event.ends_at,
      hasCurrentStudent: Boolean(currentStudent),
      hasEligibilityInfo: Boolean(event.eligibility_notes),
      hostName: clubName ?? ownerSchoolName,
      googleCalendarUrl: calendarLinks.googleCalendarUrl,
      id: event.id,
      isFull,
      isMyClubEvent,
      isOwnSchoolEvent,
      isPartnerEvent: !isOwnSchoolEvent,
      isStaff,
      location: event.location,
      experienceLabel: experienceLevelLabel(event.experience_level, t),
      experienceLevel: event.experience_level,
      permissionNote: event.permission_note,
      permissionRequired: event.permission_required,
      permissionStatusLabel: event.permission_required
        ? currentStudent && registrationStatus
          ? permissionLabel(permissionStatus, t)
          : t("events.permission.required")
        : t("events.permission.notRequired"),
      registrationStateLabel,
      registrationStatus: registrationStatus?.status ?? null,
      posterDay: posterDate.day,
      posterMonth: posterDate.month,
      posterUrl: event.poster_path
        ? getEventPosterDeliveryUrl(event.id, event.poster_path)
        : null,
      remainingSpaces:
        event.capacity === null
          ? null
          : Math.max(event.capacity - attendeeCount, 0),
      riskLabel: riskLabel(event.risk_level, t),
      riskLevel: event.risk_level,
      cancellationNotice: event.cancellation_notice,
      responsibleAdultLabel: responsibleStaff?.status === "active"
        ? `${responsibleStaff.full_name} (${staffRoleLabel(responsibleStaff.role, t)})`
        : t("events.decisionInfo.responsibleNotSpecified"),
      requiredMaterialsLabel:
        event.required_materials ??
        t("events.practicalDetails.materialsNotSpecified"),
      sharedLabel: sharingLabel(event, sharedSchoolIds, t, tf),
      schoolName: ownerSchoolName,
      startsAt: event.starts_at,
      status: event.status,
      statusLabel: eventStatusLabel(event.status, t),
      title: event.title,
      visualInitials: getInitials(clubName ?? ownerSchoolName ?? event.title),
    };
  });
  const myEventItems = eventBrowserItems.filter(
    (item) =>
      item.registrationStatus === "registered" ||
      item.registrationStatus === "attended",
  );
  const eventCategoryCounts = Array.from(
    eventBrowserItems.reduce((counts, item) => {
      if (item.categoryValue) {
        counts.set(item.categoryValue, (counts.get(item.categoryValue) ?? 0) + 1);
      }
      return counts;
    }, new Map<string, number>()),
  )
    .map(([category, count]) => ({ category, count }))
    .sort((left, right) => right.count - left.count)
    .slice(0, 6);
  const eventBrowserLabels: EventBrowserLabels = {
    ...getEventQuickViewLabels(t),
    goingCount: t("events.list.goingCount"),
    join: t("dashboard.home.join"),
    moreActions: t("common.moreActions"),
    openEvent: t("dashboard.home.openEvent"),
    spotsLeft: t("dashboard.home.spotsLeft"),
    myClub: t("events.filters.myClubEvents"),
    noPoster: t("events.poster.noPoster"),
    partnerSchool: t("events.filters.partnerSchool"),
    posterAlt: t("events.poster.alt"),
    registered: t("events.filters.registered"),
  };
  const eventCalendarLabels: EventCalendarLabels = {
    ...eventBrowserLabels,
    calendar: t("events.calendar.title"),
    moreCount: t("events.calendar.moreCount"),
    nextMonth: t("events.calendar.nextMonth"),
    myClub: t("events.filters.myClubEvents"),
    noEventsOnDate: hasResultFilters
      ? t("events.calendar.noMatchingEventsOnDate")
      : t("events.calendar.noEventsOnDate"),
    partnerSchool: t("events.filters.partnerSchool"),
    previousMonth: t("events.calendar.previousMonth"),
    schoolCalendar: t("events.calendar.schoolCalendar"),
    selectedDate: t("events.calendar.selectedDate"),
    today: t("events.calendar.today"),
  };
  const eventWeekLabels: EventWeekLabels = {
    ...eventBrowserLabels,
    nextWeek: t("events.week.nextWeek"),
    noEventsOnDay: t("events.week.noEventsOnDay"),
    noEventsThisWeek: t("events.week.noEventsThisWeek"),
    previousWeek: t("events.week.previousWeek"),
    today: t("events.calendar.today"),
    weekView: t("events.week.title"),
  };
  const filterUrlState: EventsUrlState = {
    audience: selectedAudience,
    category: selectedCategory,
    extra: selectedExtra,
    month: selectedMonth,
    searchQuery,
    schoolId: selectedPlatformSchool?.id ?? "",
    status: selectedStatus,
    time: selectedTime,
    view: selectedView,
    week: selectedWeek,
  };
  const activeFilters = getActiveEventFilters(
    filterUrlState,
    defaultAudience,
    isStaff,
    t,
  );

  return (
    <div className="cl-page">
      <PageHead
        action={
          canCreate ? (
            <FormSectionToggleButton targetId="create-event">
              {t("events.actions.create")}
            </FormSectionToggleButton>
          ) : undefined
        }
        subtitle={tf(isStaff ? "events.list.subtitleStaff" : "events.list.subtitle", {
          count: events.length,
          mine: myEventItems.length,
          school: ownSchoolName,
        })}
        title={t("events.title")}
      />
      <PageTip page="events" />

      {isPlatformAdmin ? (
        <section className="section-card section-card-padded min-w-0">
          <p className="page-eyebrow">{t("events.platform.mode")}</p>
          <h2 className="section-title mt-1">{t("events.platform.schoolContext")}</h2>
          <p className="mt-2 max-w-2xl text-sm text-slate-600">
            {t("events.platform.description")}
          </p>
          <form action="/events" className="mt-3 flex max-w-2xl flex-col gap-3 sm:flex-row sm:items-end">
            <label className="flex min-w-0 flex-1 flex-col gap-2 text-sm font-semibold text-slate-800">
              {t("events.platform.school")}
              <select
                className="h-11 max-w-full cursor-pointer rounded-md border bg-white px-3 text-base"
                defaultValue={selectedPlatformSchool?.id ?? ""}
                name="school"
              >
                <option value="">{t("events.platform.allSchools")}</option>
                {platformSchools.map((school) => (
                  <option key={school.id} value={school.id}>
                    {school.name}
                  </option>
                ))}
              </select>
            </label>
            <button className="btn btn-secondary min-h-11" type="submit">
              {t("common.open")}
            </button>
          </form>
          <p className="mt-3 break-words text-sm font-semibold text-slate-700">
            {selectedPlatformSchool
              ? tf("events.platform.selectedSchool", {
                  school: selectedPlatformSchool.name,
                })
              : t("events.platform.globalResults")}
          </p>
          {platformSchoolResult.errorCode ? (
            <div className="error-box mt-3" role="alert">
              {tf("events.errors.loadUnavailableWithReference", {
                reference:
                  platformSchoolResult.errorReference ?? "EVT-SCHOOLS",
              })}
            </div>
          ) : null}
        </section>
      ) : null}

      {canCreate ? (
        <CollapsibleFormSection
          collapsedSummary={false}
          description={
            isStaff
              ? t("events.create.staffDescription")
              : t("events.create.leaderDescription")
          }
          hideLabel={t("common.close")}
          id="create-event"
          showLabel={t("common.showForm")}
          title={t("events.actions.create")}
        >
          <CreateEventForm
            canCreate={canCreate}
            categories={categorySelectOptions}
            clubs={createClubOptions}
            defaultResponsibleStaffId={isStaff && !isPlatformAdmin ? profile.id : null}
            isStaff={isStaff}
            locale={locale}
            platformSchool={selectedPlatformSchool}
            posterLabels={getEventPosterLabels(t)}
            labels={{
              accessibilityGuidance: t(
                "events.decisionInfo.accessibilityGuidance",
              ),
              accessibilityInformation: t(
                "events.decisionInfo.accessibilityInformation",
              ),
              accessibilityPlaceholder: t(
                "events.decisionInfo.accessibilityPlaceholder",
              ),
              accessibleWashroom: t("events.presets.accessibleWashroom"),
              allStudents: t("events.presets.allStudents"),
              back: t("common.back"),
              basics: t("events.formSteps.basics"),
              beginnerFriendly: t("events.experience.beginnerFriendly"),
              clubMembers: t("events.presets.clubMembers"),
              commitment: t("events.practicalDetails.expectedCommitment"),
              commitmentPlaceholder: t(
                "events.practicalDetails.commitmentPlaceholder",
              ),
              continue: t("common.continue"),
              cost: t("events.practicalDetails.cost"),
              costAmount: t("events.practicalDetails.amount"),
              costCurrency: t("events.practicalDetails.currency"),
              costFree: t("events.practicalDetails.free"),
              costNotes: t("events.practicalDetails.costNotes"),
              costNotesPlaceholder: t(
                "events.practicalDetails.costNotesPlaceholder",
              ),
              costNotSpecified: t(
                "events.practicalDetails.costNotSpecified",
              ),
              costPaid: t("events.practicalDetails.paid"),
              costVariable: t("events.practicalDetails.variableCost"),
              category: t("events.form.category"),
              club: t("events.form.club"),
              createApproved: t("events.actions.createApproved"),
              creating: t("events.actions.creating"),
              custom: t("common.custom"),
              dateTime: t("events.formGroups.dateTime"),
              dateRequired: t("events.validation.dateRequired"),
              description: t("events.form.description"),
              detailsCompleted: t("events.completeness.detailsCompleted"),
              device: t("events.presets.device"),
              duration30: t("events.form.duration30"),
              duration60: t("events.form.duration60"),
              duration90: t("events.form.duration90"),
              duration120: t("events.form.duration120"),
              endTime: t("events.form.endTime"),
              endTimeRequired: t("events.validation.endTimeRequired"),
              eventDate: t("events.form.eventDate"),
              eventTimePreview: t("events.form.eventTimePreview"),
              eligibility: t("events.decisionInfo.eligibility"),
              eligibilityPlaceholder: t(
                "events.decisionInfo.eligibilityPlaceholder",
              ),
              experienceLevel: t("events.decisionInfo.experienceLevel"),
              fullTerm: t("events.presets.fullTerm"),
              goBackAndComplete: t(
                "events.completeness.goBackAndComplete",
              ),
              leaderClubRequired: t("events.errors.leaderClubRequired"),
              leaderNeedsClub: t("events.create.leaderNeedsClub"),
              location: t("events.form.location"),
              locationRequired: t("events.errors.locationRequired"),
              listingCompleteness: t(
                "events.completeness.listingCompleteness",
              ),
              maxParticipants: t("events.form.maxParticipants"),
              maxParticipantsPositive: t(
                "events.errors.maxParticipantsPositive",
              ),
              materials: t("events.practicalDetails.requiredMaterials"),
              materialsPlaceholder: t(
                "events.practicalDetails.materialsPlaceholder",
              ),
              missingInformation: t(
                "events.completeness.missingInformation",
              ),
              no: t("common.no"),
              noCategory: t("events.form.noCategory"),
              needsMoreDetails: t(
                "events.completeness.needsMoreDetails",
              ),
              notebookAndPen: t("events.presets.notebookAndPen"),
              notSpecified: t("common.notSpecified"),
              nothingRequired: t("events.practicalDetails.nothingRequired"),
              oneTime: t("events.presets.oneTime"),
              paidCostRequired: t("events.errors.paidCostRequired"),
              participation: t("events.formSteps.participation"),
              permissionNote: t("events.form.permissionNote"),
              permissionNotePlaceholder: t(
                "events.form.permissionNotePlaceholder",
              ),
              permissionRequired: t("events.form.permissionRequired"),
              creatingForSchool: selectedPlatformSchool
                ? tf("events.platform.creatingForSchool", {
                    school: selectedPlatformSchool.name,
                  })
                : "",
              riskHigh: t("events.risk.high"),
              riskLevel: t("events.form.riskLevel"),
              riskLow: t("events.risk.low"),
              riskMedium: t("events.risk.medium"),
              quickDuration: t("events.form.quickDuration"),
              priorExperienceRecommended: t(
                "events.experience.priorExperienceRecommended",
              ),
              publishAnyway: t("events.completeness.publishAnyway"),
              quietEnvironment: t("events.presets.quietEnvironment"),
              responsibleAdult: t("events.decisionInfo.responsibleAdult"),
              responsibleAdultHelp: t(
                "events.decisionInfo.responsibleAdultHelp",
              ),
              responsibleAdultReviewHelp: t(
                "events.decisionInfo.responsibleAdultReviewHelp",
              ),
              readyToPublish: t(
                "events.completeness.readyToPublish",
              ),
              review: t("events.formSteps.review"),
              schoolWideEvent: t("events.form.schoolWideEvent"),
              safetyPermissions: t("events.formGroups.safetyPermissions"),
              scheduleChangeNotice: t(
                "events.supervisionSchedule.scheduleChangeNotice",
              ),
              scheduleNoticeGuidance: t(
                "events.supervisionSchedule.scheduleNoticeGuidance",
              ),
              scheduleNoticePlaceholder: t(
                "events.supervisionSchedule.scheduleNoticePlaceholder",
              ),
              startTime: t("events.form.startTime"),
              startTimeRequired: t("events.validation.startTimeRequired"),
              seatingAvailable: t("events.presets.seatingAvailable"),
              specificGrades: t("events.presets.specificGrades"),
              sportswear: t("events.presets.sportswear"),
              submitForApproval: t("events.actions.submitForApproval"),
              submitProposalAnyway: t(
                "events.completeness.submitProposalAnyway",
              ),
              submitting: t("events.actions.submitting"),
              timeOrder: t("events.validation.timeOrder"),
              timePreviewEmpty: t("events.form.timePreviewEmpty"),
              timezoneHelper: t("events.form.timezoneHelper"),
              title: t("events.form.title"),
              titleRequired: t("events.errors.titleRequired"),
              twiceWeekly: t("events.presets.twiceWeekly"),
              variableCostNotesRequired: t(
                "events.errors.variableCostNotesRequired",
              ),
              weekly: t("events.presets.weekly"),
              wheelchairAccessibleLocation: t(
                "events.presets.wheelchairAccessibleLocation",
              ),
              yes: t("common.yes"),
            }}
            staffOptions={responsibleStaffOptions.map((staff) => ({
              id: staff.id,
              label: `${staff.full_name} (${staffRoleLabel(staff.role, t)})`,
            }))}
          />
        </CollapsibleFormSection>
      ) : null}

      <EventsChipBar
        categoryLinks={[
          {
            active: !selectedCategory,
            href: buildEventsHref({ ...filterUrlState, category: null }),
            label: t("filters.all"),
          },
          ...categoryOptions.map((category) => ({
            active: selectedCategory === category,
            category,
            href: buildEventsHref({ ...filterUrlState, category }),
            label: categoryLabel(category, t),
          })),
        ]}
        extraLabel={t("events.list.extraFilters")}
        extraLinks={[
          ...(isStaff
            ? []
            : [
                {
                  active: selectedAudience === "my-clubs",
                  href: buildEventsHref({
                    ...filterUrlState,
                    audience: selectedAudience === "my-clubs" ? defaultAudience : "my-clubs",
                  }),
                  label: t("events.filters.myClubEvents"),
                },
              ]),
          ...EVENT_LIST_FILTERS.filter(
            (filter) => filter !== "week" || selectedView === "list",
          ).map((filter) => ({
            active: selectedExtra.includes(filter),
            href: buildEventsHref({
              ...filterUrlState,
              extra: toggleEventListFilter(selectedExtra, filter),
            }),
            label: eventListFilterLabel(filter, t),
          })),
        ]}
        label={t("filters.filter")}
        menuItems={buildEventsMenu(filterUrlState, isStaff, isPlatformAdmin, platformSchools, t)}
        menuLabel={t("events.list.moreFilters")}
        timeLinks={[
          {
            active: selectedTime === "upcoming" && selectedAudience !== "registered",
            href: buildEventsHref({ ...filterUrlState, audience: defaultAudience, time: "upcoming" }),
            label: t("filters.upcoming"),
          },
          ...(isStaff
            ? []
            : [
                {
                  active: selectedAudience === "registered",
                  href: buildEventsHref({ ...filterUrlState, audience: "registered", time: "upcoming" }),
                  label: t("events.list.myEvents"),
                },
              ]),
          {
            active: selectedTime === "past" && selectedAudience !== "registered",
            href: buildEventsHref({ ...filterUrlState, audience: defaultAudience, time: "past" }),
            label: t("filters.past"),
          },
        ]}
      />

      <div className="cl-split">
        <div className="cl-main">
          <EventsSearch
            activeFilters={activeFilters}
            clearLabel={t("filters.clear")}
            hidden={{
              category: filterUrlState.category ?? "",
              month: filterUrlState.view === "month" ? filterUrlState.month : "",
              school: filterUrlState.schoolId,
              scope: filterUrlState.audience,
              status: filterUrlState.status,
              time: filterUrlState.time,
              view: filterUrlState.view === "list" ? "" : filterUrlState.view,
              week: filterUrlState.view === "week" ? filterUrlState.week : "",
              with: filterUrlState.extra.join(","),
            }}
            label={t("filters.searchEvents")}
            placeholder={t("events.list.searchPlaceholder")}
            searchQuery={searchQuery}
          />
          {profile.role === "student" && !currentStudent ? (
            <p className="notice-box notice-warning">
              {t("events.student.noRosterWarning")}
            </p>
          ) : null}
          <div className="min-w-0">
          {selectedDay ? (
            <div className="cl-dayfilter" role="status">
              <b>{tf("events.list.dayHeading", { date: dayTitle(selectedDay, calendarTimeZone, locale) })}</b>
              <Link href={eventsDayHref(null, params)} prefetch={false}>
                {t("events.list.showAllDays")}
              </Link>
            </div>
          ) : null}
          {eventsError ? (
            <div className="p-4">
              <div className="error-box" role="alert">
                {tf("events.errors.loadUnavailableWithReference", {
                  reference: eventsErrorReference ?? "EVT-LIST",
                })}
              </div>
            </div>
          ) : selectedView === "month" ? (
            <EventCalendar
              items={eventBrowserItems}
              key={selectedMonth}
              labels={eventCalendarLabels}
              locale={locale}
              month={selectedMonth}
              timeZone={calendarTimeZone}
              navigation={{
                nextHref: buildEventsMonthHref(
                  filterUrlState,
                  offsetCalendarMonth(selectedMonth, 1),
                ),
                previousHref: buildEventsMonthHref(
                  filterUrlState,
                  offsetCalendarMonth(selectedMonth, -1),
                ),
                todayHref: buildEventsMonthHref(
                  filterUrlState,
                  currentCalendarMonth(new Date(), calendarTimeZone),
                ),
                todayMonth: currentCalendarMonth(new Date(), calendarTimeZone),
              }}
            />
          ) : selectedView === "week" ? (
            <EventWeekCalendar
              items={eventBrowserItems}
              key={selectedWeek}
              labels={eventWeekLabels}
              locale={locale}
              navigation={{
                nextHref: buildEventsWeekHref(
                  filterUrlState,
                  offsetWeek(selectedWeek, 7),
                ),
                previousHref: buildEventsWeekHref(
                  filterUrlState,
                  offsetWeek(selectedWeek, -7),
                ),
                todayHref: buildEventsWeekHref(
                  filterUrlState,
                  currentWeekStart(new Date()),
                ),
                todayWeek: currentWeekStart(new Date()),
              }}
              weekStart={selectedWeek}
            />
          ) : selectedDay && !events.length ? (
            <p className="cl-dayempty">{t("events.list.dayEmpty")}</p>
          ) : events.length ? (
            <EventBrowser
              items={eventBrowserItems}
              labels={eventBrowserLabels}
            />
          ) : hasResultFilters ? (
            <div className="p-4">
              <NoResultsState
                clearHref="/events"
                clearLabel={t("filters.clear")}
                description={t("filters.noResultsDescription")}
                title={t("filters.noResults")}
              />
            </div>
          ) : (
            <div className="p-4">
              <EmptyState
                action={
                  !canCreate ? (
                    <HeaderActionLink href="/events" variant="secondary">
                      {t("events.actions.resetFilters")}
                    </HeaderActionLink>
                  ) : undefined
                }
                description={
                  canCreate
                    ? t("events.empty.staffDescription")
                    : t("events.empty.studentDescription")
                }
                title={emptyTitle}
              />
            </div>
          )}
          {selectedView === "list" &&
          !eventsError &&
          (events.length > 0 || page > 1) ? (
            <PaginationControls
              getHref={(nextPage) => eventsPageHref(nextPage, params)}
              hasNextPage={hasNextPage}
              labels={{
                next: t("common.next"),
                page: tf("common.pageNumber", { number: page }),
                previous: t("common.previous"),
              }}
              page={page}
            />
          ) : null}
          </div>
        </div>

        <aside className="cl-side">
          <Widget
            action={
              <MiniCalendarNav
                labels={{
                  next: t("events.calendar.nextMonth"),
                  previous: t("events.calendar.previousMonth"),
                  today: t("events.calendar.today"),
                }}
                month={miniCalendarMonth}
                monthHref={(month) =>
                  eventsMiniCalendarHref(month === todayMonth ? null : month, params)
                }
                todayMonth={todayMonth}
              />
            }
            title={monthTitle(miniCalendarMonth, locale)}
          >
            <MiniCalendar
              dayHref={(dayKey) => eventsDayHref(dayKey === selectedDay ? null : dayKey, params)}
              eventDays={miniCalendarDays}
              locale={locale}
              month={miniCalendarMonth}
              selectedDay={selectedDay}
              timeZone={calendarTimeZone}
            />
          </Widget>
          {!isStaff ? (
            <Widget title={t("events.list.yourEvents")}>
              {myEventItems.length ? (
                <div className="-my-1 flex flex-col">
                  {myEventItems.slice(0, 5).map((item) => (
                    <Link
                      className="flex items-center gap-3 rounded-lg py-1.5 hover:bg-[var(--cl-hover)]"
                      href={`/events/${item.id}`}
                      key={item.id}
                      prefetch={false}
                    >
                      <span className="w-10 flex-none text-center">
                        <span className="block text-[11px] font-semibold uppercase text-[var(--muted)]">
                          {item.posterMonth}
                        </span>
                        <b className="block text-base leading-tight">{item.posterDay}</b>
                      </span>
                      <span className="cl-grow">
                        <span className="cl-row-title text-sm">{item.title}</span>
                        <span className="cl-row-sub text-[13px]">{item.timeRangeLabel}</span>
                      </span>
                    </Link>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-[var(--muted)]">{t("events.list.nothingYet")}</p>
              )}
            </Widget>
          ) : null}
          {eventCategoryCounts.length ? (
            <Widget title={t("events.list.byCategory")}>
              {eventCategoryCounts.map((item) => (
                <div className="cl-goal" key={item.category}>
                  <div>
                    <span>{categoryLabel(item.category, t)}</span>
                    <b>{item.count}</b>
                  </div>
                  <div
                    className="cl-bar"
                    style={{ "--c": categoryColor(item.category) } as CSSProperties}
                  >
                    <i style={{ width: `${(item.count / eventCategoryCounts[0].count) * 100}%` }} />
                  </div>
                </div>
              ))}
            </Widget>
          ) : null}
        </aside>
      </div>
    </div>
  );
}

function buildEventsMonthHref(
  state: EventsUrlState,
  month: string,
) {
  return buildEventsHref({ ...state, month, view: "month" });
}

function buildEventsWeekHref(state: EventsUrlState, week: string) {
  return buildEventsHref({ ...state, view: "week", week });
}

function riskLabel(riskLevel: Event["risk_level"], t: Translate) {
  if (riskLevel === "high") {
    return t("events.risk.high");
  }

  return riskLevel === "medium"
    ? t("events.risk.medium")
    : t("events.risk.low");
}

function eventStatusLabel(status: string, t: Translate) {
  if (status === "all") {
    return t("filters.all");
  }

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

function canCurrentStudentRegister(event: Event, userSchoolId: string) {
  return (
    event.school_id === userSchoolId ||
    event.allow_connected_school_registration
  );
}

function sharingLabel(
  event: Event,
  sharedSchoolIds: string[],
  t: Translate,
  tf: FormatTranslate,
) {
  if (!sharedSchoolIds.length) {
    return t("events.sharing.internalOnly");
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

async function getFilteredEvents(
  client: SupabaseClient,
  {
    applyTimeFilter,
    audience,
    calendarRange,
    columnFilters,
    connectedSchoolIds,
    currentStudentClubIds,
    isStaff,
    isPlatformAdmin,
    now,
    profileId,
    registeredEventIds,
    searchQuery,
    schoolId,
    platformSchoolId,
    selectedCategory,
    selectedStatus,
    selectedTime,
    sharedEventIds,
    range,
    weekRange,
  }: {
    applyTimeFilter: boolean;
    audience: EventAudience;
    calendarRange: { from: string; to: string } | null;
    columnFilters: ReturnType<typeof eventListColumnFilters>;
    connectedSchoolIds: string[];
    currentStudentClubIds: string[];
    isStaff: boolean;
    isPlatformAdmin: boolean;
    now: string;
    profileId: string;
    registeredEventIds: string[];
    searchQuery: string;
    schoolId: string;
    platformSchoolId: string | null;
    selectedCategory: string | null;
    selectedStatus: EventStatusFilter;
    selectedTime: EventTimeFilter;
    sharedEventIds: string[];
    range: { from: number; to: number };
    weekRange: { from: string; to: string } | null;
  },
) {
  if (audience === "registered" && registeredEventIds.length === 0) {
    return { error: null, events: [], hasNextPage: false };
  }

  if (audience === "my-clubs" && currentStudentClubIds.length === 0) {
    return { error: null, events: [], hasNextPage: false };
  }

  if (audience === "partners" && !hasPartnerEvents(connectedSchoolIds, sharedEventIds)) {
    return { error: null, events: [], hasNextPage: false };
  }

  let query = client
    .from("events")
    .select(EVENT_QUICK_VIEW_SELECT);

  if (isPlatformAdmin) {
    if (platformSchoolId) {
      query = query.eq("school_id", platformSchoolId);
    }
  } else if (audience === "partners") {
    query = query.in("id", sharedEventIds).in("school_id", connectedSchoolIds);
  } else if (audience === "all" || audience === "registered") {
    query = hasPartnerEvents(connectedSchoolIds, sharedEventIds)
      ? query.or(
          [
            `school_id.eq.${schoolId}`,
            `and(school_id.in.(${connectedSchoolIds.join(",")}),id.in.(${sharedEventIds.join(",")}),status.eq.approved)`,
          ].join(","),
        )
      : query.eq("school_id", schoolId);
  } else {
    query = query.eq("school_id", schoolId);
  }

  if (!isStaff || (!isPlatformAdmin && audience === "partners")) {
    query = query.eq("status", "approved");
  } else if (selectedStatus !== "all") {
    query = query.eq("status", selectedStatus);
  }

  if (applyTimeFilter) {
    query =
      selectedTime === "past"
        ? query.lt("starts_at", now)
        : query.gte("starts_at", now);
  }

  if (calendarRange) {
    query = query
      .gte("starts_at", calendarRange.from)
      .lt("starts_at", calendarRange.to);
  }

  if (weekRange) {
    query = query
      .gte("starts_at", weekRange.from)
      .lt("starts_at", weekRange.to);
  }

  for (const [column, value] of columnFilters) {
    query = query.eq(column, value);
  }

  if (audience === "registered") {
    query = query.in("id", registeredEventIds);
  }

  if (audience === "my-clubs") {
    query = query.in("club_id", currentStudentClubIds);
  }

  if (!isPlatformAdmin && audience === "created") {
    query = query.eq("created_by_profile_id", profileId);
  }

  if (selectedCategory) {
    query = query.eq("category", selectedCategory);
  }

  if (searchQuery) {
    query = query.ilike("title", `%${searchQuery}%`);
  }

  const { data: events, error } = await timeServer(
    calendarRange
      ? "events.query.calendar-range-events"
      : "events.query.filtered-events",
    () => {
      const orderedQuery = query.order("starts_at", {
        ascending: !applyTimeFilter || selectedTime !== "past",
      });

      return calendarRange
        ? orderedQuery.limit(CALENDAR_EVENT_LIMIT).returns<Event[]>()
        : orderedQuery.range(range.from, range.to).returns<Event[]>();
    },
  );
  const page = calendarRange
    ? { hasNextPage: false, rows: events ?? [] }
    : pageRows(events, EVENTS_PAGE_SIZE);

  return { error, events: page.rows, hasNextPage: page.hasNextPage };
}

async function getCurrentStudent(
  admin: ReturnType<typeof createAdminClient>,
  profile: Profile,
) {
  if (profile.role !== "student") {
    return null;
  }

  const { data: student } = await timeServer("events.query.current-student", () =>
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

async function getSchoolClubOptions(
  admin: ReturnType<typeof createAdminClient>,
  schoolId: string,
) {
  const { data: clubs } = await timeServer(
    "events.query.school-club-options",
    () =>
      admin
        .from("clubs")
        .select("id, name")
        .eq("school_id", schoolId)
        .eq("status", "active")
        .order("name", { ascending: true })
        .returns<ClubOption[]>(),
  );

  return clubs ?? [];
}

async function getConnectedSchoolIds(
  admin: ReturnType<typeof createAdminClient>,
  schoolId: string,
) {
  const { data: connections } = await timeServer(
    "events.query.connected-school-ids",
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

async function getSharedEventIdsForSchool(
  admin: ReturnType<typeof createAdminClient>,
  schoolId: string,
) {
  const { data: shares } = await timeServer(
    "events.query.shared-event-ids",
    () =>
      admin
        .from("event_school_shares")
        .select("event_id")
        .eq("school_id", schoolId)
        .returns<Array<{ event_id: string }>>(),
  );

  return (shares ?? []).map((share) => share.event_id);
}

async function getClubsById(
  admin: ReturnType<typeof createAdminClient>,
  schoolId: string | null,
  clubIds: string[],
) {
  let query = admin.from("clubs").select("id, name").in("id", clubIds);

  if (schoolId) {
    query = query.eq("school_id", schoolId);
  }

  const { data: clubs } = await timeServer("events.query.clubs-by-id", () =>
    query.returns<ClubOption[]>(),
  );

  return clubs ?? [];
}

async function getPlatformEventSchools(supabase: Awaited<ReturnType<typeof createClient>>) {
  const { data, error } = await timeServer("events.query.platform-schools", () =>
    supabase.rpc("get_platform_event_school_options"),
  );

  if (error) {
    const errorReference = createServerErrorReference("EVT-SCHOOLS");
    logServerError("events.query.platform-schools failed", error, {
      operation: "platform_event_schools",
      referenceId: errorReference,
      schemaError: isEventSchemaError(error.code),
    });
    return {
      errorCode: error.code,
      errorReference,
      schools: [] as PlatformSchoolOption[],
    };
  }

  return {
    errorCode: null,
    errorReference: null,
    schools: (data ?? []) as PlatformSchoolOption[],
  };
}

async function getPlatformEventStaff(
  supabase: Awaited<ReturnType<typeof createClient>>,
  schoolId: string,
) {
  const { data, error } = await timeServer("events.query.platform-staff", () =>
    supabase.rpc("get_platform_event_staff_options", {
      target_school_id: schoolId,
    }),
  );

  if (error) {
    console.error("events.query.platform-staff failed", { code: error.code, schoolId });
    return [];
  }

  return (data ?? []) as ResponsibleStaffProfile[];
}

async function getSchoolsById(
  admin: ReturnType<typeof createAdminClient>,
  schoolIds: string[],
) {
  const { data: schools } = await timeServer("events.query.schools-by-id", () =>
    admin
      .from("schools")
      .select("id, name")
      .in("id", schoolIds)
      .returns<SchoolOption[]>(),
  );

  return schools ?? [];
}

async function getEventCalendarTimeZone(
  admin: ReturnType<typeof createAdminClient>,
  schoolId: string,
) {
  if (!schoolId) {
    return DEFAULT_EVENT_TIME_ZONE;
  }

  const { data: school, error } = await timeServer(
    "events.query.school-timezone",
    () =>
      admin
        .from("schools")
        .select("timezone")
        .eq("id", schoolId)
        .maybeSingle<{ timezone: string | null }>(),
  );

  if (error) {
    console.error("events.query.school-timezone failed", {
      code: error.code,
      schoolId,
    });
  }

  return resolveEventTimeZone(school?.timezone);
}

async function getEligibleResponsibleStaff(
  admin: ReturnType<typeof createAdminClient>,
  profile: Profile,
) {
  let query = admin
    .from("profiles")
    .select("id, full_name, role, status")
    .eq("school_id", profile.school_id)
    .eq("status", "active")
    .in("role", ["school_admin", "teacher"])
    .order("full_name", { ascending: true });

  if (profile.role === "teacher") {
    query = query.eq("id", profile.id);
  }

  const { data: staff } = await timeServer(
    "events.query.eligible-responsible-staff",
    () => query.returns<ResponsibleStaffProfile[]>(),
  );

  return staff ?? [];
}

async function getResponsibleStaffProfiles(
  admin: ReturnType<typeof createAdminClient>,
  events: Event[],
) {
  const responsibleStaffIds = Array.from(
    new Set(
      events
        .map((event) => event.responsible_staff_id)
        .filter((staffId): staffId is string => Boolean(staffId)),
    ),
  );

  if (!responsibleStaffIds.length) {
    return [];
  }

  const { data: staff } = await timeServer(
    "events.query.responsible-staff",
    () =>
      admin
        .from("profiles")
        .select("id, full_name, role, status")
        .in("id", responsibleStaffIds)
        .in("role", ["school_admin", "teacher"])
        .returns<ResponsibleStaffProfile[]>(),
  );

  return staff ?? [];
}

async function getEventShares(
  client: Awaited<ReturnType<typeof createClient>>,
  eventIds: string[],
) {
  const { data: shares } = await timeServer("events.query.event-shares", () =>
    client
      .from("event_school_shares")
      .select("event_id, school_id")
      .in("event_id", eventIds)
      .returns<EventShare[]>(),
  );

  return shares ?? [];
}

async function getLeaderClubOptions(
  admin: ReturnType<typeof createAdminClient>,
  profile: Profile,
  currentStudent: StudentRoster | null,
) {
  if (profile.role !== "student" || !currentStudent) {
    return [];
  }

  const { data: memberships } = await timeServer(
    "events.query.leader-club-options",
    () =>
      admin
        .from("club_memberships")
        .select("clubs!club_memberships_club_school_fk(id, name)")
        .eq("school_id", profile.school_id)
        .eq("student_roster_id", currentStudent.id)
        .eq("role", "leader")
        .eq("status", "active")
        .returns<Array<{ clubs: ClubOption | null }>>(),
  );

  return (memberships ?? [])
    .map((membership) => membership.clubs)
    .filter((club): club is ClubOption => Boolean(club));
}

async function getCurrentStudentRegisteredEventIds(
  admin: ReturnType<typeof createAdminClient>,
  profile: Profile,
  currentStudent: StudentRoster | null,
) {
  if (!currentStudent) {
    return [];
  }

  const { data: attendees } = await timeServer(
    "events.query.current-student-registered-event-ids",
    () =>
      admin
        .from("event_attendees")
        .select("event_id")
        .or(
          `attendee_profile_id.eq.${profile.id},student_roster_id.eq.${currentStudent.id}`,
        )
        .in("status", ["registered", "attended"])
        .returns<Array<{ event_id: string }>>(),
  );

  return (attendees ?? []).map((attendee) => attendee.event_id);
}

async function getCurrentStudentClubIds(
  admin: ReturnType<typeof createAdminClient>,
  profile: Profile,
  currentStudent: StudentRoster | null,
) {
  if (!currentStudent) {
    return [];
  }

  const { data: memberships } = await timeServer(
    "events.query.current-student-club-ids",
    () =>
      admin
        .from("club_memberships")
        .select("club_id")
        .eq("school_id", profile.school_id)
        .eq("student_roster_id", currentStudent.id)
        .eq("status", "active")
        .returns<Array<{ club_id: string }>>(),
  );

  return (memberships ?? []).map((membership) => membership.club_id);
}

async function getEventAttendeeCountRows(
  client: Awaited<ReturnType<typeof createClient>>,
  eventIds: string[],
) {
  const { data: attendees } = await timeServer(
    "events.query.event-attendee-count-rows",
    () =>
      client
        .from("event_attendees")
        .select("event_id")
        .in("event_id", eventIds)
        .in("status", ["registered", "attended"])
        .returns<EventAttendeeCountRow[]>(),
  );

  return attendees ?? [];
}

async function getCurrentStudentEventAttendees(
  admin: ReturnType<typeof createAdminClient>,
  eventIds: string[],
  profile: Profile,
  currentStudent: StudentRoster | null,
) {
  if (!currentStudent) {
    return [];
  }

  const { data: attendees } = await timeServer(
    "events.query.current-student-event-attendees",
    () =>
      admin
        .from("event_attendees")
        .select("event_id, permission_status, status")
        .in("event_id", eventIds)
        .or(
          `attendee_profile_id.eq.${profile.id},student_roster_id.eq.${currentStudent.id}`,
        )
        .in("status", ["registered", "attended"])
        .returns<CurrentStudentEventAttendee[]>(),
  );

  return attendees ?? [];
}

function countActiveAttendees(attendees: EventAttendeeCountRow[]) {
  const counts = new Map<string, number>();

  attendees.forEach((attendee) => {
    counts.set(attendee.event_id, (counts.get(attendee.event_id) ?? 0) + 1);
  });

  return counts;
}

function mapSharedSchoolIds(shares: EventShare[]) {
  const sharesByEventId = new Map<string, string[]>();

  shares.forEach((share) => {
    const schoolIds = sharesByEventId.get(share.event_id) ?? [];
    schoolIds.push(share.school_id);
    sharesByEventId.set(share.event_id, schoolIds);
  });

  return sharesByEventId;
}

function mapCurrentStudentRegistrations(
  attendees: CurrentStudentEventAttendee[],
) {
  const registrations = new Map<string, CurrentStudentRegistration>();

  attendees.forEach((attendee) => {
    registrations.set(attendee.event_id, {
      permission_status: attendee.permission_status,
      status: attendee.status,
    });
  });

  return registrations;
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

function parseEventAudience(
  value: string | undefined,
  legacyFilter: string | undefined,
  role: Profile["role"],
): EventAudience {
  const studentAudiences: EventAudience[] = [
    "all",
    "my-clubs",
    "partners",
    "registered",
    "school",
  ];
  const staffAudiences: EventAudience[] = [
    "all",
    "created",
    "partners",
    "school",
  ];

  if (value === "shared") {
    return "partners";
  }

  if (role === "student") {
    if (studentAudiences.includes(value as EventAudience)) {
      return value as EventAudience;
    }

    if (legacyFilter === "registered") {
      return "registered";
    }

    if (legacyFilter === "club") {
      return "my-clubs";
    }
  } else if (staffAudiences.includes(value as EventAudience)) {
    return value as EventAudience;
  }

  return defaultEventAudience(role);
}

function defaultEventAudience(role: Profile["role"]): EventAudience {
  return role === "student" ? "all" : "school";
}

function parseEventTime(value: string): EventTimeFilter {
  return value === "past" ? "past" : "upcoming";
}

function parseEventBrowseView(value: string): EventBrowseView {
  if (value === "week") {
    return "week";
  }

  return value === "calendar" || value === "month" || value === "schedule"
    ? "month"
    : "list";
}

function parseWeekStart(value: string, fallbackDate: Date) {
  const parsedDate = dateFromDayKey(value);
  return parsedDate ? currentWeekStart(parsedDate) : currentWeekStart(fallbackDate);
}

function currentWeekStart(value: Date) {
  const date = new Date(
    value.getFullYear(),
    value.getMonth(),
    value.getDate(),
    12,
  );
  const daysSinceMonday = (date.getDay() + 6) % 7;
  date.setDate(date.getDate() - daysSinceMonday);

  return dayKey(date);
}

function offsetWeek(week: string, days: number) {
  const date = dateFromDayKey(week) ?? new Date();
  date.setDate(date.getDate() + days);
  return currentWeekStart(date);
}

function getCurrentWeekRange(timeZone: string) {
  const { monday, sunday } = weekDayKeys(eventCalendarDayKey(new Date(), timeZone));

  return {
    from: getDayQueryRange(monday, timeZone).from,
    to: getDayQueryRange(sunday, timeZone).to,
  };
}

function eventListFilterLabel(filter: EventListFilter, t: Translate) {
  switch (filter) {
    case "beginner":
      return t("events.experience.beginnerFriendly");
    case "free":
      return t("events.practicalDetails.free");
    case "no-permission":
      return t("events.permission.status.notRequired");
    case "week":
      return t("events.list.thisWeek");
  }
}

function getWeekQueryRange(week: string) {
  const weekStart = dateFromDayKey(week) ?? new Date();
  weekStart.setHours(0, 0, 0, 0);
  const to = addCalendarDays(weekStart, 7);

  return { from: weekStart.toISOString(), to: to.toISOString() };
}

function dateFromDayKey(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);

  if (!match) {
    return null;
  }

  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12);

  return Number.isNaN(date.getTime()) ? null : date;
}

function dayKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

function addCalendarDays(date: Date, days: number) {
  const nextDate = new Date(date);
  nextDate.setDate(nextDate.getDate() + days);
  return nextDate;
}

function parseEventStatus(value: string): EventStatusFilter {
  return [
    "all",
    "approved",
    "canceled",
    "draft",
    "pending_approval",
    "rejected",
  ].includes(value)
    ? (value as EventStatusFilter)
    : "approved";
}

function getSearchValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function eventsPageHref(page: number, params: EventsSearchParams) {
  const nextParams = new URLSearchParams();

  Object.entries(params).forEach(([key, value]) => {
    if (key === "page") {
      return;
    }

    const paramValue = Array.isArray(value) ? value[0] : value;

    if (paramValue) {
      nextParams.set(key, paramValue);
    }
  });

  if (page > 1) {
    nextParams.set("page", String(page));
  }

  const query = nextParams.toString();

  return query ? `/events?${query}` : "/events";
}

function hasPartnerEvents(
  connectedSchoolIds: string[],
  sharedEventIds: string[],
) {
  return connectedSchoolIds.length > 0 && sharedEventIds.length > 0;
}

function buildEventsHref(
  state: EventsUrlState,
  omitted: Array<"category" | "q" | "school" | "scope" | "status" | "time"> = [],
) {
  const query = new URLSearchParams();

  if (!omitted.includes("q") && state.searchQuery) {
    query.set("q", state.searchQuery);
  }

  if (!omitted.includes("school") && state.schoolId) {
    query.set("school", state.schoolId);
  }

  if (!omitted.includes("scope")) {
    query.set("scope", state.audience);
  }

  if (!omitted.includes("category") && state.category) {
    query.set("category", state.category);
  }

  if (state.extra.length) {
    query.set("with", state.extra.join(","));
  }

  if (!omitted.includes("status")) {
    query.set("status", state.status);
  }

  if (!omitted.includes("time")) {
    query.set("time", state.time);
  }

  if (state.view === "month") {
    query.set("view", "month");
    query.set("month", state.month);
  } else if (state.view === "week") {
    query.set("view", "week");
    query.set("week", state.week);
  }

  const search = query.toString();
  return search ? `/events?${search}` : "/events";
}

function getActiveEventFilters(
  state: EventsUrlState,
  defaultAudience: EventAudience,
  isStaff: boolean,
  t: Translate,
): EventsActiveFilter[] {
  const filters: EventsActiveFilter[] = [];

  // Scope and category show as chips above, so they are not repeated here.
  if (state.searchQuery) {
    filters.push({
      href: buildEventsHref(state, ["q"]),
      label: `${t("filters.search")}: ${state.searchQuery}`,
    });
  }

  if (isEventTimeFilterActive(state.view, state.time)) {
    filters.push({
      href: buildEventsHref(state, ["time"]),
      label: t("filters.past"),
    });
  }

  if (isStaff && state.status !== "approved") {
    filters.push({
      href: buildEventsHref(state, ["status"]),
      label: eventStatusLabel(state.status, t),
    });
  }

  return filters;
}

function categoryLabel(category: string, t: Translate) {
  const key = getActivityCategoryTranslationKey(category);

  return key ? t(key) : category;
}

function getInitials(value: string) {
  const initials = value
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => Array.from(part)[0] ?? "")
    .join("")
    .toUpperCase();

  return initials || "SA";
}

function buildEventsMenu(
  state: EventsUrlState,
  isStaff: boolean,
  isPlatformAdmin: boolean,
  platformSchools: PlatformSchoolOption[],
  t: Translate,
): ActionMenuItem[] {
  const items: ActionMenuItem[] = [
    {
      href: buildEventsHref({ ...state, view: "month" }),
      label: t("events.view.viewCalendar"),
    },
    { href: buildEventsHref({ ...state, view: "week" }), label: t("events.view.viewWeek") },
    { href: buildEventsHref({ ...state, view: "list" }), label: t("events.view.viewList") },
  ];

  if (isStaff && !isPlatformAdmin) {
    items.push(
      "divider",
      { href: buildEventsHref({ ...state, audience: "created" }), label: t("events.filters.createdByMe") },
      { href: buildEventsHref({ ...state, audience: "school" }), label: t("events.filters.schoolEvents") },
      { href: buildEventsHref({ ...state, audience: "partners" }), label: t("events.filters.partnerEvents") },
    );
  }

  if (!isStaff) {
    items.push(
      "divider",
      { href: buildEventsHref({ ...state, audience: "my-clubs" }), label: t("events.filters.myClubEvents") },
      { href: buildEventsHref({ ...state, audience: "school" }), label: t("events.filters.schoolEvents") },
      { href: buildEventsHref({ ...state, audience: "partners" }), label: t("events.filters.partnerEvents") },
    );
  }

  if (isStaff) {
    items.push(
      "divider",
      { href: buildEventsHref({ ...state, status: "pending_approval" }), label: t("events.filters.pendingReview") },
      { href: buildEventsHref({ ...state, status: "canceled" }), label: t("status.canceled") },
      { href: buildEventsHref({ ...state, status: "rejected" }), label: t("status.rejected") },
      { href: buildEventsHref({ ...state, status: "all" }), label: `${t("filters.status")}: ${t("filters.all")}` },
    );
  }

  if (isPlatformAdmin && platformSchools.length) {
    items.push(
      "divider",
      ...platformSchools.slice(0, 12).map((school) => ({
        href: buildEventsHref({ ...state, schoolId: school.id }),
        label: school.name,
      })),
    );
  }

  return items;
}

// The list filtered to one day, keeping the other filters; null clears the day.
function eventsDayHref(dayKey: string | null, params: EventsSearchParams) {
  const nextParams = new URLSearchParams();

  Object.entries(params).forEach(([key, value]) => {
    if (["day", "page", "view", "month", "week"].includes(key)) {
      return;
    }

    const paramValue = Array.isArray(value) ? value[0] : value;

    if (paramValue) {
      nextParams.set(key, paramValue);
    }
  });

  if (dayKey) {
    nextParams.set("day", dayKey);
  }

  const query = nextParams.toString();

  return query ? `/events?${query}` : "/events";
}

// Pages the sidebar month card only; the list and its filters stay as they are.
function eventsMiniCalendarHref(month: string | null, params: EventsSearchParams) {
  const nextParams = new URLSearchParams();

  Object.entries(params).forEach(([key, value]) => {
    if (key === "cal") {
      return;
    }

    const paramValue = Array.isArray(value) ? value[0] : value;

    if (paramValue) {
      nextParams.set(key, paramValue);
    }
  });

  if (month) {
    nextParams.set("cal", month);
  }

  const query = nextParams.toString();

  return query ? `/events?${query}` : "/events";
}

function dayTitle(dayKey: string, timeZone: string, locale: string) {
  try {
    return new Intl.DateTimeFormat(locale === "mn" ? "mn-MN" : "en-US", {
      day: "numeric",
      month: "long",
      timeZone: "UTC",
      weekday: "long",
    }).format(new Date(`${dayKey}T12:00:00Z`));
  } catch {
    return dayKey;
  }
}

// Dots on the mini calendar: every day this month with an activity, whatever
// the list below is filtered to. Read through the signed-in client, so row
// security decides what each person may see.
async function getMiniCalendarDays(
  supabase: SupabaseClient,
  schoolId: string,
  month: string,
  timeZone: string,
  isStaff: boolean,
) {
  const range = getMonthCalendarQueryRange(month, timeZone);
  let query = supabase
    .from("events")
    .select("starts_at, category")
    .eq("school_id", schoolId)
    .gte("starts_at", range.from)
    .lt("starts_at", range.to)
    .limit(500);

  // Students see approved activities only, as in the list; staff also see what waits for approval.
  query = isStaff
    ? query.in("status", ["approved", "pending_approval", "completed"])
    : query.eq("status", "approved");

  const { data } = await timeServer("events.query.mini-calendar-days", () =>
    query.returns<Array<{ category: string | null; starts_at: string }>>(),
  );

  return (data ?? []).map((event) => ({
    category: event.category,
    dayKey: eventCalendarDayKey(event.starts_at, timeZone),
  }));
}

function monthTitle(month: string, locale: string) {
  try {
    return new Intl.DateTimeFormat(locale === "mn" ? "mn-MN" : "en-US", {
      month: "long",
      timeZone: "UTC",
      year: "numeric",
    }).format(new Date(`${month}-15T12:00:00Z`));
  } catch {
    return "";
  }
}

function MiniCalendarNav({
  labels,
  month,
  monthHref,
  todayMonth,
}: {
  labels: { next: string; previous: string; today: string };
  month: string;
  monthHref: (month: string) => string;
  todayMonth: string;
}) {
  return (
    <div className="cl-cal-nav">
      {month !== todayMonth ? (
        <Link
          className="cl-cal-today"
          href={monthHref(todayMonth)}
          prefetch={false}
          scroll={false}
        >
          {labels.today}
        </Link>
      ) : null}
      <Link
        aria-label={labels.previous}
        href={monthHref(offsetCalendarMonth(month, -1))}
        prefetch={false}
        scroll={false}
        title={labels.previous}
      >
        <span aria-hidden="true">‹</span>
      </Link>
      <Link
        aria-label={labels.next}
        href={monthHref(offsetCalendarMonth(month, 1))}
        prefetch={false}
        scroll={false}
        title={labels.next}
      >
        <span aria-hidden="true">›</span>
      </Link>
    </div>
  );
}

// The draft's month card: today highlighted, a dot under days with events.
function MiniCalendar({
  dayHref,
  eventDays,
  locale,
  month: visibleMonth,
  selectedDay,
  timeZone,
}: {
  dayHref: (dayKey: string) => string;
  eventDays: Array<{ category: string | null; dayKey: string }>;
  locale: string;
  month: string;
  selectedDay: string | null;
  timeZone: string;
}) {
  let todayKey: string;

  try {
    todayKey = new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date());
  } catch {
    todayKey = new Date().toISOString().slice(0, 10);
  }

  const [year, month] = visibleMonth.split("-").map(Number);
  const first = new Date(Date.UTC(year, month - 1, 1));
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const lead = (first.getUTCDay() + 6) % 7;
  const weekdays = Array.from({ length: 7 }, (_, index) =>
    new Intl.DateTimeFormat(locale === "mn" ? "mn-MN" : "en-US", {
      timeZone: "UTC",
      weekday: "narrow",
    }).format(new Date(Date.UTC(2024, 0, 1 + index))),
  );
  const byDay = new Map(eventDays.map((item) => [item.dayKey, item.category]));

  return (
    <div className="cl-cal">
      {weekdays.map((label, index) => (
        <span className="cl-h" key={`h${index}`}>
          {label}
        </span>
      ))}
      {Array.from({ length: lead }, (_, index) => (
        <span key={`l${index}`} />
      ))}
      {Array.from({ length: days }, (_, index) => {
        const key = `${year}-${String(month).padStart(2, "0")}-${String(index + 1).padStart(2, "0")}`;
        const has = byDay.has(key);

        return (
          <Link
            aria-current={key === selectedDay ? "date" : undefined}
            className={[key === todayKey ? "cl-td" : "", has ? "cl-e" : "", key === selectedDay ? "cl-sel" : ""].join(" ")}
            href={dayHref(key)}
            key={key}
            prefetch={false}
            scroll={false}
            style={has ? ({ "--c": categoryColor(byDay.get(key) ?? null) } as CSSProperties) : undefined}
          >
            {index + 1}
          </Link>
        );
      })}
    </div>
  );
}
