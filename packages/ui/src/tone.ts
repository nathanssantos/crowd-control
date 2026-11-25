export type Tone = 'neutral' | 'accent' | 'success' | 'danger' | 'attention' | 'muted';

export const TONE_CLASSES: Record<Tone, string> = {
  neutral: 'bg-raised text-ink-muted',
  accent: 'bg-accent-soft text-accent-ink',
  success: 'bg-success-soft text-success-ink',
  danger: 'bg-danger-soft text-danger-ink',
  attention: 'bg-attention-soft text-attention-ink',
  muted: 'bg-transparent text-ink-muted',
};

export const TONE_INK_CLASSES: Record<Tone, string> = {
  neutral: 'text-ink-muted',
  accent: 'text-accent-ink',
  success: 'text-success-ink',
  danger: 'text-danger-ink',
  attention: 'text-attention-ink',
  muted: 'text-ink-muted',
};

export const TONE_RAIL_CLASSES: Record<Tone, string> = {
  neutral: 'border-line-strong',
  accent: 'border-accent',
  success: 'border-success',
  danger: 'border-danger',
  attention: 'border-attention',
  muted: 'border-line',
};
