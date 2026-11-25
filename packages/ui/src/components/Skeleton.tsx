import { cx } from '../cx.ts';

const ROW_WIDTHS = ['w-11/12', 'w-8/12', 'w-10/12', 'w-6/12', 'w-9/12', 'w-7/12'];

export interface SkeletonRowsProps {
  label: string;
  rows?: number;
  className?: string;
}

export function SkeletonRows({ label, rows = 4, className }: SkeletonRowsProps) {
  return (
    <div role="status" className={cx('flex flex-col gap-3', className)}>
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_unused, index) => (
        <span
          key={index}
          aria-hidden="true"
          className={cx(
            'h-4 rounded-sm bg-raised motion-safe:animate-pulse',
            ROW_WIDTHS[index % ROW_WIDTHS.length],
          )}
        />
      ))}
    </div>
  );
}
