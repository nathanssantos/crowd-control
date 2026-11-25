import { effortLevelSchema, type EngineChoice, type ModelOption } from '@crowd-control/protocol';
import { Select, type SelectOption } from '@crowd-control/ui';
import { effortLevelsOf, withModel } from '../../lib/engine.ts';
import { messages } from '../../messages.ts';

const ENGINE_DEFAULT = 'crowd-control:engine-default';

function modelOptions(models: ModelOption[], current: string | null): SelectOption[] {
  const known = models.map((model) => ({ value: model.value, label: model.displayName }));
  const currentIsListed = current === null || models.some((model) => model.value === current);
  return [
    { value: ENGINE_DEFAULT, label: messages.engine.defaultModel },
    ...known,
    ...(currentIsListed ? [] : [{ value: current, label: current }]),
  ];
}

export interface EngineChoiceFieldsProps {
  models: ModelOption[];
  value: EngineChoice;
  onChange: (value: EngineChoice) => void;
  modelLabel?: string;
  effortLabel?: string;
  disabled?: boolean;
}

export function EngineChoiceFields({
  models,
  value,
  onChange,
  modelLabel = messages.engine.model,
  effortLabel = messages.engine.effort,
  disabled = false,
}: EngineChoiceFieldsProps) {
  const levels = effortLevelsOf(models, value.model);
  return (
    <div className="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
      <Select
        label={modelLabel}
        size="sm"
        value={value.model ?? ENGINE_DEFAULT}
        options={modelOptions(models, value.model)}
        disabled={disabled}
        onValueChange={(model) => {
          onChange(withModel(models, value, model === ENGINE_DEFAULT ? null : model));
        }}
      />
      {levels.length === 0 ? null : (
        <Select
          label={effortLabel}
          size="sm"
          value={value.effort ?? ENGINE_DEFAULT}
          options={[
            { value: ENGINE_DEFAULT, label: messages.engine.defaultEffort },
            ...levels.map((level) => ({ value: level, label: level })),
          ]}
          disabled={disabled}
          onValueChange={(effort) => {
            const level = effortLevelSchema.safeParse(effort);
            onChange({ model: value.model, effort: level.success ? level.data : null });
          }}
        />
      )}
    </div>
  );
}
