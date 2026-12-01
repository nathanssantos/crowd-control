export const CIRCLE_ROW =
  'absolute flex items-center gap-0.5 rounded-full transition-opacity duration-150 group-focus-within:opacity-100';
export const CIRCLE_BOTTOM_ROW = 'bottom-[18%]';
export const ICON_HALO =
  '[&_svg]:[filter:drop-shadow(0_0_1px_var(--color-canvas))_drop-shadow(0_0_3px_var(--color-canvas))]';

export type CircleRowPlace = 'top' | 'bottom';

export interface Hints {
  long: string | true;
  short: string;
}

export function tooltipPropsOf(row: CircleRowPlace | undefined, { long, short }: Hints) {
  if (row === undefined) return { tooltip: long };
  return {
    tooltip: short,
    tooltipOptions: {
      side: row === 'top' ? ('bottom' as const) : ('top' as const),
      fitsWindow: true,
    },
  };
}
