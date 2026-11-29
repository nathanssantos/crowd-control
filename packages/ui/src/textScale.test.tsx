import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Button } from './components/Button.tsx';
import { Dialog } from './components/Dialog.tsx';
import { EmptyState } from './components/EmptyState.tsx';
import { RadioGroup, RadioOption } from './components/RadioGroup.tsx';
import { Slider } from './components/Slider.tsx';
import { Switch } from './components/Switch.tsx';
import { TextArea } from './components/TextArea.tsx';
import { TextField } from './components/TextField.tsx';
import { type TextScale, TextScaleScope } from './textScale.ts';

function Controls() {
  return (
    <>
      <Button>Send</Button>
      <Button size="sm">Copy</Button>
      <TextField label="Name" />
      <TextArea label="Note" />
      <Switch label="Notify" checked={false} onCheckedChange={() => undefined} />
      <Slider label="Volume" value={50} valueText="50%" onValueChange={() => undefined} />
      <RadioGroup label="Voice" value="a" onValueChange={() => undefined}>
        <RadioOption value="a" label="Alex" />
      </RadioGroup>
      <EmptyState title="Nothing yet" />
    </>
  );
}

function renderIn(scale: TextScale | null) {
  render(
    scale === null ? (
      <Controls />
    ) : (
      <TextScaleScope scale={scale}>
        <Controls />
      </TextScaleScope>
    ),
  );
}

function bodyTextElements(): HTMLElement[] {
  return [
    screen.getByRole('button', { name: 'Send' }),
    screen.getByText('Name'),
    screen.getByRole('textbox', { name: 'Name' }),
    screen.getByText('Note'),
    screen.getByText('Notify'),
    screen.getByText('Volume'),
    screen.getByText('50%'),
    screen.getByText('Voice'),
    screen.getByText('Alex').closest('label') as HTMLElement,
    screen.getByText('Nothing yet'),
  ];
}

describe('text scale of the shared controls', () => {
  it('without a scope, the controls keep the regular 14 px body text', () => {
    renderIn(null);
    for (const element of bodyTextElements()) expect(element).toHaveClass('text-sm');
    expect(screen.getByRole('textbox', { name: 'Note' })).toHaveClass(
      'text-sm',
      'max-shell:text-base',
    );
  });

  it('in a dense scope, the controls use the 13 px text of the editor lists', () => {
    renderIn('dense');
    for (const element of bodyTextElements()) {
      expect(element).toHaveClass('text-dense');
      expect(element).not.toHaveClass('text-sm');
    }
  });

  it('in a dense scope, a text area grows to 16 px only on touch, not on a narrow editor panel', () => {
    renderIn('dense');
    const note = screen.getByRole('textbox', { name: 'Note' });
    expect(note).toHaveClass('text-dense', 'pointer-coarse:text-base');
    expect(note).not.toHaveClass('max-shell:text-base');
  });

  it.each(['regular', 'dense'] as const)(
    'a small button stays at 13 px in the %s scale',
    (scale) => {
      renderIn(scale);
      expect(screen.getByRole('button', { name: 'Copy' })).toHaveClass('text-dense');
    },
  );

  it.each([
    [null, 'text-base'],
    ['dense', 'text-dense'],
  ] as const)('a dialog title in the %s scale uses %s, in a semibold weight', (scale, size) => {
    const dialog = (
      <Dialog open onOpenChange={() => undefined} title="Pause the loop" closeLabel="Close" />
    );
    render(scale === null ? dialog : <TextScaleScope scale={scale}>{dialog}</TextScaleScope>);
    expect(screen.getByRole('heading', { name: 'Pause the loop' })).toHaveClass(
      size,
      'font-semibold',
    );
  });
});
