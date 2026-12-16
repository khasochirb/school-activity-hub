"use client";

import { useActionState, useMemo, useState } from "react";
import { selectedCountLabel, toggleAll, toggleOne } from "./selection";
import { useFormStatus } from "react-dom";
import { ActionToast } from "@/components/toast-provider";
import {
  bulkGenerateInviteCodes,
  type BulkGenerateInviteState,
} from "./actions";

type ActiveStudent = {
  id: string;
  first_name: string;
  last_name: string;
  grade_level: string | null;
  homeroom: string | null;
  student_number: string | null;
  profile_id: string | null;
};

const initialState: BulkGenerateInviteState = {
  codes: [],
  csv: "",
  message: "",
  success: false,
  text: "",
};

type BulkGenerateInviteFormLabels = {
  allUnlinkedDescription: string;
  allUnlinkedLabel: string;
  anyClassGroup: string;
  anyGrade: string;
  bulkSubmit: string;
  classGroup: string;
  copyTextList: string;
  downloadCsv: string;
  filteredDescription: string;
  filteredLabel: string;
  generatedTitle: string;
  generating: string;
  grade: string;
  noEligibleStudents: string;
  replaceExisting: string;
  replaceExistingDescription: string;
  scope: string;
  selectedDescription: string;
  selectedLabel: string;
  selectAll: string;
  selectedCount: string;
  selectStudents: string;
  selectStudentsDescription: string;
};

export function BulkGenerateInviteForm({
  audience = "student",
  labels,
  students,
}: {
  /** Parent codes can be made for every student, signed up or not. */
  audience?: "parent" | "student";
  labels: BulkGenerateInviteFormLabels;
  students: ActiveStudent[];
}) {
  const [state, formAction] = useActionState(
    bulkGenerateInviteCodes,
    initialState,
  );
  const [mode, setMode] = useState("all_unlinked");
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [grade, setGrade] = useState("");
  const [classGroup, setClassGroup] = useState("");
  const eligibleStudents = useMemo(
    () =>
      audience === "parent" ? students : students.filter((student) => !student.profile_id),
    [audience, students],
  );
  const gradeOptions = useMemo(
    () => uniqueOptions(eligibleStudents.map((student) => student.grade_level)),
    [eligibleStudents],
  );
  // Only the classes of the chosen grade, so 9 offers 9а…9ё and not 12е.
  const classGroupOptions = useMemo(
    () =>
      uniqueOptions(
        eligibleStudents
          .filter((student) => !grade || student.grade_level?.trim() === grade)
          .map((student) => student.homeroom),
      ),
    [eligibleStudents, grade],
  );
  // The grade and class pickers narrow the list below as well as the codes
  // made, except under "all unlinked students", which ignores them.
  const filtersApply = mode !== "all_unlinked";
  const visibleStudents = useMemo(
    () =>
      filtersApply
        ? eligibleStudents.filter(
            (student) =>
              (!grade || student.grade_level?.trim() === grade) &&
              (!classGroup || student.homeroom?.trim() === classGroup),
          )
        : eligibleStudents,
    [classGroup, eligibleStudents, filtersApply, grade],
  );
  const hasEligibleStudents = eligibleStudents.length > 0;
  const visibleIds = visibleStudents.map((student) => student.id);
  const selectedVisibleCount = visibleIds.filter((id) => selected.has(id)).length;
  const allSelected = visibleIds.length > 0 && selectedVisibleCount === visibleIds.length;
  const someSelected = !allSelected && selectedVisibleCount > 0;

  function chooseGrade(nextGrade: string) {
    setGrade(nextGrade);

    // Drop a class that is not in the new grade.
    if (
      classGroup &&
      nextGrade &&
      !eligibleStudents.some(
        (student) =>
          student.grade_level?.trim() === nextGrade &&
          student.homeroom?.trim() === classGroup,
      )
    ) {
      setClassGroup("");
    }
  }

  function chooseAll(checked: boolean) {
    setSelected(toggleAll(visibleIds, checked));
    if (checked) setMode("selected");
  }

  function chooseOne(id: string, checked: boolean) {
    setSelected((current) => toggleOne(current, id, checked));
    if (checked) setMode("selected");
  }

  return (
    <div className="compact-form-xl flex flex-col gap-3">
      <form action={formAction} className="flex flex-col gap-3">
        <ActionToast message={state.message} success={state.success} />
        <input name="audience" type="hidden" value={audience} />
        <fieldset className="flex flex-col gap-3">
          <legend className="text-sm font-semibold text-slate-800">
            {labels.scope}
          </legend>
          <RadioOption
            checked={mode === "all_unlinked"}
            description={labels.allUnlinkedDescription}
            label={labels.allUnlinkedLabel}
            name="bulk_mode"
            onChange={() => setMode("all_unlinked")}
            value="all_unlinked"
          />
          <RadioOption
            checked={mode === "filtered"}
            description={labels.filteredDescription}
            label={labels.filteredLabel}
            name="bulk_mode"
            onChange={() => setMode("filtered")}
            value="filtered"
          />
          <RadioOption
            checked={mode === "selected"}
            description={labels.selectedDescription}
            label={labels.selectedLabel}
            name="bulk_mode"
            onChange={() => setMode("selected")}
            value="selected"
          />
        </fieldset>

        <div className="grid gap-3 sm:grid-cols-[minmax(10rem,14rem)_minmax(10rem,14rem)]">
          <label className="flex flex-col gap-2 text-sm font-semibold text-slate-800">
            {labels.grade}
            <select
              className="h-11 rounded-md border bg-white px-3 text-base outline-none transition disabled:bg-slate-100"
              disabled={!filtersApply || !gradeOptions.length}
              name="grade"
              onChange={(event) => chooseGrade(event.target.value)}
              value={grade}
            >
              <option value="">{labels.anyGrade}</option>
              {gradeOptions.map((grade) => (
                <option key={grade} value={grade}>
                  {grade}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-2 text-sm font-semibold text-slate-800">
            {labels.classGroup}
            <select
              className="h-11 rounded-md border bg-white px-3 text-base outline-none transition disabled:bg-slate-100"
              disabled={!filtersApply || !classGroupOptions.length}
              name="class_group"
              onChange={(event) => setClassGroup(event.target.value)}
              value={classGroup}
            >
              <option value="">{labels.anyClassGroup}</option>
              {classGroupOptions.map((classGroup) => (
                <option key={classGroup} value={classGroup}>
                  {classGroup}
                </option>
              ))}
            </select>
          </label>
        </div>

        <label className="flex cursor-pointer items-start gap-3 rounded-md border border-slate-200 p-3">
          <input className="mt-1 cursor-pointer" name="replace_existing" type="checkbox" />
          <span>
            <span className="block text-sm font-semibold text-slate-900">
              {labels.replaceExisting}
            </span>
            <span className="mt-1 block text-sm text-slate-600">
              {labels.replaceExistingDescription}
            </span>
          </span>
        </label>

        <div className="rounded-md border border-slate-200">
          <div className="border-b border-slate-200 p-4">
            <p className="text-sm font-semibold text-slate-800">
              {labels.selectStudents}
            </p>
            <p className="mt-1 text-sm text-slate-600">
              {labels.selectStudentsDescription}
            </p>
            {hasEligibleStudents ? (
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-slate-800">
                  <input
                    checked={allSelected}
                    className="cursor-pointer"
                    onChange={(event) => chooseAll(event.target.checked)}
                    ref={(input) => {
                      if (input) input.indeterminate = someSelected;
                    }}
                    type="checkbox"
                  />
                  {labels.selectAll}
                </label>
                <span aria-live="polite" className="text-sm text-slate-600">
                  {selectedCountLabel(labels.selectedCount, selectedVisibleCount, visibleIds.length)}
                </span>
              </div>
            ) : null}
          </div>
          {visibleStudents.length ? (
            <div className="max-h-72 divide-y divide-slate-200 overflow-y-auto">
              {visibleStudents.map((student) => (
                <label
                  className="flex cursor-pointer items-start gap-3 p-4 text-sm"
                  key={student.id}
                >
                  <input
                    checked={selected.has(student.id)}
                    className="mt-1 cursor-pointer"
                    name={mode === "selected" ? "student_roster_ids" : undefined}
                    onChange={(event) => chooseOne(student.id, event.target.checked)}
                    type="checkbox"
                    value={student.id}
                  />
                  <span>
                    <span className="font-semibold text-slate-950">
                      {studentName(student)}
                    </span>
                    <span className="mt-1 block text-slate-600">
                      {labels.grade} {student.grade_level || "-"}
                      {student.homeroom ? `, ${student.homeroom}` : ""}
                      {student.student_number
                        ? `, ${student.student_number}`
                        : ""}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          ) : (
            <p className="p-4 text-sm text-slate-600">
              {labels.noEligibleStudents}
            </p>
          )}
        </div>

        {state.message ? (
          <p
            className={
              state.success
                ? "notice-box notice-success"
                : "notice-box notice-danger"
            }
            role="status"
          >
            {state.message}
          </p>
        ) : null}

        <SubmitButton
          disabled={!hasEligibleStudents}
          generatingLabel={labels.generating}
          submitLabel={labels.bulkSubmit}
        />
      </form>

      {state.codes.length ? (
        <GeneratedCodesPanel
          csv={state.csv}
          labels={{
            copyTextList: labels.copyTextList,
            downloadCsv: labels.downloadCsv,
            generatedTitle: labels.generatedTitle,
          }}
          text={state.text}
        />
      ) : null}
    </div>
  );
}

function RadioOption({
  checked,
  description,
  label,
  name,
  onChange,
  value,
}: {
  checked: boolean;
  description: string;
  label: string;
  name: string;
  onChange: () => void;
  value: string;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-md border border-slate-200 bg-white p-3 transition hover:border-teal-200 hover:bg-teal-50">
      <input
        checked={checked}
        className="mt-1 cursor-pointer"
        name={name}
        onChange={onChange}
        type="radio"
        value={value}
      />
      <span>
        <span className="block text-sm font-semibold text-slate-900">{label}</span>
        <span className="mt-1 block text-sm text-slate-600">{description}</span>
      </span>
    </label>
  );
}

function SubmitButton({
  disabled,
  generatingLabel,
  submitLabel,
}: {
  disabled: boolean;
  generatingLabel: string;
  submitLabel: string;
}) {
  const { pending } = useFormStatus();

  return (
    <button
      className="btn btn-primary h-11 w-full disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
      disabled={disabled || pending}
      type="submit"
    >
      {pending ? generatingLabel : submitLabel}
    </button>
  );
}

function GeneratedCodesPanel({
  csv,
  labels,
  text,
}: {
  csv: string;
  labels: {
    copyTextList: string;
    downloadCsv: string;
    generatedTitle: string;
  };
  text: string;
}) {
  return (
    <div className="notice-box notice-success">
      <p className="text-sm font-bold text-emerald-900">
        {labels.generatedTitle}
      </p>
      <textarea
        className="mt-3 min-h-40 w-full rounded-md border border-emerald-200 bg-white p-3 font-mono text-sm text-emerald-950"
        readOnly
        value={text}
      />
      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <button
          className="btn btn-primary"
          onClick={() => void navigator.clipboard.writeText(text)}
          type="button"
        >
          {labels.copyTextList}
        </button>
        <button
          className="btn btn-secondary border-emerald-300 text-emerald-900 hover:bg-emerald-100"
          onClick={() => downloadCsv(csv)}
          type="button"
        >
          {labels.downloadCsv}
        </button>
      </div>
    </div>
  );
}

function downloadCsv(csv: string) {
  // The byte order mark tells Excel the file is UTF-8; without it Excel
  // reads Cyrillic names as garbage.
  const blob = new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");

  link.href = url;
  link.download = "invite-codes.csv";
  link.click();
  URL.revokeObjectURL(url);
}

function uniqueOptions(values: Array<string | null>) {
  return Array.from(
    new Set(values.map((value) => value?.trim()).filter(Boolean) as string[]),
  ).sort((first, second) =>
    first.localeCompare(second, undefined, { numeric: true }),
  );
}

function studentName(student: ActiveStudent) {
  return `${student.first_name} ${student.last_name}`;
}
