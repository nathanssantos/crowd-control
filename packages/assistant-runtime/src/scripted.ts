import {
  LEVELS_BAND_COUNT,
  type SimulateBody,
  type SimulatedAnswer,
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

export function createScriptedVoice(options: {
  clock: RuntimeClock;
  newId: () => string;
}): ScriptedVoice {
  const { clock } = options;
  const listeners = new Set<(event: VoiceEvent) => void>();
  const log: VoiceCommand[] = [];
  const queue: Speech[] = [];
  let current: Speech | null = null;
  let stopCurrent: (() => void) | null = null;
  let microphoneOpen = false;
  let wakeEnabled = false;
  let wakePhrases: string[] = [];
  let ducked = false;
  let volume = 1;
  let pressedAt: number | null = null;
  let personUntil = 0;
  let ticking: (() => void) | null = null;
  let random = SEED;
  let bandsRandom = BANDS_SEED;

  const emit = (event: VoiceEvent) => {
    for (const listener of [...listeners]) listener(event);
  };
  const at = () => clock.now().toISOString();
  const nextRandom = () => {
    random = (random * LCG_MULTIPLIER + LCG_INCREMENT) % LCG_MODULUS;
    return random / LCG_MODULUS;
  };
  const wave = (perSecond: number) =>
    Math.abs(Math.sin((clock.now().getTime() / MS_PER_SECOND) * Math.PI * 2 * perSecond));

  const nextBandsRandom = () => {
    bandsRandom = (bandsRandom * LCG_MULTIPLIER + LCG_INCREMENT) % LCG_MODULUS;
    return bandsRandom / LCG_MODULUS;
  };
  const bandsOf = (level: number, swingPhase: number) => {
    if (level === 0) return Array.from({ length: LEVELS_BAND_COUNT }, () => 0);
    const seconds = clock.now().getTime() / MS_PER_SECOND;
    const formant =
      FORMANT_BAND +
      FORMANT_SWING_BANDS *
        Math.sin((seconds * FORMANT_SWINGS_PER_SECOND + swingPhase) * Math.PI * 2);
    return Array.from({ length: LEVELS_BAND_COUNT }, (_, band) => {
      const distance = (band - formant) / FORMANT_WIDTH_BANDS;
      const shape = BAND_BASE_SHARE + BAND_FORMANT_SHARE * Math.exp(-distance * distance);
      const jitter = BAND_STEADY_SHARE + BAND_JITTER_SHARE * nextBandsRandom();
      return Math.round(Math.min(1, level * shape * jitter) * BAND_DECIMALS) / BAND_DECIMALS;
    });
  };

  const levels = () => {
    const personSpeaks = clock.now().getTime() < personUntil;
    const input = microphoneOpen
      ? personSpeaks
        ? PERSON_FLOOR + PERSON_SPREAD * wave(SYLLABLES_PER_SECOND) * nextRandom()
        : ROOM_FLOOR + ROOM_SPREAD * nextRandom()
      : 0;
    const output =
      current === null
        ? 0
        : (VOICE_FLOOR + VOICE_SPREAD * wave(VOICED_SYLLABLES_PER_SECOND) * nextRandom()) *
          (ducked ? DUCKED_SHARE : 1) *
          volume;
    return {
      input: Math.min(input, 1),
      output: Math.min(output, 1),
      inputBands: bandsOf(personSpeaks && microphoneOpen ? Math.min(input, 1) : 0, 0),
      outputBands: bandsOf(Math.min(output, 1), 0.5),
    };
  };

  const tick = () => {
    emit({ kind: 'levels', ...levels() });
    ticking = microphoneOpen || current !== null ? clock.after(LEVELS_EVERY_MS, tick) : null;
  };

  const keepTicking = () => {
    if (ticking === null) tick();
  };

  const speakNext = () => {
    if (current !== null) return;
    const next = queue.shift();
    if (next === undefined) return;
    current = next;
    keepTicking();
    stopCurrent = clock.after(
      Math.max(SHORTEST_SPEECH_MS, next.text.length * MS_PER_CHARACTER),
      () => {
        current = null;
        stopCurrent = null;
        emit({ kind: 'spoken', speechId: next.speechId, completed: true });
        speakNext();
      },
    );
  };

  const stopSpeaking = () => {
    stopCurrent?.();
    stopCurrent = null;
    const cut = [...(current === null ? [] : [current]), ...queue.splice(0)];
    current = null;
    for (const speech of cut) emit({ kind: 'spoken', speechId: speech.speechId, completed: false });
  };

  let personSpeaking: (() => void) | null = null;

  const personSays = (durationMs: number, then: (overlapped: boolean) => void) => {
    const overlapsAssistant = current !== null;
    emit({ kind: 'speech_started', at: at(), overlapsAssistant });
    personUntil = clock.now().getTime() + durationMs;
    keepTicking();
    const finish = () => {
      cancelEnd();
      personSpeaking = null;
      personUntil = 0;
      emit({ kind: 'speech_ended', at: at() });
      then(overlapsAssistant || current !== null);
    };
    const cancelEnd = clock.after(durationMs, finish);
    personSpeaking = finish;
  };

  return {
    listen: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    send: (command) => {
      log.push(command);
      switch (command.kind) {
        case 'open_microphone':
          microphoneOpen = true;
          keepTicking();
          break;
        case 'close_microphone':
          microphoneOpen = false;
          personSpeaking?.();
          break;
        case 'wake_by_voice':
          wakeEnabled = command.enabled;
          wakePhrases = command.phrases;
          break;
        case 'speak':
          queue.push({ speechId: command.speechId, text: command.text });
          speakNext();
          break;
        case 'stop_speaking':
          stopSpeaking();
          break;
        case 'duck':
          ducked = command.ducked;
          break;
        case 'volume':
          volume = command.volume;
          break;
        case 'talk':
          if (command.action === 'press') pressedAt = clock.now().getTime();
          if (command.action === 'release') {
            const held = pressedAt === null ? 0 : clock.now().getTime() - pressedAt;
            pressedAt = null;
            if (held >= TAP_MS) personSpeaking?.();
          }
          break;
        case 'follow_up':
        case 'tone':
        case 'mute':
          break;
      }
    },
    simulate: (body) => {
      switch (body.kind) {
        case 'wake': {
          if (!microphoneOpen || !wakeEnabled) return { heard: false };
          emit({ kind: 'wake', phrase: body.phrase ?? wakePhrases[0] ?? '', at: at() });
          return { heard: true };
        }
        case 'say': {
          if (!microphoneOpen) return { heard: false };
          personSays(body.durationMs ?? SAYING_MS, (overlapsAssistantSpeech) => {
            emit({
              kind: 'utterance',
              utterance: {
                id: options.newId(),
                text: body.text,
                capturedAt: at(),
                source: 'microphone',
                overlapsAssistantSpeech,
              },
            });
          });
          return { heard: true };
        }
        case 'noise': {
          if (!microphoneOpen) return { heard: false };
          personSays(body.durationMs ?? NOISE_MS, () => {
            emit({ kind: 'utterance_dropped', reason: 'noise' });
          });
          return { heard: true };
        }
        case 'microphone_taken':
          emit({ kind: 'microphone_taken', by: body.by });
          return { heard: true };
        case 'microphone_released':
          emit({ kind: 'microphone_released' });
          return { heard: true };
        case 'key':
          emit({ kind: 'push_to_talk', pressed: body.pressed });
          return { heard: true };
      }
    },
    commands: () => [...log],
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

  const play = (turnId: string, steps: BrainEvent[], delayMs: number) => {
    const [step, ...rest] = steps;
    if (step === undefined) {
      running.delete(turnId);
      return;
    }
    running.set(
      turnId,
      clock.after(delayMs, () => {
        emit(step);
        play(turnId, rest, PIECE_GAP_MS);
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
      play(turnId, steps, script.thinkingMs);
    },
    interrupt: (turnId) => {
      running.get(turnId)?.();
      running.delete(turnId);
    },
  };
}
