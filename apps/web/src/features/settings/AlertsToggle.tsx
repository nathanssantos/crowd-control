import { AlertsOffIcon, AlertsOnIcon, IconButton } from '@crowd-control/ui';
import { messages } from '../../messages.ts';
import { usePanelStore } from '../../panelContext.ts';
import { useSaveSettings } from './useSaveSettings.ts';

export function AlertsToggle() {
  const enabled = usePanelStore((state) => state.workspace.settings.alertsEnabled);
  const settings = useSaveSettings();
  const state = enabled ? messages.shell.alertsOn : messages.shell.alertsOff;
  return (
    <IconButton
      label={messages.shell.alerts}
      aria-pressed={enabled}
      tooltip={settings.failed ? messages.shell.alertsFailed : state}
      onClick={() => {
        settings.save({ alertsEnabled: !enabled });
      }}
    >
      {enabled ? <AlertsOnIcon size="header" /> : <AlertsOffIcon size="header" />}
    </IconButton>
  );
}
