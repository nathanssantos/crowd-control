import { loopName, loopsInOrder, loopStatus, type LoopStatusKind } from '@crowd-control/core';
import type { WorkspaceState } from '@crowd-control/core';
import type { LoopQuestion, LoopSummary, Project } from '@crowd-control/protocol';
import { lookUp, sentences, type Warner } from './labels.ts';
import { PlaceGroups, placeOfProject } from './places.ts';
import type { ViewNode } from './view-node.ts';

export interface ProjectLoops {
  project: Project;
  loops: LoopSummary[];
  questions: Record<string, LoopQuestion[]>;
}

const LOOP_STATES: Readonly<Record<LoopStatusKind, string>> = {
  waiting: 'Espera você',
  running: 'Rodando',
  stalled: 'Rodando, sem notícia',
  paused: 'Pausado',
  done: 'Concluído',
  planned: 'Planejado',
  none: 'Sem estado',
  other: 'Outro estado',
};

const LOOP_ICONS: Readonly<Record<LoopStatusKind, string>> = {
  waiting: 'bell-dot',
  running: 'sync~spin',
  stalled: 'warning',
  paused: 'debug-pause',
  done: 'pass',
  planned: 'calendar',
  none: 'circle-outline',
  other: 'circle-outline',
};

export interface NodeContext {
  now: Date;
  log: Warner;
}

export function loopsNodes(entries: readonly ProjectLoops[], context: NodeContext): ViewNode[] {
  const groups = new PlaceGroups();
  for (const { project, loops, questions } of entries) {
    for (const loop of loopsInOrder(loops, context.now)) {
      groups.add(
        placeOfProject(project),
        loopNode({ project, loop, questions: questions[loop.scope] ?? [] }, context),
      );
    }
  }
  return groups.nodes((count) => (count === 1 ? '1 loop' : `${String(count)} loops`));
}

interface LoopOfProject {
  project: Project;
  loop: LoopSummary;
  questions: LoopQuestion[];
}

function loopNode(entry: LoopOfProject, context: NodeContext): ViewNode {
  const { project, loop, questions } = entry;
  const { now, log } = context;
  const status = loopStatus(loop, now);
  const state = lookUp({
    labels: LOOP_STATES,
    value: status.kind,
    fallback: LOOP_STATES.other,
    log,
  });
  const name = loopName(loop);
  const mode = `modo ${loop.mode}`;
  const asked = questions.length === 1 ? '1 pergunta' : `${String(questions.length)} perguntas`;
  return {
    id: `loop:${project.id}:${loop.scope}`,
    label: name,
    description: [state, mode].join(' · '),
    tooltip: [name, `${state} · ${mode}`, loop.status ?? '', loop.scope].join('\n'),
    accessibleLabel: sentences([name, state, mode, ...(questions.length > 0 ? [asked] : [])]),
    icon: lookUp({ labels: LOOP_ICONS, value: status.kind, fallback: LOOP_ICONS.other, log }),
    action: {
      kind: 'open_screen',
      screen: { kind: 'loop', projectId: project.id, scope: loop.scope },
    },
    children: questions.map((question, index) => ({
      id: `loop:${project.id}:${loop.scope}:question:${String(index)}`,
      label: question.text,
      description: question.blocking ? 'trava o loop' : '',
      tooltip: question.text,
      accessibleLabel: sentences([
        `Pergunta: ${question.text}`,
        ...(question.blocking ? ['Trava o loop'] : []),
      ]),
      icon: 'question',
      action: {
        kind: 'open_screen',
        screen: { kind: 'loop', projectId: project.id, scope: loop.scope },
      },
      children: [],
    })),
  };
}

export function loopsRefreshKey(workspace: Pick<WorkspaceState, 'projects' | 'pendings'>): string {
  const projects = Object.keys(workspace.projects).sort();
  const loopPendings = projects.flatMap((projectId) =>
    (workspace.pendings[projectId] ?? [])
      .filter((pending) => pending.source === 'loops')
      .map((pending) => `${pending.id}:${pending.kind}:${pending.detail ?? ''}`),
  );
  return JSON.stringify([projects, loopPendings]);
}
