import { redirect } from "next/navigation";
import { ConfirmSubmitButton } from "@/components/confirm-submit-button";
import { getCurrentUser } from "@/lib/auth/current-user";
import {
  formatTranslation,
  getDictionary,
  translate,
} from "@/lib/i18n/dictionary";
import { formatDate } from "@/lib/i18n/date-format";
import { getCurrentLocale } from "@/lib/i18n/get-locale";
import {
  getPageParam,
  getSearchParam,
  pageRange,
  pageRows,
} from "@/lib/list-filters";
import { timeServer } from "@/lib/server-timing";
import { fetchAllRows } from "@/lib/supabase/fetch-all-rows";
import { createClient } from "@/lib/supabase/server";
import {
  CollapsibleFormSection,
  EmptyState,
  FormSectionToggleButton,
  NoResultsState,
  PaginationControls,
} from "../_components/page-ui";
import Link from "next/link";
import { ActionMenu } from "../_components/action-menu";
import { PageHead, Widget } from "../_components/clean-ui";
import { revokeInviteCode } from "./actions";
import { BulkGenerateInviteForm } from "./bulk-generate-invite-form";
import { GenerateInviteForm } from "./generate-invite-form";
import { PageTip } from "@/components/help/page-tip";

type StaffProfile = {
  school_id: string;
  role: "school_admin" | "teacher" | "student";
};

type ActiveStudent = {
  id: string;
  first_name: string;
  last_name: string;
  grade_level: string | null;
  homeroom: string | null;
  profile_id: string | null;
  student_number: string | null;
};

type InviteCode = {
  audience: string;
  id: string;
  student_roster_id: string | null;
  status: string;
  use_count: number;
  created_at: string;
  expires_at: string;
  redeemed_at: string | null;
};

type InviteCodesSearchParams = {
  grade?: string | string[];
  page?: string | string[];
  status?: string | string[];
  students?: string | string[];
};

// Where each student stands with signing up, for the student filters.
type StudentCodeState = "joined" | "has-code" | "no-code";

const STUDENT_CODE_STATES: StudentCodeState[] = ["joined", "has-code", "no-code"];

const INVITE_CODES_PAGE_SIZE = 50;

export default async function InviteCodesPage({
  searchParams,
}: {
  searchParams: Promise<InviteCodesSearchParams>;
}) {
  const locale = await getCurrentLocale();
  const dictionary = getDictionary(locale);
  const t = (key: string) => translate(dictionary, key);
  const tf = (key: string, values: Record<string, string | number>) =>
    formatTranslation(dictionary, key, values);
  const params = await searchParams;
  const selectedStudentState = parseStudentCodeState(getSearchParam(params.students));
  // The code filters and the student filters are one row of choices.
  const selectedStatus = selectedStudentState
    ? ""
    : parseInviteStatusFilter(getSearchParam(params.status));
  const selectedGrade = getSearchParam(params.grade).trim();
  const page = getPageParam(params.page);
  const range = pageRange(page, INVITE_CODES_PAGE_SIZE);
  const now = new Date().toISOString();
  const supabase = await createClient();
  const user = await timeServer("invite-codes.query.auth-get-user", () =>
    getCurrentUser(),
  );

  if (!user) {
    redirect("/login");
  }

  const { data: profile } = await timeServer("invite-codes.query.profile", () =>
    supabase
      .from("profiles")
      .select("school_id, role")
      .eq("id", user.id)
      .maybeSingle<StaffProfile>(),
  );

  if (!profile || profile.role !== "school_admin") {
    redirect("/dashboard");
  }

  let inviteHistoryQuery = supabase
    .from("invite_codes")
    .select(
      "id, student_roster_id, status, use_count, created_at, expires_at, redeemed_at, audience",
    )
    .eq("school_id", profile.school_id);

  if (selectedStatus === "expired") {
    inviteHistoryQuery = inviteHistoryQuery
      .eq("status", "active")
      .lt("expires_at", now);
  } else if (selectedStatus === "active") {
    inviteHistoryQuery = inviteHistoryQuery
      .eq("status", "active")
      .gte("expires_at", now);
  } else if (selectedStatus) {
    inviteHistoryQuery = inviteHistoryQuery.eq("status", selectedStatus);
  }

  const [
    { data: activeStudents, error: studentsError },
    { data: inviteCodes, error: invitesError },
    { data: openStudentCodes },
  ] =
    await Promise.all([
      // The whole roster, past Supabase's 1000-row cap.
      timeServer("invite-codes.query.active-students", () =>
        fetchAllRows((from, to) =>
          supabase
            .from("student_rosters")
            .select(
              "id, first_name, last_name, grade_level, homeroom, profile_id, student_number",
            )
            .eq("school_id", profile.school_id)
            .eq("status", "active")
            .order("last_name", { ascending: true })
            .order("id", { ascending: true })
            .range(from, to)
            .returns<ActiveStudent[]>(),
        ),
      ),
      timeServer("invite-codes.query.invite-history", () =>
        inviteHistoryQuery
          .order("created_at", { ascending: false })
          .range(range.from, range.to)
          .returns<InviteCode[]>(),
      ),
      // Unused, unexpired student codes: who has a code but has not joined.
      timeServer("invite-codes.query.open-student-codes", () =>
        fetchAllRows((from, to) =>
          supabase
            .from("invite_codes")
            .select("id, student_roster_id, expires_at")
            .eq("school_id", profile.school_id)
            .eq("audience", "student")
            .eq("status", "active")
            .eq("use_count", 0)
            .is("redeemed_at", null)
            .gt("expires_at", now)
            .order("id", { ascending: true })
            .range(from, to)
            .returns<Array<{ expires_at: string; student_roster_id: string | null }>>(),
        ),
      ),
    ]);

  const studentMap = new Map(
    (activeStudents ?? []).map((student) => [student.id, student]),
  );
  const { hasNextPage, rows: inviteHistory } = pageRows(
    inviteCodes,
    INVITE_CODES_PAGE_SIZE,
  );
  const filteredInviteCodes = inviteHistory;
  const activeRoster = activeStudents ?? [];
  const waitingStudents = activeRoster.filter((student) => !student.profile_id);
  const joinedCount = activeRoster.length - waitingStudents.length;
  const openCodeExpiry = new Map<string, string>();

  (openStudentCodes ?? []).forEach((code) => {
    if (!code.student_roster_id) return;

    const known = openCodeExpiry.get(code.student_roster_id);

    if (!known || code.expires_at > known) {
      openCodeExpiry.set(code.student_roster_id, code.expires_at);
    }
  });

  const studentState = (student: ActiveStudent): StudentCodeState =>
    student.profile_id ? "joined" : openCodeExpiry.has(student.id) ? "has-code" : "no-code";
  const rosterInGrade = selectedGrade
    ? activeRoster.filter((student) => student.grade_level?.trim() === selectedGrade)
    : activeRoster;
  const studentStateCounts = Object.fromEntries(
    STUDENT_CODE_STATES.map((state) => [
      state,
      rosterInGrade.filter((student) => studentState(student) === state).length,
    ]),
  ) as Record<StudentCodeState, number>;
  const gradeOptions = Array.from(
    new Set(
      activeRoster
        .map((student) => student.grade_level?.trim())
        .filter((grade): grade is string => Boolean(grade)),
    ),
  ).sort((first, second) => first.localeCompare(second, undefined, { numeric: true }));
  const stateStudents = selectedStudentState
    ? rosterInGrade
        .filter((student) => studentState(student) === selectedStudentState)
        .sort(
          (first, second) =>
            (first.homeroom ?? "").localeCompare(second.homeroom ?? "", undefined, { numeric: true }) ||
            first.last_name.localeCompare(second.last_name) ||
            first.first_name.localeCompare(second.first_name),
        )
    : [];
  const stateStudentsPage = stateStudents.slice(
    (page - 1) * INVITE_CODES_PAGE_SIZE,
    page * INVITE_CODES_PAGE_SIZE,
  );
  const stateStudentsHasNext = stateStudents.length > page * INVITE_CODES_PAGE_SIZE;
  const joinedPercent = activeRoster.length
    ? Math.round((joinedCount / activeRoster.length) * 100)
    : 0;

  const bulkLabels = {
    allUnlinkedDescription: t(
      "invites.bulk.allUnlinked.description",
    ),
    allUnlinkedLabel: t("invites.bulk.allUnlinked.label"),
    anyClassGroup: t("invites.bulk.filters.anyClassGroup"),
    anyGrade: t("invites.bulk.filters.anyGrade"),
    bulkSubmit: t("invites.bulk.submit"),
    classGroup: t("invites.bulk.filters.classGroup"),
    copyTextList: t("invites.bulk.copyTextList"),
    downloadCsv: t("invites.bulk.downloadCsv"),
    filteredDescription: t("invites.bulk.filtered.description"),
    filteredLabel: t("invites.bulk.filtered.label"),
    generatedTitle: t("invites.bulk.generatedTitle"),
    generating: t("invites.actions.generating"),
    grade: t("invites.bulk.filters.grade"),
    noEligibleStudents: t("invites.bulk.noEligibleStudents"),
    scope: t("invites.bulk.scope"),
    selectedDescription: t("invites.bulk.selected.description"),
    selectedLabel: t("invites.bulk.selected.label"),
    selectStudents: t("invites.bulk.selectStudents"),
    selectStudentsDescription: t(
      "invites.bulk.selectStudentsDescription",
    ),
    selectAll: t("invites.bulk.selectAll"),
    selectedCount: t("invites.bulk.selectedCount"),
    replaceExisting: t("invites.bulk.replaceExisting.label"),
    replaceExistingDescription: t("invites.bulk.replaceExisting.description"),
  };
  const parentBulkLabels = {
    ...bulkLabels,
    allUnlinkedDescription: t("invites.parents.allDescription"),
    allUnlinkedLabel: t("invites.parents.allLabel"),
    bulkSubmit: t("invites.parents.submit"),
    noEligibleStudents: t("invites.single.noStudents"),
  };

  return (
    <div className="cl-page">
      <PageHead
        action={
          <ActionMenu
            buttonClassName="btn btn-primary min-h-11 gap-1.5"
            buttonLabel={<>+ {t("invites.list.generate")}</>}
            items={[
              { href: "#generate-invite", label: t("invites.actions.generate") },
              { href: "#bulk-generate", label: t("invites.actions.bulkGenerateShort") },
              { href: "#parent-codes", label: t("invites.parents.title") },
            ]}
            label={t("invites.list.generate")}
          />
        }
        subtitle={tf("invites.list.subtitle", {
          joined: joinedCount,
          total: activeRoster.length,
          waiting: waitingStudents.length,
        })}
        title={t("invites.title")}
      />
      <PageTip page="inviteCodes" />

      {waitingStudents.length ? (
        <div className="cl-card cl-invite-banner">
          <div className="min-w-0">
            <b>{tf("invites.list.waitingTitle", { count: waitingStudents.length })}</b>
            <p>{t("invites.list.waitingHelp")}</p>
          </div>
          <Link className="cl-btn-soft min-h-11" href="#bulk-generate" prefetch={false}>
            {t("invites.actions.bulkGenerateShort")}
          </Link>
        </div>
      ) : null}

      <CollapsibleFormSection
        defaultOpen
        description={t("invites.bulk.description")}
        hideLabel={t("common.hideForm")}
        id="bulk-generate"
        showLabel={t("common.showForm")}
        title={t("invites.bulk.title")}
      >
        {studentsError ? (
          <p className="mt-2 text-sm text-red-600">
            {tf("invites.errors.studentsLoadFailed", {
              error: t("common.somethingWentWrong"),
            })}
          </p>
        ) : null}
        <BulkGenerateInviteForm
          labels={bulkLabels}
          students={activeStudents ?? []}
        />
      </CollapsibleFormSection>

      <CollapsibleFormSection
        description={t("invites.parents.description")}
        hideLabel={t("common.hideForm")}
        id="parent-codes"
        showLabel={t("common.showForm")}
        title={t("invites.parents.title")}
      >
        <BulkGenerateInviteForm
          audience="parent"
          labels={parentBulkLabels}
          students={activeStudents ?? []}
        />
      </CollapsibleFormSection>

      <CollapsibleFormSection
        description={t("invites.single.description")}
        hideLabel={t("common.hideForm")}
        id="generate-invite"
        showLabel={t("common.showForm")}
        title={t("invites.single.title")}
      >
        {studentsError ? (
          <p className="mt-2 text-sm text-red-600">
            {tf("invites.errors.studentsLoadFailed", {
              error: t("common.somethingWentWrong"),
            })}
          </p>
        ) : null}
        <GenerateInviteForm
          labels={{
            change: t("invites.single.change"),
            chooseStudent: t("invites.single.chooseStudent"),
            noMatches: t("invites.single.noMatches"),
            searchPlaceholder: t("invites.single.searchPlaceholder"),
            generate: t("invites.actions.generate"),
            generating: t("invites.actions.generating"),
            gradeOption: t("invites.single.gradeOption"),
            noStudents: t("invites.single.noStudents"),
            plainCodeLabel: t("invites.single.plainCodeLabel"),
            studentLabel: t("invites.single.studentLabel"),
          }}
          students={(activeStudents ?? []).filter((student) => !student.profile_id)}
        />
      </CollapsibleFormSection>

      <nav aria-label={t("filters.status")} className="cl-filters">
        {([
          ["", t("filters.all")],
          ["active", t("status.active")],
          ["redeemed", t("status.redeemed")],
          ["revoked", t("status.revoked")],
          ["expired", t("filters.expired")],
        ] as const).map(([value, label]) => (
          <Link
            aria-current={!selectedStudentState && selectedStatus === value ? "page" : undefined}
            className="cl-chip"
            href={inviteCodesPageHref(1, value)}
            key={value || "all"}
            prefetch={false}
          >
            {label}
          </Link>
        ))}
        <span aria-hidden="true" className="cl-filters-divider" />
        {STUDENT_CODE_STATES.map((state) => (
          <Link
            aria-current={selectedStudentState === state ? "page" : undefined}
            className="cl-chip"
            href={studentStateHref(1, state, selectedGrade)}
            key={state}
            prefetch={false}
          >
            {t(studentStateLabelKey(state))}
            <span className="cl-chip-count">{studentStateCounts[state]}</span>
          </Link>
        ))}
      </nav>
      {selectedStudentState && gradeOptions.length ? (
        <nav aria-label={t("students.table.grade")} className="cl-filters">
          {["", ...gradeOptions].map((grade) => (
            <Link
              aria-current={selectedGrade === grade ? "page" : undefined}
              className="cl-chip"
              href={studentStateHref(1, selectedStudentState, grade)}
              key={grade || "all"}
              prefetch={false}
            >
              {grade
                ? `${t("students.table.grade")} ${grade}`
                : t("invites.studentStates.allGrades")}
            </Link>
          ))}
        </nav>
      ) : null}

      <div className="cl-split">
      <div className="cl-main">

      {selectedStudentState ? (
        <section className="cl-sec">
          <header>
            <h2>
              {t(studentStateLabelKey(selectedStudentState))}
              {selectedGrade ? ` · ${t("students.table.grade")} ${selectedGrade}` : ""}
            </h2>
          </header>
          {studentsError ? (
            <p className="notice-box notice-warning">{t("common.somethingWentWrong")}</p>
          ) : stateStudentsPage.length ? (
            <div className="cl-card cl-rows">
              {stateStudentsPage.map((student) => {
                const expiresAt = openCodeExpiry.get(student.id);

                return (
                  <div className="cl-row" key={student.id}>
                    <span aria-hidden="true" className="cl-av">
                      {(student.first_name[0] ?? "") + (student.last_name[0] ?? "")}
                    </span>
                    <span className="cl-grow">
                      <span className="cl-row-title">
                        {student.first_name} {student.last_name}
                      </span>
                      <span className="cl-row-sub">
                        {[student.grade_level ? `${t("students.table.grade")} ${student.grade_level}` : null, student.homeroom]
                          .filter(Boolean)
                          .join(" · ") || "-"}
                      </span>
                    </span>
                    <span className="cl-row-end">
                      {selectedStudentState === "has-code" && expiresAt ? (
                        <span className="cl-row-cols text-right">
                          {tf("invites.list.expiresOn", { date: formatDate(expiresAt, locale) })}
                        </span>
                      ) : null}
                      <span
                        className="cl-tag"
                        data-tone={
                          selectedStudentState === "joined"
                            ? "ok"
                            : selectedStudentState === "has-code"
                              ? "blue"
                              : "warn"
                        }
                      >
                        {t(studentStateLabelKey(selectedStudentState))}
                      </span>
                    </span>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="p-4">
              <NoResultsState
                clearHref="/invite-codes"
                clearLabel={t("filters.clear")}
                description={t("invites.studentStates.empty")}
                title={t("filters.noResults")}
              />
            </div>
          )}
          {stateStudents.length > INVITE_CODES_PAGE_SIZE || page > 1 ? (
            <PaginationControls
              getHref={(nextPage) =>
                studentStateHref(nextPage, selectedStudentState, selectedGrade)
              }
              hasNextPage={stateStudentsHasNext}
              labels={{
                next: t("common.next"),
                page: tf("common.pageNumber", { number: page }),
                previous: t("common.previous"),
              }}
              page={page}
            />
          ) : null}
        </section>
      ) : (
      <section className="cl-sec">
        <header>
          <h2>{t("invites.history.title")}</h2>
        </header>
        {invitesError ? (
          <p className="notice-box notice-warning">
            {tf("invites.errors.codesLoadFailed", {
              error: t("common.somethingWentWrong"),
            })}
          </p>
        ) : null}
        {inviteHistory.length && filteredInviteCodes.length ? (
          <div className="cl-card cl-rows">
            {filteredInviteCodes.map((invite) => {
              const student = studentMap.get(invite.student_roster_id ?? "");
              const name = studentName(student, t);
              const status = inviteDisplayStatus(invite, now);

              return (
                <div className="cl-row" key={invite.id}>
                  <span aria-hidden="true" className="cl-av">
                    {student ? (student.first_name[0] ?? "") + (student.last_name[0] ?? "") : "?"}
                  </span>
                  <span className="cl-grow">
                    <span className="cl-row-title">
                      {name}
                      {invite.audience === "parent" ? (
                        <span className="cl-tag ml-2" data-tone="blue">
                          {t("invites.parents.tag")}
                        </span>
                      ) : null}
                    </span>
                    <span className="cl-row-sub">
                      {[student?.grade_level ? `${t("students.table.grade")} ${student.grade_level}` : null, student?.homeroom]
                        .filter(Boolean)
                        .join(" · ") || "-"}
                    </span>
                  </span>
                  <span className="cl-row-end">
                  <span className="cl-row-cols flex-col items-end gap-0 text-right">
                    <span>
                      {invite.redeemed_at
                        ? tf("invites.list.redeemedOn", { date: formatDate(invite.redeemed_at, locale) })
                        : tf("invites.list.expiresOn", { date: formatDate(invite.expires_at, locale) })}
                    </span>
                    <span className="text-[12px]">
                      {tf("invites.list.createdOn", { date: formatDate(invite.created_at, locale) })}
                    </span>
                  </span>
                  <span
                    className="cl-tag"
                    data-tone={status === "active" ? "blue" : status === "redeemed" ? "ok" : status === "revoked" ? "warn" : undefined}
                  >
                    {statusLabel(status, t)}
                  </span>
                  <RevokeForm
                    invite={invite}
                    labels={{
                      alreadyUsedOrInactive: "",
                      cancel: t("common.cancel"),
                      confirm: t("feedback.confirm"),
                      confirmDescription: t("feedback.cannotBeUndone"),
                      confirmRevoke: t("feedback.revokeInviteCode"),
                      revoke: t("invites.actions.revoke"),
                      revoking: t("invites.actions.revoking"),
                    }}
                  />
                  </span>
                </div>
              );
            })}
          </div>
        ) : inviteHistory.length && selectedStatus ? (
          <div className="p-4">
            <NoResultsState
              clearHref="/invite-codes"
              clearLabel={t("filters.clear")}
              description={t("filters.noResultsDescription")}
              title={t("filters.noResults")}
            />
          </div>
        ) : (
          <div className="p-4">
            <EmptyState
              action={
                <>
                  <FormSectionToggleButton targetId="generate-invite">
                    {t("invites.actions.generate")}
                  </FormSectionToggleButton>
                  <FormSectionToggleButton targetId="bulk-generate" variant="secondary">
                    {t("invites.actions.bulkGenerateShort")}
                  </FormSectionToggleButton>
                </>
              }
              description={t("invites.empty.description")}
              title={t("invites.empty.title")}
            />
          </div>
        )}
        {!invitesError && (filteredInviteCodes.length > 0 || page > 1) ? (
          <PaginationControls
            getHref={(nextPage) =>
              inviteCodesPageHref(nextPage, selectedStatus)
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
      )}
      </div>

      <aside className="cl-side">
        <Widget title={t("invites.list.progress")}>
          <div className="flex items-center gap-4">
            <span
              aria-hidden="true"
              className="cl-ring"
              style={{
                background: `conic-gradient(var(--cl-green) ${joinedPercent * 3.6}deg, var(--card-soft) 0)`,
              }}
            >
              <b>{joinedPercent}%</b>
            </span>
            <p className="text-[13.5px] text-[var(--muted)]">
              {tf("invites.list.progressText", { joined: joinedCount, total: activeRoster.length })}
            </p>
          </div>
        </Widget>
        <Widget
          link={{ href: "/students", label: t("nav.students") }}
          title={t("students.list.notJoinedYet")}
        >
          {waitingStudents.length ? (
            waitingStudents.slice(0, 5).map((student) => (
              <div key={student.id}>
                <b className="block text-sm">
                  {student.first_name} {student.last_name}
                </b>
                <span className="text-[13px] text-[var(--muted)]">
                  {[student.grade_level ? `${t("students.table.grade")} ${student.grade_level}` : null, student.homeroom]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </div>
            ))
          ) : (
            <p className="text-sm text-[var(--muted)]">{t("students.list.everyoneJoined")}</p>
          )}
        </Widget>
      </aside>
      </div>
    </div>
  );
}

function RevokeForm({
  invite,
  labels,
}: {
  invite: InviteCode;
  labels: {
    alreadyUsedOrInactive: string;
    cancel: string;
    confirm: string;
    confirmDescription: string;
    confirmRevoke: string;
    revoke: string;
    revoking: string;
  };
}) {
  const canRevoke =
    invite.status === "active" && invite.use_count === 0 && !invite.redeemed_at;

  if (!canRevoke) {
    return (
      <span className="text-sm text-zinc-500">
        {labels.alreadyUsedOrInactive}
      </span>
    );
  }

  return (
    <form action={revokeInviteCode}>
      <input name="invite_code_id" type="hidden" value={invite.id} />
      <ConfirmSubmitButton
        cancelLabel={labels.cancel}
        className="btn btn-quiet min-h-9 px-3"
        confirmDescription={labels.confirmDescription}
        confirmLabel={labels.confirm}
        confirmTitle={labels.confirmRevoke}
        pendingLabel={labels.revoking}
      >
        {labels.revoke}
      </ConfirmSubmitButton>
    </form>
  );
}

function studentName(student: ActiveStudent | undefined, t: (key: string) => string) {
  return student
    ? `${student.first_name} ${student.last_name}`
    : t("invites.fallback.rosterStudent");
}

function statusLabel(status: string, t: (key: string) => string) {
  if (status === "active") {
    return t("status.active");
  }

  if (status === "revoked") {
    return t("status.revoked");
  }

  if (status === "redeemed") {
    return t("status.redeemed");
  }

  if (status === "expired") {
    return t("filters.expired");
  }

  return status;
}

function inviteDisplayStatus(invite: InviteCode, now: string) {
  if (invite.status === "active" && invite.expires_at < now) {
    return "expired";
  }

  return invite.status;
}

function parseInviteStatusFilter(value: string) {
  return ["active", "redeemed", "revoked", "expired"].includes(value)
    ? value
    : "";
}

function parseStudentCodeState(value: string): StudentCodeState | null {
  return STUDENT_CODE_STATES.includes(value as StudentCodeState)
    ? (value as StudentCodeState)
    : null;
}

function studentStateLabelKey(state: StudentCodeState) {
  return state === "joined"
    ? "invites.studentStates.joined"
    : state === "has-code"
      ? "invites.studentStates.hasCode"
      : "invites.studentStates.noCode";
}

function studentStateHref(page: number, state: StudentCodeState, grade: string) {
  const params = new URLSearchParams({ students: state });

  if (grade) {
    params.set("grade", grade);
  }

  if (page > 1) {
    params.set("page", String(page));
  }

  return `/invite-codes?${params.toString()}`;
}

function inviteCodesPageHref(page: number, selectedStatus: string) {
  const params = new URLSearchParams();

  if (selectedStatus) {
    params.set("status", selectedStatus);
  }

  if (page > 1) {
    params.set("page", String(page));
  }

  const query = params.toString();

  return query ? `/invite-codes?${query}` : "/invite-codes";
}
