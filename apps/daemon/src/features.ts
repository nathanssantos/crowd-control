import { type Feature, featureIsOn, type FeatureSwitches } from '@crowd-control/protocol';

export const BACKGROUND_PIECES = [
  'terminalWatch',
  'loopWatch',
  'pendingWatch',
  'assistant',
] as const;
export type BackgroundPiece = (typeof BACKGROUND_PIECES)[number];

export const FEATURES_SERVED_BY: Readonly<Record<BackgroundPiece, readonly Feature[]>> = {
  terminalWatch: ['needsYou', 'sessions', 'assistant'],
  loopWatch: ['needsYou', 'loops', 'assistant'],
  pendingWatch: ['needsYou', 'assistant'],
  assistant: ['assistant'],
};

interface SwitchSettings {
  features?: FeatureSwitches;
}

export function pieceIsWanted(settings: SwitchSettings, piece: BackgroundPiece): boolean {
  return FEATURES_SERVED_BY[piece].some((feature) => featureIsOn(settings, feature));
}

export type StopPiece = () => void | Promise<void>;
export type StartPiece = () => StopPiece;

export interface FeatureSwitchboard {
  sync: () => Promise<void>;
  running: (piece: BackgroundPiece) => boolean;
  stopAll: () => Promise<void>;
}

export interface FeatureSwitchboardOptions {
  settings: () => SwitchSettings;
  pieces: Readonly<Record<BackgroundPiece, StartPiece>>;
  warn: (message: string) => void;
}

export function createFeatureSwitchboard(options: FeatureSwitchboardOptions): FeatureSwitchboard {
  const { pieces, warn } = options;
  const stops = new Map<BackgroundPiece, StopPiece>();
  let turning: Promise<void> = Promise.resolve();

  async function stopPiece(piece: BackgroundPiece, stop: StopPiece): Promise<void> {
    stops.delete(piece);
    try {
      await stop();
    } catch (error) {
      warn(`The ${piece} did not stop cleanly: ${String(error)}`);
    }
  }

  function startPiece(piece: BackgroundPiece): void {
    try {
      stops.set(piece, pieces[piece]());
    } catch (error) {
      warn(`The ${piece} did not start: ${String(error)}`);
    }
  }

  async function turnTo(wanted: (piece: BackgroundPiece) => boolean): Promise<void> {
    for (const piece of BACKGROUND_PIECES) {
      const stop = stops.get(piece);
      if (stop !== undefined && !wanted(piece)) await stopPiece(piece, stop);
      else if (stop === undefined && wanted(piece)) startPiece(piece);
    }
  }

  function queue(wanted: (piece: BackgroundPiece) => boolean): Promise<void> {
    turning = turning.then(() => turnTo(wanted));
    return turning;
  }

  return {
    sync: () => queue((piece) => pieceIsWanted(options.settings(), piece)),
    running: (piece) => stops.has(piece),
    stopAll: () => queue(() => false),
  };
}
