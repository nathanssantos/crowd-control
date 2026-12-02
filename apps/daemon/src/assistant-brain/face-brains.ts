import type { SpeechLanguage } from '@crowd-control/assistant-gate';
import {
  type Brain,
  type BrainDraft,
  createBrainRouting,
  type RoutedFace,
} from '@crowd-control/assistant-runtime';
import { type FolderListener, sameFolder } from './project-conversation.ts';
import { spokenByTheRoot } from './synced-brain.ts';
import { draftWithImagePaths, typedWithImagePaths } from './turn-images.ts';

export interface FaceOfWindow extends RoutedFace {
  folder: () => string | null;
}

export interface FaceBrainsParts {
  root: Brain;
  projectOf: (folder: string) => Brain | null;
  projects: {
    listen: (listener: FolderListener) => () => void;
    interrupt: (turnId: string) => void;
  };
  language: () => SpeechLanguage;
}

function placingFor({
  routed,
  project,
}: {
  routed: Brain;
  project: () => Brain | null;
}): Required<Pick<Brain, 'canPlace' | 'place'>> {
  return {
    canPlace: () => (project() ?? routed).canPlace?.() === true,
    place: (draft: BrainDraft) => {
      const attached = project();
      if (attached?.place !== undefined) return attached.place(draftWithImagePaths(draft));
      if (attached === null && routed.place !== undefined) return routed.place(draft);
      return Promise.resolve('failed');
    },
  };
}

export function createFaceBrains(parts: FaceBrainsParts): (face: FaceOfWindow) => Brain {
  const routing = createBrainRouting(parts.root);
  return (face) => {
    const routed = routing.brainFor(face);
    const project = () => {
      const folder = face.folder();
      return folder === null ? null : parts.projectOf(folder);
    };
    const ownFolder = (folder: string) => {
      const own = face.folder();
      return own !== null && sameFolder(own, folder);
    };
    return {
      listen: (listener) => {
        const leaveRoot = routed.listen(
          spokenByTheRoot(listener, {
            attached: () => project() !== null,
            language: parts.language,
          }),
        );
        const leaveProjects = parts.projects.listen((event, folder) => {
          if (ownFolder(folder)) listener(event);
        });
        return () => {
          leaveRoot();
          leaveProjects();
        };
      },
      send: (turn) => {
        const attached = project();
        if (attached !== null && turn.answersNotice === undefined) {
          attached.send(typedWithImagePaths(turn));
        } else routed.send(turn);
      },
      interrupt: (turnId) => {
        parts.projects.interrupt(turnId);
        routed.interrupt(turnId);
      },
      ...placingFor({ routed, project }),
    };
  };
}
