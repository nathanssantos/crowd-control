import { IconButton, Popover, SettingsIcon, SkeletonRows } from '@crowd-control/ui';
import { useEffect, useState } from 'react';
import { useLocation } from 'react-router';
import { onGuidePreparation, signalGuide } from '../../guides/signals.ts';
import { messages } from '../../messages.ts';
import { settingsForm } from './settingsFormLoader.ts';

function SettingsFormHost() {
  const render = settingsForm.useValue();
  return render === null ? <SkeletonRows label={messages.loading} rows={4} /> : render();
}

export function SettingsPopover() {
  const { pathname } = useLocation();
  const [openOn, setOpenOn] = useState<string | null>(null);

  useEffect(
    () =>
      onGuidePreparation((preparation) => {
        if (preparation === 'close-settings') setOpenOn(null);
      }),
    [],
  );

  return (
    <Popover
      title={messages.settings.title}
      open={openOn === pathname}
      onOpenChange={(isOpen) => {
        setOpenOn(isOpen ? pathname : null);
        if (isOpen) signalGuide('settings-opened');
      }}
      trigger={
        <IconButton label={messages.shell.settings} data-tour="settings">
          <SettingsIcon size="header" />
        </IconButton>
      }
    >
      <SettingsFormHost />
    </Popover>
  );
}
