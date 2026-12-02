import type {
  AttachedImageType,
  SoundLevels,
  TalkAction,
  UserUtterance,
} from '@crowd-control/protocol';

export type MicrophoneUtterance = Extract<UserUtterance, { source: 'microphone' }>;

export type VoiceEvent =
  | { kind: 'wake'; phrase: string; at: string; requestFollows?: boolean }
  | { kind: 'speech_started'; at: string; overlapsAssistant: boolean }
  | { kind: 'utterance'; utterance: MicrophoneUtterance }
  | { kind: 'speech_ended'; at: string }
  | ({ kind: 'levels' } & SoundLevels)
  | { kind: 'spoken'; speechId: string; completed: boolean }
  | { kind: 'microphone_taken'; by: string }
  | { kind: 'microphone_released' }
  | { kind: 'push_to_talk'; pressed: boolean }
  | {
      kind: 'microphone_health';
      delivering: boolean;
      problem?: 'silent' | 'permission' | 'permission_unasked' | 'permission_pending';
    }
  | { kind: 'utterance_dropped'; reason: string }
  | { kind: 'capture_flowing'; flowing: boolean };

export type VoiceCommand =
  | { kind: 'open_microphone'; glossary: string[] }
  | { kind: 'close_microphone' }
  | { kind: 'wake_by_voice'; enabled: boolean; phrases: string[] }
  | { kind: 'mute'; muted: boolean }
  | { kind: 'speak'; speechId: string; text: string; voice: string; rate?: number }
  | { kind: 'stop_speaking' }
  | { kind: 'duck'; ducked: boolean }
  | { kind: 'volume'; volume: number }
  | { kind: 'talk'; action: TalkAction }
  | { kind: 'cancel_hold' }
  | { kind: 'ask_microphone' }
  | {
      kind: 'follow_up';
      seconds: number | null;
      endOfSpeechMs?: number;
      keepCapturedSpeech?: boolean;
    }
  | { kind: 'tone'; tone: 'asleep' };

export interface VoicePipeline {
  listen: (listener: (event: VoiceEvent) => void) => () => void;
  send: (command: VoiceCommand) => void;
  captureFlowing?: () => boolean;
}

export interface PersonaForTurn {
  prompt: string;
  honesty: number;
  humor: number;
}

export interface TurnImage {
  path: string;
  mediaType: AttachedImageType;
}

export interface BrainTurn {
  turnId: string;
  text: string;
  name: string;
  model: string;
  persona: PersonaForTurn;
  answersNotice?: string;
  images?: readonly TurnImage[];
}

export interface BrainDraft {
  draftId: string;
  text: string;
  images?: readonly TurnImage[];
}

export type PlaceOutcome = 'placed' | 'failed';

export type BrainEvent =
  | { kind: 'started'; turnId: string; text: string; source: 'typed' | 'service' | 'voice' }
  | { kind: 'piece'; turnId: string; text: string }
  | { kind: 'acted'; turnId: string }
  | { kind: 'done'; turnId: string; waitsForYou: boolean; notice?: boolean; cut?: boolean }
  | { kind: 'failed'; turnId: string; reason: string };

export interface Brain {
  listen: (listener: (event: BrainEvent) => void) => () => void;
  send: (turn: BrainTurn) => void;
  interrupt: (turnId: string) => void;
  canPlace?: () => boolean;
  place?: (draft: BrainDraft) => Promise<PlaceOutcome>;
}

export interface RuntimeClock {
  now: () => Date;
  after: (delayMs: number, task: () => void) => () => void;
}
