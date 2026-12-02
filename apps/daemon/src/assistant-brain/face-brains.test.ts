import type { Brain, BrainEvent, BrainTurn } from '@crowd-control/assistant-runtime';
import { describe, expect, it } from 'vitest';
import { createFaceBrains } from './face-brains.ts';
import type { FolderListener } from './project-conversation.ts';

const SHOP = '/dev/shop';
const BLOG = '/dev/blog';

function turn(turnId: string, extra: Partial<BrainTurn> = {}): BrainTurn {
  return {
    turnId,
    text: 'oi',
    name: 'Case',
    model: 'sonnet',
    persona: { prompt: '', honesty: 90, humor: 75 },
    ...extra,
  };
}

function recordingBrain(name: string, sent: string[]) {
  const listeners = new Set<(event: BrainEvent) => void>();
  const brain: Brain = {
    listen: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    send: (sentTurn) => sent.push(`${name}:${sentTurn.turnId}`),
    interrupt: (turnId) => sent.push(`${name}:interrupt:${turnId}`),
  };
  return {
    brain,
    emit: (event: BrainEvent) => {
      for (const listener of [...listeners]) listener(event);
    },
  };
}

function rig() {
  const sent: string[] = [];
  const root = recordingBrain('root', sent);
  const shopProject = recordingBrain('shop', sent);
  const folderListeners = new Set<FolderListener>();
  let front = SHOP;
  const brainFor = createFaceBrains({
    root: root.brain,
    projectOf: (folder) => (folder === SHOP ? shopProject.brain : null),
    projects: {
      listen: (listener) => {
        folderListeners.add(listener);
        return () => {
          folderListeners.delete(listener);
        };
      },
      interrupt: (turnId) => sent.push(`projects:interrupt:${turnId}`),
    },
    language: () => 'pt-BR',
  });
  const face = (folder: string) => {
    const heard: BrainEvent[] = [];
    const brain = brainFor({ folder: () => folder, front: () => front === folder });
    brain.listen((event) => heard.push(event));
    return { brain, heard };
  };
  return {
    sent,
    root,
    shop: face(SHOP),
    blog: face(BLOG),
    fromProject: (event: BrainEvent, folder: string) => {
      for (const listener of [...folderListeners]) listener(event, folder);
    },
    moveTo: (folder: string) => {
      front = folder;
    },
  };
}

describe('the brain of the face of each window', () => {
  it('a turn of a project conversation reaches only the face of its folder, whatever window is in front', () => {
    const { shop, blog, fromProject, moveTo } = rig();
    moveTo(BLOG);
    fromProject({ kind: 'started', turnId: 'p-1', text: 'e o deploy?', source: 'typed' }, SHOP);
    fromProject({ kind: 'done', turnId: 'p-1', waitsForYou: false }, SHOP);
    expect(shop.heard.map((event) => event.kind)).toEqual(['started', 'done']);
    expect(blog.heard).toEqual([]);
  });

  it('a request goes to the project conversation of the face folder, and a reply to a notice to the root', () => {
    const { shop, blog, sent } = rig();
    shop.brain.send(turn('v-1'));
    shop.brain.send(turn('v-2', { answersNotice: 'notice-1' }));
    blog.brain.send(turn('v-3'));
    expect(sent).toEqual(['shop:v-1', 'root:v-2', 'root:v-3']);
  });

  it('a project request carries the paths of its images in the text, and the root gets the images', () => {
    const turns: BrainTurn[] = [];
    const keeping = (brain: Brain): Brain => ({
      ...brain,
      send: (sentTurn) => {
        turns.push(sentTurn);
      },
    });
    const sent: string[] = [];
    const brainFor = createFaceBrains({
      root: keeping(recordingBrain('root', sent).brain),
      projectOf: (folder) => (folder === SHOP ? keeping(recordingBrain('shop', sent).brain) : null),
      projects: { listen: () => () => undefined, interrupt: () => undefined },
      language: () => 'pt-BR',
    });
    const images = [{ path: '/data/pasted-images/a.png', mediaType: 'image/png' as const }];
    brainFor({ folder: () => SHOP, front: () => true }).send(turn('v-1', { images }));
    brainFor({ folder: () => BLOG, front: () => false }).send(turn('v-2', { images }));
    expect(turns.map((each) => [each.text, each.images])).toEqual([
      ['oi /data/pasted-images/a.png', undefined],
      ['oi', images],
    ]);
  });

  it('a notice of the root goes to the face in front, marked when that face has a project conversation', () => {
    const { shop, blog, root } = rig();
    root.emit({ kind: 'piece', turnId: 'notice-1', text: 'A revisão foi aprovada.' });
    root.emit({ kind: 'done', turnId: 'notice-1', waitsForYou: false });
    expect(shop.heard).toEqual([
      { kind: 'piece', turnId: 'notice-1', text: 'Aviso: A revisão foi aprovada.' },
      { kind: 'done', turnId: 'notice-1', waitsForYou: false, notice: true },
    ]);
    expect(blog.heard).toEqual([]);
  });

  it('the answer of the root to a request of a face goes back to that face after the window changes', () => {
    const { blog, shop, root, moveTo } = rig();
    blog.brain.send(turn('v-1'));
    moveTo(BLOG);
    moveTo(SHOP);
    root.emit({ kind: 'piece', turnId: 'v-1', text: 'Feito.' });
    expect(blog.heard).toEqual([{ kind: 'piece', turnId: 'v-1', text: 'Feito.' }]);
    expect(shop.heard).toEqual([]);
  });

  it('stopping a turn reaches the project conversations and the root', () => {
    const { blog, sent } = rig();
    blog.brain.interrupt('v-9');
    expect(sent).toEqual(['projects:interrupt:v-9', 'root:interrupt:v-9']);
  });
});

describe('a spoken request left in the input box of the face conversation', () => {
  function placing(name: string, placed: string[], canPlace: boolean): Brain {
    return {
      ...recordingBrain(name, []).brain,
      canPlace: () => canPlace,
      place: (draft) => {
        placed.push(`${name}:${draft.text}`);
        return Promise.resolve('placed');
      },
    };
  }

  function faces({ shopTypes, rootTypes }: { shopTypes: boolean; rootTypes: boolean }) {
    const placed: string[] = [];
    const brainFor = createFaceBrains({
      root: placing('root', placed, rootTypes),
      projectOf: (folder) => (folder === SHOP ? placing('shop', placed, shopTypes) : null),
      projects: { listen: () => () => undefined, interrupt: () => undefined },
      language: () => 'pt-BR',
    });
    return {
      placed,
      shop: brainFor({ folder: () => SHOP, front: () => true }),
      blog: brainFor({ folder: () => BLOG, front: () => false }),
    };
  }

  const images = [{ path: '/data/pasted-images/a.png', mediaType: 'image/png' as const }];

  it('goes to the project conversation of the face folder with the image paths, or else to the root', async () => {
    const { placed, shop, blog } = faces({ shopTypes: true, rootTypes: true });
    expect(await shop.place?.({ draftId: 'd-1', text: 'oi', images })).toBe('placed');
    expect(await blog.place?.({ draftId: 'd-2', text: 'oi' })).toBe('placed');
    expect(placed).toEqual(['shop:oi /data/pasted-images/a.png', 'root:oi']);
  });

  it('a face with a project conversation that cannot be typed into cannot place, even when the root could', () => {
    const { placed, shop, blog } = faces({ shopTypes: false, rootTypes: true });
    expect(shop.canPlace?.()).toBe(false);
    expect(blog.canPlace?.()).toBe(true);
    const none = faces({ shopTypes: true, rootTypes: false });
    expect(none.shop.canPlace?.()).toBe(true);
    expect(none.blog.canPlace?.()).toBe(false);
    expect(placed).toEqual([]);
  });
});
