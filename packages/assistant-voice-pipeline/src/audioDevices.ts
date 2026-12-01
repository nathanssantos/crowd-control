import type { EventData } from '@crowd-control/assistant-helper-client';
import type { AssistantAudioDevice, AssistantAudioDevices } from '@crowd-control/protocol';
import { setMicrophone, setOutput } from './capture.ts';
import {
  type AudioDevices,
  describeDevice,
  describeFormat,
  type PipelineContext,
} from './pipelineContext.ts';

type EngineStarted = EventData<'audio.engineStarted'>;
type Endpoint = NonNullable<EngineStarted['output']>;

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

function describeEndpoint({ device, format, profile }: Endpoint): string {
  const details = [
    device?.transport,
    profile === null ? undefined : `${profile} profile`,
    format === null ? undefined : describeFormat(format),
  ].filter((detail) => detail !== undefined);
  const name = device?.name ?? 'the default device';
  return details.length === 0 ? name : `${name} (${details.join(', ')})`;
}

export function audioEngineStarted(context: PipelineContext, engine: EngineStarted): void {
  const sides = [
    engine.input === null ? null : `input ${describeEndpoint(engine.input)}`,
    engine.output === null ? null : `output ${describeEndpoint(engine.output)}`,
  ].filter((side) => side !== null);
  const line = `audio engine: ${engine.role} on ${sides.join(', ')}`;
  if (context.state.audioEngineLines.get(engine.role) === line) return;
  context.state.audioEngineLines.set(engine.role, line);
  context.options.logger.info?.(line);
}

export function audioEngineFailed(
  context: PipelineContext,
  { role, message }: EventData<'audio.engineFailed'>,
): void {
  context.state.audioEngineLines.delete(role);
  context.options.logger.warn(`audio engine failed: ${role}: ${message}`);
  if (role === 'output') {
    setOutput(context, { state: 'failed', reason: message });
    return;
  }
  if (context.state.capturing) setMicrophone(context, { state: 'failed', reason: message });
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
