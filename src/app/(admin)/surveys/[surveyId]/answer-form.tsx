"use client";

import { useActionState } from "react";
import { submitKeepingInput } from "@/components/submit-keeping-input";
import { SCALE_VALUES, SURVEY_LIMITS, type SurveyQuestion } from "@/lib/surveys/survey-form";
import { submitSurveyResponse, type SurveyActionState } from "../actions";

const initialState: SurveyActionState = { message: "", success: false };

export type AnswerFormLabels = {
  optional: string;
  scaleHigh: string;
  scaleLow: string;
  send: string;
  sending: string;
};

// The survey as the person answering it sees it. After sending, the page
// shows the thank-you in place of the form.
export function SurveyAnswerForm({
  labels,
  questions,
  surveyId,
}: {
  labels: AnswerFormLabels;
  questions: SurveyQuestion[];
  surveyId: string;
}) {
  const [state, formAction, pending] = useActionState(submitSurveyResponse, initialState);

  if (state.success) {
    return (
      <p className="notice-box notice-success survey-thanks" role="status">
        {state.message}
      </p>
    );
  }

  return (
    <form className="join-apply survey-answer" onSubmit={submitKeepingInput(formAction)}>
      <input name="survey_id" type="hidden" value={surveyId} />
      {questions.map((question, index) => {
        const name = `q_${question.id}`;
        const invalid = state.questionId === question.id;

        return (
          <fieldset aria-invalid={invalid || undefined} className="join-q" key={question.id}>
            <legend>
              <span className="join-q-num">{index + 1}</span>
              {question.prompt}
              {question.required ? (
                <span aria-hidden="true" className="join-q-req">
                  *
                </span>
              ) : (
                <span className="join-q-opt">{labels.optional}</span>
              )}
            </legend>
            {question.kind === "short" ? (
              <input maxLength={SURVEY_LIMITS.answerShort} name={name} required={question.required} />
            ) : question.kind === "long" ? (
              <textarea maxLength={SURVEY_LIMITS.answerLong} name={name} required={question.required} rows={4} />
            ) : question.kind === "scale" ? (
              <div className="survey-scale">
                <div>
                  {SCALE_VALUES.map((value) => (
                    <label key={value}>
                      <input name={name} required={question.required} type="radio" value={value} />
                      <span>{value}</span>
                    </label>
                  ))}
                </div>
                <p>
                  <small>{labels.scaleLow}</small>
                  <small>{labels.scaleHigh}</small>
                </p>
              </div>
            ) : (
              <div className="join-q-options">
                {question.options.map((option) => (
                  <label key={option}>
                    <input
                      name={name}
                      required={question.kind === "choice" && question.required}
                      type={question.kind === "choice" ? "radio" : "checkbox"}
                      value={option}
                    />
                    <span>{option}</span>
                  </label>
                ))}
              </div>
            )}
            {invalid ? <p className="join-q-error">{state.message}</p> : null}
          </fieldset>
        );
      })}
      {state.message && !state.questionId ? (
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
