import { EmptyState, NotFoundIcon } from '@crowd-control/ui';
import { messages } from '../../messages.ts';

export function UnknownProject() {
  return (
    <div className="flex h-full items-center justify-center p-6">
      <EmptyState
        icon={<NotFoundIcon />}
        title={messages.unknownProject.title}
        description={messages.unknownProject.description}
      />
    </div>
  );
}
