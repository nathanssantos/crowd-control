import {
  ASSISTANT_CAPTIONS_KEPT,
  type AssistantCaption,
  type AssistantView,
  type EventEnvelope,
  type PersonaView,
  STARTING_ASSISTANT_STATUS,
} from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { applyToAssistant, assistantViewOf, emptyAssistantView } from './assistant.ts';
import { applyToWorkspace, emptyWorkspace } from './workspace.ts';

const AT = '2026-11-28T12:00:00.000Z';

function envelope(id: number, event: Pick<EventEnvelope, 'type' | 'payload'>): EventEnvelope {
  return { id, at: AT, stream: 'assistant', ...event } as EventEnvelope;
}

function caption(id: string, text: string): AssistantCaption {
  return { id, role: 'person', text, at: AT, voiced: 0, cut: false, outcome: 'done' };
}

const persona: PersonaView = {
  path: '/data/assistant/persona.md',
  honesty: 90,
  humor: 75,
  loadedAt: AT,
  problem: null,
};

describe('the view of the assistant', () => {
  it('starts unavailable, with nothing heard and no persona read', () => {
    expect(emptyAssistantView()).toEqual({
      status: STARTING_ASSISTANT_STATUS,
      captions: [],
      persona: null,
    });
  });

  it('a workspace written before the assistant existed reads as the starting view', () => {
    const older: { assistant?: AssistantView } = {};
    expect(assistantViewOf(older)).toEqual(emptyAssistantView());
  });

  it('a status change replaces the whole status', () => {
    const status = { ...STARTING_ASSISTANT_STATUS, state: 'listening' as const, reason: null };
    const view = applyToAssistant(
      emptyAssistantView(),
      envelope(1, { type: 'assistant.status_changed', payload: { status } }),
    );
    expect(view.status).toEqual(status);
  });

  it('a caption with a known id is updated in place, a new one goes to the end', () => {
    let view = emptyAssistantView();
    view = applyToAssistant(
      view,
      envelope(1, { type: 'assistant.caption', payload: { caption: caption('a', 'oi') } }),
    );
    view = applyToAssistant(
      view,
      envelope(2, { type: 'assistant.caption', payload: { caption: caption('b', 'tudo bem') } }),
    );
    view = applyToAssistant(
      view,
      envelope(3, { type: 'assistant.caption', payload: { caption: caption('a', 'oi, você') } }),
    );
    expect(view.captions.map((each) => [each.id, each.text])).toEqual([
      ['a', 'oi, você'],
      ['b', 'tudo bem'],
    ]);
  });

  it('only the most recent captions are kept', () => {
    let view = emptyAssistantView();
    for (let index = 0; index < ASSISTANT_CAPTIONS_KEPT + 5; index += 1) {
      view = applyToAssistant(
        view,
        envelope(index + 1, {
          type: 'assistant.caption',
          payload: { caption: caption(`c${String(index)}`, 'texto') },
        }),
      );
    }
    expect(view.captions).toHaveLength(ASSISTANT_CAPTIONS_KEPT);
    expect(view.captions[0]?.id).toBe('c5');
  });

  it('the persona read last is the one the view shows', () => {
    const view = applyToAssistant(
      emptyAssistantView(),
      envelope(1, { type: 'assistant.persona_loaded', payload: { persona } }),
    );
    expect(view.persona).toEqual(persona);
  });

  it('an event that is not of the assistant leaves its view as it was', () => {
    const view = emptyAssistantView();
    expect(
      applyToAssistant(view, envelope(1, { type: 'project.removed', payload: { projectId: 'p' } })),
    ).toBe(view);
  });

  it('the workspace carries the view of the assistant through its events', () => {
    const state = applyToWorkspace(
      emptyWorkspace(),
      envelope(4, { type: 'assistant.persona_loaded', payload: { persona } }),
    );
    expect(assistantViewOf(state).persona).toEqual(persona);
    expect(state.lastEventId).toBe(4);
  });
});
