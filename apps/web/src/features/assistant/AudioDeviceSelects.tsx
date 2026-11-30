import type {
  AssistantAudioDevice,
  AssistantAudioDevices,
  AssistantSettings,
} from '@crowd-control/protocol';
import { Select, type SelectOption } from '@crowd-control/ui';
import { messages } from '../../messages.ts';

const words = messages.assistant;
const AUTOMATIC_DEVICE = 'automatic-mac-default';

function deviceOptions(
  listed: readonly AssistantAudioDevice[] | null,
  chosen: AssistantAudioDevice | null,
): SelectOption[] {
  const devices = listed ?? [];
  const chosenIsListed = chosen === null || devices.some((device) => device.id === chosen.id);
  const unavailable =
    chosen === null || chosenIsListed
      ? []
      : [
          {
            value: chosen.id,
            label: listed === null ? chosen.name : words.unavailableDevice(chosen.name),
          },
        ];
  return [
    { value: AUTOMATIC_DEVICE, label: words.automaticDevice },
    ...devices.map((device) => ({ value: device.id, label: device.name })),
    ...unavailable,
  ];
}

interface DeviceSelectProps {
  label: string;
  listed: readonly AssistantAudioDevice[] | null;
  chosen: AssistantAudioDevice | null;
  saving: boolean;
  onChoose: (device: AssistantAudioDevice | null) => void;
}

function DeviceSelect({ label, listed, chosen, saving, onChoose }: DeviceSelectProps) {
  return (
    <Select
      label={label}
      size="sm"
      value={chosen?.id ?? AUTOMATIC_DEVICE}
      disabled={saving || listed === null}
      options={deviceOptions(listed, chosen)}
      onValueChange={(id) => {
        if (id === AUTOMATIC_DEVICE) {
          onChoose(null);
          return;
        }
        const device = listed?.find((each) => each.id === id);
        if (device !== undefined) onChoose(device);
      }}
    />
  );
}

export function AudioDeviceSelects({
  audioDevices,
  settings,
  saving,
  save,
}: {
  audioDevices: AssistantAudioDevices | null;
  settings: Pick<AssistantSettings, 'inputDevice' | 'outputDevice'>;
  saving: boolean;
  save: (patch: Partial<AssistantSettings>) => void;
}) {
  return (
    <>
      <DeviceSelect
        label={words.inputDevice}
        listed={audioDevices?.inputs ?? null}
        chosen={settings.inputDevice}
        saving={saving}
        onChoose={(inputDevice) => {
          save({ inputDevice });
        }}
      />
      <DeviceSelect
        label={words.outputDevice}
        listed={audioDevices?.outputs ?? null}
        chosen={settings.outputDevice}
        saving={saving}
        onChoose={(outputDevice) => {
          save({ outputDevice });
        }}
      />
    </>
  );
}
