import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { emptyWorkspace } from '@crowd-control/core';
import { DEFAULT_ENGINE_PROFILES } from '@crowd-control/protocol';
import { createPanelStore } from '../../store/panelStore.ts';
import { agentSpawned, toolFinished, toolStarted, transcriptOf } from '../../testing/events.ts';
import { envelopes, shopStarted } from '../../testing/fixtures.ts';
import { renderWithPanel } from '../../testing/renderWithPanel.tsx';
import { SessionPanel, type SessionPanelTab } from './SessionPanel.tsx';

function task(id: string, subject: string) {
  return [
    toolStarted(`create-${id}`, 'TaskCreate', { subject, description: '' }),
    toolFinished(`create-${id}`, '', { structured: { task: { id, subject } } }),
  ];
}

function taskUpdate(id: string, input: Record<string, unknown>) {
  return [toolStarted(id, 'TaskUpdate', input), toolFinished(id, '')];
}

function renderPanel(tab: SessionPanelTab, ...events: Parameters<typeof transcriptOf>[0]) {
  const onTabChange = vi.fn<(tab: SessionPanelTab) => void>();
  renderWithPanel(
    <SessionPanel transcript={transcriptOf(events)} tab={tab} onTabChange={onTabChange} />,
  );
  return { onTabChange, panel: screen.getByRole('tabpanel') };
}

describe('steps of a session', () => {
  it('without a task list the tab explains when steps appear', () => {
    const { panel } = renderPanel('steps');
    expect(within(panel).getByText('Nenhum passo ainda')).toBeInTheDocument();
    expect(
      within(panel).getByText('Os passos aparecem quando o agente planeja o trabalho em lista.'),
    ).toBeInTheDocument();
  });

  it('each step shows its status in text', () => {
    const { panel } = renderPanel(
      'steps',
      ...task('1', 'Leave draft'),
      ...task('2', 'Ask approval'),
      ...task('3', 'Merge'),
      ...taskUpdate('u1', { taskId: '1', status: 'completed' }),
      ...taskUpdate('u2', { taskId: '2', status: 'in_progress' }),
      ...taskUpdate('u3', { taskId: '3', addBlockedBy: ['2'] }),
    );
    const [first, second, third] = within(panel).getAllByRole('listitem');
    expect(first).toHaveTextContent('Leave draft');
    expect(first).toHaveTextContent('Concluído');
    expect(second).toHaveTextContent('Em andamento');
    expect(third).toHaveTextContent('Pendente');
  });

  it('a pending step without open dependency is marked as able to start', () => {
    const { panel } = renderPanel('steps', ...task('1', 'Leave draft'));
    expect(within(panel).getByRole('listitem')).toHaveTextContent('Pode começar');
  });

  it('a step that waits for another says which one and is not marked as able to start', () => {
    const { panel } = renderPanel(
      'steps',
      ...task('1', 'Leave draft'),
      ...task('2', 'Merge'),
      ...taskUpdate('u1', { taskId: '2', addBlockedBy: ['1'] }),
    );
    const blocked = within(panel).getAllByRole('listitem')[1];
    expect(blocked).toHaveTextContent('Espera Leave draft');
    expect(blocked).not.toHaveTextContent('Pode começar');
  });

  it('a step stops waiting once what it waits for completes', () => {
    const { panel } = renderPanel(
      'steps',
      ...task('1', 'Leave draft'),
      ...task('2', 'Merge'),
      ...taskUpdate('u1', { taskId: '2', addBlockedBy: ['1'] }),
      ...taskUpdate('u2', { taskId: '1', status: 'completed' }),
    );
    const unblocked = within(panel).getAllByRole('listitem')[1];
    expect(unblocked).not.toHaveTextContent('Espera Leave draft');
    expect(unblocked).toHaveTextContent('Pode começar');
  });
});

describe('agents of a session', () => {
  it('without subagents the tab says so', () => {
    const { panel } = renderPanel('agents');
    expect(within(panel).getByText('Nenhum subagente ainda')).toBeInTheDocument();
  });

  it('a subagent spawned by another appears inside it', () => {
    const { panel } = renderPanel(
      'agents',
      toolStarted('ta', 'Agent', {}),
      agentSpawned('parent', 'ta'),
      toolStarted('tb', 'Agent', {}, 'ta'),
      agentSpawned('child', 'tb', 'parent'),
    );
    const roots = within(panel).getAllByRole('list')[0];
    if (!roots) throw new Error('the agents tab rendered no list');
    const parentBranch = within(roots).getAllByRole('listitem')[0];
    if (!parentBranch) throw new Error('the agents tab rendered no branch');
    expect(within(parentBranch).getByText('work of parent')).toBeInTheDocument();
    expect(within(within(parentBranch).getByRole('list')).getByText('work of child')).toBeVisible();
  });

  it('a subagent shows name, model, tokens, tool uses, last tool and summary', () => {
    const { panel } = renderPanel(
      'agents',
      toolStarted('ta', 'Agent', {}),
      agentSpawned('ag1', 'ta'),
      {
        type: 'agent.progress',
        payload: {
          sessionId: 's1',
          agentId: 'ag1',
          totalTokens: 15200,
          toolUses: 3,
          durationMs: 21000,
          lastToolName: 'Bash',
          summary: null,
        },
      },
      {
        type: 'agent.finished',
        payload: { sessionId: 's1', agentId: 'ag1', status: 'completed', summary: 'All closed.' },
      },
    );
    expect(panel).toHaveTextContent('code-review 1');
    expect(panel).toHaveTextContent('model-x');
    expect(panel).not.toHaveTextContent('esforço');
    expect(panel).toHaveTextContent('Tokens:15,2 mil');
    expect(panel).toHaveTextContent('Ferramentas usadas:3');
    expect(panel).toHaveTextContent('Última ferramenta:Bash');
    expect(panel).toHaveTextContent('Duração:21 s');
    expect(panel).toHaveTextContent('All closed.');
    expect(within(panel).getByText('Concluído')).toBeInTheDocument();
  });
});

describe('level the project agent chose for a subagent', () => {
  function spawnedOn(effort: string | null) {
    return {
      type: 'agent.spawned' as const,
      payload: {
        sessionId: 's1',
        agentId: 'ag1',
        toolUseId: 'ta',
        parentAgentId: null,
        name: 'checker',
        description: 'work of checker',
        agentType: 'general-purpose',
        taskType: 'local_agent',
        requestedModel: 'opus',
        requestedEffort: effort,
        background: false,
      },
    };
  }

  it('a subagent on the effort of the simple profile is tagged as simple', () => {
    const { panel } = renderPanel('agents', toolStarted('ta', 'Agent', {}), spawnedOn('medium'));
    expect(within(panel).getByText('simples')).toBeInTheDocument();
    expect(within(panel).queryByText('complexa')).toBeNull();
  });

  it('a subagent on the effort of the complex profile is tagged as complex', () => {
    const { panel } = renderPanel(
      'agents',
      toolStarted('ta', 'Agent', {}),
      spawnedOn(DEFAULT_ENGINE_PROFILES.complex.effort),
    );
    expect(within(panel).getByText('complexa')).toBeInTheDocument();
  });

  it('a subagent that matches neither profile has no tag', () => {
    const { panel } = renderPanel('agents', toolStarted('ta', 'Agent', {}), spawnedOn('low'));
    expect(within(panel).queryByText('simples')).toBeNull();
    expect(within(panel).queryByText('complexa')).toBeNull();
  });
});

describe('deliverables of a session', () => {
  it('without deliverables the tab says so', () => {
    const { panel } = renderPanel('deliverables');
    expect(within(panel).getByText('Nenhum entregável ainda')).toBeInTheDocument();
  });

  it('an opened review links out in a new tab without leaking the opener', () => {
    const { panel } = renderPanel(
      'deliverables',
      toolStarted('t1', 'Bash', { command: 'gh pr create --fill' }),
      toolFinished('t1', 'https://example.test/shop/pull/12'),
    );
    expect(within(panel).getByText('Revisão')).toBeInTheDocument();
    const link = within(panel).getByRole('link', { name: /example\.test\/shop\/pull\/12/ });
    expect(link).toHaveAttribute('href', 'https://example.test/shop/pull/12');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', 'noopener noreferrer');
  });

  it('a published page shows its title', () => {
    const { panel } = renderPanel(
      'deliverables',
      toolStarted('t1', 'Artifact', { file_path: 'report.html' }),
      toolFinished('t1', 'published', {
        structured: { url: 'https://example.test/artifact/1', title: 'Delivery report' },
      }),
    );
    expect(within(panel).getByText('Página')).toBeInTheDocument();
    expect(within(panel).getByText('Delivery report')).toBeInTheDocument();
  });

  it('a deliverable whose address is not a web address is shown as text', () => {
    const { panel } = renderPanel(
      'deliverables',
      toolStarted('t1', 'Artifact', { file_path: 'report.html' }),
      toolFinished('t1', 'published', {
        structured: { url: 'javascript:alert(1)', title: 'Report' },
      }),
    );
    expect(within(panel).queryByRole('link')).toBeNull();
    expect(within(panel).getByText('javascript:alert(1)')).toBeInTheDocument();
  });
});

describe('details of a session', () => {
  it('before the session starts the tab says that details will come', () => {
    const { panel } = renderPanel('details');
    expect(within(panel).getByText('Sem detalhes ainda')).toBeInTheDocument();
  });

  it('the details list what Claude Code reported when the session started', () => {
    const { panel } = renderPanel('details', {
      type: 'session.initialized',
      payload: {
        sessionId: 's1',
        claudeSessionId: 'c1',
        claudeCodeVersion: '9.9.9',
        model: 'model-x',
        effort: 'high',
        permissionMode: 'default',
        cwd: '/repos/shop',
        authentication: 'none',
        skills: ['deliver'],
        slashCommands: ['/compact'],
        agents: [],
        mcpServers: [{ name: 'board', status: 'connected' }],
      },
    });
    expect(panel).toHaveTextContent('9.9.9');
    expect(panel).toHaveTextContent('Login do Claude');
    expect(panel).toHaveTextContent('model-x');
    expect(panel).toHaveTextContent('high');
    expect(panel).toHaveTextContent('/repos/shop');
    expect(panel).toHaveTextContent('deliver');
    expect(panel).toHaveTextContent('/compact');
    expect(panel).toHaveTextContent('board');
    expect(panel).toHaveTextContent('connected');
    expect(within(panel).getByText('Nenhum')).toBeInTheDocument();
  });

  function initializedWithoutEffort(model: string) {
    return {
      type: 'session.initialized' as const,
      payload: {
        sessionId: 's1',
        claudeSessionId: 'c1',
        claudeCodeVersion: '9.9.9',
        model,
        effort: null,
        permissionMode: 'default',
        cwd: '/repos/shop',
        authentication: 'none',
        skills: [],
        slashCommands: [],
        agents: [],
        mcpServers: [],
      },
    };
  }

  it('an effort nobody reported or asked for has no row', () => {
    const { panel } = renderPanel('details', initializedWithoutEffort('model-x'));
    expect(within(panel).getByText('Modelo')).toBeInTheDocument();
    expect(within(panel).queryByText('Esforço')).toBeNull();
  });

  it('a model the engine lists without effort levels says that it uses none', () => {
    const { panel } = renderPanel('details', initializedWithoutEffort('model-x'), {
      type: 'session.capabilities',
      payload: {
        sessionId: 's1',
        models: [{ value: 'model-x', displayName: 'X', description: '', effortLevels: [] }],
        agentTypes: [],
      },
    });
    expect(within(panel).getByText('Esforço')).toBeInTheDocument();
    expect(panel).toHaveTextContent('O modelo não usa nível de esforço');
  });

  it('an effort that was asked for and not yet reported is shown as not confirmed', () => {
    const asked = [
      ...shopStarted,
      {
        type: 'session.engine_chosen' as const,
        payload: {
          sessionId: 's1',
          profile: 'complex' as const,
          model: 'opus',
          effort: 'xhigh' as const,
        },
      },
      initializedWithoutEffort('model-x'),
    ];
    const store = createPanelStore();
    store.getState().seedWorkspace(emptyWorkspace());
    for (const event of envelopes(asked)) store.getState().applyEvent(event);
    renderWithPanel(
      <SessionPanel transcript={transcriptOf(asked)} tab="details" onTabChange={vi.fn()} />,
      { store },
    );
    expect(screen.getByRole('tabpanel')).toHaveTextContent('xhigh (previsto)');
  });
});

describe('instructions the engine loaded', () => {
  const started = {
    type: 'session.initialized' as const,
    payload: {
      sessionId: 's1',
      claudeSessionId: 'c1',
      claudeCodeVersion: '9.9.9',
      model: 'model-x',
      effort: 'high',
      permissionMode: 'default',
      cwd: '/Users/dev/repos/shop',
      authentication: 'none',
      skills: [],
      slashCommands: [],
      agents: [],
      mcpServers: [],
    },
  };

  function loaded(path: string, scope: 'user' | 'project' | 'local' | 'managed') {
    return {
      type: 'session.instructions_loaded' as const,
      payload: { sessionId: 's1', instruction: { path, scope, reason: 'session_start' } },
    };
  }

  it('says they are the same the terminal reads, and that none arrived yet', () => {
    const { panel } = renderPanel('details', started);
    expect(within(panel).getByText('Instruções carregadas')).toBeInTheDocument();
    expect(
      within(panel).getByText('São as mesmas instruções que o Claude Code lê no terminal.'),
    ).toBeInTheDocument();
    expect(within(panel).getByText('Nenhuma instrução carregada ainda.')).toBeInTheDocument();
  });

  it('each file is shown from the project or from the home folder, with its scope', () => {
    const { panel } = renderPanel(
      'details',
      started,
      loaded('/Users/dev/.claude/CLAUDE.md', 'user'),
      loaded('/Users/dev/repos/shop/CLAUDE.md', 'project'),
      loaded('/Users/dev/repos/shop/CLAUDE.local.md', 'local'),
      loaded('/etc/claude/managed.md', 'managed'),
    );
    const rows = within(panel)
      .getByText('~/.claude/CLAUDE.md')
      .closest('ul')
      ?.querySelectorAll('li');
    expect([...(rows ?? [])].map((row) => row.lastElementChild?.textContent)).toEqual([
      'do usuário',
      'do projeto',
      'local',
      'gerenciada',
    ]);
    expect(within(panel).getByText('CLAUDE.local.md')).toBeInTheDocument();
    expect(within(panel).queryByText('Nenhuma instrução carregada ainda.')).toBeNull();
  });

  it('the whole path of a file is one hover away', async () => {
    const { panel } = renderPanel(
      'details',
      started,
      loaded('/Users/dev/.claude/CLAUDE.md', 'user'),
    );
    await userEvent.setup().hover(within(panel).getByText('~/.claude/CLAUDE.md'));
    expect(
      await screen.findByRole('tooltip', { name: '/Users/dev/.claude/CLAUDE.md' }),
    ).toBeInTheDocument();
  });
});

describe('agent types of the project', () => {
  const initialized = {
    type: 'session.initialized' as const,
    payload: {
      sessionId: 's1',
      claudeSessionId: 'c1',
      claudeCodeVersion: '9.9.9',
      model: 'model-x',
      effort: 'high',
      permissionMode: 'default',
      cwd: '/repos/shop',
      authentication: 'none',
      skills: [],
      slashCommands: [],
      agents: [],
      mcpServers: [],
    },
  };

  it('lists each type with its description and the model its file sets', () => {
    const { panel } = renderPanel('details', initialized, {
      type: 'session.capabilities',
      payload: {
        sessionId: 's1',
        models: [],
        agentTypes: [
          { name: 'code-review', description: 'Reviews a diff.', model: 'haiku' },
          { name: 'general-purpose', description: '', model: null },
        ],
      },
    });
    expect(within(panel).getByText('Tipos de agente do projeto')).toBeInTheDocument();
    expect(
      within(panel).getByText(
        'O modelo e o esforço de cada tipo de agente vêm do arquivo dele em .claude/agents.',
      ),
    ).toBeInTheDocument();
    const reviewer = within(panel).getByText('code-review').closest('li');
    expect(reviewer).toHaveTextContent('haiku');
    expect(reviewer).toHaveTextContent('Reviews a diff.');
    expect(within(panel).getByText('general-purpose').closest('li')).toHaveTextContent(
      'herda do agente principal',
    );
  });

  it('before the engine reports its agent types the list is not shown', () => {
    const { panel } = renderPanel('details', initialized);
    expect(within(panel).queryByText('Tipos de agente do projeto')).toBeNull();
  });
});

describe('tabs of the session panel', () => {
  it('choosing a tab tells the page which one to show', async () => {
    const { onTabChange } = renderPanel('steps');
    await userEvent.setup().click(screen.getByRole('tab', { name: 'Entregáveis' }));
    expect(onTabChange).toHaveBeenCalledWith('deliverables');
  });
});
