import type { AdapterValues, SchemaNode } from '@crowd-control/protocol';
import { Select, TextArea, TextField } from '@crowd-control/ui';
import { useId, useState } from 'react';
import { messages } from '../../messages.ts';
import { fromLines, kindOf, linesOf, numberFrom } from './schemaFields.ts';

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

function labelOf(name: string, node: SchemaNode, required: boolean): string {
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

function LinesField({ name, node, value, required, onChange }: SchemaFieldProps) {
  const [text, setText] = useState(() => linesOf(value));
  return (
    <TextArea
      label={labelOf(name, node, required)}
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

function JsonField({ name, node, value, required, onChange }: SchemaFieldProps) {
  const [text, setText] = useState(() =>
    value === undefined ? '' : JSON.stringify(value, null, JSON_INDENT),
  );
  const [broken, setBroken] = useState(false);
  return (
    <div className="flex flex-col gap-1">
      <TextArea
        label={labelOf(name, node, required)}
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

export function SchemaField(props: SchemaFieldProps) {
  const { name, node, value, required, onChange } = props;
  const label = labelOf(name, node, required);
  const hint = node.description;
  switch (kindOf(node)) {
    case 'group':
      return <GroupField {...props} />;
    case 'choice':
      return (
        <div className="flex flex-col gap-1">
          <Select
            label={label}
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
    case 'lines':
      return <LinesField {...props} />;
    case 'number':
      return (
        <TextField
          label={label}
          inputMode="decimal"
          {...(hint === undefined ? {} : { hint })}
          value={scalarText(value)}
          onChange={(event) => {
            onChange(numberFrom(event.target.value));
          }}
        />
      );
    case 'yes-no':
      return (
        <Select
          label={label}
          value={value === true ? YES : value === false ? NO : NO_VALUE}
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
    case 'text':
      return (
        <TextField
          label={label}
          {...(hint === undefined ? {} : { hint })}
          value={typeof value === 'string' ? value : ''}
          onChange={(event) => {
            onChange(event.target.value);
          }}
        />
      );
    case 'json':
      return <JsonField {...props} />;
  }
}
