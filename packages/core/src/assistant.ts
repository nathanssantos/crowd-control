import {
  ASSISTANT_CAPTIONS_KEPT,
  type AssistantCaption,
  type AssistantView,
  type EventEnvelope,
  STARTING_ASSISTANT_STATUS,
} from '@crowd-control/protocol';

export function emptyAssistantView(): AssistantView {
  return { status: STARTING_ASSISTANT_STATUS, captions: [], persona: null };
}

export function assistantViewOf(state: { assistant?: AssistantView }): AssistantView {
  return state.assistant ?? emptyAssistantView();
}

export function applyToAssistant(view: AssistantView, event: EventEnvelope): AssistantView {
  switch (event.type) {
    case 'assistant.status_changed':
      return { ...view, status: event.payload.status };
    case 'assistant.caption':
      return { ...view, captions: withCaption(view.captions, event.payload.caption) };
    case 'assistant.persona_loaded':
      return { ...view, persona: event.payload.persona };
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
