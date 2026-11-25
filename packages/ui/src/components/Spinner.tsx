import { WorkingIcon } from '../icons.ts';
import { cx } from '../cx.ts';

export interface SpinnerProps {
  label?: string;
  className?: string;
}

export function Spinner({ label, className }: SpinnerProps) {
  return (
    <span className="inline-flex shrink-0 items-center">
      <WorkingIcon className={cx('motion-safe:animate-spin', className)} />
      {label === undefined ? null : <span className="sr-only">{label}</span>}
    </span>
  );
}
