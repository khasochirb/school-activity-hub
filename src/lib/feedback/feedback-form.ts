// Feedback to the platform team: the checks shared by the form and the
// server action. No imports, so the tests can run it.

export const FEEDBACK_KINDS = ["problem", "idea", "question", "other"] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];

export const FEEDBACK_STATUSES = ["new", "seen", "done"] as const;
export type FeedbackStatus = (typeof FEEDBACK_STATUSES)[number];

export const FEEDBACK_MESSAGE_MAX = 2000;

// Only a path inside the site, without its query string, so nothing private
// in a link (a code, a search) is kept.
export function cleanPagePath(value: unknown) {
  if (typeof value !== "string") return null;

  const path = value.trim().split(/[?#]/)[0];

  return /^\/(?!\/)[A-Za-z0-9/_.\-[\]]{0,299}$/.test(path) ? path : null;
}

export function parseFeedback(input: { kind: unknown; message: unknown; pagePath: unknown }):
  | { error: "invalidKind" | "messageRequired" | "messageTooLong"; kind?: undefined; message?: undefined; pagePath?: undefined }
  | { error?: undefined; kind: FeedbackKind; message: string; pagePath: string | null } {
  const kind = FEEDBACK_KINDS.find((option) => option === input.kind);
  const message = typeof input.message === "string" ? input.message.trim() : "";

  if (!kind) return { error: "invalidKind" };
  if (!message) return { error: "messageRequired" };
  if (message.length > FEEDBACK_MESSAGE_MAX) return { error: "messageTooLong" };

  return { kind, message, pagePath: cleanPagePath(input.pagePath) };
}

export function parseFeedbackStatus(value: unknown): FeedbackStatus | null {
  return FEEDBACK_STATUSES.find((status) => status === value) ?? null;
}
