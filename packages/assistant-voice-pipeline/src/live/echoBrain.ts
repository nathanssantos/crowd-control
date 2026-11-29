import type { Brain, BrainEvent } from '@crowd-control/assistant-runtime';

export interface Correction {
  heard: string;
  term: string;
}

const SENTENCE_ENDINGS = new Set(['.', '!', '?']);

function withoutFinalMarks(text: string): string {
  let end = text.length;
  while (end > 0 && SENTENCE_ENDINGS.has(text.charAt(end - 1))) end -= 1;
  return text.slice(0, end);
}

export function echoAnswer(text: string, corrections: readonly Correction[]): string {
  const heard = withoutFinalMarks(text.trim());
  const base = heard === '' ? 'Não entendi nada.' : `Entendi: ${heard}.`;
  const terms = [...new Set(corrections.map((correction) => correction.term))];
  return terms.length === 0 ? base : `${base} Termos em inglês: ${terms.join(', ')}.`;
}

export function createEchoBrain(correctionsFor: (text: string) => readonly Correction[]): Brain {
  const listeners = new Set<(event: BrainEvent) => void>();
  const emit = (event: BrainEvent) => {
    for (const listener of [...listeners]) listener(event);
  };
  return {
    listen: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    send: (turn) => {
      queueMicrotask(() => {
        emit({
          kind: 'piece',
          turnId: turn.turnId,
          text: echoAnswer(turn.text, correctionsFor(turn.text)),
        });
        emit({ kind: 'done', turnId: turn.turnId, waitsForYou: false });
      });
    },
    interrupt: () => undefined,
  };
}
