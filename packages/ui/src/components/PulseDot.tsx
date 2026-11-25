import { cx } from '../cx.ts';

export interface PulseDotProps {
  label?: string;
  className?: string;
}

export function PulseDot({ label, className }: PulseDotProps) {
  return (
    <span
      className={cx(
        'relative inline-flex size-3.5 shrink-0 items-center justify-center',
        className,
      )}
    >
      <span
        aria-hidden="true"
        className="absolute size-2 rounded-full bg-current motion-safe:animate-calm-ping"
      />
      <span aria-hidden="true" className="size-2 rounded-full bg-current" />
      {label === undefined ? null : <span className="sr-only">{label}</span>}
    </span>
  );
}
