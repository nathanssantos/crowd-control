import { readFile } from 'node:fs/promises';
import {
  type AfterTool,
  type AssistantBrain,
  type AssistantBrainOptions,
  type AssistantMcpServer,
  type BeforeGate,
  type BrainTurnResult,
  type FactsOf,
  type GatePort,
  type ModelChoice,
  type Persona,
  type RewriteInput,
  type TurnImageData,
} from '@crowd-control/assistant-brain';
import type { Brain, BrainEvent, BrainTurn, TurnImage } from '@crowd-control/assistant-runtime';
import type { SpeechLanguage } from '@crowd-control/assistant-gate';
import type { EffortLevel, ProposalItem, UserUtterance } from '@crowd-control/protocol';
import { heldSentence } from './service-speech.ts';

export const RELEASED = 'A conversa do assistente está aberta no Claude Code.';
const HONESTY = 'honestidade';
const HUMOR = 'humor';

export type CreateBrain = (options: AssistantBrainOptions) => AssistantBrain;

export interface BrainAdapterOptions {
  createBrain: CreateBrain;
  home: () => string;
  gate: GatePort & { items: () => ProposalItem[] };
  toolServer: AssistantMcpServer;
  configDirectory: () => string | null;
  chrome?: () => boolean;
  allowedServers?: () => string;
  connectorsFor: (configDirectory: string | null) => Promise<Record<string, AssistantMcpServer>>;
  storedSession: () => string | null;
  sessionStarted: (sessionId: string) => void;
  utteranceFor: (text: string) => UserUtterance | null;
  noticeFor: (utterance: UserUtterance) => Promise<string | null>;
  waitsForYou: () => boolean;
  factsOf?: FactsOf;
  beforeGate?: BeforeGate;
  session?: SessionExtras;
  context?: () => Promise<string>;
  attach?: (words: string) => Promise<string | null>;
  compacted?: () => void;
  mask?: (text: string) => string;
  turnEnded?: (result: BrainTurnResult) => void;
}

export interface BrainAdapter extends Brain {
  serviceTurn: (notice: string) => boolean;
  busy: () => boolean;
  release: () => void;
  resume: () => void;
  released: () => boolean;
  lastPersona: () => { name: string; prompt: string } | null;
  warm: (shape: Omit<BrainTurn, 'turnId' | 'text'>) => Promise<void>;
}

export interface SessionExtras {
  effort: () => EffortLevel | null;
  knownModels: () => readonly ModelChoice[] | null;
  modelsListed: (models: readonly ModelChoice[]) => void;
  warn: (text: string) => void;
  rewriteInput: RewriteInput;
  afterTool: AfterTool;
  answerLanguage?: () => SpeechLanguage;
}

interface Running {
  effort: EffortLevel | null;
  brain: AssistantBrain;
  persona: string;
  model: string;
  configDirectory: string | null;
  chrome: boolean;
  allowedServers: string;
}

interface OpenTurn {
  id: string;
  spoken: boolean;
  heldBefore: ReadonlySet<string>;
}

function personaOf(turn: BrainTurn, answerLanguage: SpeechLanguage): Persona {
  return {
    name: turn.name,
    text: turn.persona.prompt,
    traits: { [HONESTY]: turn.persona.honesty, [HUMOR]: turn.persona.humor },
    answerLanguage,
  };
}

function heldIds(items: readonly ProposalItem[]): Set<string> {
  return new Set(
    items
      .filter((item) => item.state === 'proposed' || item.state === 'shown')
      .map((item) => item.id),
  );
}

interface AdapterState {
  running: Running | null;
  released: boolean;
  turn: OpenTurn | null;
  lastContext: string | null;
  lastPersona: Persona | null;
  lastModel: string;
  serviceTurns: number;
  waitingDeliveries: number;
  queue: Promise<void>;
}

interface TurnEvents {
  listeners: Set<(event: BrainEvent) => void>;
  emit: (event: BrainEvent) => void;
  piece: (text: string) => void;
  finish: () => void;
  fail: (turnId: string, reason: string) => void;
}

interface AdapterParts {
  options: BrainAdapterOptions;
  state: AdapterState;
  events: TurnEvents;
  mask: (text: string) => string;
  language: () => SpeechLanguage;
}

interface WantedBrain {
  persona: Persona;
  model: string;
  configDirectory: string | null;
  chrome: boolean;
  allowedServers: string;
  effort: EffortLevel | null;
}

interface TurnWords {
  utterance: UserUtterance | null;
  notice: string | null;
  typed: string | null;
}

interface DeliveryRequest {
  turnId: string;
  persona: Persona;
  model: string;
  words: TurnWords;
  images?: readonly TurnImage[];
}

function createTurnEvents(
  options: BrainAdapterOptions,
  { state, mask, language }: Pick<AdapterParts, 'state' | 'mask' | 'language'>,
): TurnEvents {
  const listeners = new Set<(event: BrainEvent) => void>();
  const emit = (event: BrainEvent) => {
    for (const listener of listeners) listener(event);
  };
  const piece = (text: string) => {
    const turn = state.turn;
    if (turn === null) return;
    emit({ kind: 'piece', turnId: turn.id, text: mask(turn.spoken ? ` ${text}` : text) });
    turn.spoken = true;
  };
  const finish = () => {
    if (state.turn === null) return;
    const open = state.turn;
    const proposed = options.gate
      .items()
      .filter((item) => item.state === 'proposed' && !open.heldBefore.has(item.id));
    for (const item of proposed) piece(heldSentence(item.spoken, language()));
    state.turn = null;
    emit({ kind: 'done', turnId: open.id, waitsForYou: options.waitsForYou() });
  };
  const fail = (turnId: string, reason: string) => {
    if (state.turn?.id === turnId) state.turn = null;
    emit({ kind: 'failed', turnId, reason: mask(reason) });
  };
  return { listeners, emit, piece, finish, fail };
}

function mcpServersFor(options: BrainAdapterOptions) {
  return async (configDirectory: string | null) => ({
    ...(await options.connectorsFor(configDirectory)),
    assistant: options.toolServer,
  });
}

function brainHandlers({
  options,
  state,
  events,
}: AdapterParts): AssistantBrainOptions['handlers'] {
  const extras = options.session;
  return {
    onText: (text) => {
      if (text.kind === 'sentence') events.piece(text.text);
    },
    onInit: (init) => {
      if (init.sessionId !== options.storedSession()) options.sessionStarted(init.sessionId);
    },
    onTurnEnd: (result) => {
      options.turnEnded?.(result);
      events.finish();
    },
    onFailed: (reason) => {
      if (state.turn !== null) events.fail(state.turn.id, reason);
    },
    onClosed: () => {
      state.running = null;
    },
    onCompacted: () => {
      state.lastContext = null;
      options.compacted?.();
    },
    onModels: (models) => extras?.modelsListed(models),
    onWarning: (text) => extras?.warn(text),
  };
}

async function startBrain(parts: AdapterParts, wanted: WantedBrain): Promise<AssistantBrain> {
  const { options, state, events } = parts;
  const extras = options.session;
  return options.createBrain({
    dataDirectory: options.home(),
    configDirectory: wanted.configDirectory,
    chrome: wanted.chrome,
    model: wanted.model,
    persona: wanted.persona,
    mcpServers: await mcpServersFor(options)(wanted.configDirectory),
    gate: options.gate,
    ...(options.factsOf ? { factsOf: options.factsOf } : {}),
    ...(options.beforeGate ? { beforeGate: options.beforeGate } : {}),
    ...(extras
      ? {
          effort: wanted.effort,
          knownModels: extras.knownModels(),
          rewriteInput: extras.rewriteInput,
        }
      : {}),
    afterTool: (call, response) => {
      if (state.turn !== null) events.emit({ kind: 'acted', turnId: state.turn.id });
      return extras?.afterTool(call, response);
    },
    resume: options.storedSession(),
    handlers: brainHandlers(parts),
  });
}

async function updateRunning(
  { current, options }: { current: Running; options: BrainAdapterOptions },
  wanted: WantedBrain,
): Promise<AssistantBrain> {
  const persona = JSON.stringify(wanted.persona);
  if (current.persona !== persona) {
    current.brain.changePersona(wanted.persona);
    current.persona = persona;
  }
  if (current.model !== wanted.model) {
    await current.brain.changeModel(wanted.model);
    current.model = wanted.model;
  }
  if (current.effort !== wanted.effort) {
    await current.brain.changeEffort(wanted.effort);
    current.effort = wanted.effort;
  }
  if (
    current.configDirectory !== wanted.configDirectory ||
    current.chrome !== wanted.chrome ||
    current.allowedServers !== wanted.allowedServers
  ) {
    current.brain.changeAccount({
      configDirectory: wanted.configDirectory,
      mcpServers: await mcpServersFor(options)(wanted.configDirectory),
      chrome: wanted.chrome,
    });
    current.configDirectory = wanted.configDirectory;
    current.chrome = wanted.chrome;
    current.allowedServers = wanted.allowedServers;
  }
  return current.brain;
}

function createBrainSource(parts: AdapterParts) {
  const { options, state } = parts;
  return async (persona: Persona, model: string): Promise<AssistantBrain> => {
    const wanted: WantedBrain = {
      persona,
      model,
      configDirectory: options.configDirectory(),
      chrome: options.chrome?.() ?? false,
      allowedServers: options.allowedServers?.() ?? '',
      effort: options.session?.effort() ?? null,
    };
    if (state.running !== null) return updateRunning({ current: state.running, options }, wanted);
    const brain = await startBrain(parts, wanted);
    state.running = {
      brain,
      persona: JSON.stringify(persona),
      model,
      configDirectory: wanted.configDirectory,
      chrome: wanted.chrome,
      effort: wanted.effort,
      allowedServers: wanted.allowedServers,
    };
    return brain;
  };
}

function createDelivery(
  parts: AdapterParts,
  brainFor: (persona: Persona, model: string) => Promise<AssistantBrain>,
) {
  const { options, state, events, mask } = parts;

  async function contextNow(): Promise<string | null> {
    const context = options.context ? await options.context() : null;
    const changed = context !== null && context !== state.lastContext;
    state.lastContext = context;
    return changed ? mask(context) : null;
  }

  async function noticeFor(words: TurnWords): Promise<string | null> {
    const decided = words.utterance === null ? null : await options.noticeFor(words.utterance);
    const spoken = words.utterance?.text ?? words.notice;
    const cards = spoken !== null && options.attach ? await options.attach(spoken) : null;
    return [words.notice, decided, cards].filter((part) => part !== null).join('\n\n') || null;
  }

  async function deliver(request: DeliveryRequest): Promise<void> {
    const { turnId, persona, model, words } = request;
    if (state.released) {
      events.fail(turnId, RELEASED);
      return;
    }
    try {
      const brain = await brainFor(persona, model);
      const context = await contextNow();
      const notice = await noticeFor(words);
      const images = await imageDataOf(request.images ?? []);
      state.turn = { id: turnId, spoken: false, heldBefore: heldIds(options.gate.items()) };
      brain.send({
        context,
        utterance: words.utterance,
        notice: notice === null ? null : mask(notice),
        typed: words.typed,
        ...(images.length === 0 ? {} : { images }),
      });
    } catch (error) {
      events.fail(turnId, error instanceof Error ? error.message : String(error));
    }
  }

  return (request: DeliveryRequest): void => {
    state.waitingDeliveries += 1;
    state.queue = state.queue
      .then(() => deliver(request))
      .finally(() => {
        state.waitingDeliveries -= 1;
      });
  };
}

async function imageDataOf(images: readonly TurnImage[]): Promise<TurnImageData[]> {
  return Promise.all(
    images.map(async (image) => ({
      mediaType: image.mediaType,
      base64: (await readFile(image.path)).toString('base64'),
    })),
  );
}

function deliveryOf(
  options: BrainAdapterOptions,
  { brainTurn, persona }: { brainTurn: BrainTurn; persona: Persona },
): DeliveryRequest {
  return {
    turnId: brainTurn.turnId,
    persona,
    model: brainTurn.model,
    words: wordsOf(options, brainTurn.text),
    ...(brainTurn.images === undefined ? {} : { images: brainTurn.images }),
  };
}

function wordsOf(options: BrainAdapterOptions, text: string): TurnWords {
  const utterance = options.utteranceFor(text);
  if (utterance !== null) return { utterance, notice: null, typed: null };
  return {
    utterance,
    notice: `A pessoa pediu, por escrito: ${JSON.stringify(text)}`,
    typed: text,
  };
}

export function createBrainAdapter(options: BrainAdapterOptions): BrainAdapter {
  const mask = options.mask ?? ((text: string) => text);
  const language = (): SpeechLanguage => options.session?.answerLanguage?.() ?? 'pt-BR';
  const state = initialState();
  const events = createTurnEvents(options, { state, mask, language });
  const parts: AdapterParts = { options, state, events, mask, language };
  const brainFor = createBrainSource(parts);
  const enqueue = createDelivery(parts, brainFor);

  return {
    listen: (listener) => {
      events.listeners.add(listener);
      return () => {
        events.listeners.delete(listener);
      };
    },
    send: (brainTurn) => {
      const persona = personaOf(brainTurn, language());
      state.lastPersona = persona;
      state.lastModel = brainTurn.model;
      enqueue(deliveryOf(options, { brainTurn, persona }));
    },
    interrupt: (turnId) => {
      if (state.turn?.id !== turnId || state.running === null) return;
      void state.running.brain.cancel();
    },
    busy: () => state.turn !== null || state.waitingDeliveries > 0,
    serviceTurn: (notice) => serviceTurn(state, { notice, enqueue }),
    release: () => {
      release(state);
    },
    resume: () => {
      state.released = false;
    },
    released: () => state.released,
    warm: async (shape) => {
      const persona = personaOf({ ...shape, turnId: '', text: '' }, language());
      state.lastPersona = persona;
      state.lastModel = shape.model;
      if (state.released) return;
      await brainFor(persona, shape.model);
    },
    lastPersona: () =>
      state.lastPersona === null
        ? null
        : { name: state.lastPersona.name, prompt: state.lastPersona.text },
  };
}

function initialState(): AdapterState {
  return {
    running: null,
    released: false,
    turn: null,
    lastContext: null,
    lastPersona: null,
    lastModel: '',
    serviceTurns: 0,
    waitingDeliveries: 0,
    queue: Promise.resolve(),
  };
}

function release(state: AdapterState): void {
  state.released = true;
  state.running?.brain.close();
  state.running = null;
  state.lastContext = null;
}

function serviceTurn(
  state: AdapterState,
  { notice, enqueue }: { notice: string; enqueue: (request: DeliveryRequest) => void },
): boolean {
  if (state.lastPersona === null || state.released) return false;
  state.serviceTurns += 1;
  enqueue({
    turnId: `service-${String(state.serviceTurns)}`,
    persona: state.lastPersona,
    model: state.lastModel,
    words: { utterance: null, notice, typed: null },
  });
  return true;
}
