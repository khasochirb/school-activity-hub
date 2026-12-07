"use client";

import { useActionState, useState } from "react";
import { submitKeepingInput } from "@/components/submit-keeping-input";
import { FEEDBACK_KINDS, FEEDBACK_MESSAGE_MAX, type FeedbackKind } from "@/lib/feedback/feedback-form";
import { sendFeedback, type FeedbackActionState } from "./actions";

const initialState: FeedbackActionState = { message: "", success: false };

export type FeedbackFormLabels = {
  another: string;
  kind: string;
  kinds: Record<FeedbackKind, string>;
  message: string;
  messagePlaceholder: string;
  page: string;
  send: string;
  sending: string;
};

// A few words to the platform team. Remembers the page the person came from,
// so a problem report says where it happened.
export function FeedbackForm({ from, labels }: { from: string | null; labels: FeedbackFormLabels }) {
  const [state, formAction, pending] = useActionState(sendFeedback, initialState);
  const [kind, setKind] = useState<FeedbackKind>("problem");
  const page = from ?? "";
  const [round, setRound] = useState(0);
  const [dismissed, setDismissed] = useState<FeedbackActionState | null>(null);

  if (state.success && dismissed !== state) {
    return (
      <div className="feedback-done">
        <p className="notice-box notice-success" role="status">
          {state.message}
        </p>
        <button
          className="btn btn-secondary"
          onClick={() => {
            setDismissed(state);
            setRound((value) => value + 1);
          }}
          type="button"
        >
          {labels.another}
        </button>
      </div>
    );
  }

  return (
    <form className="feedback-form" key={round} onSubmit={submitKeepingInput(formAction)}>
      <fieldset className="feedback-kinds">
        <legend>{labels.kind}</legend>
        {FEEDBACK_KINDS.map((option) => (
          <label data-checked={kind === option ? "" : undefined} key={option}>
            <input checked={kind === option} name="kind" onChange={() => setKind(option)} type="radio" value={option} />
            <span>{labels.kinds[option]}</span>
          </label>
        ))}
      </fieldset>
      <label className="survey-field">
        <span>{labels.message}</span>
        <textarea maxLength={FEEDBACK_MESSAGE_MAX} name="message" placeholder={labels.messagePlaceholder} required rows={6} />
      </label>
      {page ? (
        <p className="feedback-page">
          {labels.page}: <code>{page}</code>
        </p>
      ) : null}
      <input name="page_path" type="hidden" value={page} />
      {state.message && !state.success ? (
        <p className="notice-box notice-danger" role="alert">
          {state.message}
        </p>
      ) : null}
      <button className="btn btn-primary min-h-11 w-full sm:w-auto" disabled={pending} type="submit">
        {pending ? labels.sending : labels.send}
      </button>
    </form>
  );
}
