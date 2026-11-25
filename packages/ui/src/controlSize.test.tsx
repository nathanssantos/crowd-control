import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Button } from './components/Button.tsx';
import { IconButton } from './components/IconButton.tsx';
import { SegmentedRadio } from './components/SegmentedRadio.tsx';
import { Select } from './components/Select.tsx';
import { TextField } from './components/TextField.tsx';
import {
  BUTTON_HEIGHTS,
  CONTROL_HEIGHTS,
  CONTROL_SQUARES,
  TOUCH_SQUARE,
  TOUCH_TARGET,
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
      TOUCH_TARGET,
    );
    expect(screen.getByRole('combobox', { name: 'Mode' })).toHaveClass(
      CONTROL_HEIGHTS[size],
      TOUCH_TARGET,
    );
    expect(screen.getByRole('button', { name: 'Attach' })).toHaveClass(
      CONTROL_SQUARES[size],
      TOUCH_SQUARE,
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
      TOUCH_TARGET,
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
});
