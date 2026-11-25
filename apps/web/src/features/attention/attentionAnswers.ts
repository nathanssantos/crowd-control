import type { Question } from '@crowd-control/protocol';

export const OTHER_ANSWER = 'other';

export interface AnswerDraft {
  chosen: string[];
  otherText: string;
}

export type AttentionAnswers = Record<string, string | string[]>;

export const EMPTY_ANSWER: AnswerDraft = { chosen: [], otherText: '' };

const RECOMMENDED_SUFFIX = /\s*\((?:recommended|recomendad[oa])\)\s*$/i;

export interface OptionLabel {
  text: string;
  recommended: boolean;
}

export function optionLabel(label: string): OptionLabel {
  const text = label.replace(RECOMMENDED_SUFFIX, '');
  const recommended = text !== label && text !== '';
  return { text: recommended ? text : label, recommended };
}

export function optionValue(optionIndex: number): string {
  return `option-${optionIndex}`;
}

function labelsOf(question: Question, draft: AnswerDraft): string[] | null {
  const typed = draft.otherText.trim();
  if (draft.chosen.includes(OTHER_ANSWER) && typed === '') return null;
  const labels = question.options
    .filter((_option, index) => draft.chosen.includes(optionValue(index)))
    .map((option) => option.label);
  const all = draft.chosen.includes(OTHER_ANSWER) ? [...labels, typed] : labels;
  return all.length > 0 ? all : null;
}

export function answersFrom(
  questions: Question[],
  drafts: Partial<Record<number, AnswerDraft>>,
): AttentionAnswers | null {
  const answers: AttentionAnswers = {};
  for (const [index, question] of questions.entries()) {
    const labels = labelsOf(question, drafts[index] ?? EMPTY_ANSWER);
    const first = labels?.[0];
    if (!labels || first === undefined) return null;
    answers[question.question] = question.multiSelect ? labels : first;
  }
  return answers;
}

export function answeredCount(
  questions: Question[],
  drafts: Partial<Record<number, AnswerDraft>>,
): number {
  return questions.filter((question, index) => {
    const labels = labelsOf(question, drafts[index] ?? EMPTY_ANSWER);
    return labels !== null && labels.length > 0;
  }).length;
}
