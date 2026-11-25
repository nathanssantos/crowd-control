import type { LoopLedger } from '@crowd-control/protocol';
import { Button, ChooseIcon, Menu, MenuRadioGroup, MenuRadioItem } from '@crowd-control/ui';
import { messages } from '../../messages.ts';
import { limitsSentence } from './loopStatus.ts';
import type { LoopActions } from './useLoopActions.ts';

const words = messages.loops;

export interface LoopModeMenuProps {
  ledger: LoopLedger;
  actions: LoopActions;
  locked: boolean;
}

export function LoopModeMenu({ ledger, actions, locked }: LoopModeMenuProps) {
  const changing = actions.changing?.kind === 'mode';
  return (
    <Menu
      heading={words.changeMode}
      trigger={
        <Button size="sm" disabled={locked || actions.changing !== null}>
          {changing ? words.changing : words.modeControl(ledger.mode)}
          <ChooseIcon size="small" />
        </Button>
      }
    >
      <MenuRadioGroup
        label={words.changeMode}
        value={ledger.mode}
        onValueChange={(mode) => {
          if (mode !== ledger.mode) actions.setMode(mode);
        }}
      >
        {(ledger.modes ?? []).map((mode) => (
          <MenuRadioItem
            key={mode.name}
            value={mode.name}
            title={words.modeName(mode.name)}
            description={limitsSentence(mode.limits)}
          />
        ))}
      </MenuRadioGroup>
    </Menu>
  );
}
