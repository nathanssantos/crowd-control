import type { Brain, BrainDraft, PlaceOutcome } from '@crowd-control/assistant-runtime';
import type { AssistantCommand, AttachedImage, ProjectConversation } from '@crowd-control/protocol';
import { attachingImages, textWithImagePaths } from '../assistant-brain/turn-images.ts';
import type { WorkspaceManager } from '../workspace-manager.ts';
import { type AttachOutcome, createAttachedImages } from './attached-images.ts';
import type { FaceLink, WindowFace, WindowFaces } from './window-faces.ts';

export interface FaceAttachments {
  attach: (bytes: Buffer, folder?: string) => AttachOutcome;
  remove: (imageId: string, folder?: string) => boolean;
  brainFor: (brainFor: (link: FaceLink) => Brain | null) => (link: FaceLink) => Brain | null;
  clear: () => void;
}

export interface FaceAttachmentsOptions {
  directory: string | null;
  newId: () => string;
  after: (delayMs: number, task: () => void) => () => void;
  manager: Pick<WorkspaceManager, 'recordAssistantEvent'>;
  faces: () => WindowFaces;
}

function faceOf(faces: WindowFaces, folder: string | undefined): WindowFace | null {
  return folder === undefined ? faces.front() : faces.find(folder);
}

function takesImages(face: WindowFace): boolean {
  return face.runtime.status().projectConversation?.canType !== false;
}

function recordChange(
  options: FaceAttachmentsOptions,
  { faceId, attachments }: { faceId: string; attachments: AttachedImage[] },
): void {
  const face = options
    .faces()
    .all()
    .find((each) => each.id === faceId);
  const folder = face?.folder ?? null;
  options.manager.recordAssistantEvent({
    type: 'assistant.attachments_changed',
    payload: { attachments, ...(folder === null ? {} : { folder }) },
  });
}

export function createFaceAttachments(options: FaceAttachmentsOptions): FaceAttachments {
  const { directory } = options;
  if (directory === null) {
    return {
      attach: () => ({ refused: 'unavailable' }),
      remove: () => false,
      brainFor: (brainFor) => brainFor,
      clear: () => undefined,
    };
  }
  const images = createAttachedImages({
    directory,
    newId: options.newId,
    after: options.after,
    changed: (faceId, attachments) => {
      recordChange(options, { faceId, attachments });
    },
  });
  return {
    attach: (bytes, folder) => {
      const face = faceOf(options.faces(), folder);
      if (face === null || !takesImages(face)) return { refused: 'not_here' };
      return images.attach(face.id, bytes);
    },
    remove: (imageId, folder) => {
      const face = faceOf(options.faces(), folder);
      return face !== null && images.remove(face.id, imageId);
    },
    brainFor: (brainFor) => (link) => {
      const brain = brainFor(link);
      return brain === null ? null : attachingImages(brain, () => images.take(link.id));
    },
    clear: () => {
      images.clear();
    },
  };
}

export function typingIntoScriptedSessions(
  brain: Brain,
  parts: {
    conversation: () => ProjectConversation | null;
    requestCommand: (command: AssistantCommand) => void;
  },
): Brain {
  const typedSession = () => {
    const attached = parts.conversation();
    return attached?.canType === true ? attached.sessionId : null;
  };
  return {
    ...brain,
    send: (turn) => {
      const sessionId = typedSession();
      if (sessionId !== null && turn.answersNotice === undefined) {
        parts.requestCommand({
          kind: 'type_into_session',
          sessionId,
          text: textWithImagePaths(turn),
        });
      }
      brain.send(turn);
    },
    canPlace: () => typedSession() !== null,
    place: (draft: BrainDraft): Promise<PlaceOutcome> => {
      const sessionId = typedSession();
      if (sessionId === null) return Promise.resolve('failed');
      parts.requestCommand({
        kind: 'type_into_session',
        sessionId,
        text: textWithImagePaths(draft),
        submit: false,
      });
      return Promise.resolve('placed');
    },
  };
}
