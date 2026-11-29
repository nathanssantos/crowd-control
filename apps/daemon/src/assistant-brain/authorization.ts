import type { AnswerOutcome, AssistantGate } from '@crowd-control/assistant-gate';
import type { MicrophoneUtterance } from '@crowd-control/assistant-runtime';
import type { AssistantState, ProposalItem, UserUtterance } from '@crowd-control/protocol';

const UTTERANCES_KEPT = 8;
const PRESENTING: ReadonlySet<AssistantState> = new Set(['thinking', 'speaking']);

export interface AuthorizationFlow {
  takeUtterance: (utterance: MicrophoneUtterance) => boolean;
  utteranceFor: (text: string) => UserUtterance | null;
  utteranceById: (id: string) => UserUtterance | null;
  lastHeard: () => string | null;
  noticeFor: (utterance: UserUtterance) => Promise<string | null>;
  statusChanged: (state: AssistantState) => void;
  shown: (itemId: string) => void;
  click: (itemId: string, decision: 'approve' | 'deny') => Promise<AnswerOutcome>;
  waitsForYou: () => boolean;
}

export interface AuthorizationFlowOptions {
  gate: Pick<AssistantGate, 'answer' | 'markShown' | 'markReadOut' | 'items'>;
  now: () => Date;
  newId: () => string;
  serviceTurn: (notice: string) => void;
}

function approvedNotice(item: ProposalItem): string {
  const call =
    item.sensitive === true
      ? 'de novo com o mesmo conteúdo que você mandou'
      : `com exatamente ${JSON.stringify(item.payload)}`;
  return `A pessoa autorizou o item ${item.id} (${item.summary}). Chame agora ${item.toolName} ${call}, uma vez só.`;
}

export function noticeOf(outcome: AnswerOutcome, items: readonly ProposalItem[]): string | null {
  if (outcome.refusal !== null) return null;
  const summaryOf = (itemId: string) => items.find((item) => item.id === itemId)?.summary ?? itemId;
  const lines = [
    ...outcome.approved.map(approvedNotice),
    ...outcome.denied.map((itemId) => `A pessoa negou: ${summaryOf(itemId)}. Não faça.`),
    ...outcome.reproposed.map(
      (item) => `A pessoa mudou o pedido. A versão nova espera ser lida de novo: ${item.summary}.`,
    ),
    ...outcome.unclear.map(
      (itemId) =>
        `Não ficou claro o que a pessoa decidiu sobre: ${summaryOf(itemId)}. Pergunte de novo.`,
    ),
  ];
  return lines.length > 0 ? lines.join('\n') : null;
}

function joinedEndingAt(
  heard: readonly UserUtterance[],
  { last, text }: { last: number; text: string },
): UserUtterance | null {
  const end = heard[last];
  if (end === undefined) return null;
  let joined = '';
  for (let first = last; first >= 0; first -= 1) {
    const piece = heard[first];
    if (piece === undefined) break;
    joined = joined === '' ? piece.text : `${piece.text} ${joined}`;
    if (joined.length > text.length) break;
    if (joined === text && first !== last) {
      return { ...end, text, capturedAt: piece.capturedAt };
    }
  }
  return null;
}

function joinedUtterance(heard: readonly UserUtterance[], text: string): UserUtterance | null {
  for (let last = heard.length - 1; last >= 0; last -= 1) {
    const joined = joinedEndingAt(heard, { last, text });
    if (joined !== null) return joined;
  }
  return null;
}

type FlowGate = AuthorizationFlowOptions['gate'];

const WAITING_STATES: ReadonlySet<ProposalItem['state']> = new Set([
  'proposed',
  'shown',
  'read_out',
]);

function markPresentedAsReadOut(gate: FlowGate, now: () => Date): void {
  const presented = gate
    .items()
    .filter((item) => item.state === 'proposed' || item.state === 'shown')
    .map((item) => item.id);
  if (presented.length > 0) gate.markReadOut(presented, now().toISOString());
}

function createClick(options: AuthorizationFlowOptions): AuthorizationFlow['click'] {
  const { gate, now } = options;
  return async (itemId, decision) => {
    const outcome = await gate.answer({
      id: options.newId(),
      source: 'click',
      text: decision === 'approve' ? 'Autorizar' : 'Negar',
      capturedAt: now().toISOString(),
      itemId,
      decision,
    });
    const notice = noticeOf(outcome, gate.items());
    if (notice !== null) options.serviceTurn(notice);
    return outcome;
  };
}

export function createAuthorizationFlow(options: AuthorizationFlowOptions): AuthorizationFlow {
  const { gate, now } = options;
  const heard: UserUtterance[] = [];
  const answers = new Map<string, Promise<AnswerOutcome>>();
  let lastState: AssistantState | null = null;

  const awaitingVoice = () =>
    gate.items().some((item) => item.state === 'read_out' && item.gateClass === 'authorize');

  return {
    takeUtterance: (utterance) => {
      heard.push(utterance);
      if (heard.length > UTTERANCES_KEPT) heard.shift();
      if (awaitingVoice()) answers.set(utterance.id, gate.answer(utterance));
      return false;
    },
    utteranceFor: (text) =>
      heard.findLast((utterance) => utterance.text === text) ?? joinedUtterance(heard, text),
    utteranceById: (id) => heard.find((utterance) => utterance.id === id) ?? null,
    lastHeard: () => heard.at(-1)?.text ?? null,
    noticeFor: async (utterance) => {
      const pending = answers.get(utterance.id);
      if (pending === undefined) return null;
      answers.delete(utterance.id);
      return noticeOf(await pending, gate.items());
    },
    statusChanged: (state) => {
      const leftPresenting =
        lastState !== null && PRESENTING.has(lastState) && !PRESENTING.has(state);
      lastState = state;
      if (leftPresenting) markPresentedAsReadOut(gate, now);
    },
    shown: (itemId) => {
      gate.markShown([itemId], now().toISOString());
    },
    click: createClick(options),
    waitsForYou: () => gate.items().some((item) => WAITING_STATES.has(item.state)),
  };
}
