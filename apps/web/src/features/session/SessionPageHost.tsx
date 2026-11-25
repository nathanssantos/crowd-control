import { SkeletonRows } from '@crowd-control/ui';
import { messages } from '../../messages.ts';
import { sessionPage } from './sessionPageLoader.ts';

export function SessionPageHost() {
  const render = sessionPage.useValue();
  if (render !== null) return render();
  return (
    <div className="flex h-full items-start justify-center p-6">
      <SkeletonRows label={messages.loading} rows={5} className="w-full max-w-3xl" />
    </div>
  );
}
