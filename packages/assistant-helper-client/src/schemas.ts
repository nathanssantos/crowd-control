import { z } from 'zod';

export const PROTOCOL_VERSION = 1;

export const PLAYBACK_SAMPLE_RATES = [16_000, 24_000] as const;

export const ERROR_CODES = [
  'request.invalidJSON',
  'request.missingCommand',
  'request.invalidParams',
  'request.lineTooLong',
  'command.unknown',
  'command.testModeOnly',
  'param.missing',
  'param.invalid',
  'permission.missing',
  'permission.refusedInTestMode',
  'capture.alreadyRunning',
  'capture.noSource',
  'capture.failed',
  'hotkey.unknownKey',
  'hotkey.unknownModifier',
  'hotkey.needsModifier',
  'hotkey.registrationFailed',
  'hotkey.notSet',
  'app.notFound',
  'app.notRunning',
  'app.openFailed',
  'window.notFound',
  'window.focusFailed',
  'notification.unavailable',
  'notification.failed',
  'window.menuItemUnknown',
  'window.menuItemDisabled',
  'window.scriptFailed',
  'internal',
] as const;

const permissionName = z.enum([
  'microphone',
  'accessibility',
  'automation',
  'screenRecording',
  'notifications',
]);
const duckingLevel = z.enum(['default', 'min', 'mid', 'max']);
const modifier = z.enum(['command', 'option', 'control', 'shift']);
const playbackSampleRate = z.union([z.literal(16_000), z.literal(24_000)]);
const outputClock = z.enum(['renderHostTime', 'offlineRender', 'renderCallback']);
const nanoseconds = z.number().nonnegative();
const empty = z.strictObject({});

const audioFormat = z.strictObject({
  encoding: z.literal('s16le'),
  sampleRate: z.number(),
  channels: z.number(),
});

const voiceProcessing = z.strictObject({
  enabled: z.boolean(),
  otherAudioDucking: z.strictObject({ level: duckingLevel, advanced: z.boolean() }),
});

const voiceProcessingParams = z.strictObject({
  voiceProcessing: z.boolean().optional(),
  otherAudioDuckingLevel: duckingLevel.optional(),
  advancedDucking: z.boolean().optional(),
});

const playbackDescription = z.strictObject({
  speechVolume: z.number(),
  playing: z.boolean(),
  streamOpen: z.boolean(),
  queuedMs: z.number(),
  volume: z.number(),
  ducked: z.boolean(),
});

const runningApp = z.strictObject({
  pid: z.number(),
  bundleId: z.string().nullable(),
  name: z.string().nullable(),
  executable: z.string().nullable(),
  active: z.boolean(),
});

const audioInputProcess = z.strictObject({
  pid: z.number(),
  bundleId: z.string().nullable(),
  executable: z.string().nullable(),
});

const audioTransport = z.enum([
  'builtIn',
  'bluetooth',
  'usb',
  'virtual',
  'aggregate',
  'hdmi',
  'displayPort',
  'airPlay',
  'other',
]);

const audioDevice = z.strictObject({
  id: z.string(),
  name: z.string(),
  transport: audioTransport,
});

const audioRoute = z.strictObject({
  input: audioDevice.nullable(),
  output: audioDevice.nullable(),
});

const audioDevicesView = z.strictObject({
  input: audioDevice.nullable(),
  output: audioDevice.nullable(),
  inputs: z.array(audioDevice),
  outputs: z.array(audioDevice),
  preferredInput: z.string().nullable(),
  preferredOutput: z.string().nullable(),
});

const deviceFormat = z.strictObject({
  sampleRate: z.number().positive(),
  channels: z.number().int().positive(),
});

const firstAudio = z.strictObject({
  afterMs: z.number().nonnegative(),
  attempts: z.number(),
  engineRestarts: z.number(),
  input: audioDevice.nullable(),
  inputFormat: deviceFormat.nullable(),
  engine: z.enum(['kept', 'built']).nullable(),
});

const audioEngineRole = z.enum(['output', 'input', 'voice']);

const audioEndpoint = z.strictObject({
  device: audioDevice.nullable(),
  format: deviceFormat.nullable(),
  profile: z.enum(['music', 'call']).nullable(),
});

const captureDescription = z.strictObject({
  source: z.enum(['microphone', 'file']),
  voiceProcessing,
  startedAtUptimeNs: nanoseconds.nullable(),
  firstAudio: firstAudio.nullable(),
  format: audioFormat,
});

const simulatedDevice = z.strictObject({
  id: z.string(),
  name: z.string().optional(),
  transport: audioTransport.optional(),
});

const hotkey = z.strictObject({ key: z.string(), modifiers: z.array(modifier) });

export const GLASS_MATERIALS = [
  'hudWindow',
  'popover',
  'menu',
  'sidebar',
  'sheet',
  'headerView',
  'titlebar',
  'toolTip',
  'fullScreenUI',
  'underWindowBackground',
] as const;

const glassState = z.strictObject({
  present: z.boolean(),
  behindWindow: z.boolean(),
  material: z.enum(GLASS_MATERIALS),
  masked: z.boolean(),
  belowPage: z.boolean(),
  emphasized: z.boolean(),
  state: z.enum(['active', 'inactive', 'followsWindow']),
  alpha: z.number(),
  clipped: z.boolean(),
  materials: z.array(z.string()),
});

export const WINDOW_ACTIONS = [
  'window.maximize',
  'window.fullScreen',
  'window.compact',
  'window.larger',
  'window.smaller',
  'window.toggleAlwaysOnTop',
  'window.hide',
] as const;

const windowMode = z.enum(['widget', 'window']);

const menuLeaf = z.union([
  z.strictObject({ separator: z.literal(true) }),
  z.strictObject({
    id: z.string().optional(),
    label: z.string().min(1).max(120),
    enabled: z.boolean().optional(),
    checked: z.boolean().optional(),
  }),
]);

const menuEntry = z.union([
  z.strictObject({ separator: z.literal(true) }),
  z.strictObject({
    id: z.string().optional(),
    label: z.string().min(1).max(120),
    enabled: z.boolean().optional(),
    checked: z.boolean().optional(),
    items: z.array(menuLeaf).max(64).optional(),
  }),
]);

export type WindowMenuEntry = z.input<typeof menuEntry>;

const windowState = z.strictObject({
  visible: z.boolean(),
  onScreen: z.boolean(),
  seen: z.boolean(),
  mode: windowMode,
  frame: z.strictObject({ x: z.number(), y: z.number(), width: z.number(), height: z.number() }),
  interactive: z.boolean(),
  alwaysOnTop: z.boolean(),
  fullScreen: z.boolean(),
  url: z.string().nullable(),
  offscreen: z.boolean(),
  menu: z.array(menuEntry),
});

export type WindowState = z.output<typeof windowState>;

const speechEnd = {
  speech: z.string().nullable(),
  playedMs: z.number().nullable(),
  outputEndUptimeNs: nanoseconds.nullable(),
  audibleUntilUptimeNs: nanoseconds.nullable(),
  outputLatencyNs: nanoseconds,
  clock: outputClock.nullable(),
  offlineSinkFrame: z.number().optional(),
};

const playStopResult = z.strictObject({
  wasPlaying: z.boolean(),
  silencedAfterMs: z.number(),
  method: z.enum(['observedRenderedSilence', 'estimatedFromDeviceLatency', 'notPlaying']),
  droppedStream: z.boolean(),
  renderQuantumMs: z.number().optional(),
  stopCallMs: z.number().optional(),
  presentationLatencyMs: z.number().optional(),
  ioBufferMs: z.number().optional(),
  ...speechEnd,
});

export const commandSchemas = {
  'helper.hello': {
    params: empty,
    result: z.strictObject({
      name: z.string(),
      version: z.string(),
      protocolVersion: z.number(),
      pid: z.number(),
      mode: z.enum(['live', 'test']),
      bundleIdentifier: z.string().nullable(),
      executable: z.string().nullable(),
      sockets: z.strictObject({ control: z.string(), capture: z.string(), playback: z.string() }),
      audioFormat,
      playbackSampleRates: z.array(z.number()),
      commands: z.array(
        z.strictObject({
          name: z.string(),
          permission: permissionName.nullable(),
          permissionForExtraDetail: permissionName.nullable(),
          testModeOnly: z.boolean(),
        }),
      ),
    }),
  },
  'helper.quit': { params: empty, result: z.strictObject({ quitting: z.literal(true) }) },
  'capture.start': { params: voiceProcessingParams, result: captureDescription },
  'capture.stop': {
    params: empty,
    result: z.strictObject({
      wasCapturing: z.boolean(),
      heldByThisProcess: z.boolean(),
      released: z.boolean(),
    }),
  },
  'capture.status': {
    params: empty,
    result: captureDescription.extend({
      capturing: z.boolean(),
      captureClients: z.number(),
      engineRebuilds: z.number(),
      heldByThisProcess: z.boolean(),
    }),
  },
  'capture.setVoiceProcessing': {
    params: voiceProcessingParams,
    result: z.strictObject({
      voiceProcessing,
      appliedToRunningCapture: z.boolean(),
      source: z.enum(['microphone', 'file']),
    }),
  },
  'play.stop': { params: empty, result: playStopResult },
  'play.duck': {
    params: z.strictObject({ level: z.number().min(0).max(1).optional() }),
    result: playbackDescription,
  },
  'play.unduck': { params: empty, result: playbackDescription },
  'play.status': { params: empty, result: playbackDescription },
  'play.setVolume': {
    params: z.strictObject({ volume: z.number().min(0).max(1) }),
    result: playbackDescription,
  },
  'play.tone': {
    params: z.strictObject({ tone: z.literal('asleep').optional() }),
    result: z.strictObject({
      speech: z.string(),
      tone: z.literal('asleep'),
      durationMs: z.number(),
    }),
  },
  'url.open': {
    params: z.strictObject({ url: z.string() }),
    result: z.strictObject({ url: z.string(), opened: z.boolean() }),
  },
  'mic.users': {
    params: empty,
    result: z.strictObject({ processes: z.array(audioInputProcess), excludesPid: z.number() }),
  },
  'hotkey.set': {
    params: z.strictObject({ key: z.string(), modifiers: z.array(modifier).optional() }),
    result: z.strictObject({ hotkey, registered: z.boolean() }),
  },
  'hotkey.clear': { params: empty, result: z.strictObject({ cleared: z.boolean() }) },
  'app.open': {
    params: z.strictObject({
      bundleId: z.string().optional(),
      path: z.string().optional(),
      name: z.string().optional(),
      activate: z.boolean().optional(),
    }),
    result: runningApp,
  },
  'app.activate': {
    params: z.strictObject({ bundleId: z.string().optional(), pid: z.number().optional() }),
    result: runningApp.extend({ activated: z.boolean() }),
  },
  'app.frontmost': { params: empty, result: z.strictObject({ app: runningApp.nullable() }) },
  'window.list': {
    params: z.strictObject({ layers: z.enum(['normal', 'all']).optional() }),
    result: z.strictObject({
      windows: z.array(
        z.strictObject({
          windowId: z.number(),
          layer: z.number(),
          pid: z.number(),
          app: z.string().nullable(),
          bundleId: z.string().nullable(),
          title: z.string().nullable(),
          bounds: z.strictObject({
            x: z.number(),
            y: z.number(),
            width: z.number(),
            height: z.number(),
          }),
        }),
      ),
      titlesNeed: z.literal('screenRecording'),
      screenRecording: z.string(),
    }),
  },
  'window.focus': {
    params: z.strictObject({ windowId: z.number() }),
    result: z.strictObject({ windowId: z.number(), raised: z.boolean(), activated: z.boolean() }),
  },
  'window.inspect': {
    params: empty,
    result: z.strictObject({
      mode: z.enum(['widget', 'window']),
      windowUnderCenter: z.boolean(),
      windowUnderCorner: z.boolean(),
      hitCenterIsPage: z.boolean(),
      hitCornerIsNothing: z.boolean(),
      ignoresMouseEvents: z.boolean(),
      canBecomeKey: z.boolean(),
      isKey: z.boolean(),
      editMenu: z.array(z.string()),
      acceptsFirstMouse: z.boolean(),
      acceptsMouseMovedEvents: z.boolean(),
      tracksHoverWhenInactive: z.boolean(),
      glass: glassState,
      square: z.boolean(),
      diameter: z.number(),
      hasShadow: z.boolean(),
      spaces: z.strictObject({ widget: z.array(z.string()), window: z.array(z.string()) }),
      edgeBand: z.strictObject({ insideOwnedShare: z.number(), outsideOwnedShare: z.number() }),
      menuForRightClick: z.array(z.string()),
      dragRequests: z.number(),
      pageLayout: z.strictObject({ dragAreas: z.number(), controls: z.number() }),
    }),
  },
  'window.setGlass': {
    params: z.strictObject({
      material: z.enum(GLASS_MATERIALS).optional(),
      emphasized: z.boolean().optional(),
      state: z.enum(['active', 'inactive', 'followsWindow']).optional(),
      alpha: z.number().min(0).max(1).optional(),
      clipped: z.boolean().optional(),
    }),
    result: z.strictObject({ glass: glassState }),
  },
  'window.replayDrag': {
    params: z.strictObject({
      x: z.number().min(0).max(1).optional(),
      y: z.number().min(0).max(1).optional(),
      dx: z.number().optional(),
      dy: z.number().optional(),
      steps: z.number().int().min(1).max(200).optional(),
    }),
    result: z.strictObject({
      before: z.strictObject({ x: z.number(), y: z.number() }),
      after: z.strictObject({ x: z.number(), y: z.number() }),
      reachedPage: z.boolean(),
    }),
  },
  'test.windowPointer': {
    params: z.strictObject({
      kind: z.enum(['moved', 'down', 'up', 'rightDown']),
      x: z.number().min(0).max(1).optional(),
      y: z.number().min(0).max(1).optional(),
    }),
    result: z.strictObject({ sent: z.string() }),
  },
  'test.windowKey': {
    params: z.strictObject({ key: z.string().length(1) }),
    result: z.strictObject({ sent: z.string() }),
  },
  'test.windowResignKey': {
    params: empty,
    result: z.strictObject({ key: z.boolean() }),
  },
  'notification.show': {
    params: z.strictObject({ title: z.string(), body: z.string().optional() }),
    result: z.strictObject({ notificationId: z.string() }),
  },
  'permissions.status': {
    params: z.strictObject({
      automationTargets: z.array(z.string()).optional(),
      includeNotifications: z.boolean().optional(),
    }),
    result: z.strictObject({
      microphone: z.string(),
      accessibility: z.string(),
      screenRecording: z.string(),
      automation: z.record(z.string(), z.string()),
      notifications: z.string(),
      simulated: z.boolean(),
      bundleIdentifier: z.string().nullable(),
    }),
  },
  'permissions.request': {
    params: z.strictObject({ which: permissionName, automationTarget: z.string().optional() }),
    result: z.strictObject({ permission: permissionName, result: z.string() }),
  },
  'test.injectHotkey': {
    params: z.strictObject({ phase: z.enum(['pressed', 'released']) }),
    result: z.strictObject({ injected: z.enum(['pressed', 'released']) }),
  },
  'window.show': {
    params: z.strictObject({
      url: z.string(),
      token: z.string().optional(),
      mode: windowMode.optional(),
    }),
    result: windowState,
  },
  'window.hide': { params: empty, result: windowState },
  'window.setFrame': {
    params: z.strictObject({
      x: z.number().optional(),
      y: z.number().optional(),
      width: z.number().optional(),
      height: z.number().optional(),
    }),
    result: windowState,
  },
  'window.setMode': { params: z.strictObject({ mode: windowMode }), result: windowState },
  'window.setInteractive': {
    params: z.strictObject({ interactive: z.boolean() }),
    result: windowState,
  },
  'window.perform': {
    params: z.strictObject({ action: z.enum(WINDOW_ACTIONS) }),
    result: z.strictObject({
      performed: z.boolean(),
      reason: z.string().optional(),
      state: windowState.optional(),
    }),
  },
  'window.setMenu': {
    params: z.strictObject({ items: z.array(menuEntry).max(64) }),
    result: windowState,
  },
  'window.state': { params: empty, result: windowState },
  'window.followPerson': { params: empty, result: windowState },
  'test.windowReopen': { params: empty, result: windowState },
  'test.menuSelect': {
    params: z.strictObject({ id: z.string() }),
    result: z.strictObject({ selected: z.string() }),
  },
  'test.windowScript': {
    params: z.strictObject({ script: z.string() }),
    result: z.strictObject({ result: z.string().nullable() }),
  },
  'test.setCaptureFile': {
    params: z.strictObject({ path: z.string(), atNextStart: z.boolean().optional() }),
    result: z.strictObject({ captureFile: z.string() }),
  },
  'audio.devices': { params: empty, result: audioDevicesView },
  'audio.setPreferredDevices': {
    params: z.strictObject({
      input: z.string().min(1).nullable().optional(),
      output: z.string().min(1).nullable().optional(),
    }),
    result: audioDevicesView,
  },
  'test.setAudioDevices': {
    params: z.strictObject({
      input: simulatedDevice.nullable().optional(),
      output: simulatedDevice.nullable().optional(),
      inputs: z.array(simulatedDevice).optional(),
      outputs: z.array(simulatedDevice).optional(),
      inputSampleRate: z.number().optional(),
      inputChannels: z.number().optional(),
      inputFirstAudioAfterMs: z.number().optional(),
      inputProfileSwitchAfterMs: z.number().optional(),
      inputSilent: z.boolean().optional(),
    }),
    result: audioRoute,
  },
} as const;

export const eventSchemas = {
  'capture.started': captureDescription,
  'capture.stopped': z.strictObject({
    reason: z.enum(['command', 'sourceEnded']),
    heldByThisProcess: z.boolean(),
  }),
  'capture.clock': z.strictObject({
    frame: z.number(),
    uptimeNs: nanoseconds,
    sampleRate: z.literal(16_000),
    inputLatencyNs: nanoseconds,
  }),
  'play.started': z.strictObject({
    speech: z.string(),
    sampleRate: playbackSampleRate,
    outputStartUptimeNs: nanoseconds,
    audibleFromUptimeNs: nanoseconds,
    outputLatencyNs: nanoseconds,
    clock: outputClock,
    offlineSinkFrame: z.number().optional(),
  }),
  'play.finished': z.strictObject({ ...speechEnd, speech: z.string() }),
  'play.stopped': playStopResult,
  'play.refused': z.strictObject({ reason: z.enum(['busy', 'invalidHeader']) }),
  levels: z.strictObject({
    input: z.number(),
    output: z.number(),
    inputDbfs: z.number(),
    outputDbfs: z.number(),
    inputBands: z.array(z.number()).optional(),
    outputBands: z.array(z.number()).optional(),
  }),
  'mic.usersChanged': z.strictObject({ processes: z.array(audioInputProcess) }),
  'audio.devicesChanged': audioDevicesView,
  'audio.engineStarted': z.strictObject({
    role: audioEngineRole,
    input: audioEndpoint.nullable(),
    output: audioEndpoint.nullable(),
  }),
  'audio.engineFailed': z.strictObject({ role: audioEngineRole, message: z.string() }),
  'hotkey.pressed': z.strictObject({ hotkey: hotkey.nullable() }),
  'hotkey.released': z.strictObject({ hotkey: hotkey.nullable() }),
  'window.changed': windowState,
  'window.menuSelected': z.strictObject({ id: z.string() }),
  'window.loaded': z.strictObject({ url: z.string() }),
} as const;

export type CommandName = keyof typeof commandSchemas;
export type CommandParams<C extends CommandName> = z.input<(typeof commandSchemas)[C]['params']>;
export type CommandResult<C extends CommandName> = z.output<(typeof commandSchemas)[C]['result']>;
export type EventName = keyof typeof eventSchemas;
export type EventData<E extends EventName> = z.output<(typeof eventSchemas)[E]>;
export type ErrorCode = (typeof ERROR_CODES)[number];
export type PermissionName = z.output<typeof permissionName>;
export type PlaybackSampleRate = (typeof PLAYBACK_SAMPLE_RATES)[number];

const failureSchema = z.strictObject({
  code: z.enum(ERROR_CODES),
  message: z.string(),
  permission: permissionName.optional(),
});

export type HelperFailure = z.output<typeof failureSchema>;

const lineId = z.union([z.string(), z.number(), z.null()]);

export const responseLineSchema = z.discriminatedUnion('ok', [
  z.strictObject({ id: lineId, ok: z.literal(true), result: z.unknown() }),
  z.strictObject({ id: lineId, ok: z.literal(false), error: failureSchema }),
]);

export const eventLineSchema = z.strictObject({
  event: z.string(),
  uptimeNs: nanoseconds,
  data: z.unknown(),
});

export function isCommandName(name: string): name is CommandName {
  return Object.hasOwn(commandSchemas, name);
}

export function isEventName(name: string): name is EventName {
  return Object.hasOwn(eventSchemas, name);
}
