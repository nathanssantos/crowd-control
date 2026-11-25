import type { Question, ResolveAttentionBody } from '@crowd-control/protocol';
import {
  Button,
  Checkbox,
  cx,
  FOCUS_RING,
  RadioGroup,
  RadioOption,
  TextField,
} from '@crowd-control/ui';
import { useId, useRef, useState } from 'react';
import { messages } from '../../messages.ts';
import { ACTION_ROW_CLASSES } from './actionRow.ts';
import {
  type AnswerDraft,
  answeredCount,
  answersFrom,
  EMPTY_ANSWER,
  OTHER_ANSWER,
  optionLabel,
  optionValue,
} from './attentionAnswers.ts';
import { useCutText } from './useCutText.ts';

function shownLabel(label: string): { label: string; tag?: string } {
  const { text, recommended } = optionLabel(label);
  return recommended ? { label: text, tag: messages.attention.recommended } : { label: text };
}

interface QuestionFieldProps {
  question: Question;
  draft: AnswerDraft;
  disabled: boolean;
  whole: boolean;
  labelledBy: string;
  onChange: (draft: AnswerDraft) => void;
}

const OPTIONS_LAYOUT = 'grid gap-x-4 gap-y-2 max-sm:gap-y-1 @xl:grid-cols-2';
const LONG_QUESTION_LENGTH = 200;

function OtherAnswerField({ draft, disabled, onChange }: QuestionFieldProps) {
  if (!draft.chosen.includes(OTHER_ANSWER)) return null;
  return (
    <div className="pl-8">
      <TextField
        label={messages.attention.otherAnswerField}
        labelHidden
        placeholder={messages.attention.otherAnswerField}
        value={draft.otherText}
        disabled={disabled}
        onChange={(event) => {
          onChange({ ...draft, otherText: event.target.value });
        }}
      />
    </div>
  );
}

function SingleChoice(props: QuestionFieldProps) {
  const { question, draft, disabled, whole, labelledBy, onChange } = props;
  return (
    <RadioGroup
      labelledBy={labelledBy}
      optionsClassName={OPTIONS_LAYOUT}
      value={draft.chosen[0] ?? null}
      disabled={disabled}
      onValueChange={(value) => {
        onChange({ ...draft, chosen: [value] });
      }}
    >
      {question.options.map((option, index) => (
        <RadioOption
          key={optionValue(index)}
          value={optionValue(index)}
          {...shownLabel(option.label)}
          {...(option.description ? { description: option.description } : {})}
          descriptionClamped={!whole}
        />
      ))}
      <RadioOption value={OTHER_ANSWER} label={messages.attention.otherAnswer}>
        <OtherAnswerField {...props} />
      </RadioOption>
    </RadioGroup>
  );
}

function MultipleChoice(props: QuestionFieldProps) {
  const { question, draft, disabled, whole, labelledBy, onChange } = props;
  const toggle = (value: string, checked: boolean) => {
    const others = draft.chosen.filter((chosen) => chosen !== value);
    onChange({ ...draft, chosen: checked ? [...others, value] : others });
  };
  return (
    <div role="group" aria-labelledby={labelledBy} className={OPTIONS_LAYOUT}>
      <p className="col-span-full text-xs text-ink-muted">{messages.attention.multiSelectHint}</p>
      {question.options.map((option, index) => (
        <Checkbox
          key={optionValue(index)}
          {...shownLabel(option.label)}
          {...(option.description ? { description: option.description } : {})}
          descriptionClamped={!whole}
          checked={draft.chosen.includes(optionValue(index))}
          disabled={disabled}
          onCheckedChange={(checked) => {
            toggle(optionValue(index), checked);
          }}
        />
      ))}
      <Checkbox
        label={messages.attention.otherAnswer}
        checked={draft.chosen.includes(OTHER_ANSWER)}
        disabled={disabled}
        onCheckedChange={(checked) => {
          toggle(OTHER_ANSWER, checked);
        }}
      >
        <OtherAnswerField {...props} />
      </Checkbox>
    </div>
  );
}

interface OneQuestionProps {
  question: Question;
  position: number;
  total: number;
  draft: AnswerDraft;
  disabled: boolean;
  onChange: (draft: AnswerDraft) => void;
}

function OneQuestion({ question, position, total, draft, disabled, onChange }: OneQuestionProps) {
  const [whole, setWhole] = useState(false);
  const textId = useId();
  const root = useRef<HTMLDivElement>(null);
  const textBox = useRef<HTMLParagraphElement>(null);
  const text = useRef<HTMLSpanElement>(null);
  const cut = useCutText({ question: root, textBox, text }, whole);
  const Field = question.multiSelect ? MultipleChoice : SingleChoice;
  const numbered = total > 1;
  const canToggle = whole || cut !== 'nothing';
  const fades = !whole && cut === 'question';
  const isLong = question.question.length > LONG_QUESTION_LENGTH;
  return (
    <div ref={root} className="contents">
      {question.header || numbered || canToggle ? (
        <div className="-mb-1.5 flex flex-wrap items-baseline gap-x-2 text-xs text-ink-muted">
          {question.header ? (
            <span className="font-semibold tracking-label uppercase">{question.header}</span>
          ) : null}
          {numbered ? (
            <span className="tabular-nums">
              {messages.attention.questionNumber(position, total)}
            </span>
          ) : null}
          {canToggle ? (
            <button
              type="button"
              aria-expanded={whole}
              aria-controls={textId}
              onClick={() => {
                setWhole(!whole);
              }}
              className={cx(
                'relative ml-auto rounded-sm underline underline-offset-2 hover:text-ink',
                'after:absolute after:inset-x-0 after:-top-3 after:-bottom-4',
                FOCUS_RING,
              )}
            >
              {whole ? messages.attention.lessOfTheQuestion : messages.attention.wholeQuestion}
            </button>
          ) : null}
        </div>
      ) : null}
      <p
        id={textId}
        ref={textBox}
        className={cx(
          'text-sm font-medium text-ink',
          !whole && 'max-h-20 overflow-y-auto [scrollbar-width:thin]',
          whole || numbered ? 'shrink-0' : isLong ? 'min-h-10 shrink' : 'min-h-5 shrink',
        )}
      >
        <span ref={text} className="block wrap-break-word whitespace-pre-wrap text-pretty">
          {question.question}
        </span>
        {fades ? (
          <span
            aria-hidden="true"
            className="pointer-events-none sticky bottom-0 block h-5 bg-linear-to-b from-transparent to-attention-soft"
          />
        ) : null}
      </p>
      <Field
        question={question}
        draft={draft}
        disabled={disabled}
        whole={whole}
        labelledBy={textId}
        onChange={onChange}
      />
    </div>
  );
}

export interface QuestionFormProps {
  questions: Question[];
  busy: boolean;
  onResolve: (body: ResolveAttentionBody) => void;
  actionsClassName?: string;
  partOfTheCardColumn?: boolean;
  collapsed?: boolean;
  big?: boolean;
}

export function QuestionForm({
  questions,
  busy,
  onResolve,
  actionsClassName,
  partOfTheCardColumn = false,
  collapsed = false,
  big = false,
}: QuestionFormProps) {
  const buttonSize = collapsed ? 'sm' : big ? 'lg' : 'md';
  const [drafts, setDrafts] = useState<Partial<Record<number, AnswerDraft>>>({});
  const hintId = useId();
  const answers = answersFrom(questions, drafts);
  const answered = answeredCount(questions, drafts);
  const total = questions.length;
  const hint =
    answers !== null || busy
      ? null
      : total === 1
        ? messages.attention.chooseAnOption
        : messages.attention.missingAnswers(total - answered);
  return (
    <div className={partOfTheCardColumn || collapsed ? 'contents' : 'flex min-w-0 flex-col gap-3'}>
      <div hidden={collapsed} {...(collapsed ? {} : { className: 'contents' })}>
        {total > 1 ? (
          <p role="status" className="text-xs text-ink-muted tabular-nums">
            {messages.attention.questionCount(total)} ·{' '}
            {messages.attention.answeredOf(answered, total)}
          </p>
        ) : null}
        {questions.map((question, index) => (
          <OneQuestion
            key={`${index}-${question.question}`}
            question={question}
            position={index + 1}
            total={total}
            draft={drafts[index] ?? EMPTY_ANSWER}
            disabled={busy}
            onChange={(draft) => {
              setDrafts((current) => ({ ...current, [index]: draft }));
            }}
          />
        ))}
      </div>
      <div className={cx(ACTION_ROW_CLASSES, actionsClassName)}>
        <Button
          size={buttonSize}
          variant="primary"
          disabled={busy || answers === null}
          {...(hint === null ? {} : { 'aria-describedby': hintId })}
          onClick={() => {
            if (answers !== null) onResolve({ decision: 'allow', answers });
          }}
        >
          {messages.attention.answer}
        </Button>
        <Button
          size={buttonSize}
          variant="ghost"
          disabled={busy}
          onClick={() => {
            onResolve({ decision: 'deny' });
          }}
        >
          {messages.attention.skipAnswer}
        </Button>
        {hint === null ? null : (
          <span
            id={hintId}
            className={collapsed ? 'sr-only' : 'text-xs text-ink-muted max-sm:sr-only'}
          >
            {hint}
          </span>
        )}
      </div>
    </div>
  );
}
