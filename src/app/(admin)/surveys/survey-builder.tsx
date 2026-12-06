"use client";

import { useActionState, useId, useRef, useState } from "react";
import { submitKeepingInput } from "@/components/submit-keeping-input";
import {
  SURVEY_LIMITS,
  SURVEY_QUESTION_KINDS,
  isChoiceKind,
  type SurveyAudience,
  type SurveyQuestion,
  type SurveyQuestionKind,
} from "@/lib/surveys/survey-form";
import { saveSurvey, type SurveyActionState } from "./actions";

const initialState: SurveyActionState = { message: "", success: false };
const GRADES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

export type SurveyBuilderLabels = {
  addOption: string;
  addQuestion: string;
  anonymous: string;
  anonymousHint: string;
  anonymousLocked: string;
  audience: string;
  audiences: Record<SurveyAudience, string>;
  closesOn: string;
  closesOnHint: string;
  delete: string;
  description: string;
  descriptionPlaceholder: string;
  empty: string;
  grade: string;
  grades: string;
  gradesHint: string;
  kinds: Record<SurveyQuestionKind, string>;
  locked: string;
  moveDown: string;
  moveUp: string;
  option: string;
  optionPlaceholder: string;
  prompt: string;
  promptPlaceholder: string;
  questions: string;
  removeOption: string;
  required: string;
  save: string;
  saveAndOpen: string;
  saveAndOpenHint: string;
  saveDraft: string;
  saving: string;
  scaleHint: string;
  title: string;
  titlePlaceholder: string;
  type: string;
};

export type SurveyBuilderInitial = {
  anonymous: boolean;
  isDraft: boolean;
  audience: SurveyAudience;
  closesOn: string;
  description: string;
  grades: number[];
  id: string | null;
  questions: SurveyQuestion[];
  title: string;
};

type Draft = Omit<SurveyQuestion, "id"> & { id?: string; key: string };

// A school admin or teacher builds a survey here: who it asks, whether it is
// anonymous, until when, and its questions. Once anyone has answered, the
// questions stay as they are (`locked`), so every answer means the same thing.
export function SurveyBuilder({
  initial,
  labels,
  locked,
}: {
  initial: SurveyBuilderInitial;
  labels: SurveyBuilderLabels;
  locked: boolean;
}) {
  const [state, formAction, pending] = useActionState(saveSurvey, initialState);
  const isDraft = initial.isDraft;
  const [audience, setAudience] = useState<SurveyAudience>(initial.audience);
  const [questions, setQuestions] = useState<Draft[]>(() =>
    initial.questions.map((question, index) => ({ ...question, key: `q${index}` })),
  );
  const counter = useRef(initial.questions.length);
  const baseId = useId();

  const update = (key: string, change: Partial<Draft>) =>
    setQuestions((current) => current.map((q) => (q.key === key ? { ...q, ...change } : q)));
  const move = (index: number, by: number) =>
    setQuestions((current) => {
      const next = [...current];
      const [item] = next.splice(index, 1);
      next.splice(index + by, 0, item);
      return next;
    });
  const add = (kind: SurveyQuestionKind) =>
    setQuestions((current) => [
      ...current,
      {
        key: `q${(counter.current += 1)}`,
        kind,
        options: isChoiceKind(kind) ? ["", ""] : [],
        prompt: "",
        required: true,
      },
    ]);

  return (
    <form className="join-builder survey-builder" onSubmit={submitKeepingInput(formAction)}>
      {initial.id ? <input name="survey_id" type="hidden" value={initial.id} /> : null}
      <input
        name="questions"
        type="hidden"
        value={JSON.stringify(
          questions.map(({ id, kind, options, prompt, required }) => ({ id, kind, options, prompt, required })),
        )}
      />

      <div className="survey-fields">
        <label className="survey-field">
          <span>{labels.title}</span>
          <input
            defaultValue={initial.title}
            maxLength={SURVEY_LIMITS.title}
            name="title"
            placeholder={labels.titlePlaceholder}
            required
          />
        </label>
        <label className="survey-field">
          <span>{labels.description}</span>
          <textarea
            defaultValue={initial.description}
            maxLength={SURVEY_LIMITS.description}
            name="description"
            placeholder={labels.descriptionPlaceholder}
            rows={3}
          />
        </label>
      </div>

      <fieldset className="join-mode survey-audience">
        <legend>{labels.audience}</legend>
        {(["students", "staff", "everyone"] as const).map((option) => (
          <label data-checked={audience === option ? "" : undefined} key={option}>
            <input
              checked={audience === option}
              name="audience"
              onChange={() => setAudience(option)}
              type="radio"
              value={option}
            />
            <span>
              <b>{labels.audiences[option]}</b>
            </span>
          </label>
        ))}
      </fieldset>

      {audience !== "staff" ? (
        <fieldset className="survey-grades">
          <legend>{labels.grades}</legend>
          <p>{labels.gradesHint}</p>
          <div>
            {GRADES.map((grade) => (
              <label key={grade}>
                <input defaultChecked={initial.grades.includes(grade)} name="grades" type="checkbox" value={grade} />
                <span>{labels.grade.replace("{grade}", String(grade))}</span>
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}

      <div className="survey-options-row">
        <label className="join-switch survey-anon">
          <input defaultChecked={initial.anonymous} disabled={locked} name="anonymous" type="checkbox" />
          <span>
            {labels.anonymous}
            <small>{locked ? labels.anonymousLocked : labels.anonymousHint}</small>
          </span>
        </label>
        {locked && initial.anonymous ? <input name="anonymous" type="hidden" value="on" /> : null}
        <label className="survey-field survey-close">
          <span>{labels.closesOn}</span>
          <input defaultValue={initial.closesOn} name="closes_on" type="date" />
          <small>{labels.closesOnHint}</small>
        </label>
      </div>

      <section className="join-builder-questions">
        <header>
          <h3>{labels.questions}</h3>
          {locked ? <p className="notice-box">{labels.locked}</p> : null}
        </header>

        {questions.length ? null : <p className="join-builder-empty">{labels.empty}</p>}

        <ol>
          {questions.map((question, index) => {
            const promptId = `${baseId}-${question.key}-prompt`;
            const typeId = `${baseId}-${question.key}-type`;

            return (
              <li className="join-builder-q" key={question.key}>
                <div className="join-builder-q-top">
                  <span className="join-q-num">{index + 1}</span>
                  <label className="sr-only" htmlFor={promptId}>
                    {labels.prompt}
                  </label>
                  <input
                    disabled={locked}
                    id={promptId}
                    maxLength={SURVEY_LIMITS.prompt}
                    onChange={(event) => update(question.key, { prompt: event.target.value })}
                    placeholder={labels.promptPlaceholder}
                    value={question.prompt}
                  />
                  <label className="sr-only" htmlFor={typeId}>
                    {labels.type}
                  </label>
                  <select
                    disabled={locked}
                    id={typeId}
                    onChange={(event) => {
                      const kind = event.target.value as SurveyQuestionKind;
                      update(question.key, {
                        kind,
                        options: isChoiceKind(kind)
                          ? question.options.length >= 2
                            ? question.options
                            : ["", ""]
                          : [],
                      });
                    }}
                    value={question.kind}
                  >
                    {SURVEY_QUESTION_KINDS.map((kind) => (
                      <option key={kind} value={kind}>
                        {labels.kinds[kind]}
                      </option>
                    ))}
                  </select>
                </div>

                {isChoiceKind(question.kind) ? (
                  <ul className="join-builder-options">
                    {question.options.map((option, optionIndex) => (
                      <li key={optionIndex}>
                        <span aria-hidden="true" data-kind={question.kind} />
                        <input
                          aria-label={`${labels.option} ${optionIndex + 1}`}
                          disabled={locked}
                          maxLength={SURVEY_LIMITS.option}
                          onChange={(event) =>
                            update(question.key, {
                              options: question.options.map((value, i) => (i === optionIndex ? event.target.value : value)),
                            })
                          }
                          placeholder={`${labels.optionPlaceholder} ${optionIndex + 1}`}
                          value={option}
                        />
                        {locked ? null : (
                          <button
                            aria-label={labels.removeOption}
                            className="join-icon-btn"
                            disabled={question.options.length <= 2}
                            onClick={() =>
                              update(question.key, { options: question.options.filter((_, i) => i !== optionIndex) })
                            }
                            type="button"
                          >
                            ×
                          </button>
                        )}
                      </li>
                    ))}
                    {!locked && question.options.length < SURVEY_LIMITS.options ? (
                      <li>
                        <button
                          className="join-link-btn"
                          onClick={() => update(question.key, { options: [...question.options, ""] })}
                          type="button"
                        >
                          + {labels.addOption}
                        </button>
                      </li>
                    ) : null}
                  </ul>
                ) : question.kind === "scale" ? (
                  <div aria-hidden="true" className="survey-scale-preview">
                    {[1, 2, 3, 4, 5].map((value) => (
                      <span key={value}>{value}</span>
                    ))}
                    <small>{labels.scaleHint}</small>
                  </div>
                ) : (
                  <div aria-hidden="true" className="join-builder-preview" data-kind={question.kind} />
                )}

                {locked ? null : (
                  <div className="join-builder-q-foot">
                    <label className="join-switch">
                      <input
                        checked={question.required}
                        onChange={(event) => update(question.key, { required: event.target.checked })}
                        type="checkbox"
                      />
                      <span>{labels.required}</span>
                    </label>
                    <span className="join-builder-tools">
                      <button
                        aria-label={labels.moveUp}
                        className="join-icon-btn"
                        disabled={index === 0}
                        onClick={() => move(index, -1)}
                        type="button"
                      >
                        ↑
                      </button>
                      <button
                        aria-label={labels.moveDown}
                        className="join-icon-btn"
                        disabled={index === questions.length - 1}
                        onClick={() => move(index, 1)}
                        type="button"
                      >
                        ↓
                      </button>
                      <button
                        className="join-link-btn"
                        data-tone="danger"
                        onClick={() => setQuestions((current) => current.filter((q) => q.key !== question.key))}
                        type="button"
                      >
                        {labels.delete}
                      </button>
                    </span>
                  </div>
                )}
              </li>
            );
          })}
        </ol>

        {!locked && questions.length < SURVEY_LIMITS.questions ? (
          <div className="join-builder-add">
            <span>{labels.addQuestion}:</span>
            {SURVEY_QUESTION_KINDS.map((kind) => (
              <button className="cl-chip" key={kind} onClick={() => add(kind)} type="button">
                + {labels.kinds[kind]}
              </button>
            ))}
          </div>
        ) : null}
      </section>

      {state.message && !state.success ? (
        <p className="notice-box notice-danger" role="alert">
          {state.message}
        </p>
      ) : null}
      {isDraft ? (
        <div className="survey-save-row">
          <button className="btn btn-primary min-h-11" disabled={pending} name="then" type="submit" value="open">
            {pending ? labels.saving : labels.saveAndOpen}
          </button>
          <button className="btn btn-secondary min-h-11" disabled={pending} type="submit">
            {labels.saveDraft}
          </button>
          <small>{labels.saveAndOpenHint}</small>
        </div>
      ) : (
        <button className="btn btn-primary min-h-11 w-full sm:w-auto" disabled={pending} type="submit">
          {pending ? labels.saving : labels.save}
        </button>
      )}
    </form>
  );
}
