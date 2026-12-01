import type { ProjectConversation, ProjectSession } from '@crowd-control/protocol';
import type { ProjectConversationChoice } from './project-conversation-choice.ts';

const SCRIPTED_SESSIONS: readonly ProjectSession[] = [
  {
    sessionId: 'scripted-vscode',
    title: 'Ajustar o checkout',
    lastActivityAt: '2026-11-29T10:00:00.000Z',
    place: 'vscode',
  },
  {
    sessionId: 'scripted-elsewhere',
    title: 'Revisar o PR 12',
    lastActivityAt: '2026-11-29T09:00:00.000Z',
    place: 'elsewhere',
  },
  {
    sessionId: 'scripted-history',
    title: 'Migração do banco',
    lastActivityAt: '2026-11-28T18:00:00.000Z',
    place: 'history',
  },
];
const SCRIPTED_TERMINAL = 'scripted-terminal';
const SCRIPTED_SEEN = { model: 'sonnet', effort: 'high', permissionMode: 'auto' } as const;

function optionsControlOf(place: ProjectSession['place'] | undefined) {
  if (place === 'vscode') return 'typed' as const;
  if (place === 'elsewhere') return 'read_only' as const;
  return 'restart' as const;
}

export interface ScriptedProjectConversations extends ProjectConversationChoice {
  modeSeen: (permissionMode: string) => boolean;
}

export function createScriptedProjectConversations(
  setProjectConversation: (conversation: ProjectConversation | null) => void,
): ScriptedProjectConversations {
  let attached: ProjectConversation | null = null;
  return {
    list: (folder) => ({ folder, attached, sessions: [...SCRIPTED_SESSIONS] }),
    attach: (folder, { sessionId }) => {
      const session = SCRIPTED_SESSIONS.find((each) => each.sessionId === sessionId);
      const running = session?.place === 'vscode' || session?.place === 'elsewhere';
      attached = {
        folder,
        sessionId,
        terminalId: session?.place === 'elsewhere' ? null : SCRIPTED_TERMINAL,
        origin: running ? 'running' : 'opened',
        title: session?.title ?? null,
        canType: session?.place !== 'elsewhere',
        ...(running ? SCRIPTED_SEEN : {}),
        optionsControl: optionsControlOf(session?.place),
      };
      setProjectConversation(attached);
      if (running) return Promise.resolve({ opened: null });
      return Promise.resolve({
        opened: {
          terminalId: SCRIPTED_TERMINAL,
          inVsCode: sessionId === null,
          command: `claude --resume ${sessionId ?? 'new'}`,
        },
      });
    },
    detach: () => {
      if (attached === null) return false;
      attached = null;
      setProjectConversation(null);
      return true;
    },
    modeSeen: (permissionMode) => {
      if (attached === null) return false;
      attached = { ...attached, permissionMode };
      setProjectConversation(attached);
      return true;
    },
  };
}
