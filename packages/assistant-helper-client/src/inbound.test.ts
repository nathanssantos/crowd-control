import { describe, expect, it } from 'vitest';
import { parseInbound, parseResult } from './inbound.ts';

describe('inbound lines', () => {
  it('a line that is not JSON is ignored with a reason', () => {
    expect(parseInbound('nope')).toEqual({ kind: 'ignored', reason: 'the line is not JSON' });
  });

  it('a JSON value that is neither a response nor an event is ignored', () => {
    expect(parseInbound('{"hello":1}')).toEqual({
      kind: 'ignored',
      reason: 'the line is neither a response nor an event',
    });
  });

  it('an event the client does not know is ignored and named, so the drift is visible', () => {
    expect(parseInbound('{"event":"future.thing","uptimeNs":1,"data":{}}')).toEqual({
      kind: 'ignored',
      reason: "unknown event 'future.thing'",
    });
  });

  it('a known event with the wrong data is ignored', () => {
    expect(parseInbound('{"event":"levels","uptimeNs":1,"data":{"input":"loud"}}')).toEqual({
      kind: 'ignored',
      reason: "event 'levels' does not match the protocol",
    });
  });

  it('a failure keeps its code and permission', () => {
    expect(
      parseInbound(
        '{"id":"c1","ok":false,"error":{"code":"permission.missing","message":"m","permission":"accessibility"}}',
      ),
    ).toEqual({
      kind: 'failure',
      id: 'c1',
      failure: { code: 'permission.missing', message: 'm', permission: 'accessibility' },
    });
  });

  it('a result that does not match its command is refused', () => {
    expect(parseResult('play.status', { playing: 'yes' })).toBeUndefined();
    expect(parseResult('hotkey.clear', { cleared: true })).toEqual({ cleared: true });
  });
});
