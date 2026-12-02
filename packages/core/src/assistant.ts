import {
  ASSISTANT_CAPTIONS_KEPT,
  type AttachedImage,
  type AssistantCaption,
  type AssistantIdentity,
  type AssistantSettings,
  assistantSettingsOf,
  settingsWithIdentity,
  settingsWithProjectVoice,
  type ProjectVoice,
  type WorkspaceSettings,
  type AssistantStatus,
  type AssistantView,
  type EventEnvelope,
  type ProposalItem,
  STARTING_ASSISTANT_STATUS,
  type WindowFace,
} from '@crowd-control/protocol';

export function emptyAssistantView(): AssistantView {
  return {
    status: STARTING_ASSISTANT_STATUS,
    captions: [],
    persona: null,
    items: [],
    projectVoice: null,
    audioDevices: null,
    front: null,
    windows: {},
    attachments: [],
  };
}

function isWhole(view: Partial<AssistantView> | undefined): view is AssistantView {
  return (
    view?.items !== undefined && view.windows !== undefined && view.status?.window !== undefined
  );
}

export function assistantViewOf(state: { assistant?: Partial<AssistantView> }): AssistantView {
  if (isWhole(state.assistant)) return state.assistant;
  const empty = emptyAssistantView();
  const view = { ...empty, ...state.assistant };
  return { ...view, status: { ...empty.status, ...view.status } };
}

interface EffectiveMemo {
  stored: AssistantSettings;
  identity: AssistantIdentity | undefined;
  projectVoice: ProjectVoice | null;
  result: AssistantSettings;
}

let lastEffective: EffectiveMemo | null = null;

export function effectiveAssistantSettings(state: {
  settings: WorkspaceSettings;
  assistant?: Partial<AssistantView>;
}): AssistantSettings {
  const stored = assistantSettingsOf(state.settings);
  const identity = state.assistant?.persona?.identity;
  const projectVoice = state.assistant?.projectVoice ?? null;
  const declaresIdentity = identity !== undefined && Object.keys(identity).length > 0;
  if (!declaresIdentity && projectVoice === null) return stored;
  if (
    lastEffective?.stored === stored &&
    lastEffective.identity === identity &&
    lastEffective.projectVoice === projectVoice
  ) {
    return lastEffective.result;
  }
  const withIdentity = declaresIdentity ? settingsWithIdentity(stored, identity) : stored;
  const result = settingsWithProjectVoice(withIdentity, projectVoice);
  lastEffective = { stored, identity, projectVoice, result };
  return result;
}

function withoutItem(items: ProposalItem[], itemId: string | null): ProposalItem[] {
  return items.filter((item) => item.id !== itemId);
}

function marked(
  items: ProposalItem[],
  {
    itemIds,
    change,
  }: { itemIds: string[]; change: Pick<ProposalItem, 'state'> & Partial<ProposalItem> },
): ProposalItem[] {
  return items.map((item) => (itemIds.includes(item.id) ? { ...item, ...change } : item));
}

function shownFace(view: AssistantView, face: WindowFace): AssistantView {
  return {
    ...view,
    status: face.status,
    captions: face.captions,
    projectVoice: face.projectVoice,
    attachments: face.attachments ?? [],
  };
}

function windowFaceOf(view: AssistantView, folder: string): WindowFace {
  return (
    view.windows[folder] ?? {
      status: STARTING_ASSISTANT_STATUS,
      captions: [],
      projectVoice: null,
      attachments: [],
    }
  );
}

function withWindowFace(
  view: AssistantView,
  { folder, change }: { folder: string; change: (face: WindowFace) => Partial<WindowFace> },
): AssistantView {
  const before = windowFaceOf(view, folder);
  const face = { ...before, ...change(before) };
  const withFace = { ...view, windows: { ...view.windows, [folder]: face } };
  return view.front === folder ? shownFace(withFace, face) : withFace;
}

function frontWindowChanged(view: AssistantView, folder: string | null): AssistantView {
  if (folder === null) return { ...view, front: null, windows: {} };
  const face = view.windows[folder];
  const moved = { ...view, front: folder };
  return face === undefined ? moved : shownFace(moved, face);
}

function statusChanged(
  view: AssistantView,
  { status, folder }: { status: AssistantStatus; folder?: string },
): AssistantView {
  if (folder === undefined) return { ...view, status };
  return withWindowFace(view, { folder, change: () => ({ status }) });
}

function captionShown(
  view: AssistantView,
  { caption, folder }: { caption: AssistantCaption; folder?: string },
): AssistantView {
  if (folder === undefined) return { ...view, captions: withCaption(view.captions, caption) };
  return withWindowFace(view, {
    folder,
    change: (face) => ({ captions: withCaption(face.captions, caption) }),
  });
}

function projectVoiceChanged(
  view: AssistantView,
  { projectVoice, folder }: { projectVoice: ProjectVoice | null; folder?: string },
): AssistantView {
  if (folder === undefined) return { ...view, projectVoice };
  return withWindowFace(view, { folder, change: () => ({ projectVoice }) });
}

function attachmentsChanged(
  view: AssistantView,
  { attachments, folder }: { attachments: AttachedImage[]; folder?: string },
): AssistantView {
  if (folder === undefined) return { ...view, attachments };
  return withWindowFace(view, { folder, change: () => ({ attachments }) });
}

const viewsOfWindows = new WeakMap<AssistantView, Map<string, AssistantView>>();

function restingFace(view: AssistantView): WindowFace {
  return {
    status: {
      ...view.status,
      state: view.status.reason === null ? 'idle' : 'unavailable',
      conversation: 'asleep',
      conversationTitle: null,
      microphoneOpen: false,
      hearingWhileThinking: false,
      rootTurnRunning: false,
      talk: 'none',
      dictatingFor: null,
      projectConversation: null,
      pendingRequest: null,
    },
    captions: [],
    projectVoice: null,
    attachments: [],
  };
}

export function assistantViewOfWindow(
  state: { assistant?: Partial<AssistantView> },
  folder: string | null,
): AssistantView {
  const view = assistantViewOf(state);
  if (folder === null) return view;
  const known = viewsOfWindows.get(view)?.get(folder);
  if (known !== undefined) return known;
  const shown = shownFace(view, view.windows[folder] ?? restingFace(view));
  const views = viewsOfWindows.get(view) ?? new Map<string, AssistantView>();
  views.set(folder, shown);
  viewsOfWindows.set(view, views);
  return shown;
}

export function applyToAssistant(view: AssistantView, event: EventEnvelope): AssistantView {
  switch (event.type) {
    case 'assistant.status_changed':
      return statusChanged(view, event.payload);
    case 'assistant.caption':
      return captionShown(view, event.payload);
    case 'assistant.front_window_changed':
      return frontWindowChanged(view, event.payload.folder);
    case 'assistant.persona_loaded':
      return { ...view, persona: event.payload.persona };
    case 'assistant.project_voice_changed':
      return projectVoiceChanged(view, event.payload);
    case 'assistant.audio_devices_changed':
      return { ...view, audioDevices: event.payload.audioDevices };
    case 'assistant.attachments_changed':
      return attachmentsChanged(view, event.payload);
    case 'assistant.gate.proposed':
      return {
        ...view,
        items: [...withoutItem(view.items, event.payload.item.id), event.payload.item],
      };
    case 'assistant.gate.shown':
      return {
        ...view,
        items: marked(view.items, {
          itemIds: event.payload.itemIds,
          change: { state: 'shown', shownAt: event.payload.shownAt },
        }),
      };
    case 'assistant.gate.read_out':
      return {
        ...view,
        items: marked(view.items, {
          itemIds: event.payload.itemIds,
          change: { state: 'read_out', readOutEndedAt: event.payload.endedAt },
        }),
      };
    case 'assistant.gate.decided':
    case 'assistant.gate.expired':
    case 'assistant.gate.executed':
      return { ...view, items: withoutItem(view.items, event.payload.itemId) };
    default:
      return view;
  }
}

function withCaption(captions: AssistantCaption[], caption: AssistantCaption): AssistantCaption[] {
  const index = captions.findIndex((each) => each.id === caption.id);
  const next =
    index === -1
      ? [...captions, caption]
      : captions.map((each, position) => (position === index ? caption : each));
  return next.slice(-ASSISTANT_CAPTIONS_KEPT);
}
