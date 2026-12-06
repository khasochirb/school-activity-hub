import Link from "next/link";
import { requirePlatformAdmin } from "@/lib/auth/platform-admin";
import { PendingSubmitButton } from "@/components/pending-submit-button";
import { parseFeedbackStatus, type FeedbackStatus } from "@/lib/feedback/feedback-form";
import { formatDateTime } from "@/lib/i18n/date-format";
import { formatTranslation, getDictionary, translate } from "@/lib/i18n/dictionary";
import { getCurrentLocale } from "@/lib/i18n/get-locale";
import { createAdminClient } from "@/lib/supabase/admin";
import { setFeedbackStatus } from "./actions";

type FeedbackRow = {
  created_at: string;
  id: string;
  kind: string;
  message: string;
  page_path: string | null;
  profiles: { full_name: string | null } | null;
  role: string | null;
  schools: { name: string | null } | null;
  status: FeedbackStatus;
};

// What people across the schools told the platform team. Student names are
// not shown: only that a student wrote it, and from which school.
export default async function FeedbackInboxPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  await requirePlatformAdmin();

  const filter = parseFeedbackStatus((await searchParams).status) ?? "new";
  const locale = await getCurrentLocale();
  const dictionary = getDictionary(locale);
  const t = (key: string) => translate(dictionary, key);
  const admin = createAdminClient();
  const [{ data, error }, ...counts] = await Promise.all([
    admin
      .from("platform_feedback")
      .select("id, kind, message, page_path, role, status, created_at, profiles(full_name), schools(name)")
      .eq("status", filter)
      .order("created_at", { ascending: false })
      .limit(200)
      .returns<FeedbackRow[]>(),
    ...(["new", "seen", "done"] as const).map((status) =>
      admin.from("platform_feedback").select("id", { count: "exact", head: true }).eq("status", status),
    ),
  ]);
  const countOf = (index: number) => counts[index]?.count ?? 0;
  const rows = data ?? [];
  const sender = (row: FeedbackRow) => {
    if (!row.role) return t("platformFeedback.inbox.unknownSender");
    if (row.role === "student") return t("roles.student");

    const role = t(row.role === "school_admin" ? "roles.schoolAdmin" : `roles.${row.role}`);

    return row.profiles?.full_name ? `${row.profiles.full_name} · ${role}` : role;
  };

  return (
    <>
      <header className="console-top">
        <p className="console-crumb">
          <span>{t("nav.platform")}</span> / <b>{t("platformFeedback.inbox.title")}</b>
        </p>
      </header>
      <div className="console-body feedback-inbox">
      <div className="console-title">
        <h1>{t("platformFeedback.inbox.title")}</h1>
        <p>{t("platformFeedback.inbox.subtitle")}</p>
      </div>
      <nav className="cl-filters" aria-label={t("platformFeedback.inbox.title")}>
        {(["new", "seen", "done"] as const).map((status, index) => (
          <Link
            aria-current={filter === status ? "page" : undefined}
            className="cl-chip"
            href={`/super-admin/feedback?status=${status}`}
            key={status}
            prefetch={false}
          >
            {t(`platformFeedback.status.${status}`)}
            <span className="cl-chip-count">{countOf(index)}</span>
          </Link>
        ))}
      </nav>
      {error ? (
        <p className="notice-box notice-danger">{t("platformFeedback.inbox.unavailable")}</p>
      ) : rows.length ? (
        <ul className="feedback-list">
          {rows.map((row) => (
            <li className="cl-card feedback-item" key={row.id}>
              <div className="feedback-item-top">
                <span className="badge feedback-kind" data-kind={row.kind}>
                  {t(`platformFeedback.kinds.${row.kind}`)}
                </span>
                <span className="feedback-from">
                  {sender(row)}
                  {row.schools?.name ? ` · ${row.schools.name}` : ""}
                </span>
                <time dateTime={row.created_at}>{formatDateTime(row.created_at, locale)}</time>
              </div>
              <p className="feedback-message">{row.message}</p>
              {row.page_path ? (
                <p className="feedback-page">
                  {t("platformFeedback.page")}: <code>{row.page_path}</code>
                </p>
              ) : null}
              <div className="feedback-actions">
                {(["new", "seen", "done"] as const)
                  .filter((status) => status !== row.status)
                  .map((status) => (
                    <form action={setFeedbackStatus} key={status}>
                      <input name="feedback_id" type="hidden" value={row.id} />
                      <input name="status" type="hidden" value={status} />
                      <PendingSubmitButton className="btn btn-secondary min-h-9 px-3" pendingLabel="…">
                        {t(`platformFeedback.inbox.mark.${status}`)}
                      </PendingSubmitButton>
                    </form>
                  ))}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="cl-card cl-empty">
          {formatTranslation(dictionary, "platformFeedback.inbox.empty", {
            status: t(`platformFeedback.status.${filter}`),
          })}
        </p>
      )}
      </div>
    </>
  );
}
