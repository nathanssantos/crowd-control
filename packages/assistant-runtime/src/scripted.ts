import {
  LEVELS_BAND_COUNT,
  type SimulateBody,
  type SimulatedAnswer,
  type TalkAction,
} from '@crowd-control/protocol';
import { folded } from './phrases.ts';
import { TAP_MS } from './runtime.ts';
import type {
  Brain,
  BrainEvent,
  BrainTurn,
  RuntimeClock,
  VoiceCommand,
  VoiceEvent,
  VoicePipeline,
} from './ports.ts';

const MS_PER_CHARACTER = 55;
const SHORTEST_SPEECH_MS = 1200;
const LEVELS_EVERY_MS = 33;
const SAYING_MS = 900;
const NOISE_MS = 400;
const THINKING_MS = 600;
const PIECE_GAP_MS = 250;
const SLOW_THINKING_MS = 1000 * 20; // 20 s
const DUCKED_SHARE = 0.3;
const SEED = 20_261_128;
const LCG_MULTIPLIER = 1_664_525;
const LCG_INCREMENT = 1_013_904_223;
const LCG_MODULUS = 2 ** 32;
const SYLLABLES_PER_SECOND = 4;
const VOICED_SYLLABLES_PER_SECOND = 3.2;
const MS_PER_SECOND = 1000;
const ROOM_FLOOR = 0.04;
const ROOM_SPREAD = 0.03;
const PERSON_FLOOR = 0.25;
const PERSON_SPREAD = 0.5;
const VOICE_FLOOR = 0.3;
const VOICE_SPREAD = 0.6;
const BANDS_SEED = 20_261_129;
const FORMANT_BAND = 7;
const FORMANT_WIDTH_BANDS = 6;
const FORMANT_SWING_BANDS = 3;
const FORMANT_SWINGS_PER_SECOND = 0.9;
const BAND_BASE_SHARE = 0.35;
const BAND_FORMANT_SHARE = 0.9;
const BAND_STEADY_SHARE = 0.6;
const BAND_JITTER_SHARE = 0.4;
const BAND_DECIMALS = 1000;

export type VoiceSimulation = Extract<
  SimulateBody,
  { kind: 'wake' | 'say' | 'noise' | 'microphone_taken' | 'microphone_released' | 'key' }
>;

export const VOICE_SIMULATIONS: readonly VoiceSimulation['kind'][] = [
  'wake',
  'say',
  'noise',
  'microphone_taken',
  'microphone_released',
  'key',
];

export interface ScriptedVoice extends VoicePipeline {
  simulate: (body: VoiceSimulation) => SimulatedAnswer;
  commands: () => VoiceCommand[];
}

interface Speech {
  speechId: string;
  text: string;
}

interface ScriptedState {
  clock: RuntimeClock;
  newId: () => string;
  listeners: Set<(event: VoiceEvent) => void>;
  log: VoiceCommand[];
  queue: Speech[];
  current: Speech | null;
  stopCurrent: (() => void) | null;
  microphoneOpen: boolean;
  wakeEnabled: boolean;
  wakePhrases: string[];
  ducked: boolean;
  volume: number;
  pressedAt: number | null;
  personUntil: number;
  ticking: (() => void) | null;
  random: number;
  bandsRandom: number;
  personSpeaking: (() => void) | null;
}

function emitVoice(voice: ScriptedState, event: VoiceEvent): void {
  for (const listener of [...voice.listeners]) listener(event);
}

function atNow(voice: ScriptedState): string {
  return voice.clock.now().toISOString();
}

function nextRandom(voice: ScriptedState): number {
  voice.random = (voice.random * LCG_MULTIPLIER + LCG_INCREMENT) % LCG_MODULUS;
  return voice.random / LCG_MODULUS;
}

function nextBandsRandom(voice: ScriptedState): number {
  voice.bandsRandom = (voice.bandsRandom * LCG_MULTIPLIER + LCG_INCREMENT) % LCG_MODULUS;
  return voice.bandsRandom / LCG_MODULUS;
}

function wave(voice: ScriptedState, perSecond: number): number {
  return Math.abs(
    Math.sin((voice.clock.now().getTime() / MS_PER_SECOND) * Math.PI * 2 * perSecond),
  );
}

function bandsOf(voice: ScriptedState, sound: { level: number; swingPhase: number }): number[] {
  const { level, swingPhase } = sound;
  if (level === 0) return Array.from({ length: LEVELS_BAND_COUNT }, () => 0);
  const seconds = voice.clock.now().getTime() / MS_PER_SECOND;
  const formant =
    FORMANT_BAND +
    FORMANT_SWING_BANDS *
      Math.sin((seconds * FORMANT_SWINGS_PER_SECOND + swingPhase) * Math.PI * 2);
  return Array.from({ length: LEVELS_BAND_COUNT }, (_, band) => {
    const distance = (band - formant) / FORMANT_WIDTH_BANDS;
    const shape = BAND_BASE_SHARE + BAND_FORMANT_SHARE * Math.exp(-distance * distance);
    const jitter = BAND_STEADY_SHARE + BAND_JITTER_SHARE * nextBandsRandom(voice);
    return Math.round(Math.min(1, level * shape * jitter) * BAND_DECIMALS) / BAND_DECIMALS;
  });
}

function inputLevel(voice: ScriptedState, personSpeaks: boolean): number {
  if (!voice.microphoneOpen) return 0;
  return personSpeaks
    ? PERSON_FLOOR + PERSON_SPREAD * wave(voice, SYLLABLES_PER_SECOND) * nextRandom(voice)
    : ROOM_FLOOR + ROOM_SPREAD * nextRandom(voice);
}

function outputLevel(voice: ScriptedState): number {
  if (voice.current === null) return 0;
  return (
    (VOICE_FLOOR + VOICE_SPREAD * wave(voice, VOICED_SYLLABLES_PER_SECOND) * nextRandom(voice)) *
    (voice.ducked ? DUCKED_SHARE : 1) *
    voice.volume
  );
}

function levelsOf(voice: ScriptedState): Omit<Extract<VoiceEvent, { kind: 'levels' }>, 'kind'> {
  const personSpeaks = voice.clock.now().getTime() < voice.personUntil;
  const input = inputLevel(voice, personSpeaks);
  const output = outputLevel(voice);
  return {
    input: Math.min(input, 1),
    output: Math.min(output, 1),
    inputBands: bandsOf(voice, {
      level: personSpeaks && voice.microphoneOpen ? Math.min(input, 1) : 0,
      swingPhase: 0,
    }),
    outputBands: bandsOf(voice, { level: Math.min(output, 1), swingPhase: 0.5 }),
  };
}

function tick(voice: ScriptedState): void {
  emitVoice(voice, { kind: 'levels', ...levelsOf(voice) });
  voice.ticking =
    voice.microphoneOpen || voice.current !== null
      ? voice.clock.after(LEVELS_EVERY_MS, () => {
          tick(voice);
        })
      : null;
}

function keepTicking(voice: ScriptedState): void {
  if (voice.ticking === null) tick(voice);
}

function speakNext(voice: ScriptedState): void {
  if (voice.current !== null) return;
  const next = voice.queue.shift();
  if (next === undefined) return;
  voice.current = next;
  keepTicking(voice);
  voice.stopCurrent = voice.clock.after(
    Math.max(SHORTEST_SPEECH_MS, next.text.length * MS_PER_CHARACTER),
    () => {
      voice.current = null;
      voice.stopCurrent = null;
      emitVoice(voice, { kind: 'spoken', speechId: next.speechId, completed: true });
      speakNext(voice);
    },
  );
}

function stopSpeaking(voice: ScriptedState): void {
  voice.stopCurrent?.();
  voice.stopCurrent = null;
  const cut = [...(voice.current === null ? [] : [voice.current]), ...voice.queue.splice(0)];
  voice.current = null;
  for (const speech of cut) {
    emitVoice(voice, { kind: 'spoken', speechId: speech.speechId, completed: false });
  }
}

function personSays(
  voice: ScriptedState,
  saying: { durationMs: number; then: (overlapped: boolean) => void },
): void {
  const { durationMs, then } = saying;
  const overlapsAssistant = voice.current !== null;
  emitVoice(voice, { kind: 'speech_started', at: atNow(voice), overlapsAssistant });
  voice.personUntil = voice.clock.now().getTime() + durationMs;
  keepTicking(voice);
  const finish = () => {
    cancelEnd();
    voice.personSpeaking = null;
    voice.personUntil = 0;
    emitVoice(voice, { kind: 'speech_ended', at: atNow(voice) });
    then(overlapsAssistant || voice.current !== null);
  };
  const cancelEnd = voice.clock.after(durationMs, finish);
  voice.personSpeaking = finish;
}

function followTalk(voice: ScriptedState, action: TalkAction): void {
  if (action === 'press') voice.pressedAt = voice.clock.now().getTime();
  if (action === 'release') {
    const held = voice.pressedAt === null ? 0 : voice.clock.now().getTime() - voice.pressedAt;
    voice.pressedAt = null;
    if (held >= TAP_MS) voice.personSpeaking?.();
  }
}

function followCommand(voice: ScriptedState, command: VoiceCommand): void {
  switch (command.kind) {
    case 'open_microphone':
      voice.microphoneOpen = true;
      keepTicking(voice);
      break;
    case 'close_microphone':
      voice.microphoneOpen = false;
      voice.personSpeaking?.();
      break;
    case 'wake_by_voice':
      voice.wakeEnabled = command.enabled;
      voice.wakePhrases = command.phrases;
      break;
    case 'speak':
      voice.queue.push({ speechId: command.speechId, text: command.text });
      speakNext(voice);
      break;
    case 'stop_speaking':
      stopSpeaking(voice);
      break;
    case 'duck':
      voice.ducked = command.ducked;
      break;
    case 'volume':
      voice.volume = command.volume;
      break;
    case 'talk':
      followTalk(voice, command.action);
      break;
    case 'cancel_hold':
      voice.pressedAt = null;
      break;
    default:
      break;
  }
}

const NOT_HEARD: SimulatedAnswer = { heard: false };
const HEARD: SimulatedAnswer = { heard: true };

function simulateSay(
  voice: ScriptedState,
  body: Extract<VoiceSimulation, { kind: 'say' }>,
): SimulatedAnswer {
  if (!voice.microphoneOpen) return NOT_HEARD;
  personSays(voice, {
    durationMs: body.durationMs ?? SAYING_MS,
    then: (overlapsAssistantSpeech) => {
      emitVoice(voice, {
        kind: 'utterance',
        utterance: {
          id: voice.newId(),
          text: body.text,
          capturedAt: atNow(voice),
          source: 'microphone',
          overlapsAssistantSpeech,
        },
      });
    },
  });
  return HEARD;
}

function simulateHeard(
  voice: ScriptedState,
  body: Extract<VoiceSimulation, { kind: 'wake' | 'noise' }>,
): SimulatedAnswer {
  if (body.kind === 'wake') {
    if (!voice.microphoneOpen || !voice.wakeEnabled) return NOT_HEARD;
    emitVoice(voice, {
      kind: 'wake',
      phrase: body.phrase ?? voice.wakePhrases[0] ?? '',
      at: atNow(voice),
    });
    return HEARD;
  }
  if (!voice.microphoneOpen) return NOT_HEARD;
  personSays(voice, {
    durationMs: body.durationMs ?? NOISE_MS,
    then: () => {
      emitVoice(voice, { kind: 'utterance_dropped', reason: 'noise' });
    },
  });
  return HEARD;
}

function simulate(voice: ScriptedState, body: VoiceSimulation): SimulatedAnswer {
  switch (body.kind) {
    case 'wake':
    case 'noise':
      return simulateHeard(voice, body);
    case 'say':
      return simulateSay(voice, body);
    case 'microphone_taken':
      emitVoice(voice, { kind: 'microphone_taken', by: body.by });
      return HEARD;
    case 'microphone_released':
      emitVoice(voice, { kind: 'microphone_released' });
      return HEARD;
    case 'key':
      emitVoice(voice, { kind: 'push_to_talk', pressed: body.pressed });
      return HEARD;
  }
}

export function createScriptedVoice(options: {
  clock: RuntimeClock;
  newId: () => string;
}): ScriptedVoice {
  const voice: ScriptedState = {
    clock: options.clock,
    newId: options.newId,
    listeners: new Set(),
    log: [],
    queue: [],
    current: null,
    stopCurrent: null,
    microphoneOpen: false,
    wakeEnabled: false,
    wakePhrases: [],
    ducked: false,
    volume: 1,
    pressedAt: null,
    personUntil: 0,
    ticking: null,
    random: SEED,
    bandsRandom: BANDS_SEED,
    personSpeaking: null,
  };
  return {
    listen: (listener) => {
      voice.listeners.add(listener);
      return () => {
        voice.listeners.delete(listener);
      };
    },
    send: (command) => {
      voice.log.push(command);
      followCommand(voice, command);
    },
    simulate: (body) => simulate(voice, body),
    commands: () => [...voice.log],
  };
}

interface Script {
  thinkingMs: number;
  pieces: string[];
  waitsForYou: boolean;
  fails: boolean;
}

const STORY = [
  'Era uma vez uma máquina com o humor ajustado em setenta e cinco por cento.',
  ' Ela contava histórias longas para provar que sabia parar no meio.',
  ' Quem ouvia podia dizer para, e ela calava sem reclamar.',
  ' O resto da história ficava escrito na tela, para quem quisesse ler.',
];

function scriptFor(turn: BrainTurn): Script {
  const heard = folded(turn.text);
  const quick = { thinkingMs: THINKING_MS, waitsForYou: false, fails: false };
  if (heard.includes('humor') || heard.includes('personalidade')) {
    return {
      ...quick,
      pieces: [
        `Humor em ${String(turn.persona.humor)} por cento. Honestidade em ${String(turn.persona.honesty)} por cento.`,
      ],
    };
  }
  if (heard.includes('historia')) return { ...quick, pieces: STORY };
  if (heard.includes('devagar')) {
    return { ...quick, thinkingMs: SLOW_THINKING_MS, pieces: ['Pronto. Pensei devagar.'] };
  }
  if (heard.includes('pergunta')) {
    return { ...quick, waitsForYou: true, pieces: ['Posso continuar?'] };
  }
  if (heard.includes('falha')) return { ...quick, fails: true, pieces: [] };
  return { ...quick, pieces: [`Ouvi: ${turn.text}.`] };
}

export function createScriptedBrain(options: { clock: RuntimeClock }): Brain {
  const { clock } = options;
  const listeners = new Set<(event: BrainEvent) => void>();
  const running = new Map<string, () => void>();

  const emit = (event: BrainEvent) => {
    for (const listener of [...listeners]) listener(event);
  };

  const play = (playing: { turnId: string; steps: BrainEvent[]; delayMs: number }) => {
    const { turnId, steps, delayMs } = playing;
    const [step, ...rest] = steps;
    if (step === undefined) {
      running.delete(turnId);
      return;
    }
    running.set(
      turnId,
      clock.after(delayMs, () => {
        emit(step);
        play({ turnId, steps: rest, delayMs: PIECE_GAP_MS });
      }),
    );
  };

  return {
    listen: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    send: (turn) => {
      const script = scriptFor(turn);
      const { turnId } = turn;
      const steps: BrainEvent[] = script.fails
        ? [{ kind: 'failed', turnId, reason: 'scripted_failure' }]
        : [
            ...script.pieces.map((text): BrainEvent => ({ kind: 'piece', turnId, text })),
            { kind: 'done', turnId, waitsForYou: script.waitsForYou },
          ];
      play({ turnId, steps, delayMs: script.thinkingMs });
    },
    interrupt: (turnId) => {
      running.get(turnId)?.();
      running.delete(turnId);
    },
  };
}
