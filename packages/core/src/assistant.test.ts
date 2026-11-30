import {
  assistantSettingsOf,
  ASSISTANT_CAPTIONS_KEPT,
  type AssistantCaption,
  type AssistantView,
  type EventEnvelope,
  type PersonaView,
  NO_WINDOW,
  type ProposalItem,
  ROOT_ASSISTANT_ID,
  STARTING_ASSISTANT_STATUS,
} from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import {
  applyToAssistant,
  assistantViewOf,
  assistantViewOfWindow,
  effectiveAssistantSettings,
  emptyAssistantView,
} from './assistant.ts';
import { applyToWorkspace, emptyWorkspace } from './workspace.ts';

const AT = '2026-11-28T12:00:00.000Z';

function envelope(id: number, event: Pick<EventEnvelope, 'type' | 'payload'>): EventEnvelope {
  return { id, at: AT, stream: 'assistant', ...event } as EventEnvelope;
}

function caption(id: string, text: string): AssistantCaption {
  return {
    id,
    assistantId: ROOT_ASSISTANT_ID,
    role: 'person',
    text,
    at: AT,
    voiced: 0,
    cut: false,
    outcome: 'done',
  };
}

const persona: PersonaView = {
  path: '/data/assistant/persona.md',
  honesty: 90,
  humor: 75,
  loadedAt: AT,
  problem: null,
  identity: {},
};

describe('the view of the assistant', () => {
  it('starts unavailable, with nothing heard and no persona read', () => {
    expect(emptyAssistantView()).toEqual({
      status: STARTING_ASSISTANT_STATUS,
      captions: [],
      persona: null,
      items: [],
      assistantChange: null,
      projectVoice: null,
      audioDevices: null,
      front: null,
      windows: {},
    });
  });

  it('the audio devices the voice lists replace the last ones, and null clears them', () => {
    const audioDevices = {
      input: { id: 'usb-mic', name: 'Desk Microphone' },
      output: null,
      inputs: [{ id: 'usb-mic', name: 'Desk Microphone' }],
      outputs: [],
    };
    const listed = applyToAssistant(
      emptyAssistantView(),
      envelope(1, { type: 'assistant.audio_devices_changed', payload: { audioDevices } }),
    );
    expect(listed.audioDevices).toEqual(audioDevices);
    const cleared = applyToAssistant(
      listed,
      envelope(2, { type: 'assistant.audio_devices_changed', payload: { audioDevices: null } }),
    );
    expect(cleared.audioDevices).toBeNull();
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

  it('a whole view is read as it is, so a screen that selects it sees the same object', () => {
    const state = applyToWorkspace(
      emptyWorkspace(),
      envelope(1, { type: 'assistant.persona_loaded', payload: { persona } }),
    );
    expect(assistantViewOf(state)).toBe(assistantViewOf(state));
  });

  it('a view kept by an older service gets the new parts with their starting values', () => {
    const { items: _items, ...older } = emptyAssistantView();
    const { window: _window, ...olderStatus } = STARTING_ASSISTANT_STATUS;
    const view = assistantViewOf({ assistant: { ...older, status: olderStatus as never } });
    expect(view.items).toEqual([]);
    expect(view.status.window).toEqual(NO_WINDOW);
  });
});

describe('the items that wait for authorization', () => {
  const item: ProposalItem = {
    id: 'i1',
    assistantId: ROOT_ASSISTANT_ID,
    toolName: 'mcp__assistant__merge',
    gateClass: 'authorize',
    payload: {},
    payloadDigest: 'd',
    summary: 'Mesclar a revisão #480',
    spoken: 'Mesclar uma revisão',
    state: 'proposed',
    proposedAt: AT,
    shownAt: null,
    readOutEndedAt: null,
    expiresAt: AT,
    ceilingAt: AT,
    replaces: null,
    setting: null,
    undo: false,
  };
  const proposed = (id: number, which = item) =>
    envelope(id, { type: 'assistant.gate.proposed', payload: { item: which } });

  it('a proposed item waits, and proposing it again replaces it', () => {
    let view = applyToAssistant(emptyAssistantView(), proposed(1));
    view = applyToAssistant(view, proposed(2, { ...item, summary: 'Outro' }));
    expect(view.items.map((each) => each.summary)).toEqual(['Outro']);
  });

  it('shown and read out are marked on the item', () => {
    let view = applyToAssistant(emptyAssistantView(), proposed(1));
    view = applyToAssistant(
      view,
      envelope(2, { type: 'assistant.gate.shown', payload: { itemIds: ['i1'], shownAt: AT } }),
    );
    expect(view.items[0]).toMatchObject({ state: 'shown', shownAt: AT });
    view = applyToAssistant(
      view,
      envelope(3, { type: 'assistant.gate.read_out', payload: { itemIds: ['x'], endedAt: AT } }),
    );
    expect(view.items[0]?.state).toBe('shown');
    view = applyToAssistant(
      view,
      envelope(4, { type: 'assistant.gate.read_out', payload: { itemIds: ['i1'], endedAt: AT } }),
    );
    expect(view.items[0]).toMatchObject({ state: 'read_out', readOutEndedAt: AT });
  });

  it.each([
    [
      'decided',
      {
        type: 'assistant.gate.decided',
        payload: {
          itemId: 'i1',
          decision: 'approved',
          utteranceId: 'u',
          source: 'click',
          replacementItemId: null,
        },
      },
    ],
    ['expired', { type: 'assistant.gate.expired', payload: { itemId: 'i1' } }],
    [
      'executed',
      {
        type: 'assistant.gate.executed',
        payload: {
          itemId: 'i1',
          toolName: 't',
          gateClass: 'authorize',
          payloadDigest: 'd',
          summary: 's',
          setting: null,
        },
      },
    ],
  ] as const)('a %s item stops waiting', (_name, event) => {
    const view = applyToAssistant(
      applyToAssistant(emptyAssistantView(), proposed(1)),
      envelope(2, event),
    );
    expect(view.items).toEqual([]);
  });

  it('the workspace carries the items through its events', () => {
    const state = applyToWorkspace(emptyWorkspace(), proposed(5));
    expect(assistantViewOf(state).items).toHaveLength(1);
  });
});

describe('the settings the assistant really has', () => {
  it('are the stored ones, with what its file says on top, and the same object while nothing changes', () => {
    const settings = { ...emptyWorkspace().settings };
    const plain = { settings };
    expect(effectiveAssistantSettings(plain)).toBe(assistantSettingsOf(settings));
    const named = {
      settings,
      assistant: { persona: { ...persona, identity: { name: 'Oficina', voice: 'pm_santa' } } },
    };
    const first = effectiveAssistantSettings(named);
    expect(first).toMatchObject({ name: 'Oficina', voice: 'pm_santa' });
    expect(effectiveAssistantSettings(named)).toBe(first);
  });

  it('the voice of the project in the window goes over the stored voice and the voice of the file', () => {
    const settings = { ...emptyWorkspace().settings };
    const projectVoice = { folder: '/dev/shop', voice: 'pf_dora' };
    expect(effectiveAssistantSettings({ settings, assistant: { projectVoice } }).voice).toBe(
      'pf_dora',
    );
    const declared = {
      settings,
      assistant: {
        persona: { ...persona, identity: { name: 'Oficina', voice: 'pm_santa' } },
        projectVoice,
      },
    };
    expect(effectiveAssistantSettings(declared)).toMatchObject({
      name: 'Oficina',
      voice: 'pf_dora',
    });
    expect(
      effectiveAssistantSettings({
        ...declared,
        assistant: { ...declared.assistant, projectVoice: null },
      }).voice,
    ).toBe('pm_santa');
  });
});

describe('the voice of the project in the window', () => {
  it('is kept in the view until the window leaves the project', () => {
    const projectVoice = { folder: '/dev/shop', voice: 'pf_dora' };
    const shown = applyToWorkspace(
      emptyWorkspace(),
      envelope(3, { type: 'assistant.project_voice_changed', payload: { projectVoice } }),
    );
    expect(assistantViewOf(shown).projectVoice).toEqual(projectVoice);
    const left = applyToWorkspace(
      shown,
      envelope(4, { type: 'assistant.project_voice_changed', payload: { projectVoice: null } }),
    );
    expect(assistantViewOf(left).projectVoice).toBeNull();
  });
});

describe('the change of the assistant of the window', () => {
  it('is kept in the view with the moment it happened', () => {
    const from = { id: 'root', name: 'Mestre', folder: '/dev' };
    const to = { id: 'p1', name: 'Oficina', folder: '/dev/oficina' };
    const view = applyToAssistant(
      emptyAssistantView(),
      envelope(9, {
        type: 'assistant.window_assistant_changed',
        payload: { from, to, windowId: 'w1' },
      }),
    );
    expect(view.assistantChange).toEqual({ from, to, windowId: 'w1', at: AT });
  });

  it('a window face never shows it, and a face without a folder still does', () => {
    const from = { id: 'root', name: 'Mestre', folder: '/dev' };
    const to = { id: 'p1', name: 'Oficina', folder: '/dev/oficina' };
    const view = applyToAssistant(
      emptyAssistantView(),
      envelope(9, {
        type: 'assistant.window_assistant_changed',
        payload: { from, to, windowId: 'w1' },
      }),
    );
    expect(assistantViewOfWindow({ assistant: view }, '/dev/oficina').assistantChange).toBeNull();
    expect(assistantViewOfWindow({ assistant: view }, null).assistantChange).not.toBeNull();
  });

  it('the start of the service forgets the change of its previous run', () => {
    const from = { id: 'root', name: 'Mestre', folder: '/dev' };
    const to = { id: 'p1', name: 'Oficina', folder: '/dev/oficina' };
    const changed = applyToAssistant(
      emptyAssistantView(),
      envelope(9, {
        type: 'assistant.window_assistant_changed',
        payload: { from, to, windowId: 'w1' },
      }),
    );
    const restarted = applyToAssistant(
      changed,
      envelope(10, { type: 'assistant.front_window_changed', payload: { folder: null } }),
    );
    expect(restarted.assistantChange).toBeNull();
  });
});

const SHOP = '/dev/shop';
const DOCS = '/dev/docs';

function statusIn(state: 'idle' | 'thinking' | 'listening' | 'speaking') {
  return { ...STARTING_ASSISTANT_STATUS, state, reason: null };
}

function applyAll(events: Pick<EventEnvelope, 'type' | 'payload'>[]): AssistantView {
  return events.reduce(
    (view, event, index) => applyToAssistant(view, envelope(index + 1, event)),
    emptyAssistantView(),
  );
}

describe('the face of each window', () => {
  it('keeps the status and captions of each window folder apart', () => {
    const view = applyAll([
      { type: 'assistant.status_changed', payload: { status: statusIn('thinking'), folder: SHOP } },
      { type: 'assistant.caption', payload: { caption: caption('s1', 'pergunta'), folder: SHOP } },
      { type: 'assistant.status_changed', payload: { status: statusIn('idle'), folder: DOCS } },
    ]);
    expect(assistantViewOfWindow({ assistant: view }, SHOP).status.state).toBe('thinking');
    expect(
      assistantViewOfWindow({ assistant: view }, SHOP).captions.map((each) => each.id),
    ).toEqual(['s1']);
    expect(assistantViewOfWindow({ assistant: view }, DOCS).status.state).toBe('idle');
    expect(assistantViewOfWindow({ assistant: view }, DOCS).captions).toEqual([]);
  });

  it('the view without a folder shows the window in front, and follows it when it moves', () => {
    const view = applyAll([
      { type: 'assistant.status_changed', payload: { status: statusIn('thinking'), folder: SHOP } },
      {
        type: 'assistant.status_changed',
        payload: { status: statusIn('listening'), folder: DOCS },
      },
      { type: 'assistant.front_window_changed', payload: { folder: SHOP } },
    ]);
    expect(view.status.state).toBe('thinking');
    const moved = applyToAssistant(
      view,
      envelope(9, { type: 'assistant.front_window_changed', payload: { folder: DOCS } }),
    );
    expect(moved.status.state).toBe('listening');
    const answered = applyToAssistant(
      moved,
      envelope(10, {
        type: 'assistant.caption',
        payload: { caption: caption('s2', 'resposta'), folder: SHOP },
      }),
    );
    expect(answered.captions).toEqual([]);
    expect(assistantViewOfWindow({ assistant: answered }, SHOP).captions[0]?.id).toBe('s2');
  });

  it('a window folder never seen rests, without the captions or the turn of another window', () => {
    const view = applyAll([
      { type: 'assistant.status_changed', payload: { status: statusIn('thinking'), folder: SHOP } },
      { type: 'assistant.caption', payload: { caption: caption('s1', 'pergunta'), folder: SHOP } },
      { type: 'assistant.front_window_changed', payload: { folder: SHOP } },
    ]);
    const resting = assistantViewOfWindow({ assistant: view }, DOCS);
    expect(resting.status.state).toBe('idle');
    expect(resting.status.microphoneOpen).toBe(false);
    expect(resting.captions).toEqual([]);
  });

  it('a service that starts again forgets the faces of the windows', () => {
    const view = applyAll([
      { type: 'assistant.status_changed', payload: { status: statusIn('thinking'), folder: SHOP } },
      { type: 'assistant.front_window_changed', payload: { folder: SHOP } },
      { type: 'assistant.front_window_changed', payload: { folder: null } },
    ]);
    expect(view.windows).toEqual({});
    expect(view.front).toBeNull();
  });

  it('the voice of each project stays on the face of its window', () => {
    const view = applyAll([
      {
        type: 'assistant.project_voice_changed',
        payload: { projectVoice: { folder: SHOP, voice: 'pf_dora' }, folder: SHOP },
      },
    ]);
    expect(assistantViewOfWindow({ assistant: view }, SHOP).projectVoice?.voice).toBe('pf_dora');
    expect(view.projectVoice).toBeNull();
  });

  it('the face of a window is the same object while nothing changes, so a screen can select it', () => {
    const state = { assistant: emptyAssistantView() };
    expect(assistantViewOfWindow(state, SHOP)).toBe(assistantViewOfWindow(state, SHOP));
  });
});
