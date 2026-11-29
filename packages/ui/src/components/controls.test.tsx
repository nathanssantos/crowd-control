import { fireEvent, render, screen } from '@testing-library/react';
import { createElement, type FunctionComponent } from 'react';
import { describe, expect, it, vi } from 'vitest';
import * as icons from '../icons.ts';
import { TONE_CLASSES } from '../tone.ts';
import { Badge } from './Badge.tsx';
import { Slider } from './Slider.tsx';

const ICON_SUFFIX = 'Icon';

const drawnIcons = (Object.entries(icons) as [string, unknown][]).filter(
  ([name, value]) => name.endsWith(ICON_SUFFIX) && typeof value === 'function',
) as [string, FunctionComponent<icons.IconProps>][];

describe('every icon of the panel', () => {
  it('there are icons to check', () => {
    expect(drawnIcons.length).toBeGreaterThan(40);
  });

  it.each(drawnIcons)('%s draws one hidden svg', (_name, Icon) => {
    const { container } = render(createElement(Icon));
    const drawings = container.querySelectorAll('svg');
    expect(drawings).toHaveLength(1);
    expect(drawings[0]?.getAttribute('aria-hidden')).toBe('true');
  });
});

describe('badge', () => {
  it('shows its text in the neutral tone by default', () => {
    render(<Badge>novo</Badge>);
    const classes = screen.getByText('novo').className.split(' ');
    for (const token of TONE_CLASSES.neutral.split(' ')) expect(classes).toContain(token);
  });

  it('takes the classes of the tone it is given', () => {
    render(<Badge tone="danger">falhou</Badge>);
    const classes = screen.getByText('falhou').className.split(' ');
    for (const token of TONE_CLASSES.danger.split(' ')) expect(classes).toContain(token);
  });
});

describe('slider', () => {
  function slider(overrides: Partial<Parameters<typeof Slider>[0]> = {}) {
    const onValueChange = vi.fn<(value: number) => void>();
    const onValueCommit = vi.fn<(value: number) => void>();
    render(
      <Slider
        label="Volume"
        value={40}
        valueText="40%"
        onValueChange={onValueChange}
        onValueCommit={onValueCommit}
        step={10}
        {...overrides}
      />,
    );
    return { onValueChange, onValueCommit, thumb: screen.getByRole('slider', { name: 'Volume' }) };
  }

  it('is named by its label and shows the value text', () => {
    const { thumb } = slider();
    expect(thumb.getAttribute('aria-valuenow')).toBe('40');
    expect(screen.getByText('40%')).toBeTruthy();
  });

  it('a key step changes and commits the value by one step', () => {
    const { thumb, onValueChange, onValueCommit } = slider();
    fireEvent.keyDown(thumb, { key: 'ArrowRight' });
    expect(onValueChange).toHaveBeenCalledWith(50);
    expect(onValueCommit).toHaveBeenCalledWith(50);
  });

  it('a disabled slider does not move', () => {
    const { thumb, onValueChange } = slider({ disabled: true });
    fireEvent.keyDown(thumb, { key: 'ArrowRight' });
    expect(onValueChange).not.toHaveBeenCalled();
  });
});
