import type { AssistantState } from '@crowd-control/protocol';
import { Button, Switch } from '@crowd-control/ui';
import { type RefObject, useEffect, useState } from 'react';
import { signsGalleryWords } from './signsGalleryWords.ts';
import type { FaceLevels } from './faceRenderer.ts';
import { OscilloscopeLine } from './OscilloscopeLine.tsx';
import type { Conversation } from './signs/stateShapes.ts';
import { THEME_LINE_COLOR } from './tokenColors.ts';

const words = signsGalleryWords;

const GUESSES = [
  { key: 'asleep', state: 'idle', conversation: 'asleep' },
  { key: 'awake', state: 'idle', conversation: 'open' },
  { key: 'listening', state: 'listening', conversation: 'open' },
  { key: 'thinking', state: 'thinking', conversation: 'open' },
  { key: 'speaking', state: 'speaking', conversation: 'open' },
  { key: 'waiting', state: 'waiting', conversation: 'open' },
  { key: 'muted', state: 'muted', conversation: 'open' },
] as const satisfies readonly { key: string; state: AssistantState; conversation: Conversation }[];

type Guess = (typeof GUESSES)[number];

function shuffled(guesses: readonly Guess[]): Guess[] {
  const order = [...guesses];
  for (let index = order.length - 1; index > 0; index -= 1) {
    const other = Math.floor(Math.random() * (index + 1));
    const held = order[index];
    const swapped = order[other];
    if (held === undefined || swapped === undefined) continue;
    order[index] = swapped;
    order[other] = held;
  }
  return order;
}

interface StripFaces {
  levels: RefObject<FaceLevels | null>;
  reducedMotion: boolean;
  stateShapes: boolean;
  stillAt: number | null;
}

interface GuessFaceProps extends StripFaces {
  guess: Guess;
  showNames: boolean;
  started: boolean;
}

function useFacesStartedOnePerFrame(total: number): number {
  const [started, setStarted] = useState(0);
  useEffect(() => {
    if (started >= total) return undefined;
    const frame = requestAnimationFrame(() => {
      setStarted((count) => count + 1);
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [started, total]);
  return started;
}

function GuessFace({ guess, showNames, started, stillAt, ...faces }: GuessFaceProps) {
  const still = stillAt === null ? {} : { stillAt };
  return (
    <li data-guess={guess.key} className="flex w-42 flex-col items-center gap-1">
      <div className="relative size-42 overflow-hidden rounded-full bg-surface">
        {started ? (
          <OscilloscopeLine
            state={guess.state}
            conversation={guess.conversation}
            levels={faces.levels}
            reducedMotion={faces.reducedMotion}
            stateShapes={faces.stateShapes}
            lineColor={THEME_LINE_COLOR}
            {...still}
          />
        ) : null}
      </div>
      {showNames ? (
        <span className="text-xs text-ink-muted">{words.guessNames[guess.key]}</span>
      ) : null}
    </li>
  );
}

export function SignsGuessStrip(faces: StripFaces) {
  const [order, setOrder] = useState<Guess[]>([...GUESSES]);
  const [showNames, setShowNames] = useState(false);
  const startedFaces = useFacesStartedOnePerFrame(GUESSES.length);
  return (
    <section aria-labelledby="guess-title" className="flex flex-col gap-2">
      <h2 id="guess-title" className="text-dense font-semibold">
        {words.guessTitle}
      </h2>
      <p className="text-xs text-ink-muted">{words.guessIntro}</p>
      <div className="flex flex-wrap items-center gap-3">
        <Button
          size="sm"
          variant="secondary"
          onClick={() => {
            setOrder(shuffled(GUESSES));
          }}
        >
          {words.shuffle}
        </Button>
        <Switch label={words.showNames} checked={showNames} onCheckedChange={setShowNames} />
      </div>
      <ul className="flex flex-wrap gap-3">
        {order.map((guess) => (
          <GuessFace
            key={guess.key}
            guess={guess}
            showNames={showNames}
            started={GUESSES.indexOf(guess) < startedFaces}
            {...faces}
          />
        ))}
      </ul>
    </section>
  );
}
