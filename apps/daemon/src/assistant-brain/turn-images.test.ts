import type { Brain, BrainDraft, BrainTurn, TurnImage } from '@crowd-control/assistant-runtime';
import { describe, expect, it } from 'vitest';
import {
  attachingImages,
  draftWithImagePaths,
  textWithImagePaths,
  typedWithImagePaths,
} from './turn-images.ts';

const SCREENSHOT: TurnImage = { path: '/data/pasted-images/a.png', mediaType: 'image/png' };
const PHOTO: TurnImage = { path: '/data/pasted-images/b.jpg', mediaType: 'image/jpeg' };

function turn(extra: Partial<BrainTurn> = {}): BrainTurn {
  return {
    turnId: 'turn-1',
    text: 'termina isso aqui',
    name: 'Case',
    model: 'sonnet',
    persona: { prompt: '', honesty: 90, humor: 75 },
    ...extra,
  };
}

function recordingBrain(): Brain & { sent: BrainTurn[] } {
  const sent: BrainTurn[] = [];
  return {
    sent,
    listen: () => () => undefined,
    send: (each) => {
      sent.push(each);
    },
    interrupt: () => undefined,
  };
}

describe('the images of a request', () => {
  it('a typed request carries the absolute path of each image after the words, in order', () => {
    expect(textWithImagePaths(turn({ images: [SCREENSHOT, PHOTO] }))).toBe(
      'termina isso aqui /data/pasted-images/a.png /data/pasted-images/b.jpg',
    );
    expect(textWithImagePaths(turn())).toBe('termina isso aqui');
  });

  it('a turn typed into a terminal keeps the paths in its text and no longer carries the images', () => {
    const typed = typedWithImagePaths(turn({ images: [SCREENSHOT] }));
    expect(typed.text).toBe('termina isso aqui /data/pasted-images/a.png');
    expect(typed).not.toHaveProperty('images');
  });

  it('the images go with the next request only, and a request without images goes unchanged', () => {
    const brain = recordingBrain();
    const waiting: TurnImage[][] = [[SCREENSHOT], []];
    const attaching = attachingImages(brain, () => waiting.shift() ?? []);
    attaching.send(turn());
    attaching.send(turn({ turnId: 'turn-2' }));
    expect(brain.sent[0]?.images).toEqual([SCREENSHOT]);
    expect(brain.sent[1]).toEqual(turn({ turnId: 'turn-2' }));
  });
});

describe('the images of a request left in the input box', () => {
  function placingBrain(): Brain & { placed: BrainDraft[] } {
    const placed: BrainDraft[] = [];
    return {
      ...recordingBrain(),
      placed,
      canPlace: () => true,
      place: (draft) => {
        placed.push(draft);
        return Promise.resolve('placed');
      },
    };
  }

  it('take the images waiting, so the paths go into the box with the words', async () => {
    const brain = placingBrain();
    const waiting: TurnImage[][] = [[SCREENSHOT, PHOTO], []];
    const attaching = attachingImages(brain, () => waiting.shift() ?? []);
    expect(await attaching.place?.({ draftId: 'draft-1', text: 'termina isso aqui' })).toBe(
      'placed',
    );
    expect(waiting).toEqual([[]]);
    expect(draftWithImagePaths(brain.placed[0] ?? { draftId: '', text: '' })).toEqual({
      draftId: 'draft-1',
      text: 'termina isso aqui /data/pasted-images/a.png /data/pasted-images/b.jpg',
    });
  });

  it('a brain with no input box gets no way to place, and keeps the images for the next send', () => {
    const brain = recordingBrain();
    const waiting: TurnImage[][] = [[SCREENSHOT]];
    const attaching = attachingImages(brain, () => waiting.shift() ?? []);
    expect(attaching.place).toBeUndefined();
    attaching.send(turn());
    expect(brain.sent[0]?.images).toEqual([SCREENSHOT]);
  });
});
