import type { ReactNode } from 'react';

export function OptionTag({ children }: { children: ReactNode }) {
  return (
    <span className="rounded-sm bg-accent-soft px-1.5 py-0.5 text-xs font-medium whitespace-nowrap text-accent-ink">
      {children}
    </span>
  );
}
