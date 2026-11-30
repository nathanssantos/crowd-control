import {
  type AssistantRuntime,
  createSharedVoice,
  type MicrophoneHandOver,
  type SharedVoice,
  type VoicePipeline,
} from '@crowd-control/assistant-runtime';
import type { ProjectVoice } from '@crowd-control/protocol';
import { sameFolder } from '../assistant-brain/project-conversation.ts';

export interface FaceLink {
  id: string;
  folder: () => string | null;
  front: () => boolean;
}

export interface WindowFace {
  id: string;
  folder: string | null;
  runtime: AssistantRuntime;
  projectVoice: ProjectVoice | null;
}

export interface FaceRuntimeParts {
  link: FaceLink;
  voice: VoicePipeline | null;
  ownsMicrophone: boolean;
}

export interface WindowFacesOptions {
  voice: VoicePipeline | null;
  createRuntime: (parts: FaceRuntimeParts) => AssistantRuntime;
}

export interface FrontChange {
  face: WindowFace;
  moved: boolean;
}

export interface WindowFaces {
  front: () => WindowFace;
  all: () => WindowFace[];
  find: (folder: string) => WindowFace | null;
  bringToFront: (folder: string) => FrontChange;
  placeBehind: (folder: string) => WindowFace;
  start: () => void;
  stop: () => void;
}

interface Faces {
  options: WindowFacesOptions;
  shared: SharedVoice | null;
  faces: WindowFace[];
  front: WindowFace;
  started: boolean;
  made: number;
}

const FACE_ID_PREFIX = 'face';

function makeFace(
  state: Omit<Faces, 'front'> & { front: WindowFace | null },
  { folder, ownsMicrophone }: { folder: string | null; ownsMicrophone: boolean },
): WindowFace {
  state.made += 1;
  const id = `${FACE_ID_PREFIX}-${String(state.made)}`;
  const face = { id, folder, projectVoice: null } as WindowFace;
  const link: FaceLink = {
    id,
    folder: () => face.folder,
    front: () => state.front === face,
  };
  face.runtime = state.options.createRuntime({
    link,
    voice: state.shared?.lane(id) ?? null,
    ownsMicrophone,
  });
  state.faces.push(face);
  return face;
}

function handTheMicrophone(state: Faces, { from, to }: { from: WindowFace; to: WindowFace }): void {
  const handOver: MicrophoneHandOver = from.runtime.yieldMicrophone();
  state.shared?.giveMicrophoneTo(to.id);
  state.front = to;
  to.runtime.takeMicrophone(handOver);
}

function faceOf(state: Faces, folder: string): WindowFace | null {
  return (
    state.faces.find((face) => face.folder !== null && sameFolder(face.folder, folder)) ?? null
  );
}

function placeBehind(state: Faces, folder: string): WindowFace {
  const found = faceOf(state, folder);
  if (found !== null) return found;
  const face = makeFace(state, { folder, ownsMicrophone: false });
  if (state.started) face.runtime.start();
  return face;
}

function bringToFront(state: Faces, folder: string): FrontChange {
  if (faceOf(state, folder) === null && state.front.folder === null) {
    state.front.folder = folder;
    return { face: state.front, moved: true };
  }
  const face = placeBehind(state, folder);
  if (face === state.front) return { face, moved: false };
  handTheMicrophone(state, { from: state.front, to: face });
  return { face, moved: true };
}

export function createWindowFaces(options: WindowFacesOptions): WindowFaces {
  const firstId = `${FACE_ID_PREFIX}-1`;
  const building: Omit<Faces, 'front'> & { front: WindowFace | null } = {
    options,
    shared:
      options.voice === null ? null : createSharedVoice(options.voice, { firstOwner: firstId }),
    faces: [],
    front: null,
    started: false,
    made: 0,
  };
  building.front = makeFace(building, { folder: null, ownsMicrophone: true });
  const state = building as Faces;
  return {
    front: () => state.front,
    all: () => [...state.faces],
    find: (folder) => faceOf(state, folder),
    bringToFront: (folder) => bringToFront(state, folder),
    placeBehind: (folder) => placeBehind(state, folder),
    start: () => {
      state.started = true;
      for (const face of state.faces) face.runtime.start();
    },
    stop: () => {
      state.started = false;
      for (const face of state.faces) face.runtime.dispose();
    },
  };
}
