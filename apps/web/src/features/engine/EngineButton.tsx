import { effortLevelSchema } from '@crowd-control/protocol';
import {
  Button,
  type ControlSize,
  EngineIcon,
  Menu,
  MenuNote,
  MenuRadioGroup,
  MenuRadioItem,
  MenuSeparator,
} from '@crowd-control/ui';
import { effortLevelsOf } from '../../lib/engine.ts';
import { messages } from '../../messages.ts';
import { effortsLowestFirst, profileTagsByEffort } from './engineChoice.ts';
import type { EngineChoiceState } from './useEngineChoice.ts';

const words = messages.engine;

export interface EngineButtonProps {
  choice: EngineChoiceState;
  disabled?: boolean;
  size?: ControlSize;
  keepsModel?: boolean;
}

export function EngineButton({
  choice,
  disabled = false,
  size = 'md',
  keepsModel = false,
}: EngineButtonProps) {
  const { engine, models, profiles } = choice;
  const model = engine.model ?? words.defaultShort;
  const effort = engine.effort ?? words.defaultShort;
  const levels = effortsLowestFirst(effortLevelsOf(models, engine.model));
  const tags = profileTagsByEffort(profiles);
  const listed =
    engine.model === null || models.some((option) => option.value === engine.model)
      ? models
      : [
          { value: engine.model, displayName: engine.model, description: '', effortLevels: levels },
          ...models,
        ];
  return (
    <Menu
      heading={words.button}
      namedByHeading
      align="start"
      trigger={
        <Button
          size={size}
          disabled={disabled}
          data-tour="engine"
          aria-label={words.buttonName(model, effort)}
          className="font-mono text-dense"
        >
          <EngineIcon size="button" />
          <span>
            <span className={keepsModel ? '' : 'max-sm:hidden'}>{model} · </span>
            {effort}
          </span>
        </Button>
      }
    >
      <MenuRadioGroup
        label={words.effort}
        value={engine.effort ?? ''}
        onValueChange={(value) => {
          const level = effortLevelSchema.safeParse(value);
          if (level.success) choice.pickEffort(level.data);
        }}
      >
        {levels.map((level) => {
          const tag = tags[level];
          return (
            <MenuRadioItem
              key={level}
              value={level}
              title={level}
              description={words.effortHints[level]}
              mono
              keepsMenuOpen
              {...(tag === undefined ? {} : { tag: words.effortTags[tag] })}
            />
          );
        })}
      </MenuRadioGroup>
      <MenuSeparator />
      <MenuRadioGroup
        label={words.model}
        value={engine.model ?? ''}
        onValueChange={choice.pickModel}
      >
        {listed.map((option) => (
          <MenuRadioItem
            key={option.value}
            value={option.value}
            title={option.displayName}
            description={option.description}
            keepsMenuOpen
          />
        ))}
      </MenuRadioGroup>
      <MenuSeparator />
      <MenuNote>{words.nextRequestOnly}</MenuNote>
    </Menu>
  );
}
