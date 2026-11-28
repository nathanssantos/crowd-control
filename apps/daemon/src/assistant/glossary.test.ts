import { emptyWorkspace, type WorkspaceState } from '@crowd-control/core';
import type { TerminalSession } from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { DEVELOPMENT_TERMS, dictationGlossary } from './glossary.ts';

const AT = '2026-11-28T12:00:00.000Z';

function workspaceWith(session: Partial<TerminalSession>): WorkspaceState {
  return {
    ...emptyWorkspace(),
    projects: {
      p1: { id: 'p1', name: 'loja', path: '/dev/loja', createdAt: AT },
      p2: { id: 'p2', name: 'caixa', path: '/dev/caixa', createdAt: AT },
    },
    terminals: {
      s1: {
        id: 's1',
        projectId: 'p1',
        directory: '/dev/loja-api',
        title: 'Corrige o total',
        state: 'idle',
        waiting: null,
        subagents: [],
        lastActivityAt: AT,
        ...session,
      } as TerminalSession,
    },
  };
}

describe('the glossary of a dictation', () => {
  it('carries the project of the session, its folder, its title, the other projects and the code terms', () => {
    expect(dictationGlossary(workspaceWith({}), 's1')).toEqual([
      'loja',
      'loja-api',
      'Corrige o total',
      'caixa',
      ...DEVELOPMENT_TERMS,
    ]);
  });

  it('a session out of the projects, with no title, still gets its folder and the code terms', () => {
    const glossary = dictationGlossary(workspaceWith({ projectId: null, title: null }), 's1');
    expect(glossary.slice(0, 3)).toEqual(['loja-api', 'loja', 'caixa']);
  });

  it('a session it does not know gets the projects and the code terms', () => {
    expect(dictationGlossary(workspaceWith({}), 'other')).toEqual([
      'loja',
      'caixa',
      ...DEVELOPMENT_TERMS,
    ]);
  });
});
