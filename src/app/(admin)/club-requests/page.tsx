import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/current-user";
import { logServerError } from "@/lib/errors/server-error";
import { PendingSubmitButton } from "@/components/pending-submit-button";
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
  postgrestSearchPattern,
} from "@/lib/list-filters";
import { formatDateTime } from "@/lib/i18n/date-format";
import { timeServer } from "@/lib/server-timing";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import {
  archiveClubRequest,
  approveClubRequest,
  rejectClubRequest,
  removeClubRequestSupport,
  supportClubRequest,
} from "./actions";
import { categoryColor } from "@/lib/ui/category-colors";
import { CategoryLabel, PageHead, Widget } from "../_components/clean-ui";
import { CreateClubRequestForm } from "./create-club-request-form";
import { FounderList, MyProposals, getFoundersByRequest, type FounderSummary } from "./proposals-section";
import { FOUNDERS_REQUIRED, MAX_FOUNDERS } from "./proposal-rules";
import {
  CollapsibleFormSection,
  EmptyState,
  FormSectionToggleButton,
  NoResultsState,
  PaginationControls,
} from "../_components/page-ui";

type Profile = {
  id: string;
  school_id: string;
  role: "school_admin" | "teacher" | "student";
};

type ClubRequest = {
  id: string;
  category: string | null;
  converted_club_id: string | null;
  created_at: string;
  created_by_profile_id: string;
  description: string | null;
  reason: string | null;
  rejection_reason: string | null;
  reviewed_at: string | null;
  status: "gathering" | "pending" | "approved" | "rejected" | "archived";
  title: string;
};

type ClubRequestSupport = {
  club_request_id: string;
  profile_id: string;
};

type ClubRequestsSearchParams = {
  category?: string | string[];
  page?: string | string[];
  q?: string | string[];
  status?: string | string[];
};

const CLUB_REQUESTS_PAGE_SIZE = 40;

export default async function ClubRequestsPage({
  searchParams,
}: {
  searchParams: Promise<ClubRequestsSearchParams>;
}) {
  const locale = await getCurrentLocale();
  const dictionary = getDictionary(locale);
  const t = (key: string) => translate(dictionary, key);
  const tf = (key: string, values: Record<string, string | number>) =>
    formatTranslation(dictionary, key, values);
  const params = await searchParams;
  const searchQuery = getSearchParam(params.q);
  const selectedCategory = parseActivityCategory(getSearchParam(params.category));
  const page = getPageParam(params.page);
  const range = pageRange(page, CLUB_REQUESTS_PAGE_SIZE);
  const supabase = await createClient();
  const user = await timeServer("club-requests.query.auth-get-user", () =>
    getCurrentUser(),
  );

  if (!user) {
    redirect("/login");
  }

  const { data: profile } = await timeServer("club-requests.query.profile", () =>
    supabase
      .from("profiles")
      .select("id, school_id, role")
      .eq("id", user.id)
      .eq("status", "active")
      .maybeSingle<Profile>(),
  );

  if (!profile) {
    redirect("/dashboard");
  }

  // Proposals are reviewed by school admins; teachers see the page as a student would.
  const isStaff = profile.role === "school_admin";
  const selectedStatus =
    parseRequestStatus(getSearchParam(params.status)) || (isStaff ? "pending" : "all");
  const categoryOptions = ACTIVITY_CATEGORIES.map((category) => ({
    label: categoryLabel(category, t),
    value: category,
  }));

  let requestsQuery = supabase
    .from("club_requests")
    .select(
      "id, title, description, reason, category, status, rejection_reason, converted_club_id, created_by_profile_id, reviewed_at, created_at",
    )
    .eq("school_id", profile.school_id)
    // Proposals still gathering founders are shown only to their founders.
    .neq("status", "gathering");

  if (selectedStatus !== "all") {
    requestsQuery = requestsQuery.eq("status", selectedStatus);
  }

  if (selectedCategory) {
    requestsQuery = requestsQuery.eq("category", selectedCategory);
  }

  if (searchQuery) {
    requestsQuery = requestsQuery.ilike("title", postgrestSearchPattern(searchQuery));
  }

  const activeStudentsCountPromise = isStaff
    ? timeServer("club-requests.query.active-students-count", () =>
        supabase
          .from("student_rosters")
          .select("id", { count: "exact", head: true })
          .eq("school_id", profile.school_id)
          .eq("status", "active"),
      )
    : Promise.resolve({ count: null, error: null });
  const [{ data: requests, error: requestsError }, activeStudentsResult] =
    await Promise.all([
      timeServer("club-requests.query.requests", () =>
        requestsQuery
          .order("created_at", { ascending: false })
          .range(range.from, range.to)
          .returns<ClubRequest[]>(),
      ),
      activeStudentsCountPromise,
    ]);

  if (requestsError) {
    logSupabaseError("Club requests query failed", requestsError);
  }

  if (activeStudentsResult.error) {
    logSupabaseError(
      "Club requests active student count query failed",
      activeStudentsResult.error,
    );
  }

  const { hasNextPage, rows: requestRows } = pageRows(
    requests,
    CLUB_REQUESTS_PAGE_SIZE,
  );
  const activeStudentCount = activeStudentsResult.count ?? 0;
  const requestIds = requestRows.map((request) => request.id);
  const { data: supports, error: supportsError } = requestIds.length
    ? await timeServer("club-requests.query.supports", () =>
        supabase
          .from("club_request_supports")
          .select("club_request_id, profile_id")
          .in("club_request_id", requestIds)
          .returns<ClubRequestSupport[]>(),
      )
    : { data: [], error: null };

  if (supportsError) {
    logSupabaseError("Club request supports query failed", supportsError);
  }

  const creatorNamesById = isStaff
    ? await getCreatorNamesById(
        supabase,
        profile.school_id,
        requestRows.map((request) => request.created_by_profile_id),
      )
    : new Map<string, string>();
  const canDecide = profile.role === "school_admin";
  const foundersByRequest: Map<string, FounderSummary[]> = isStaff
    ? await getFoundersByRequest(createAdminClient(), requestIds)
    : new Map();
  const advisorOptions = canDecide
    ? (
        await supabase
          .from("profiles")
          .select("id, full_name, role")
          .eq("school_id", profile.school_id)
          .eq("status", "active")
          .in("role", ["teacher", "school_admin"])
          .order("full_name")
          .returns<Array<{ full_name: string | null; id: string; role: string }>>()
      ).data ?? []
    : [];
  const pickerLabels = {
    count: t("clubRequests.proposal.picker.count"),
    noMatches: t("clubRequests.proposal.picker.noMatches"),
    placeholder: t("clubRequests.proposal.picker.placeholder"),
    remove: t("clubRequests.proposal.picker.remove"),
    search: t("clubRequests.proposal.picker.search"),
  };
  const supportCounts = countSupportsByRequest(supports ?? []);
  const supportedRequestIds = new Set(
    (supports ?? [])
      .filter((support) => support.profile_id === profile.id)
      .map((support) => support.club_request_id),
  );
  const pageTitle = isStaff
    ? t("clubRequests.staffTitle")
    : t("clubRequests.studentTitle");
  const pageDescription = isStaff
    ? t("clubRequests.staffDescription")
    : t("clubRequests.studentDescription");

  return (
    <div className="cl-page">
      <PageHead
        action={
          profile.role === "student" ? (
            <FormSectionToggleButton targetId="suggest-club">
              + {t("clubRequests.actions.suggest")}
            </FormSectionToggleButton>
          ) : undefined
        }
        subtitle={pageDescription}
        title={pageTitle}
      />

      {profile.role === "student" ? (
        <MyProposals
          pickerLabels={pickerLabels}
          profileId={profile.id}
          schoolId={profile.school_id}
          t={t}
          tf={tf}
        />
      ) : null}

      {profile.role === "student" ? (
        <CollapsibleFormSection
          description={t("clubRequests.create.description")}
          hideLabel={t("common.hideForm")}
          id="suggest-club"
          showLabel={t("common.showForm")}
          title={t("clubRequests.actions.submit")}
        >
          <CreateClubRequestForm
            categories={categoryOptions}
            labels={{
              category: t("clubRequests.fields.category"),
              description: t("clubRequests.fields.description"),
              founders: t("clubRequests.proposal.founders"),
              foundersHint: tf("clubRequests.proposal.foundersHint", { min: FOUNDERS_REQUIRED - 1 }),
              noCategory: t("clubs.form.noCategory"),
              picker: pickerLabels,
              reason: t("clubRequests.proposal.reason"),
              reasonHint: t("clubRequests.proposal.reasonHint"),
              submit: t("clubRequests.proposal.submit"),
              submitting: t("clubRequests.actions.submitting"),
              title: t("clubRequests.fields.title"),
            }}
            maxFounders={MAX_FOUNDERS - 1}
            minFounders={FOUNDERS_REQUIRED - 1}
          />
        </CollapsibleFormSection>
      ) : null}


      <div className="flex flex-col gap-2.5">
        <nav aria-label={t("filters.status")} className="cl-filters">
          {([
            ["all", t("clubRequests.page.allStatuses")],
            ["pending", t("clubRequests.status.pendingReview")],
            ["approved", t("clubRequests.status.approved")],
            ["rejected", t("clubRequests.status.rejected")],
            ...(isStaff ? [["archived", t("status.archived")] as const] : []),
          ] as const).map(([value, label]) => (
            <Link
              aria-current={selectedStatus === value ? "page" : undefined}
              className="cl-chip"
              href={clubRequestsPageHref(1, { category: selectedCategory ?? "", q: searchQuery, status: value })}
              key={value}
              prefetch={false}
            >
              {label}
            </Link>
          ))}
          <form action="/club-requests" className="cl-search" role="search">
            <svg aria-hidden="true" fill="none" stroke="currentColor" strokeLinecap="round" strokeWidth="1.9" viewBox="0 0 24 24">
              <circle cx="11" cy="11" r="7" />
              <path d="M20 20l-3.5-3.5" />
            </svg>
            <span className="sr-only">{t("filters.search")}</span>
            <input defaultValue={searchQuery} name="q" placeholder={t("clubRequests.filters.searchPlaceholder")} type="search" />
            <input name="status" type="hidden" value={selectedStatus} />
            {selectedCategory ? <input name="category" type="hidden" value={selectedCategory} /> : null}
          </form>
        </nav>
        <nav aria-label={t("filters.category")} className="cl-filters">
          <Link
            aria-current={!selectedCategory ? "page" : undefined}
            className="cl-chip"
            href={clubRequestsPageHref(1, { category: "", q: searchQuery, status: selectedStatus })}
            prefetch={false}
          >
            {t("clubRequests.page.allCategories")}
          </Link>
          {categoryOptions.map((option) => (
            <Link
              aria-current={selectedCategory === option.value ? "page" : undefined}
              className="cl-chip"
              data-c=""
              href={clubRequestsPageHref(1, { category: option.value, q: searchQuery, status: selectedStatus })}
              key={option.value}
              prefetch={false}
              style={{ "--c": categoryColor(option.value) } as React.CSSProperties}
            >
              {option.label}
            </Link>
          ))}
        </nav>
      </div>

      <div className="cl-split">
      <div className="cl-main">

      <section className="flex min-w-0 flex-col gap-3">
        {requestsError ? (
          <div className="p-4">
            <div className="notice-box notice-danger" role="status">
              {t("clubRequests.errors.loadFailed")}
            </div>
          </div>
        ) : requestRows.length ? (
          <div className="flex flex-col gap-3">
            {requestRows.map((request) => {
              const supportCount = supportCounts.get(request.id) ?? 0;
              const supportRate = activeStudentCount
                ? Math.round((supportCount / activeStudentCount) * 100)
                : null;
              const isSupported = supportedRequestIds.has(request.id);

              return (
                <article className="cl-card cl-idea" key={request.id}>
                  <div className="min-w-0">
                    <div className="flex flex-wrap gap-2">
                      <CategoryLabel
                        category={request.category}
                        label={request.category ? categoryLabel(request.category, t) : null}
                      />
                      <span
                        className="cl-tag"
                        data-tone={
                          request.status === "approved"
                            ? "ok"
                            : request.status === "pending"
                              ? "warn"
                              : undefined
                        }
                      >
                        {requestStatusLabel(request.status, t)}
                      </span>
                    </div>
                    <h3 className="mt-2 break-words text-lg font-bold leading-snug text-[var(--foreground)]">
                      {request.title}
                    </h3>
                  </div>
                  <div className="cl-idea-side">
                    <SupportSummary
                      labels={{
                        rate: t("clubRequests.fields.supportRate"),
                        supporters: t("clubRequests.fields.supporters"),
                      }}
                      supportCount={supportCount}
                      supportRate={supportRate}
                    />
                  </div>

                  {request.description ? (
                    <p className="mt-3 text-sm leading-6 text-slate-600">
                      {request.description}
                    </p>
                  ) : null}

                  {request.reason ? (
                    <p className="mt-2 text-sm leading-6 text-slate-600">
                      <b>{t("clubRequests.proposal.why")}</b> {request.reason}
                    </p>
                  ) : null}

                  {isStaff && foundersByRequest.get(request.id)?.length ? (
                    <FounderList founders={foundersByRequest.get(request.id) ?? []} t={t} />
                  ) : null}

                  <dl className="mt-3 grid gap-2 text-sm text-slate-600 sm:grid-cols-2">
                    {isStaff ? (
                      <div>
                        <dt className="font-bold text-slate-800">
                          {t("clubRequests.fields.createdBy")}
                        </dt>
                        <dd>
                          {creatorNamesById.get(request.created_by_profile_id) ??
                            t("clubRequests.fallback.student")}
                        </dd>
                      </div>
                    ) : null}
                    <div>
                      <dt className="font-bold text-slate-800">
                        {t("clubRequests.fields.createdAt")}
                      </dt>
                      <dd>{formatDateTime(request.created_at, locale)}</dd>
                    </div>
                    {request.reviewed_at ? (
                      <div>
                        <dt className="font-bold text-slate-800">
                          {t("clubRequests.fields.reviewedAt")}
                        </dt>
                        <dd>{formatDateTime(request.reviewed_at, locale)}</dd>
                      </div>
                    ) : null}
                  </dl>

                  {request.status === "approved" ? (
                    <div className="notice-box notice-success mt-3">
                      <p className="font-bold">
                        {t("clubRequests.messages.approved")}
                      </p>
                      {request.converted_club_id ? (
                        <Link
                          className="mt-2 inline-flex cursor-pointer text-sm font-bold text-teal-700 hover:text-teal-800"
                          href={`/clubs/${request.converted_club_id}`}
                          prefetch={false}
                        >
                          {t("clubRequests.messages.becameClub")}
                        </Link>
                      ) : null}
                    </div>
                  ) : null}

                  {request.status === "rejected" &&
                  request.rejection_reason &&
                  (isStaff || request.created_by_profile_id === profile.id) ? (
                    <div className="notice-box notice-danger mt-3">
                      <p className="font-bold">
                        {t("clubRequests.fields.rejectionReason")}
                      </p>
                      <p>{request.rejection_reason}</p>
                    </div>
                  ) : null}

                  <ClubRequestActions
                    advisorLabel={t("clubRequests.proposal.advisor")}
                    advisorOptions={advisorOptions.map((staff) => ({
                      id: staff.id,
                      label: staff.full_name || t("clubRequests.fallback.staff"),
                    }))}
                    canDecide={canDecide}
                    isStaff={isStaff}
                    isSupported={isSupported}
                    labels={{
                      approve: t("clubRequests.actions.approve"),
                      approving: t("clubRequests.actions.approving"),
                      archive: t("clubRequests.actions.archive"),
                      archiving: t("clubRequests.actions.archiving"),
                      reject: t("clubRequests.actions.reject"),
                      rejecting: t("clubRequests.actions.rejecting"),
                      rejectionReason: t("clubRequests.fields.rejectionReason"),
                      support: t("clubRequests.actions.support"),
                      supported: t("clubRequests.actions.supported"),
                      supporting: t("clubRequests.actions.supporting"),
                      unsupporting: t("clubRequests.actions.unsupporting"),
                    }}
                    profileRole={profile.role}
                    request={request}
                  />
                </article>
              );
            })}
          </div>
        ) : searchQuery || selectedCategory || selectedStatus !== (isStaff ? "pending" : "all") ? (
          <div className="p-4">
            <NoResultsState
              clearHref="/club-requests"
              clearLabel={t("filters.clear")}
              description={t("filters.noResultsDescription")}
              title={t("filters.noResults")}
            />
          </div>
        ) : (
          <div className="p-4">
            <EmptyState
              action={
                profile.role === "student" ? (
                  <FormSectionToggleButton targetId="suggest-club">
                    {t("clubRequests.actions.suggest")}
                  </FormSectionToggleButton>
                ) : undefined
              }
              description={
                profile.role === "student"
                  ? t("clubRequests.empty.studentDescription")
                  : t("clubRequests.empty.staffDescription")
              }
              title={
                profile.role === "student"
                  ? t("clubRequests.empty.studentTitle")
                  : t("clubRequests.empty.staffTitle")
              }
            />
          </div>
        )}
        {!requestsError && (requestRows.length > 0 || page > 1) ? (
          <PaginationControls
            getHref={(nextPage) =>
              clubRequestsPageHref(nextPage, {
                category: selectedCategory ?? "",
                q: searchQuery,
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

      <aside className="cl-side">
        <Widget title={t("clubRequests.page.howItWorks")}>
          <ol className="cl-steps">
            {[1, 2, 3, 4].map((step) => (
              <li key={step}>
                <b>{t(`clubRequests.page.step${step}Title`)}</b>
                <span>{t(`clubRequests.page.step${step}Text`)}</span>
              </li>
            ))}
          </ol>
          <p className="text-[12.5px] text-[var(--muted)]">{t("clubRequests.staffDecisionNotice")}</p>
        </Widget>
      </aside>
      </div>
    </div>
  );
}

function ClubRequestActions({
  advisorLabel,
  advisorOptions,
  canDecide,
  isStaff,
  isSupported,
  labels,
  profileRole,
  request,
}: {
  advisorLabel: string;
  advisorOptions: Array<{ id: string; label: string }>;
  canDecide: boolean;
  isStaff: boolean;
  isSupported: boolean;
  labels: {
    approve: string;
    approving: string;
    archive: string;
    archiving: string;
    reject: string;
    rejecting: string;
    rejectionReason: string;
    support: string;
    supported: string;
    supporting: string;
    unsupporting: string;
  };
  profileRole: Profile["role"];
  request: ClubRequest;
}) {
  if (isStaff) {
    return (
      <div className="mt-4 flex flex-col gap-2">
        {request.status === "pending" && canDecide ? (
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            <form action={approveClubRequest} className="grid gap-2 sm:flex sm:flex-wrap sm:items-end">
              <input name="club_request_id" type="hidden" value={request.id} />
              <label className="flex min-w-0 flex-col gap-1 text-sm font-semibold text-slate-800 sm:w-64">
                {advisorLabel}
                <select
                  className="h-10 cursor-pointer rounded-md border bg-white px-3 text-base font-normal outline-none transition"
                  name="advisor_profile_id"
                  required
                >
                  <option value="">—</option>
                  {advisorOptions.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
              <PendingSubmitButton
                className="btn btn-primary w-full sm:w-auto"
                pendingLabel={labels.approving}
                toastMessage={labels.approving}
              >
                {labels.approve}
              </PendingSubmitButton>
            </form>
            <form action={rejectClubRequest} className="grid gap-2 sm:flex sm:flex-wrap">
              <input name="club_request_id" type="hidden" value={request.id} />
              <label className="flex min-w-0 flex-col gap-1 text-sm font-semibold text-slate-800 sm:w-64">
                {labels.rejectionReason}
                <input
                  className="h-10 rounded-md border px-3 text-base font-normal outline-none transition"
                  name="rejection_reason"
                />
              </label>
              <PendingSubmitButton
                className="btn btn-secondary h-10 w-full self-end sm:w-auto"
                pendingLabel={labels.rejecting}
                toastMessage={labels.rejecting}
              >
                {labels.reject}
              </PendingSubmitButton>
            </form>
          </div>
        ) : null}
        {request.status !== "archived" ? (
          <form action={archiveClubRequest}>
            <input name="club_request_id" type="hidden" value={request.id} />
            <PendingSubmitButton
              className="btn btn-quiet min-h-10 w-full sm:w-auto"
              pendingLabel={labels.archiving}
              toastMessage={labels.archiving}
            >
              {labels.archive}
            </PendingSubmitButton>
          </form>
        ) : null}
      </div>
    );
  }

  if (profileRole !== "student" || request.status !== "pending") {
    return null;
  }

  return (
    <form
      action={isSupported ? removeClubRequestSupport : supportClubRequest}
      className="mt-4"
    >
      <input name="club_request_id" type="hidden" value={request.id} />
      <PendingSubmitButton
        className={
          isSupported
            ? "btn btn-secondary min-h-12 w-full text-base sm:w-auto sm:text-sm"
            : "btn btn-primary min-h-12 w-full text-base sm:w-auto sm:text-sm"
        }
        pendingLabel={isSupported ? labels.unsupporting : labels.supporting}
        toastMessage={isSupported ? labels.unsupporting : labels.supporting}
      >
        {isSupported ? labels.supported : labels.support}
      </PendingSubmitButton>
    </form>
  );
}

function SupportSummary({
  labels,
  supportCount,
  supportRate,
}: {
  labels: {
    rate: string;
    supporters: string;
  };
  supportCount: number;
  supportRate: number | null;
}) {
  return (
    <div className="cl-support">
      <p>
        <b>{supportCount}</b> {labels.supporters}
      </p>
      <div className="cl-bar" style={{ "--c": "var(--cl-green)" } as React.CSSProperties}>
        <i style={{ width: `${Math.min(100, supportRate ?? 0)}%` }} />
      </div>
      <p className="text-[12.5px] text-[var(--muted)]">
        {labels.rate}: {supportRate === null ? "-" : `${supportRate}%`}
      </p>
    </div>
  );
}

async function getCreatorNamesById(
  supabase: Awaited<ReturnType<typeof createClient>>,
  schoolId: string,
  profileIds: string[],
) {
  const uniqueIds = [...new Set(profileIds)].filter(Boolean);

  if (!uniqueIds.length) {
    return new Map<string, string>();
  }

  const { data: profiles, error } = await timeServer("club-requests.query.creators", () =>
    supabase
      .from("profiles")
      .select("id, full_name")
      .eq("school_id", schoolId)
      .in("id", uniqueIds)
      .returns<Array<{ id: string; full_name: string }>>(),
  );

  if (error) {
    logSupabaseError("Club request creator profile query failed", error);
  }

  return new Map((profiles ?? []).map((profile) => [profile.id, profile.full_name]));
}

function logSupabaseError(label: string, error: unknown) {
  logServerError(label, error);
}

function countSupportsByRequest(supports: ClubRequestSupport[]) {
  const counts = new Map<string, number>();

  supports.forEach((support) => {
    counts.set(
      support.club_request_id,
      (counts.get(support.club_request_id) ?? 0) + 1,
    );
  });

  return counts;
}

function categoryLabel(category: string, t: (key: string) => string) {
  const key = getActivityCategoryTranslationKey(category);

  return key ? t(key) : category;
}

function requestStatusLabel(
  status: ClubRequest["status"],
  t: (key: string) => string,
) {
  if (status === "pending") {
    return t("clubRequests.status.pendingReview");
  }

  if (status === "approved") {
    return t("clubRequests.status.approved");
  }

  if (status === "rejected") {
    return t("clubRequests.status.rejected");
  }

  return t("status.archived");
}

function clubRequestsPageHref(
  page: number,
  filters: { category: string; q: string; status: string },
) {
  const params = new URLSearchParams();

  if (filters.q) {
    params.set("q", filters.q);
  }

  if (filters.category) {
    params.set("category", filters.category);
  }

  if (filters.status) {
    params.set("status", filters.status);
  }

  if (page > 1) {
    params.set("page", String(page));
  }

  const query = params.toString();

  return query ? `/club-requests?${query}` : "/club-requests";
}

function parseRequestStatus(value: string) {
  return ["all", "pending", "approved", "rejected", "archived"].includes(value)
    ? value
    : "";
}
