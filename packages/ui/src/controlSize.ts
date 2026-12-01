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

export type IconButtonSize = 'xs' | ControlSize;

export const ICON_BUTTON_SQUARES: Record<IconButtonSize, string> = {
  xs: 'size-6.5',
  ...CONTROL_SQUARES,
};

export const TOUCH_TARGET = 'max-shell:min-h-11 pointer-coarse:min-h-11';

export const TOUCH_SQUARE = 'max-shell:size-11 pointer-coarse:size-11';

export type TouchGrowth = 'narrow-or-coarse' | 'coarse' | 'none';

export const TOUCH_TARGETS: Record<TouchGrowth, string> = {
  'narrow-or-coarse': TOUCH_TARGET,
  coarse: 'pointer-coarse:min-h-11',
  none: '',
};

export const TOUCH_SQUARES: Record<TouchGrowth, string> = {
  'narrow-or-coarse': TOUCH_SQUARE,
  coarse: 'pointer-coarse:size-11',
  none: '',
};

export const TOUCH_TRACKS: Record<TouchGrowth, string> = {
  'narrow-or-coarse': 'max-shell:h-11',
  coarse: 'pointer-coarse:h-11',
  none: '',
};

export const TOUCH_TEXT: Record<TouchGrowth, string> = {
  'narrow-or-coarse': 'max-shell:text-base',
  coarse: 'pointer-coarse:text-base',
  none: '',
};
