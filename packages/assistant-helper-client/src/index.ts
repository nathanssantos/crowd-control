export {
  AssistantHelper,
  type AssistantHelperOptions,
  type ConnectionState,
  HelperCommandError,
  HelperConnectionError,
  type HelperLogger,
  HelperProtocolError,
  type PlaybackStream,
  commandTimeout,
  reconnectDelay,
} from './client.ts';
export { encodeRequest, type FramedLine, LineDecoder, MAXIMUM_LINE_BYTES } from './framing.ts';
export { type Inbound, parseInbound, parseResult, type TypedEvent } from './inbound.ts';
export {
  type HelperLaunch,
  HelperLaunchError,
  isRunning,
  type LaunchedHelper,
  launchHelper,
  SOCKET_NAMES,
  socketPaths,
  waitForExit,
} from './launcher.ts';
export {
  PLAYBACK_HEADER_MAGIC,
  PlaybackHeaderError,
  type PlaybackHeaderOptions,
  playbackHeaderLine,
} from './playbackHeader.ts';
export {
  type CommandName,
  type CommandParams,
  type CommandResult,
  commandSchemas,
  ERROR_CODES,
  type ErrorCode,
  type EventData,
  type EventName,
  eventSchemas,
  type HelperFailure,
  isCommandName,
  isEventName,
  PLAYBACK_SAMPLE_RATES,
  type PermissionName,
  type PlaybackSampleRate,
  PROTOCOL_VERSION,
  WINDOW_ACTIONS,
  GLASS_MATERIALS,
  type WindowMenuEntry,
  type WindowState,
} from './schemas.ts';
