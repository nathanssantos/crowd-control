import {
  ImageIcon as PictureGlyph,
  NotePencilIcon as NotePencilGlyph,
  StopIcon as SquareGlyph,
} from '@phosphor-icons/react';
import { render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import { EmptyState } from './components/EmptyState.tsx';
import { IconButton } from './components/IconButton.tsx';
import { Tab, TabList, Tabs } from './components/Tabs.tsx';
import {
  AttachedImageIcon,
  CallIcon,
  CallOpenIcon,
  FolderIcon,
  IconScope,
  RefreshIcon,
  ReviewBeforeSendingIcon,
  StepsIcon,
  StoppedIcon,
  StopSpeakingIcon,
} from './icons.ts';

function drawing(icon: ReactNode): {
  markup: string;
  pixels: string | null;
  hidden: string | null;
} {
  const { container } = render(icon);
  const svg = container.querySelector('svg');
  if (!svg) throw new Error('the icon drew no svg');
  return {
    markup: svg.innerHTML,
    pixels: svg.getAttribute('width'),
    hidden: svg.getAttribute('aria-hidden'),
  };
}

function drawingInside(node: ReactNode): string {
  const { container } = render(node);
  const svg = container.querySelector('svg');
  if (!svg) throw new Error('nothing drew an svg');
  return svg.innerHTML;
}

const regular = () => drawing(<FolderIcon />).markup;
const filled = () => drawing(<FolderIcon active />).markup;

describe('icons of the panel', () => {
  it('an icon is decoration: it stays out of the reading of the screen', () => {
    expect(drawing(<FolderIcon />).hidden).toBe('true');
  });

  it.each([
    ['small', '14'],
    ['dense', '16'],
    ['button', '18'],
    ['header', '20'],
    ['illustration', '36'],
  ] as const)('the %s size draws at %s px', (size, pixels) => {
    expect(drawing(<FolderIcon size={size} />).pixels).toBe(pixels);
  });

  it('the call is a phone, and the open call is another drawing at the same size', () => {
    const closed = drawing(<CallIcon size="button" />);
    const open = drawing(<CallOpenIcon size="button" />);
    expect(open.markup).not.toBe(closed.markup);
    expect([closed.pixels, open.pixels]).toEqual(['18', '18']);
    expect([closed.hidden, open.hidden]).toEqual(['true', 'true']);
  });

  it('the stop of the voice is a plain square of the set, with no circle around it', () => {
    const stop = drawing(<StopSpeakingIcon />);
    expect(stop.markup).toBe(drawing(<SquareGlyph size={16} weight="regular" />).markup);
    expect(stop.markup).not.toBe(drawing(<StoppedIcon />).markup);
    expect([stop.pixels, stop.hidden]).toEqual(['16', 'true']);
  });

  it('an attached image is drawn as a picture, hidden from the reading of the screen', () => {
    const image = drawing(<AttachedImageIcon />);
    expect(image.markup).toBe(drawing(<PictureGlyph size={16} weight="regular" />).markup);
    expect(image.hidden).toBe('true');
  });

  it('review before sending is a note with a pencil, filled when it is on', () => {
    const off = drawing(<ReviewBeforeSendingIcon />);
    expect(off.markup).toBe(drawing(<NotePencilGlyph size={16} weight="regular" />).markup);
    expect(drawing(<ReviewBeforeSendingIcon active />).markup).toBe(
      drawing(<NotePencilGlyph size={16} weight="fill" />).markup,
    );
    expect(off.hidden).toBe('true');
  });

  it('without a size an icon is the one of dense rows', () => {
    expect(drawing(<FolderIcon />).pixels).toBe('16');
  });

  it('what is on or selected is drawn filled, which is another drawing', () => {
    expect(filled()).not.toBe(regular());
  });

  it('a small icon is drawn bolder so it does not thin out', () => {
    const small = drawing(<FolderIcon size="small" />).markup;
    expect(small).not.toBe(regular());
    expect(small).not.toBe(filled());
  });

  it('an illustration is drawn in two tones, selected or not', () => {
    const illustration = drawing(<FolderIcon size="illustration" />).markup;
    expect(illustration).toContain('opacity="0.2"');
    expect(drawing(<FolderIcon size="illustration" active />).markup).toBe(illustration);
  });

  it('a scope that is selected fills the icons inside it', () => {
    expect(
      drawingInside(
        <IconScope selected>
          <FolderIcon />
        </IconScope>,
      ),
    ).toBe(filled());
  });

  it('a scope gives its size to the icons that name none', () => {
    const { container } = render(
      <IconScope size="header">
        <FolderIcon />
        <FolderIcon size="small" />
      </IconScope>,
    );
    const widths = [...container.querySelectorAll('svg')].map((svg) => svg.getAttribute('width'));
    expect(widths).toEqual(['20', '14']);
  });

  it('an icon that says it is not active stays regular inside a selected scope', () => {
    expect(
      drawingInside(
        <IconScope selected>
          <FolderIcon active={false} />
        </IconScope>,
      ),
    ).toBe(regular());
  });

  it('a pressed icon button fills its icon, and a released one does not', () => {
    const pressed = drawingInside(
      <IconButton label="Alerts" aria-pressed={true} tooltip={false}>
        <RefreshIcon />
      </IconButton>,
    );
    const released = drawingInside(
      <IconButton label="Alerts" aria-pressed={false} tooltip={false}>
        <RefreshIcon />
      </IconButton>,
    );
    expect(pressed).toBe(drawing(<RefreshIcon active />).markup);
    expect(released).toBe(drawing(<RefreshIcon />).markup);
  });

  it('the icon of an empty state is an illustration without being told', () => {
    const { container } = render(<EmptyState icon={<StepsIcon />} title="Nothing yet" />);
    expect(container.querySelector('svg')?.getAttribute('width')).toBe('36');
  });

  it('only the icon of the selected tab is filled', () => {
    const { container } = render(
      <Tabs value="steps" onValueChange={() => undefined}>
        <TabList label="Panel">
          <Tab value="steps">
            <StepsIcon />
            Steps
          </Tab>
          <Tab value="home">
            <FolderIcon />
            Home
          </Tab>
        </TabList>
      </Tabs>,
    );
    const [selected, other] = [...container.querySelectorAll('svg')].map((svg) => svg.innerHTML);
    expect(selected).toBe(drawing(<StepsIcon active />).markup);
    expect(other).toBe(regular());
  });
});
