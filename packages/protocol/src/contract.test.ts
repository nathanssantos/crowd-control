import { describe, expect, it } from 'vitest';
import { settingsBodySchema } from './api.ts';
import { isEventType, parseEnvelope, WORKSPACE_STREAM } from './events.ts';
import { workspaceSettingsSchema } from './model.ts';
import { closeTerminalBodySchema } from './terminal.ts';
import { assistantToolId, proposalItemSchema, userUtteranceSchema } from './assistant-gate.ts';

const envelope = {
  id: 7,
  at: '2026-11-25T12:00:00.000Z',
  stream: WORKSPACE_STREAM,
  type: 'waiting.restored',
  payload: { key: 'p1:code:review_requested:shop#12' },
};

describe('event envelope', () => {
  it('a recorded event is read back with its type and payload', () => {
    expect(parseEnvelope(envelope)).toEqual(envelope);
  });

  it('an event of a type this version does not know is rejected', () => {
    expect(() => parseEnvelope({ ...envelope, type: 'request.created' })).toThrow(
      /unknown event type/,
    );
  });

  it('a payload that breaks the contract of its type is rejected', () => {
    expect(() => parseEnvelope({ ...envelope, payload: { key: 7 } })).toThrow();
  });

  it('a name inherited from every object is not an event type', () => {
    expect(isEventType('toString')).toBe(false);
  });

  it('a loop finished recorded on a session before still reads, without the session', () => {
    const loop = {
      projectId: 'p1',
      scope: 'epic-9',
      title: 'Epic 9',
      reportUrl: null,
      counts: { done: 3, open: 0, inProgress: 0, blocked: 0, dropped: 1 },
      startedAt: null,
      endedAt: '2026-11-25T11:00:00.000Z',
    };
    expect(
      parseEnvelope({
        ...envelope,
        stream: 'session:s1',
        type: 'loop.finished',
        payload: { sessionId: 's1', loop },
      }).payload,
    ).toEqual({ loop });
  });
});

describe('settings', () => {
  it('settings recorded by an older version keep only what still has a reader', () => {
    expect(
      workspaceSettingsSchema.parse({
        defaultPermissionMode: 'auto',
        alertsEnabled: false,
        profiles: { complex: { model: 'opus', effort: 'high' } },
        interfaceMode: 'guided',
        maxAgentsAtOnce: 3,
        sourceWatchMinutes: 5,
      }),
    ).toEqual({ alertsEnabled: false, sourceWatchMinutes: 5 });
  });

  it('the general settings cannot choose the program of the skills nor the folder of the projects', () => {
    expect(
      settingsBodySchema.parse({
        alertsEnabled: true,
        skillsPython: '/bin/sh',
        projectsFolder: '/',
      }),
    ).toEqual({ alertsEnabled: true });
  });
});

describe('how a terminal ended', () => {
  it('a command that exited says its code, a terminal the person closed says nothing more', () => {
    expect(closeTerminalBodySchema.parse({ end: 'exited', exitCode: 1 })).toEqual({
      end: 'exited',
      exitCode: 1,
    });
    expect(closeTerminalBodySchema.parse({ end: 'panel_closed' })).toEqual({
      end: 'panel_closed',
    });
  });

  it('only the program that ran it can say how it ended, never the service', () => {
    expect(() => closeTerminalBodySchema.parse({ end: 'service_stopped' })).toThrow();
    expect(() => closeTerminalBodySchema.parse({ end: 'never_fetched' })).toThrow();
  });
});

describe('assistant gate shapes', () => {
  const capturedAt = '2026-11-28T12:00:00.000Z';

  it('a click names the item it decides', () => {
    expect(
      userUtteranceSchema.safeParse({ id: 'u1', source: 'click', text: 'Autorizar', capturedAt })
        .success,
    ).toBe(false);
    expect(
      userUtteranceSchema.safeParse({
        id: 'u1',
        source: 'click',
        text: 'Autorizar',
        capturedAt,
        itemId: 'item-1',
        decision: 'approve',
      }).success,
    ).toBe(true);
  });

  it('a microphone utterance says whether it overlaps the assistant own speech', () => {
    expect(
      userUtteranceSchema.safeParse({ id: 'u1', source: 'microphone', text: 'pode', capturedAt })
        .success,
    ).toBe(false);
  });

  it('an item recorded before the spoken sentence existed still reads, spoken as its summary', () => {
    const recorded = {
      id: 'item-1',
      toolName: 'mcp__assistant__merge',
      gateClass: 'authorize',
      payload: {},
      payloadDigest: 'd',
      summary: 'Mesclar a revisão',
      state: 'proposed',
      proposedAt: capturedAt,
      shownAt: null,
      readOutEndedAt: null,
      expiresAt: capturedAt,
      ceilingAt: capturedAt,
      replaces: null,
      setting: null,
      undo: false,
    };
    expect(proposalItemSchema.parse(recorded).spoken).toBe('Mesclar a revisão');
    expect(proposalItemSchema.parse({ ...recorded, spoken: 'Mesclar' }).spoken).toBe('Mesclar');
  });

  it('the tools of the assistant live in its own tool server', () => {
    expect(assistantToolId('merge')).toBe('mcp__assistant__merge');
  });
});
