import type { SurveyBuilderLabels } from "./survey-builder";

export function surveyBuilderLabels(t: (key: string) => string): SurveyBuilderLabels {
  return {
    addOption: t("surveys.builder.addOption"),
    addQuestion: t("surveys.builder.addQuestion"),
    anonymous: t("surveys.builder.anonymous"),
    anonymousHint: t("surveys.builder.anonymousHint"),
    anonymousLocked: t("surveys.builder.anonymousLocked"),
    audience: t("surveys.builder.audience"),
    audiences: {
      everyone: t("surveys.audiences.everyone"),
      staff: t("surveys.audiences.staff"),
      students: t("surveys.audiences.students"),
    },
    closesOn: t("surveys.builder.closesOn"),
    closesOnHint: t("surveys.builder.closesOnHint"),
    delete: t("surveys.builder.delete"),
    description: t("surveys.builder.description"),
    descriptionPlaceholder: t("surveys.builder.descriptionPlaceholder"),
    empty: t("surveys.builder.empty"),
    grade: t("surveys.builder.grade"),
    grades: t("surveys.builder.grades"),
    gradesHint: t("surveys.builder.gradesHint"),
    kinds: {
      checkbox: t("surveys.kinds.checkbox"),
      choice: t("surveys.kinds.choice"),
      long: t("surveys.kinds.long"),
      scale: t("surveys.kinds.scale"),
      short: t("surveys.kinds.short"),
    },
    locked: t("surveys.builder.locked"),
    moveDown: t("surveys.builder.moveDown"),
    moveUp: t("surveys.builder.moveUp"),
    option: t("surveys.builder.option"),
    optionPlaceholder: t("surveys.builder.optionPlaceholder"),
    prompt: t("surveys.builder.prompt"),
    promptPlaceholder: t("surveys.builder.promptPlaceholder"),
    questions: t("surveys.builder.questions"),
    removeOption: t("surveys.builder.removeOption"),
    required: t("surveys.builder.required"),
    save: t("surveys.builder.save"),
    saveAndOpen: t("surveys.builder.saveAndOpen"),
    saveAndOpenHint: t("surveys.builder.saveAndOpenHint"),
    saveDraft: t("surveys.builder.saveDraft"),
    saving: t("surveys.builder.saving"),
    scaleHint: t("surveys.builder.scaleHint"),
    title: t("surveys.builder.title"),
    titlePlaceholder: t("surveys.builder.titlePlaceholder"),
    type: t("surveys.builder.type"),
  };
}

// The last day a survey takes answers, as the date field shows it
// (Ulaanbaatar time).
export function closesOnValue(closesAt: string | null) {
  if (!closesAt) return "";

  return new Date(new Date(closesAt).getTime() + 8 * 3600 * 1000).toISOString().slice(0, 10);
}
