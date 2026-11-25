export type ControlSize = 'sm' | 'md';
export type ButtonSizeName = ControlSize | 'lg';

export const CONTROL_HEIGHTS: Record<ControlSize, string> = {
  sm: 'min-h-8',
  md: 'min-h-9',
};

export const BUTTON_HEIGHTS: Record<ButtonSizeName, string> = {
  ...CONTROL_HEIGHTS,
  lg: 'min-h-11',
};

export const CONTROL_SQUARES: Record<ControlSize, string> = {
  sm: 'size-8',
  md: 'size-9',
};

export const TOUCH_TARGET = 'max-shell:min-h-11 pointer-coarse:min-h-11';

export const TOUCH_SQUARE = 'max-shell:size-11 pointer-coarse:size-11';
