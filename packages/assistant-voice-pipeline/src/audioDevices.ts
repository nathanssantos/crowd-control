import type { AssistantAudioDevice, AssistantAudioDevices } from '@crowd-control/protocol';
import { type AudioDevices, describeDevice, type PipelineContext } from './pipelineContext.ts';

function shownDevice(device: AudioDevices['input']): AssistantAudioDevice | null {
  return device === null ? null : { id: device.id, name: device.name };
}

function assistantAudioDevicesOf(devices: AudioDevices): AssistantAudioDevices {
  return {
    input: shownDevice(devices.input),
    output: shownDevice(devices.output),
    inputs: devices.inputs.map((device) => ({ id: device.id, name: device.name })),
    outputs: devices.outputs.map((device) => ({ id: device.id, name: device.name })),
  };
}

function devicesInUse(devices: AudioDevices | null): string {
  if (devices === null) return '';
  return `input ${describeDevice(devices.input)}, output ${describeDevice(devices.output)}`;
}

export function audioDevicesChanged(context: PipelineContext, devices: AudioDevices): void {
  const before = devicesInUse(context.state.audioDevices);
  context.state.audioDevices = devices;
  const now = devicesInUse(devices);
  if (now !== before) context.options.logger.info?.(`audio devices: ${now}`);
  const shown = assistantAudioDevicesOf(devices);
  for (const listener of [...context.audioDevicesListeners]) listener(shown);
}

function preferredDevicesOf(context: PipelineContext) {
  const settings = context.options.settings();
  return { input: settings.inputDeviceId ?? null, output: settings.outputDeviceId ?? null };
}

export async function sendPreferredDevices(context: PipelineContext): Promise<void> {
  const preferred = preferredDevicesOf(context);
  context.state.preferredDevicesSent = JSON.stringify(preferred);
  const devices = await context.callHelper('audio.setPreferredDevices', preferred);
  if (devices === undefined) {
    context.state.preferredDevicesSent = '';
    return;
  }
  audioDevicesChanged(context, devices);
}

export async function preferredDevicesMayHaveChanged(context: PipelineContext): Promise<void> {
  if (JSON.stringify(preferredDevicesOf(context)) === context.state.preferredDevicesSent) return;
  await sendPreferredDevices(context);
}

export function audioDevicesControls(context: PipelineContext) {
  return {
    audioDevices: () =>
      context.state.audioDevices === null
        ? null
        : assistantAudioDevicesOf(context.state.audioDevices),
    listenAudioDevices: (listener: (devices: AssistantAudioDevices) => void) => {
      context.audioDevicesListeners.add(listener);
      return () => {
        context.audioDevicesListeners.delete(listener);
      };
    },
  };
}
