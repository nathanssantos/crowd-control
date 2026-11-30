import {
  ASSISTANT_CAPTIONS_KEPT,
  type AssistantCaption,
  type AssistantIdentity,
  type AssistantSettings,
  assistantSettingsOf,
  settingsWithIdentity,
  settingsWithProjectVoice,
  type ProjectVoice,
  type WorkspaceSettings,
  type AssistantView,
  type EventEnvelope,
  type ProposalItem,
  STARTING_ASSISTANT_STATUS,
} from '@crowd-control/protocol';

export function emptyAssistantView(): AssistantView {
  return {
    status: STARTING_ASSISTANT_STATUS,
    captions: [],
    persona: null,
    items: [],
    assistantChange: null,
    projectVoice: null,
  };
}

function isWhole(view: Partial<AssistantView> | undefined): view is AssistantView {
  return view?.items !== undefined && view.status?.window !== undefined;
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

export function applyToAssistant(view: AssistantView, event: EventEnvelope): AssistantView {
  switch (event.type) {
    case 'assistant.status_changed':
      return { ...view, status: event.payload.status };
    case 'assistant.caption':
      return { ...view, captions: withCaption(view.captions, event.payload.caption) };
    case 'assistant.persona_loaded':
      return { ...view, persona: event.payload.persona };
    case 'assistant.window_assistant_changed':
      return { ...view, assistantChange: { ...event.payload, at: event.at } };
    case 'assistant.project_voice_changed':
      return { ...view, projectVoice: event.payload.projectVoice };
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
