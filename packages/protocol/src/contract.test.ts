import { describe, expect, it } from 'vitest';
import {
  createRequestBodySchema,
  MAX_ATTACHMENTS_PER_REQUEST,
  setEngineBodySchema,
} from './api.ts';
import { isEventType, parseEnvelope, sessionStream } from './events.ts';
import {
  attentionResolutionSchema,
  DEFAULT_WORKSPACE_SETTINGS,
  workspaceSettingsSchema,
} from './model.ts';

const envelope = {
  id: 7,
  at: '2026-11-25T12:00:00.000Z',
  stream: sessionStream('s1'),
  type: 'session.state_changed',
  payload: { sessionId: 's1', state: 'waiting' },
};

describe('event envelope', () => {
  it('a recorded event is read back with its type and payload', () => {
    expect(parseEnvelope(envelope)).toEqual(envelope);
  });

  it('an event of a type this version does not know is rejected', () => {
    expect(() => parseEnvelope({ ...envelope, type: 'future.event' })).toThrow(
      /unknown event type/,
    );
  });

  it('a payload that breaks the contract of its type is rejected', () => {
    expect(() =>
      parseEnvelope({ ...envelope, payload: { sessionId: 's1', state: 'napping' } }),
    ).toThrow();
  });

  it('a name inherited from every object is not an event type', () => {
    expect(isEventType('toString')).toBe(false);
  });
});

describe('request body', () => {
  it('a request without destination goes to the project agent after the current step', () => {
    const body = createRequestBodySchema.parse({ projectId: 'p1', text: 'Finish this' });
    expect(body).toMatchObject({ target: { kind: 'main' }, priority: 'next', attachments: [] });
  });

  it('a request with more attachments than the limit is rejected', () => {
    const attachment = { name: 'a.png', mediaType: 'image/png', dataBase64: 'AAAA' };
    const attachments = Array.from({ length: MAX_ATTACHMENTS_PER_REQUEST + 1 }, () => attachment);
    expect(() =>
      createRequestBodySchema.parse({ projectId: 'p1', text: '', attachments }),
    ).toThrow();
  });
});

describe('answer to an attention item', () => {
  it('an approval is for this time only unless the person says otherwise', () => {
    expect(attentionResolutionSchema.parse({ decision: 'allow' })).toEqual({
      decision: 'allow',
      remember: false,
      answers: {},
    });
  });

  it('a denial needs no reason', () => {
    expect(attentionResolutionSchema.parse({ decision: 'deny' })).toEqual({
      decision: 'deny',
      message: '',
    });
  });

  it('an answer that is neither approval nor denial is rejected', () => {
    expect(() => attentionResolutionSchema.parse({ decision: 'maybe' })).toThrow();
  });
});

describe('engine profiles', () => {
  it('out of the box a complex task runs on opus at xhigh and a simple one on opus at medium', () => {
    expect(DEFAULT_WORKSPACE_SETTINGS.profiles).toEqual({
      complex: { model: 'opus', effort: 'xhigh' },
      simple: { model: 'opus', effort: 'medium' },
    });
    expect(DEFAULT_WORKSPACE_SETTINGS.defaultProfile).toBe('complex');
  });

  it('settings recorded before the profiles existed are read with the default profiles', () => {
    const settings = workspaceSettingsSchema.parse({
      defaultPermissionMode: 'auto',
      alertsEnabled: true,
    });
    expect(settings.profiles).toEqual(DEFAULT_WORKSPACE_SETTINGS.profiles);
    expect(settings.defaultProfile).toBe('complex');
  });

  it('the engine of a session is set by a profile name or by an explicit model and effort', () => {
    expect(setEngineBodySchema.parse({ profile: 'simple' })).toEqual({ profile: 'simple' });
    expect(setEngineBodySchema.parse({ model: 'haiku', effort: 'low' })).toEqual({
      model: 'haiku',
      effort: 'low',
    });
    expect(() => setEngineBodySchema.parse({ profile: 'huge' })).toThrow();
    expect(() => setEngineBodySchema.parse({ model: 'opus', effort: 'ultra' })).toThrow();
  });
});
