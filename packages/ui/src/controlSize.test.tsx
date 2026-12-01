import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Button } from './components/Button.tsx';
import { IconButton } from './components/IconButton.tsx';
import { SegmentedRadio } from './components/SegmentedRadio.tsx';
import { Select } from './components/Select.tsx';
import { Switch } from './components/Switch.tsx';
import { TextField } from './components/TextField.tsx';
import { CallIcon } from './icons.ts';
import { TouchScope } from './touchScope.ts';
import {
  BUTTON_HEIGHTS,
  CONTROL_HEIGHTS,
  CONTROL_SQUARES,
  ICON_BUTTON_SQUARES,
  TOUCH_SQUARE,
  TOUCH_SQUARES,
  TOUCH_TARGET,
  TOUCH_TARGETS,
} from './controlSize.ts';

const SIZES = ['sm', 'md'] as const;
const ONE_OPTION = [{ value: 'a', label: 'A' }];

describe('height of the controls', () => {
  it('small is 32 px, normal is 36 px, and both are 44 px on touch', () => {
    expect(CONTROL_HEIGHTS).toEqual({ sm: 'min-h-8', md: 'min-h-9' });
    expect(CONTROL_SQUARES).toEqual({ sm: 'size-8', md: 'size-9' });
    expect(TOUCH_TARGET).toBe('max-shell:min-h-11 pointer-coarse:min-h-11');
    expect(TOUCH_SQUARE).toBe('max-shell:size-11 pointer-coarse:size-11');
  });

  it.each(SIZES)('a button, a select and an icon button of size %s share one height', (size) => {
    render(
      <>
        <Button size={size}>Send</Button>
        <IconButton size={size} label="Attach">
          <span />
        </IconButton>
        <Select
          size={size}
          label="Mode"
          value="a"
          options={ONE_OPTION}
          onValueChange={() => undefined}
        />
      </>,
    );
    expect(screen.getByRole('button', { name: 'Send' })).toHaveClass(
      CONTROL_HEIGHTS[size],
      TOUCH_TARGETS.coarse,
    );
    expect(screen.getByRole('combobox', { name: 'Mode' })).toHaveClass(
      CONTROL_HEIGHTS[size],
      TOUCH_TARGETS.coarse,
    );
    expect(screen.getByRole('button', { name: 'Attach' })).toHaveClass(
      CONTROL_SQUARES[size],
      TOUCH_SQUARES.coarse,
    );
  });

  it('the large button, for the answers of the guided mode, is always 44 px', () => {
    expect(BUTTON_HEIGHTS.lg).toBe('min-h-11');
    render(<Button size="lg">Sim, pode</Button>);
    expect(screen.getByRole('button', { name: 'Sim, pode' })).toHaveClass('min-h-11', 'text-base');
  });

  it('a text field has the normal height', () => {
    render(<TextField label="Name" />);
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveClass(
      CONTROL_HEIGHTS.md,
      TOUCH_TARGETS.coarse,
    );
  });

  it('a segmented choice has the normal height: 32 px of segment and 2 px of padding around it', () => {
    render(
      <SegmentedRadio
        label="View"
        value="a"
        segments={ONE_OPTION}
        onValueChange={() => undefined}
      />,
    );
    expect(screen.getByRole('radiogroup', { name: 'View' })).toHaveClass(
      'p-0.5',
      'max-shell:p-0',
      'pointer-coarse:p-0',
    );
    expect(screen.getByRole('radiogroup', { name: 'View' })).not.toHaveClass('border');
    expect(screen.getByRole('radio', { name: 'A' })).toHaveClass('min-h-8', TOUCH_TARGET);
  });

  it('a small text field and a small switch exist, and the normal size stays the default', () => {
    render(
      <>
        <TextField label="Small" size="sm" />
        <TextField label="Normal" />
        <Switch label="Quiet" size="sm" checked={false} onCheckedChange={() => undefined} />
        <Switch label="Loud" checked={false} onCheckedChange={() => undefined} />
      </>,
    );
    expect(screen.getByRole('textbox', { name: 'Small' })).toHaveClass(CONTROL_HEIGHTS.sm);
    expect(screen.getByRole('textbox', { name: 'Normal' })).toHaveClass(CONTROL_HEIGHTS.md);
    expect(screen.getByRole('switch', { name: 'Quiet' })).toHaveClass('h-4', 'w-7');
    expect(screen.getByRole('switch', { name: 'Loud' })).toHaveClass('h-5', 'w-9');
  });

  it('an extra small icon button is 26 px with a 14 px icon, and the small and normal ones keep the 16 px icon', () => {
    render(
      <>
        <IconButton size="xs" label="Tiny">
          <CallIcon />
        </IconButton>
        <IconButton size="sm" label="Small">
          <CallIcon />
        </IconButton>
        <IconButton label="Normal">
          <CallIcon />
        </IconButton>
      </>,
    );
    const iconWidthOf = (name: string) =>
      screen.getByRole('button', { name }).querySelector('svg')?.getAttribute('width');
    expect(ICON_BUTTON_SQUARES).toEqual({ xs: 'size-6.5', ...CONTROL_SQUARES });
    expect(screen.getByRole('button', { name: 'Tiny' })).toHaveClass('size-6.5');
    expect(screen.getByRole('button', { name: 'Normal' })).toHaveClass(CONTROL_SQUARES.md);
    expect(iconWidthOf('Tiny')).toBe('14');
    expect(iconWidthOf('Small')).toBe('16');
    expect(iconWidthOf('Normal')).toBe('16');
  });
});

describe('growth on touch', () => {
  it('outside a scope the controls grow only on touch, never because the screen is narrow', () => {
    render(<Button>Send</Button>);
    expect(screen.getByRole('button', { name: 'Send' })).toHaveClass(TOUCH_TARGETS.coarse);
    expect(screen.getByRole('button', { name: 'Send' })).not.toHaveClass('max-shell:min-h-11');
  });

  it('a scope can still ask for growth on a narrow screen', () => {
    render(
      <TouchScope growth="narrow-or-coarse">
        <Button>Send</Button>
      </TouchScope>,
    );
    expect(screen.getByRole('button', { name: 'Send' })).toHaveClass(TOUCH_TARGET);
  });

  it('a scope makes every control inside it grow only on touch, and a control can still choose', () => {
    render(
      <TouchScope growth="coarse">
        <Button>Send</Button>
        <IconButton label="Attach">
          <span />
        </IconButton>
        <TextField label="Note" />
        <Button touch="none">Plain</Button>
      </TouchScope>,
    );
    expect(screen.getByRole('button', { name: 'Send' })).toHaveClass(TOUCH_TARGETS.coarse);
    expect(screen.getByRole('button', { name: 'Send' })).not.toHaveClass('max-shell:min-h-11');
    expect(screen.getByRole('button', { name: 'Attach' })).toHaveClass(TOUCH_SQUARES.coarse);
    expect(screen.getByRole('textbox', { name: 'Note' })).toHaveClass(TOUCH_TARGETS.coarse);
    expect(screen.getByRole('button', { name: 'Plain' })).not.toHaveClass(
      'pointer-coarse:min-h-11',
    );
  });
});
