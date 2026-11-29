import type { AdapterValues, SchemaNode } from '@crowd-control/protocol';
import { Select, TextArea, TextField } from '@crowd-control/ui';
import { type ReactNode, useId, useState } from 'react';
import { messages } from '../../messages.ts';
import { type FieldKind, fromLines, kindOf, linesOf, numberFrom } from './schemaFields.ts';

const words = messages.adapter;
const JSON_INDENT = 2;
const NO_VALUE = 'none';
const CHOICE = 'choice-';
const YES = 'yes';
const NO = 'no';

export interface SchemaFieldProps {
  name: string;
  node: SchemaNode;
  value: unknown;
  required: boolean;
  onChange: (value: unknown) => void;
}

function labelOf({ name, node, required }: SchemaFieldProps): string {
  const title = node.title ?? name;
  return required ? `${title} (${words.required})` : title;
}

function scalarText(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean'
    ? String(value)
    : '';
}

function isRecord(value: unknown): value is AdapterValues {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function choiceOf(node: SchemaNode, value: unknown): string {
  const index = (node.enum ?? []).findIndex((option) => option === value);
  return index === -1 ? NO_VALUE : `${CHOICE}${String(index)}`;
}

function LinesField(props: SchemaFieldProps) {
  const { node, value, onChange } = props;
  const [text, setText] = useState(() => linesOf(value));
  return (
    <TextArea
      label={labelOf(props)}
      hint={[node.description, words.linesHint].filter(Boolean).join(' ')}
      rows={3}
      value={text}
      onChange={(event) => {
        setText(event.target.value);
        onChange(fromLines(event.target.value));
      }}
    />
  );
}

function JsonField(props: SchemaFieldProps) {
  const { node, value, onChange } = props;
  const [text, setText] = useState(() =>
    value === undefined ? '' : JSON.stringify(value, null, JSON_INDENT),
  );
  const [broken, setBroken] = useState(false);
  return (
    <div className="flex flex-col gap-1">
      <TextArea
        label={labelOf(props)}
        hint={[node.description, words.jsonHint].filter(Boolean).join(' ')}
        rows={4}
        className="font-mono"
        value={text}
        onChange={(event) => {
          const typed = event.target.value;
          setText(typed);
          if (typed.trim() === '') {
            setBroken(false);
            onChange(undefined);
            return;
          }
          try {
            onChange(JSON.parse(typed) as unknown);
            setBroken(false);
          } catch {
            setBroken(true);
          }
        }}
      />
      {broken ? (
        <span role="alert" className="text-xs text-danger-ink">
          {words.jsonInvalid}
        </span>
      ) : null}
    </div>
  );
}

function GroupField({ name, node, value, onChange }: SchemaFieldProps) {
  const legendId = useId();
  const group = isRecord(value) ? value : {};
  const required = node.required ?? [];
  return (
    <fieldset aria-labelledby={legendId} className="flex flex-col gap-4">
      <legend id={legendId} className="sr-only">
        {node.title ?? name}
      </legend>
      {Object.entries(node.properties ?? {}).map(([key, child]) => (
        <SchemaField
          key={key}
          name={key}
          node={child}
          value={group[key]}
          required={required.includes(key)}
          onChange={(next) => {
            onChange({ ...group, [key]: next });
          }}
        />
      ))}
    </fieldset>
  );
}

function ChoiceField(props: SchemaFieldProps) {
  const { node, value, onChange } = props;
  const hint = node.description;
  return (
    <div className="flex flex-col gap-1">
      <Select
        label={labelOf(props)}
        value={choiceOf(node, value)}
        options={[
          { value: NO_VALUE, label: words.noValue },
          ...(node.enum ?? []).map((option, index) => ({
            value: `${CHOICE}${String(index)}`,
            label: String(option),
          })),
        ]}
        onValueChange={(picked) => {
          onChange(node.enum?.[Number(picked.slice(CHOICE.length))]);
        }}
      />
      {hint === undefined ? null : <span className="text-xs text-ink-muted">{hint}</span>}
    </div>
  );
}

function NumberField(props: SchemaFieldProps) {
  const { node, value, onChange } = props;
  const hint = node.description;
  return (
    <TextField
      label={labelOf(props)}
      inputMode="decimal"
      {...(hint === undefined ? {} : { hint })}
      value={scalarText(value)}
      onChange={(event) => {
        onChange(numberFrom(event.target.value));
      }}
    />
  );
}

function yesNoChoice(value: unknown): string {
  if (value === true) return YES;
  if (value === false) return NO;
  return NO_VALUE;
}

function YesNoField(props: SchemaFieldProps) {
  const { value, onChange } = props;
  return (
    <Select
      label={labelOf(props)}
      value={yesNoChoice(value)}
      options={[
        { value: NO_VALUE, label: words.noValue },
        { value: YES, label: words.yes },
        { value: NO, label: words.no },
      ]}
      onValueChange={(picked) => {
        onChange(picked === NO_VALUE ? undefined : picked === YES);
      }}
    />
  );
}

function TextValueField(props: SchemaFieldProps) {
  const { node, value, onChange } = props;
  const hint = node.description;
  return (
    <TextField
      label={labelOf(props)}
      {...(hint === undefined ? {} : { hint })}
      value={typeof value === 'string' ? value : ''}
      onChange={(event) => {
        onChange(event.target.value);
      }}
    />
  );
}

const FIELD_OF_KIND: Record<FieldKind, (props: SchemaFieldProps) => ReactNode> = {
  group: GroupField,
  choice: ChoiceField,
  lines: LinesField,
  number: NumberField,
  'yes-no': YesNoField,
  text: TextValueField,
  json: JsonField,
};

export function SchemaField(props: SchemaFieldProps) {
  const Field = FIELD_OF_KIND[kindOf(props.node)];
  return <Field {...props} />;
}
