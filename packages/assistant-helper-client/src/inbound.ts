import {
  type CommandName,
  type CommandResult,
  commandSchemas,
  type EventData,
  type EventName,
  eventLineSchema,
  eventSchemas,
  type HelperFailure,
  isEventName,
  responseLineSchema,
} from './schemas.ts';

export type Inbound =
  | { kind: 'success'; id: string | number | null; result: unknown }
  | { kind: 'failure'; id: string | number | null; failure: HelperFailure }
  | { kind: 'event'; event: TypedEvent }
  | { kind: 'ignored'; reason: string };

export type TypedEvent = {
  [E in EventName]: { name: E; uptimeNs: number; data: EventData<E> };
}[EventName];

export function parseInbound(text: string): Inbound {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { kind: 'ignored', reason: 'the line is not JSON' };
  }
  const event = eventLineSchema.safeParse(value);
  if (event.success) return parseEvent(event.data);
  const response = responseLineSchema.safeParse(value);
  if (!response.success)
    return { kind: 'ignored', reason: 'the line is neither a response nor an event' };
  if (response.data.ok)
    return { kind: 'success', id: response.data.id, result: response.data.result };
  return { kind: 'failure', id: response.data.id, failure: response.data.error };
}

function parseEvent({
  event: name,
  uptimeNs,
  data,
}: {
  event: string;
  uptimeNs: number;
  data?: unknown;
}): Inbound {
  if (!isEventName(name)) return { kind: 'ignored', reason: `unknown event '${name}'` };
  const parsed = eventSchemas[name].safeParse(data);
  if (!parsed.success)
    return { kind: 'ignored', reason: `event '${name}' does not match the protocol` };
  return { kind: 'event', event: { name, uptimeNs, data: parsed.data } as TypedEvent };
}

export function parseResult<C extends CommandName>(
  command: C,
  result: unknown,
): CommandResult<C> | undefined {
  const parsed = commandSchemas[command].result.safeParse(result);
  return parsed.success ? (parsed.data as CommandResult<C>) : undefined;
}
