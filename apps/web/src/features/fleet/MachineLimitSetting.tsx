import { Select } from '@crowd-control/ui';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { messages } from '../../messages.ts';
import { usePanelStore } from '../../panelContext.ts';
import { useSaveSettings } from '../settings/useSaveSettings.ts';

const NO_LIMIT = 'none';
const LIMITS = [1, 2, 3, 4, 5, 6, 8, 10, 12, 16, 24];

export function MachineLimitSetting() {
  const limit = usePanelStore((state) => state.workspace.settings.maxAgentsAtOnce ?? null);
  const saver = useSaveSettings();
  const offered =
    limit === null || LIMITS.includes(limit) ? LIMITS : [...LIMITS, limit].sort((a, b) => a - b);
  return (
    <div className="flex flex-col gap-2">
      <Select
        label={messages.fleet.limitLabel}
        labelHidden
        value={limit === null ? NO_LIMIT : String(limit)}
        disabled={saver.saving}
        options={[
          { value: NO_LIMIT, label: messages.fleet.limitNone },
          ...offered.map((count) => ({
            value: String(count),
            label: messages.fleet.limitOf(count),
          })),
        ]}
        onValueChange={(value) => {
          saver.save({ maxAgentsAtOnce: value === NO_LIMIT ? null : Number(value) });
        }}
      />
      <p className="text-xs text-pretty text-ink-muted">{messages.fleet.limitNote}</p>
      {saver.failed ? (
        <FailureNotice summary={messages.settings.saveFailed} error={saver.error} />
      ) : null}
    </div>
  );
}
