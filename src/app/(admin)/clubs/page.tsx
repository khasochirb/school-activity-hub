import Link from "next/link";
import { categoryColor } from "@/lib/ui/category-colors";
import { formatDate } from "@/lib/i18n/date-format";
import { ActionMenu } from "../_components/action-menu";
import { CategoryLabel, ClubAvatar, Cover, PageHead } from "../_components/clean-ui";
import { redirect } from "next/navigation";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { PendingSubmitButton } from "@/components/pending-submit-button";
import { ShareClubButton } from "@/components/share-club-button";
import { getCurrentUser } from "@/lib/auth/current-user";
import { buildClubShareText } from "@/lib/clubs/club-share";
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
import { getCurrentLocale } from "@/lib/i18n/get-locale";
import {
  getPageParam,
  getSearchParam,
  pageRange,
  pageRows,
} from "@/lib/list-filters";
import { timeServer } from "@/lib/server-timing";
import { loadStudentInterests } from "@/lib/students/student-interests";
import {
  matchClubsToInterests,
  type ClubsForInterests,
} from "@/lib/students/student-journey";
import { getActivityCategoryTone } from "@/lib/activity-category-styles";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { ChipPending } from "../_components/chip-pending";
import { ClassmatesFromClass } from "../_components/classmates-from-class";
import {
  assignClubLeader,
  revokeClubLeader,
  joinClub,
} from "./actions";
import {
  CollapsibleFormSection,
  DetailsDisclosure,
  EmptyState,
  FormSectionToggleButton,
  NoResultsState,
  PaginationControls,
  StatusBadge,
} from "../_components/page-ui";
import { CreateClubForm } from "./create-club-form";
import { PageTip } from "@/components/help/page-tip";

type Profile = {
  id: string;
  school_id: string;
  role: "school_admin" | "teacher" | "student";
};

type Club = {
  id: string;
  name: string;
  description: string | null;
  category: string | null;
  join_mode?: string;
  advisor_profile_id?: string | null;
  status: string;
};

type StudentRoster = {
  id: string;
};

type ClubPracticalDetails = {
  beginners_welcome: boolean | null;
  club_id: string;
  cost_notes: string | null;
  first_visit_free: boolean | null;
  banner_path: string | null;
  logo_path: string | null;
  meeting_location: string | null;
  meeting_schedule: string | null;
  updated_at: string | null;
};

type ClubMembership = {
  id: string;
  club_id: string;
  student_roster_id: string;
  role: "member" | "leader";
  student_rosters: {
    first_name: string;
    last_name: string;
  } | null;
};

type ClubsSearchParams = {
  category?: string | string[];
  page?: string | string[];
  q?: string | string[];
  show?: string | string[];
  status?: string | string[];
};

const CLUBS_PAGE_SIZE = 40;
const CLUB_SHOW_OPTIONS = ["all", "mine", "other"] as const;
type ClubShow = (typeof CLUB_SHOW_OPTIONS)[number];

export default async function ClubsPage({
  searchParams,
}: {
  searchParams: Promise<ClubsSearchParams>;
}) {
  const locale = await getCurrentLocale();
  const dictionary = getDictionary(locale);
  const t = (key: string) => translate(dictionary, key);
  const tf = (key: string, values: Record<string, string | number>) =>
    formatTranslation(dictionary, key, values);
  const params = await searchParams;
  const searchQuery = getSearchParam(params.q);
  const selectedCategory = parseActivityCategory(getSearchValue(params.category));
  const page = getPageParam(params.page);
  const range = pageRange(page, CLUBS_PAGE_SIZE);
  const supabase = await createClient();
  const user = await timeServer("clubs.query.auth-get-user", () =>
    getCurrentUser(),
  );

  if (!user) {
    redirect("/login");
  }

  const { data: profile } = await timeServer("clubs.query.profile", () =>
    supabase
      .from("profiles")
      .select("id, school_id, role")
      .eq("id", user.id)
      .maybeSingle<Profile>(),
  );

  if (!profile) {
    redirect("/dashboard");
  }

  const isStaff = profile.role === "school_admin" || profile.role === "teacher";
  // School admins run every club; a teacher only the clubs they supervise.
  const isAdmin = profile.role === "school_admin";
  const runsClub = (club: Club) => isAdmin || club.advisor_profile_id === profile.id;
  const selectedStatus =
    isStaff ? parseClubStatus(getSearchParam(params.status)) || "active" : "active";

  const { data: currentStudent } =
    profile.role === "student"
      ? await timeServer("clubs.query.current-student", () =>
          supabase
            .from("student_rosters")
            .select("id")
            .eq("school_id", profile.school_id)
            .eq("profile_id", profile.id)
            .eq("status", "active")
            .maybeSingle<StudentRoster>(),
        )
      : { data: null };
  // "My clubs / Other clubs" for students: the clubs they are an active member of.
  const selectedShow: ClubShow =
    profile.role === "student" && currentStudent
      ? (CLUB_SHOW_OPTIONS.find((option) => option === getSearchParam(params.show)) ?? "all")
      : "all";
  const { data: myClubRows } =
    selectedShow !== "all" && currentStudent
      ? await timeServer("clubs.query.my-clubs", () =>
          createAdminClient()
            .from("club_memberships")
            .select("club_id")
            .eq("school_id", profile.school_id)
            .eq("student_roster_id", currentStudent.id)
            .eq("status", "active")
            .returns<Array<{ club_id: string }>>(),
        )
      : { data: [] as Array<{ club_id: string }> };
  const myClubIds = (myClubRows ?? []).map((row) => row.club_id);

  let clubsQuery = supabase
    .from("clubs")
    .select("id, name, description, category, status, join_mode, advisor_profile_id")
    .eq("school_id", profile.school_id);

  if (selectedStatus !== "all") {
    clubsQuery = clubsQuery.eq("status", selectedStatus);
  }

  if (selectedCategory) {
    clubsQuery = clubsQuery.eq("category", selectedCategory);
  }

  if (searchQuery) {
    clubsQuery = clubsQuery.ilike("name", `%${searchQuery}%`);
  }

  if (selectedShow === "mine") {
    // No memberships: match nothing rather than everything.
    clubsQuery = clubsQuery.in("id", myClubIds.length ? myClubIds : ["00000000-0000-0000-0000-000000000000"]);
  } else if (selectedShow === "other" && myClubIds.length) {
    clubsQuery = clubsQuery.not("id", "in", `(${myClubIds.join(",")})`);
  }

  const { data: clubs, error: clubsError } = await timeServer(
    "clubs.query.active-clubs",
    () =>
      clubsQuery
        .order("name", { ascending: true })
        .range(range.from, range.to)
        .returns<Club[]>(),
  );
  const { hasNextPage, rows: clubRows } = pageRows(clubs, CLUBS_PAGE_SIZE);


  const clubIds = clubRows.map((club) => club.id);
  const { data: memberships } = clubIds.length
    ? await timeServer("clubs.query.active-memberships", () =>
        supabase
          .from("club_memberships")
          .select(
            "id, club_id, student_roster_id, role, student_rosters(first_name, last_name)",
          )
          .eq("school_id", profile.school_id)
          .eq("status", "active")
          .in("club_id", clubIds)
          .returns<ClubMembership[]>(),
      )
    : { data: [] };

  const isStudent = profile.role === "student";
  const memberCountByClub = new Map<string, number>();
  if (clubIds.length) {
    const { data: memberRows } = await timeServer("clubs.query.member-counts", () =>
      createAdminClient()
        .from("club_memberships")
        .select("club_id")
        .eq("school_id", profile.school_id)
        .eq("status", "active")
        .in("club_id", clubIds)
        .returns<Array<{ club_id: string }>>(),
    );
    for (const row of memberRows ?? []) {
      memberCountByClub.set(row.club_id, (memberCountByClub.get(row.club_id) ?? 0) + 1);
    }
  }
  // Classmates from the student's own class, first name and initial only.
  // Empty until the database function exists, so the page works before the migration.
  const classmatesByClub = new Map<string, string[]>();
  if (isStudent && currentStudent && clubIds.length) {
    const { data: classmateRows } = await timeServer("clubs.query.classmates", () =>
      supabase.rpc("get_club_classmates", { target_club_ids: clubIds }),
    );
    for (const row of (classmateRows ?? []) as Array<{ club_id: string; display_name: string }>) {
      classmatesByClub.set(row.club_id, [...(classmatesByClub.get(row.club_id) ?? []), row.display_name]);
    }
  }
  const hasActiveFilters = Boolean(searchQuery || selectedCategory || page > 1 || selectedShow !== "all");
  const [studentInterests, schoolClubsResult] = isStudent
    ? await Promise.all([
        timeServer("clubs.query.student-interests", () =>
          loadStudentInterests(supabase, profile.id),
        ),
        hasActiveFilters
          ? Promise.resolve({ data: [] as Club[] })
          : timeServer("clubs.query.clubs-for-you", () =>
              supabase
                .from("clubs")
                .select("id, name, description, category, status, join_mode")
                .eq("school_id", profile.school_id)
                .eq("status", "active")
                .returns<Club[]>(),
            ),
      ])
    : [null, { data: [] as Club[] }];
  const clubsForYou =
    studentInterests && !hasActiveFilters
      ? matchClubsToInterests(schoolClubsResult.data ?? [], studentInterests.interests)
      : null;
  const detailClubIds = Array.from(
    new Set([
      ...clubIds,
      ...(clubsForYou?.forYou.map(({ club }) => club.id) ?? []),
    ]),
  );
  const { data: practicalDetails } = detailClubIds.length
    ? await timeServer("clubs.query.practical-details", () =>
        supabase
          .from("club_profiles")
          .select(
            "club_id, meeting_schedule, meeting_location, cost_notes, beginners_welcome, first_visit_free, logo_path, banner_path, updated_at",
          )
          .in("club_id", detailClubIds)
          .returns<ClubPracticalDetails[]>(),
      )
    : { data: [] as ClubPracticalDetails[] };
  const detailsByClub = new Map(
    (practicalDetails ?? []).map((details) => [details.club_id, details]),
  );
  const membershipsByClub = groupMembershipsByClub(memberships ?? []);
  const currentStudentMemberships = new Set(
    (memberships ?? [])
      .filter((membership) => membership.student_roster_id === currentStudent?.id)
      .map((membership) => membership.club_id),
  );
  const categoryOptions = ACTIVITY_CATEGORIES.map((category) => ({
    label: categoryLabel(category, t),
    value: category,
  }));
  const nextEventByClub = await getNextEventByClub(supabase, profile.school_id, clubIds);

  return (
    <div className="cl-page">
      <PageHead
        action={
          isStaff ? (
            <>
              <Link
                className="cl-btn-soft"
                href="/print/clubs"
                prefetch={false}
                target="_blank"
              >
                {t("clubs.print.action")}
              </Link>
              {isAdmin ? (
                <FormSectionToggleButton targetId="create-club">
                  {t("clubs.actions.create")}
                </FormSectionToggleButton>
              ) : null}
            </>
          ) : undefined
        }
        subtitle={
          isStaff
            ? t("clubs.description")
            : tf("clubs.list.subtitle", { count: clubRows.length })
        }
        title={t("clubs.title")}
      />
      <PageTip page="clubs" />

      {isAdmin ? (
        <CollapsibleFormSection
          description={t("clubs.create.description")}
          hideLabel={t("common.hideForm")}
          id="create-club"
          showLabel={t("common.showForm")}
          title={t("clubs.actions.create")}
        >
          <CreateClubForm
            categories={categoryOptions}
            labels={{
              active: t("status.active"),
              archived: t("status.archived"),
              category: t("clubs.form.category"),
              create: t("clubs.actions.create"),
              creating: t("clubs.actions.creating"),
              description: t("clubs.form.description"),
              name: t("clubs.form.name"),
              noCategory: t("clubs.form.noCategory"),
              status: t("clubs.form.status"),
            }}
          />
        </CollapsibleFormSection>
      ) : null}

      {isStudent && studentInterests && clubsForYou ? (
        <ClubsForYouSection
          clubIdsWithKnownMembership={new Set(clubIds)}
          currentStudent={currentStudent ?? null}
          currentStudentMemberships={currentStudentMemberships}
          detailsByClub={detailsByClub}
          interestsAvailable={studentInterests.available}
          matches={clubsForYou}
          t={t}
          tf={tf}
        />
      ) : null}

      {isStudent && currentStudent ? (
        <nav aria-label={t("clubs.show.label")} className="cl-filters">
          {CLUB_SHOW_OPTIONS.map((option) => (
            <Link
              aria-current={selectedShow === option ? "page" : undefined}
              className="cl-chip"
              href={clubsPageHref(1, {
                category: selectedCategory ?? "",
                q: searchQuery,
                show: option,
                status: selectedStatus,
              })}
              key={option}
              prefetch={false}
              scroll={false}
            >
              {t(`clubs.show.${option}`)}
            </Link>
          ))}
        </nav>
      ) : null}

      <CategoryChips
        label={t("filters.category")}
        links={[
          {
            active: !selectedCategory,
            href: clubsPageHref(1, {
              category: "",
              q: searchQuery,
              show: selectedShow,
              status: selectedStatus,
            }),
            label: t("filters.all"),
          },
          ...ACTIVITY_CATEGORIES.map((category) => ({
            active: selectedCategory === category,
            category,
            href: clubsPageHref(1, {
              category,
              q: searchQuery,
              show: selectedShow,
              status: selectedStatus,
            }),
            label: categoryLabel(category, t),
          })),
        ]}
      >
        {isStaff ? (
          <ActionMenu
            buttonClassName="cl-chip"
            buttonLabel={`${t("filters.status")}: ${statusLabel(selectedStatus === "all" ? "all" : selectedStatus, t)}`}
            items={(["active", "archived", "all"] as const).map((status) => ({
              href: clubsPageHref(1, {
                category: selectedCategory ?? "",
                q: searchQuery,
                show: selectedShow,
                status,
              }),
              label: status === "all" ? t("filters.all") : statusLabel(status, t),
            }))}
            label={t("filters.status")}
          />
        ) : null}
        <form action="/clubs" className="cl-search" role="search">
          <SearchIcon />
          <span className="sr-only">{t("filters.search")}</span>
          <input
            defaultValue={searchQuery}
            name="q"
            placeholder={t("filters.searchClubs")}
            type="search"
          />
          {selectedCategory ? (
            <input name="category" type="hidden" value={selectedCategory} />
          ) : null}
          {selectedStatus !== "active" ? (
            <input name="status" type="hidden" value={selectedStatus} />
          ) : null}
          {selectedShow !== "all" ? (
            <input name="show" type="hidden" value={selectedShow} />
          ) : null}
        </form>
      </CategoryChips>

      <section className="flex min-w-0 flex-col gap-4">
        {clubsError ? (
          <p className="notice-box notice-warning">
            {tf("clubs.errors.loadFailed", {
              error: t("common.somethingWentWrong"),
            })}
          </p>
        ) : null}
        {profile.role === "student" && !currentStudent ? (
          <p className="notice-box notice-warning">
            {t("clubs.student.noRosterWarning")}
          </p>
        ) : null}
        {clubRows.length ? (
          <div className="cl-clubgrid">
            {clubRows.map((club) => {
              const clubMemberships = membershipsByClub.get(club.id) ?? [];
              const isJoined = currentStudentMemberships.has(club.id);
              const details = detailsByClub.get(club.id);
              const media = (kind: "banner" | "logo") =>
                (kind === "banner" ? details?.banner_path : details?.logo_path)
                  ? `/clubs/${club.id}/media/${kind}?v=${encodeURIComponent(details?.updated_at ?? "")}`
                  : null;
              const next = nextEventByClub.get(club.id);

              return (
                <article className="cl-card cl-club" key={club.id}>
                  <Link
                    aria-hidden="true"
                    className="cl-club-banner"
                    href={`/clubs/${club.id}`}
                    prefetch={false}
                    tabIndex={-1}
                  >
                    <Cover
                      category={club.category}
                      className="absolute inset-0"
                      imageUrl={media("banner")}
                      initials=""
                    />
                    <span className="cl-club-logo">
                      {media("logo") ? (
                        <ClubAvatar
                          category={club.category}
                          logoUrl={media("logo")}
                          name={club.name}
                          size={40}
                        />
                      ) : (
                        <ClubTile category={club.category} name={club.name} />
                      )}
                    </span>
                  </Link>
                  <div className="cl-club-body">
                    <div className="flex min-w-0 flex-col items-start gap-1.5">
                      <h3 className="cl-club-title">
                        <Link
                          aria-label={tf("clubs.profile.actions.viewNamedClub", {
                            club: club.name,
                          })}
                          className="hover:text-[var(--primary-strong)]"
                          href={`/clubs/${club.id}`}
                          prefetch={false}
                        >
                          {club.name}
                        </Link>
                      </h3>
                      <CategoryLabel
                        category={club.category}
                        label={club.category ? categoryLabel(club.category, t) : null}
                      />
                      {isStudent ? (
                        <ClassmatesFromClass
                          label={tf("clubs.classmates.count", {
                            count: classmatesByClub.get(club.id)?.length ?? 0,
                          })}
                          names={classmatesByClub.get(club.id) ?? []}
                        />
                      ) : null}
                    </div>
                    {isStaff && club.status !== "active" ? (
                      <span className="cl-tag" data-tone="warn">
                        {statusLabel(club.status, t)}
                      </span>
                    ) : null}
                    {club.description ? (
                      <p className="cl-club-desc">{club.description}</p>
                    ) : null}
                    {next ? (
                      <Link className="cl-club-next" href={`/events/${next.id}`} prefetch={false}>
                        {t("clubs.list.next")}: <b>{next.title}</b> ·{" "}
                        {formatDate(next.starts_at, locale)}
                      </Link>
                    ) : details?.meeting_schedule ? (
                      <p className="cl-club-next">
                        {t("studentProfile.clubFacts.when")}: <b>{details.meeting_schedule}</b>
                      </p>
                    ) : null}
                    <p className="cl-club-meta">
                      {tf("news.members", { count: memberCountByClub.get(club.id) ?? 0 })}
                    </p>
                    <div className="cl-club-foot">
                      {isJoined ? (
                        <span className="cl-tag" data-tone="ok">
                          ✓ {t("clubs.memberRoles.member")}
                        </span>
                      ) : null}
                      <ClubActions
                        club={club}
                        currentStudent={currentStudent}
                        isJoined={isJoined}
                        isStaff={isStaff}
                        labels={{
                          archive: t("clubs.actions.archive"),
                          archived: t("status.archived"),
                          open: t("clubs.list.open"),
                          archiving: t("clubs.actions.archiving"),
                          cancel: t("common.cancel"),
                          confirm: t("feedback.confirm"),
                          confirmArchive: t("feedback.archiveClub"),
                          confirmDescription: t("feedback.cannotBeUndone"),
                          apply: t("clubs.join.apply.button"),
                          join: t("clubs.actions.join"),
                          joining: t("clubs.actions.joining"),
                          leave: t("clubs.actions.leave"),
                          leaving: t("clubs.actions.leaving"),
                        }}
                        role={profile.role}
                      />
                      <ActionMenu
                        items={[
                          { href: `/clubs/${club.id}`, label: t("clubs.list.open") },
                          ...(runsClub(club)
                            ? [{ href: `/clubs/${club.id}/edit`, label: t("clubs.profile.actions.edit") }]
                            : []),
                        ]}
                        label={t("common.moreActions")}
                      />
                    </div>
                    {runsClub(club) ? (
                      <DetailsDisclosure label={t("clubs.members.title")}>
                      {clubMemberships.length ? (
                        <ul className="mt-2 flex flex-col gap-2">
                          {clubMemberships.map((membership) => (
                            <li
                              className="flex flex-col gap-2 rounded-md bg-zinc-50 p-3 sm:flex-row sm:items-center sm:justify-between"
                              key={membership.id}
                            >
                              <div>
                                <p className="text-sm font-medium text-zinc-900">
                                  {memberName(
                                    membership,
                                    t("clubs.fallback.rosterStudent"),
                                  )}
                                </p>
                                <p className="text-xs text-zinc-500">
                                  {memberRoleLabel(membership.role, t)}
                                </p>
                              </div>
                              {membership.role !== "leader" ? (
                                <form action={assignClubLeader}>
                                  <input
                                    name="membership_id"
                                    type="hidden"
                                    value={membership.id}
                                  />
                                  <PendingSubmitButton
                                    className="btn btn-secondary min-h-9 px-3"
                                    pendingLabel={t("common.saving")}
                                    toastMessage={t("common.saving")}
                                  >
                                    {t("clubs.actions.makeLeader")}
                                  </PendingSubmitButton>
                                </form>
                              ) : (
                                <form action={revokeClubLeader}>
                                  <input
                                    name="membership_id"
                                    type="hidden"
                                    value={membership.id}
                                  />
                                  <ConfirmSubmitButton
                                    cancelLabel={t("common.cancel")}
                                    className="btn btn-quiet min-h-9 px-3"
                                    confirmDescription={t("clubs.actions.removeLeaderDescription")}
                                    confirmLabel={t("feedback.confirm")}
                                    confirmTitle={t("clubs.actions.removeLeaderTitle")}
                                    pendingLabel={t("common.saving")}
                                  >
                                    {t("clubs.actions.removeLeader")}
                                  </ConfirmSubmitButton>
                                </form>
                              )}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="mt-2 text-sm text-zinc-600">
                          {t("clubs.members.empty")}
                        </p>
                      )}
                    </DetailsDisclosure>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>
        ) : searchQuery || selectedCategory || selectedStatus !== "active" ? (
          <div className="p-4">
            <NoResultsState
              clearHref="/clubs"
              clearLabel={t("filters.clear")}
              description={t("filters.noResultsDescription")}
              title={t("filters.noResults")}
            />
          </div>
        ) : (
          <div className="p-4">
            <EmptyState
              action={
                isAdmin ? (
                  <FormSectionToggleButton targetId="create-club">
                    {t("clubs.actions.create")}
                  </FormSectionToggleButton>
                ) : undefined
              }
              description={
                isStaff
                  ? t("clubs.empty.staffDescription")
                  : t("clubs.empty.studentDescription")
              }
              title={t("clubs.empty.title")}
            />
          </div>
        )}
        {!clubsError && (clubRows.length > 0 || page > 1) ? (
          <PaginationControls
            getHref={(nextPage) =>
              clubsPageHref(nextPage, {
                category: selectedCategory ?? "",
                q: searchQuery,
                show: selectedShow,
                status: selectedStatus,
              })
            }
            hasNextPage={hasNextPage}
            labels={{
              next: t("common.next"),
              page: tf("common.pageNumber", { number: page }),
              previous: t("common.previous"),
            }}
            page={page}
          />
        ) : null}
      </section>
    </div>
  );
}

function ClubTile({ category, name }: { category: string | null; name: string }) {
  return (
    <span
      aria-hidden="true"
      className="club-tile grid h-14 w-14 shrink-0 place-items-center rounded-2xl border text-xl font-bold"
      data-category-tone={getActivityCategoryTone(category)}
    >
      {Array.from(name.trim())[0]?.toUpperCase() ?? "?"}
    </span>
  );
}

function ClubActions({
  club,
  currentStudent,
  isJoined,
  isStaff,
  labels,
  role,
}: {
  club: Club;
  currentStudent: StudentRoster | null;
  isJoined: boolean;
  isStaff: boolean;
  labels: {
    archive: string;
    archived: string;
    open: string;
    archiving: string;
    cancel: string;
    confirm: string;
    confirmArchive: string;
    confirmDescription: string;
    apply: string;
    join: string;
    joining: string;
    leave: string;
    leaving: string;
  };
  role: Profile["role"];
}) {
  if (isStaff) {
    if (club.status !== "active") {
      return <span className="text-sm text-zinc-500">{labels.archived}</span>;
    }

    // Archiving cannot be undone, so it lives on the club's edit page, not on every card.
    return (
      <Link className="btn btn-secondary min-h-9 px-3" href={`/clubs/${club.id}`} prefetch={false}>
        {labels.open}
      </Link>
    );
  }

  if (role !== "student" || !currentStudent) {
    return null;
  }

  // Leaving goes through a request with a reason, approved by the club.
  if (isJoined) {
    return (
      <Link
        className="btn btn-quiet min-h-11 w-full px-4 sm:min-h-10 sm:w-auto"
        href={`/clubs/${club.id}/leave`}
        prefetch={false}
      >
        {labels.leave}
      </Link>
    );
  }

  // Clubs that take applications: open the application form instead.
  if (!isJoined && club.join_mode === "apply") {
    return (
      <Link
        className="btn btn-soft min-h-11 w-full px-4 sm:min-h-10 sm:w-auto"
        href={`/clubs/${club.id}/apply`}
        prefetch={false}
      >
        {labels.apply}
      </Link>
    );
  }

  return (
    <form action={joinClub} className="w-full sm:w-auto">
      <input name="club_id" type="hidden" value={club.id} />
      <PendingSubmitButton
        className="btn btn-soft min-h-11 w-full px-4 sm:min-h-10 sm:w-auto"
        pendingLabel={labels.joining}
        toastMessage={labels.joining}
      >
        {labels.join}
      </PendingSubmitButton>
    </form>
  );
}

function ClubsForYouSection({
  clubIdsWithKnownMembership,
  currentStudent,
  currentStudentMemberships,
  detailsByClub,
  interestsAvailable,
  matches,
  t,
  tf,
}: {
  clubIdsWithKnownMembership: Set<string>;
  currentStudent: StudentRoster | null;
  currentStudentMemberships: Set<string>;
  detailsByClub: Map<string, ClubPracticalDetails>;
  interestsAvailable: boolean;
  matches: ClubsForInterests<Club>;
  t: (key: string) => string;
  tf: (key: string, values: Record<string, string | number>) => string;
}) {
  const hasInterests =
    matches.forYou.length > 0 || matches.interestsWithoutClubs.length > 0;

  if (!hasInterests) {
    if (!interestsAvailable) {
      return null;
    }

    return (
      <section className="section-card section-card-padded flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="section-title">{t("studentProfile.clubsForYou.promptTitle")}</h2>
          <p className="section-description">
            {t("studentProfile.clubsForYou.promptDescription")}
          </p>
        </div>
        <Link
          className="btn btn-primary min-h-12 w-full px-5 text-base sm:min-h-10 sm:w-auto sm:text-sm"
          href="/profile/interests?from=clubs"
          prefetch={false}
        >
          {t("studentProfile.interests.pick")}
        </Link>
      </section>
    );
  }

  return (
    <section className="section-card">
      <div className="section-header flex flex-wrap items-center justify-between gap-2">
        <h2 className="section-title">{t("studentProfile.clubsForYou.title")}</h2>
        <Link
          className="text-sm font-semibold text-[var(--primary-strong)] hover:underline"
          href="/profile/interests?from=clubs"
          prefetch={false}
        >
          {t("studentProfile.interests.edit")}
        </Link>
      </div>
      {matches.forYou.length ? (
        <div className="grid gap-3 p-3 md:grid-cols-2">
          {matches.forYou.map(({ club, matchedInterest }) => {
            const membershipKnown = clubIdsWithKnownMembership.has(club.id);
            const isJoined = currentStudentMemberships.has(club.id);

            return (
              <article
                className="rounded-xl border border-[var(--primary-border)] bg-white p-4 shadow-sm"
                key={club.id}
              >
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0">
                    <h3 className="text-lg font-semibold text-zinc-950">
                      <Link
                        className="break-words hover:text-[var(--primary-strong)]"
                        href={`/clubs/${club.id}`}
                        prefetch={false}
                      >
                        {club.name}
                      </Link>
                    </h3>
                    <p className="mt-1 text-sm text-zinc-600">
                      {tf("studentProfile.clubsForYou.reason", {
                        interest: categoryLabel(matchedInterest, t),
                      })}
                    </p>
                  </div>
                  {isJoined ? (
                    <StatusBadge variant="success">
                      {t("clubs.memberRoles.member")}
                    </StatusBadge>
                  ) : currentStudent && membershipKnown && club.join_mode === "apply" ? (
                    <Link
                      className="btn btn-primary min-h-12 w-full px-4 text-base sm:min-h-10 sm:w-auto sm:text-sm"
                      href={`/clubs/${club.id}/apply`}
                      prefetch={false}
                    >
                      {t("clubs.join.apply.button")}
                    </Link>
                  ) : currentStudent && membershipKnown ? (
                    <form action={joinClub} className="w-full sm:w-auto">
                      <input name="club_id" type="hidden" value={club.id} />
                      <PendingSubmitButton
                        className="btn btn-primary min-h-12 w-full px-4 text-base sm:min-h-10 sm:w-auto sm:text-sm"
                        pendingLabel={t("clubs.actions.joining")}
                        toastMessage={t("clubs.actions.joining")}
                      >
                        {t("clubs.actions.join")}
                      </PendingSubmitButton>
                    </form>
                  ) : null}
                </div>
                <ClubPracticalFacts details={detailsByClub.get(club.id)} t={t} />
                <ShareClubButton
                  className="btn btn-secondary mt-3 min-h-10 px-3 text-sm"
                  clubId={club.id}
                  labels={{
                    copied: t("clubs.share.copied"),
                    failed: t("clubs.share.failed"),
                    share: t("clubs.share.action"),
                  }}
                  text={clubShareText(club, detailsByClub.get(club.id), t)}
                  title={club.name}
                />
              </article>
            );
          })}
        </div>
      ) : null}
      {matches.interestsWithoutClubs.length ? (
        <ul className="flex flex-col gap-2 p-3 pt-0">
          {matches.interestsWithoutClubs.map((interest) => (
            <li
              className="flex flex-col gap-2 rounded-md border border-dashed border-[var(--border-strong)] p-3 sm:flex-row sm:items-center sm:justify-between"
              key={interest}
            >
              <span className="text-sm text-zinc-700">
                {tf("studentProfile.clubsForYou.noClubYet", {
                  interest: categoryLabel(interest, t),
                })}
              </span>
              <Link
                className="btn btn-secondary min-h-10 px-3 text-sm"
                href="/club-requests"
                prefetch={false}
              >
                {t("studentProfile.clubsForYou.propose")}
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}

// One tap per category: the chips scroll sideways on phones instead of
// wrapping, and the selected one is marked for screen readers.
function CategoryChips({
  children,
  label,
  links,
}: {
  children?: React.ReactNode;
  label: string;
  links: Array<{
    active: boolean;
    category?: string;
    href: string;
    label: string;
  }>;
}) {
  return (
    <div className="cl-filters">
      <nav aria-label={label} className="cl-chip-scroll">
        {links.map((link) => (
          <Link
            aria-current={link.active ? "page" : undefined}
            className="cl-chip"
            data-c={link.category ? "" : undefined}
            href={link.href}
            key={link.href}
            prefetch
            style={
              link.category
                ? ({ "--c": categoryColor(link.category) } as React.CSSProperties)
                : undefined
            }
          >
            {link.label}
            <ChipPending />
          </Link>
        ))}
      </nav>
      {children}
    </div>
  );
}

function SearchIcon() {
  return (
    <svg aria-hidden="true" fill="none" stroke="currentColor" strokeLinecap="round" strokeWidth="1.9" viewBox="0 0 24 24">
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-3.5-3.5" />
    </svg>
  );
}

type NextClubEvent = { id: string; starts_at: string; title: string };

// The next approved event for each club, for the "Next:" line on cards.
async function getNextEventByClub(
  supabase: Awaited<ReturnType<typeof createClient>>,
  schoolId: string,
  clubIds: string[],
) {
  const next = new Map<string, NextClubEvent>();

  if (!clubIds.length) return next;

  const { data } = await timeServer("clubs.query.next-events", () =>
    supabase
      .from("events")
      .select("id, title, starts_at, club_id")
      .eq("school_id", schoolId)
      .eq("status", "approved")
      .in("club_id", clubIds)
      .gte("starts_at", new Date().toISOString())
      .order("starts_at", { ascending: true })
      .limit(100)
      .returns<Array<NextClubEvent & { club_id: string }>>(),
  );

  for (const event of data ?? []) {
    if (!next.has(event.club_id)) next.set(event.club_id, event);
  }

  return next;
}

function clubShareText(
  club: Club,
  details: ClubPracticalDetails | undefined,
  t: (key: string) => string,
) {
  return buildClubShareText(
    {
      beginnersWelcome: Boolean(details?.beginners_welcome),
      firstVisitFree: Boolean(details?.first_visit_free),
      meetingLocation: details?.meeting_location ?? null,
      meetingSchedule: details?.meeting_schedule ?? null,
      name: club.name,
    },
    {
      beginnersWelcome: t("clubs.profile.fields.beginnersWelcome"),
      firstVisitFree: t("clubs.profile.fields.firstVisitFree"),
      meetingLocation: t("studentProfile.clubFacts.where"),
      meetingSchedule: t("studentProfile.clubFacts.when"),
    },
  );
}

function ClubPracticalFacts({
  details,
  t,
}: {
  details: ClubPracticalDetails | undefined;
  t: (key: string) => string;
}) {
  const flags = [
    details?.beginners_welcome ? t("clubs.profile.fields.beginnersWelcome") : null,
    details?.first_visit_free ? t("clubs.profile.fields.firstVisitFree") : null,
  ].filter((flag): flag is string => Boolean(flag));
  const facts = [
    { label: t("studentProfile.clubFacts.when"), value: details?.meeting_schedule },
    { label: t("studentProfile.clubFacts.where"), value: details?.meeting_location },
    { label: t("studentProfile.clubFacts.cost"), value: details?.cost_notes },
  ].filter((fact): fact is { label: string; value: string } => Boolean(fact.value));

  if (!facts.length && !flags.length) {
    return null;
  }

  return (
    <>
      {flags.length ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {flags.map((flag) => (
            <StatusBadge key={flag} variant="info">
              {flag}
            </StatusBadge>
          ))}
        </div>
      ) : null}
      {facts.length ? (
        <dl className="mt-3 grid gap-1 text-sm">
          {facts.map((fact) => (
            <div className="flex gap-2" key={fact.label}>
              <dt className="shrink-0 font-semibold text-zinc-700">{fact.label}</dt>
              <dd className="min-w-0 break-words text-zinc-600">{fact.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </>
  );
}

function groupMembershipsByClub(memberships: ClubMembership[]) {
  const grouped = new Map<string, ClubMembership[]>();

  memberships.forEach((membership) => {
    const clubMemberships = grouped.get(membership.club_id) ?? [];
    clubMemberships.push(membership);
    grouped.set(membership.club_id, clubMemberships);
  });

  return grouped;
}

function memberName(membership: ClubMembership, fallbackName: string) {
  const student = membership.student_rosters;

  if (!student) {
    return fallbackName;
  }

  return `${student.first_name} ${student.last_name}`;
}

function memberRoleLabel(
  role: ClubMembership["role"],
  t: (key: string) => string,
) {
  if (role === "leader") {
    return t("clubs.memberRoles.leader");
  }

  return t("clubs.memberRoles.member");
}

function categoryLabel(category: string, t: (key: string) => string) {
  const key = getActivityCategoryTranslationKey(category);

  return key ? t(key) : category;
}

function clubsPageHref(
  page: number,
  filters: { category: string; q: string; show?: string; status: string },
) {
  const params = new URLSearchParams();

  if (filters.show && filters.show !== "all") {
    params.set("show", filters.show);
  }

  if (filters.q) {
    params.set("q", filters.q);
  }

  if (filters.category) {
    params.set("category", filters.category);
  }

  if (filters.status && filters.status !== "active") {
    params.set("status", filters.status);
  }

  if (page > 1) {
    params.set("page", String(page));
  }

  const query = params.toString();

  return query ? `/clubs?${query}` : "/clubs";
}

function statusLabel(status: string, t: (key: string) => string) {
  if (status === "active") {
    return t("status.active");
  }

  if (status === "archived") {
    return t("status.archived");
  }

  return status;
}

function getSearchValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value;
}

function parseClubStatus(value: string) {
  return ["active", "archived", "all"].includes(value) ? value : "";
}
