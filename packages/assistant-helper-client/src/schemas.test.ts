import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseInbound } from './inbound.ts';
import {
  commandSchemas,
  ERROR_CODES,
  eventSchemas,
  isCommandName,
  isEventName,
  PLAYBACK_SAMPLE_RATES,
  PROTOCOL_VERSION,
} from './schemas.ts';

type FixtureLine = Record<string, unknown>;

interface Fixture {
  protocolVersion: number;
  playbackHeader: { line: string; sampleRates: number[] };
  commands: Record<string, { request: { params: object }; response: { result: unknown } }>;
  events: Record<string, { line: FixtureLine & { data: unknown } }>;
  failures: Record<string, FixtureLine>;
  errorCodes: string[];
}

const fixture = JSON.parse(
  readFileSync(new URL('../../../native/helper/protocol/messages.json', import.meta.url), 'utf8'),
) as Fixture;

const commandNames = Object.keys(commandSchemas) as (keyof typeof commandSchemas)[];
const eventNames = Object.keys(eventSchemas) as (keyof typeof eventSchemas)[];

describe('the schemas and the shared fixture', () => {
  it('cover exactly the same commands, events and error codes', () => {
    expect(commandNames.toSorted()).toEqual(Object.keys(fixture.commands).toSorted());
    expect(eventNames.toSorted()).toEqual(Object.keys(fixture.events).toSorted());
    expect([...ERROR_CODES]).toEqual(fixture.errorCodes);
    expect(PROTOCOL_VERSION).toBe(fixture.protocolVersion);
    expect([...PLAYBACK_SAMPLE_RATES]).toEqual(fixture.playbackHeader.sampleRates);
  });

  it.each(commandNames)('the params and the result of %s match the fixture', (name) => {
    const entry = fixture.commands[name]!;
    expect(commandSchemas[name].params.safeParse(entry.request.params).error).toBeUndefined();
    expect(commandSchemas[name].result.safeParse(entry.response.result).error).toBeUndefined();
  });

  it.each(commandNames)('the response line of %s parses as a success', (name) => {
    expect(parseInbound(JSON.stringify(fixture.commands[name]!.response)).kind).toBe('success');
  });

  it.each(eventNames)('the event %s parses with its typed data', (name) => {
    const inbound = parseInbound(JSON.stringify(fixture.events[name]!.line));
    expect(inbound).toMatchObject({ kind: 'event', event: { name } });
  });

  it.each(Object.keys(fixture.failures))('the failure %s parses with its code', (name) => {
    expect(parseInbound(JSON.stringify(fixture.failures[name])).kind).toBe('failure');
  });

  it('a field the fixture does not have is refused, so the fixture stays complete', () => {
    const result = { ...(fixture.commands['play.status']!.response.result as object), extra: 1 };
    expect(commandSchemas['play.status'].result.safeParse(result).success).toBe(false);
  });

  it('names outside the protocol are recognised as unknown', () => {
    expect(isCommandName('play.stop')).toBe(true);
    expect(isCommandName('toString')).toBe(false);
    expect(isEventName('levels')).toBe(true);
    expect(isEventName('constructor')).toBe(false);
  });
});
