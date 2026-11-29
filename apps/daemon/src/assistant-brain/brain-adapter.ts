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
} from '@crowd-control/assistant-brain';
import type { Brain, BrainEvent, BrainTurn } from '@crowd-control/assistant-runtime';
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

export function createBrainAdapter(options: BrainAdapterOptions): BrainAdapter {
  const listeners = new Set<(event: BrainEvent) => void>();
  const mask = options.mask ?? ((text: string) => text);
  const language = (): SpeechLanguage => options.session?.answerLanguage?.() ?? 'pt-BR';
  let lastContext: string | null = null;
  let running: Running | null = null;
  let released = false;
  let turn: OpenTurn | null = null;
  let queue: Promise<void> = Promise.resolve();
  let serviceTurns = 0;
  let waitingDeliveries = 0;

  const emit = (event: BrainEvent) => {
    for (const listener of listeners) listener(event);
  };

  const piece = (text: string) => {
    if (turn === null) return;
    emit({ kind: 'piece', turnId: turn.id, text: mask(turn.spoken ? ` ${text}` : text) });
    turn.spoken = true;
  };

  const finish = () => {
    if (turn === null) return;
    const open = turn;
    const proposed = options.gate
      .items()
      .filter((item) => item.state === 'proposed' && !open.heldBefore.has(item.id));
    for (const item of proposed) piece(heldSentence(item.spoken, language()));
    turn = null;
    emit({ kind: 'done', turnId: open.id, waitsForYou: options.waitsForYou() });
  };

  const fail = (turnId: string, reason: string) => {
    if (turn?.id === turnId) turn = null;
    emit({ kind: 'failed', turnId, reason: mask(reason) });
  };

  const mcpServers = async (configDirectory: string | null) => ({
    ...(await options.connectorsFor(configDirectory)),
    assistant: options.toolServer,
  });

  async function brainFor(turnPersona: Persona, model: string): Promise<AssistantBrain> {
    const configDirectory = options.configDirectory();
    const persona = JSON.stringify(turnPersona);
    const chrome = options.chrome?.() ?? false;
    const allowedServers = options.allowedServers?.() ?? '';
    const extras = options.session;
    const effort = extras?.effort() ?? null;
    if (running === null) {
      const brain = options.createBrain({
        dataDirectory: options.home(),
        configDirectory,
        chrome,
        model,
        persona: turnPersona,
        mcpServers: await mcpServers(configDirectory),
        gate: options.gate,
        ...(options.factsOf ? { factsOf: options.factsOf } : {}),
        ...(options.beforeGate ? { beforeGate: options.beforeGate } : {}),
        ...(extras
          ? {
              effort,
              knownModels: extras.knownModels(),
              rewriteInput: extras.rewriteInput,
            }
          : {}),
        afterTool: (call, response) => {
          if (turn !== null) emit({ kind: 'acted', turnId: turn.id });
          return extras?.afterTool(call, response);
        },
        resume: options.storedSession(),
        handlers: {
          onText: (text) => {
            if (text.kind === 'sentence') piece(text.text);
          },
          onInit: (init) => {
            if (init.sessionId !== options.storedSession()) options.sessionStarted(init.sessionId);
          },
          onTurnEnd: (result) => {
            options.turnEnded?.(result);
            finish();
          },
          onFailed: (reason) => {
            if (turn !== null) fail(turn.id, reason);
          },
          onClosed: () => {
            running = null;
          },
          onCompacted: () => {
            lastContext = null;
            options.compacted?.();
          },
          onModels: (models) => extras?.modelsListed(models),
          onWarning: (text) => extras?.warn(text),
        },
      });
      running = { brain, persona, model, configDirectory, chrome, effort, allowedServers };
      return brain;
    }
    const current = running;
    if (current.persona !== persona) {
      current.brain.changePersona(turnPersona);
      current.persona = persona;
    }
    if (current.model !== model) {
      await current.brain.changeModel(model);
      current.model = model;
    }
    if (current.effort !== effort) {
      await current.brain.changeEffort(effort);
      current.effort = effort;
    }
    if (
      current.configDirectory !== configDirectory ||
      current.chrome !== chrome ||
      current.allowedServers !== allowedServers
    ) {
      current.brain.changeAccount({
        configDirectory,
        mcpServers: await mcpServers(configDirectory),
        chrome,
      });
      current.configDirectory = configDirectory;
      current.chrome = chrome;
      current.allowedServers = allowedServers;
    }
    return current.brain;
  }

  async function contextNow(): Promise<string | null> {
    const context = options.context ? await options.context() : null;
    const changed = context !== null && context !== lastContext;
    lastContext = context;
    return changed ? mask(context) : null;
  }

  function enqueue(work: () => Promise<void>): void {
    waitingDeliveries += 1;
    queue = queue.then(work).finally(() => {
      waitingDeliveries -= 1;
    });
  }

  async function deliver(
    turnId: string,
    persona: Persona,
    model: string,
    words: { utterance: UserUtterance | null; notice: string | null; typed: string | null },
  ): Promise<void> {
    if (released) {
      fail(turnId, RELEASED);
      return;
    }
    try {
      const brain = await brainFor(persona, model);
      const context = await contextNow();
      const decided = words.utterance === null ? null : await options.noticeFor(words.utterance);
      const spoken = words.utterance?.text ?? words.notice;
      const cards = spoken !== null && options.attach ? await options.attach(spoken) : null;
      const notice =
        [words.notice, decided, cards].filter((part) => part !== null).join('\n\n') || null;
      turn = { id: turnId, spoken: false, heldBefore: heldIds(options.gate.items()) };
      brain.send({
        context,
        utterance: words.utterance,
        notice: notice === null ? null : mask(notice),
        typed: words.typed,
      });
    } catch (error) {
      fail(turnId, error instanceof Error ? error.message : String(error));
    }
  }

  let lastPersona: Persona | null = null;
  let lastModel = '';

  return {
    listen: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    send: (brainTurn) => {
      const persona = personaOf(brainTurn, language());
      lastPersona = persona;
      lastModel = brainTurn.model;
      const utterance = options.utteranceFor(brainTurn.text);
      const notice =
        utterance === null
          ? `A pessoa pediu, por escrito: ${JSON.stringify(brainTurn.text)}`
          : null;
      const typed = utterance === null ? brainTurn.text : null;
      enqueue(() =>
        deliver(brainTurn.turnId, persona, brainTurn.model, { utterance, notice, typed }),
      );
    },
    interrupt: (turnId) => {
      if (turn?.id !== turnId || running === null) return;
      void running.brain.cancel();
    },
    busy: () => turn !== null || waitingDeliveries > 0,
    serviceTurn: (notice) => {
      if (lastPersona === null || released) return false;
      serviceTurns += 1;
      const persona = lastPersona;
      enqueue(() =>
        deliver(`service-${String(serviceTurns)}`, persona, lastModel, {
          utterance: null,
          notice,
          typed: null,
        }),
      );
      return true;
    },
    release: () => {
      released = true;
      running?.brain.close();
      running = null;
      lastContext = null;
    },
    resume: () => {
      released = false;
    },
    released: () => released,
    warm: async (shape) => {
      const persona = personaOf({ ...shape, turnId: '', text: '' }, language());
      lastPersona = persona;
      lastModel = shape.model;
      if (released) return;
      await brainFor(persona, shape.model);
    },
    lastPersona: () =>
      lastPersona === null ? null : { name: lastPersona.name, prompt: lastPersona.text },
  };
}
