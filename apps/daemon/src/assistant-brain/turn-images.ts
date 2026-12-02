import type { Brain, BrainDraft, BrainTurn, TurnImage } from '@crowd-control/assistant-runtime';

export function textWithImagePaths(turn: Pick<BrainTurn, 'text' | 'images'>): string {
  const paths = (turn.images ?? []).map((image) => image.path);
  return paths.length === 0 ? turn.text : [turn.text, ...paths].join(' ');
}

export function typedWithImagePaths(turn: BrainTurn): BrainTurn {
  const { images: _typed, ...rest } = turn;
  return { ...rest, text: textWithImagePaths(turn) };
}

export function draftWithImagePaths(draft: BrainDraft): BrainDraft {
  const { images: _typed, ...rest } = draft;
  return { ...rest, text: textWithImagePaths(draft) };
}

export function attachingImages(brain: Brain, take: () => readonly TurnImage[]): Brain {
  const { place } = brain;
  return {
    ...brain,
    send: (turn) => {
      const images = take();
      brain.send(images.length === 0 ? turn : { ...turn, images });
    },
    ...(place === undefined
      ? {}
      : {
          place: (draft: BrainDraft) => {
            const images = take();
            return place(images.length === 0 ? draft : { ...draft, images });
          },
        }),
  };
}
