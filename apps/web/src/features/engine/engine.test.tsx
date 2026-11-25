import type { EngineChoice, ModelOption } from '@crowd-control/protocol';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { renderWithPanel } from '../../testing/renderWithPanel.tsx';
import { EngineChoiceFields } from './EngineChoiceFields.tsx';

const models: ModelOption[] = [
  {
    value: 'opus',
    displayName: 'Opus',
    description: '',
    effortLevels: ['low', 'medium', 'high', 'xhigh', 'max'],
  },
  { value: 'sonnet', displayName: 'Sonnet', description: '', effortLevels: ['low', 'medium'] },
  { value: 'haiku', displayName: 'Haiku', description: '', effortLevels: [] },
];

function ChoiceEditor({ initial }: { initial: EngineChoice }) {
  const [choice, setChoice] = useState(initial);
  return (
    <>
      <EngineChoiceFields models={models} value={choice} onChange={setChoice} />
      <output>{JSON.stringify(choice)}</output>
    </>
  );
}

function optionTexts(): (string | null)[] {
  return screen.getAllByRole('option').map((option) => option.textContent);
}

async function choose(user: ReturnType<typeof userEvent.setup>, select: string, option: string) {
  await user.click(screen.getByRole('combobox', { name: select }));
  await user.click(screen.getByRole('option', { name: option }));
}

describe('model and effort of an engine choice', () => {
  it('models are offered by their display name, after the default of Claude Code', async () => {
    const user = userEvent.setup();
    renderWithPanel(<ChoiceEditor initial={{ model: null, effort: null }} />);
    await user.click(screen.getByRole('combobox', { name: 'Modelo' }));
    expect(optionTexts()).toEqual(['Padrão do Claude Code', 'Opus', 'Sonnet', 'Haiku']);
  });

  it('the effort select only offers the levels of the chosen model', async () => {
    const user = userEvent.setup();
    renderWithPanel(<ChoiceEditor initial={{ model: 'opus', effort: 'xhigh' }} />);
    await choose(user, 'Modelo', 'Sonnet');
    await user.click(screen.getByRole('combobox', { name: 'Esforço' }));
    expect(optionTexts()).toEqual(['Padrão do modelo', 'low', 'medium']);
  });

  it('an effort the new model does not have goes back to the default of the model', async () => {
    const user = userEvent.setup();
    renderWithPanel(<ChoiceEditor initial={{ model: 'opus', effort: 'xhigh' }} />);
    await choose(user, 'Modelo', 'Sonnet');
    expect(screen.getByRole('status')).toHaveTextContent('{"model":"sonnet","effort":null}');
  });

  it('an effort the new model also has is kept', async () => {
    const user = userEvent.setup();
    renderWithPanel(<ChoiceEditor initial={{ model: 'opus', effort: 'medium' }} />);
    await choose(user, 'Modelo', 'Sonnet');
    expect(screen.getByRole('status')).toHaveTextContent('{"model":"sonnet","effort":"medium"}');
  });

  it('a model that lists no effort level hides the effort select', async () => {
    const user = userEvent.setup();
    renderWithPanel(<ChoiceEditor initial={{ model: 'opus', effort: 'high' }} />);
    await choose(user, 'Modelo', 'Haiku');
    expect(screen.queryByRole('combobox', { name: 'Esforço' })).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('{"model":"haiku","effort":null}');
  });

  it('the default of Claude Code and the default of the model are sent as null', async () => {
    const user = userEvent.setup();
    renderWithPanel(<ChoiceEditor initial={{ model: 'opus', effort: 'high' }} />);
    await choose(user, 'Esforço', 'Padrão do modelo');
    await choose(user, 'Modelo', 'Padrão do Claude Code');
    expect(screen.getByRole('status')).toHaveTextContent('{"model":null,"effort":null}');
  });

  it('a chosen model the list does not have stays selectable by its own name', async () => {
    const user = userEvent.setup();
    renderWithPanel(<ChoiceEditor initial={{ model: 'fable', effort: null }} />);
    expect(screen.getByRole('combobox', { name: 'Modelo' })).toHaveTextContent('fable');
    await user.click(screen.getByRole('combobox', { name: 'Esforço' }));
    expect(optionTexts()).toEqual(['Padrão do modelo', 'low', 'medium', 'high', 'xhigh', 'max']);
  });
});
