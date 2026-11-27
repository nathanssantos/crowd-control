import { basename } from 'node:path';
import type { WorkspaceState } from '@crowd-control/core';
import type { Project, TerminalSession } from '@crowd-control/protocol';
import { sentences } from './labels.ts';
import { byLabel, type ViewNode } from './view-node.ts';

export interface Place {
  id: string;
  name: string;
  path: string;
  isProject: boolean;
}

export function placeOfSession(
  session: Pick<TerminalSession, 'projectId' | 'directory'>,
  workspace: Pick<WorkspaceState, 'projects'>,
): Place {
  const project = session.projectId === null ? undefined : workspace.projects[session.projectId];
  if (project) return placeOfProject(project);
  return {
    id: `folder:${session.directory}`,
    name: basename(session.directory) || session.directory,
    path: session.directory,
    isProject: false,
  };
}

export function placeOfProject(project: Pick<Project, 'id' | 'name' | 'path'>): Place {
  return { id: `project:${project.id}`, name: project.name, path: project.path, isProject: true };
}

export class PlaceGroups {
  private readonly groups = new Map<string, { place: Place; children: ViewNode[] }>();

  add(place: Place, child: ViewNode): void {
    const group = this.groups.get(place.id) ?? { place, children: [] };
    group.children.push(child);
    this.groups.set(place.id, group);
  }

  nodes(describe: (count: number) => string): ViewNode[] {
    return [...this.groups.values()]
      .map(({ place, children }): ViewNode => {
        const description = describe(children.length);
        return {
          id: place.id,
          label: place.name,
          description,
          tooltip: place.path,
          accessibleLabel: sentences([place.name, description]),
          icon: place.isProject ? 'repo' : 'folder',
          children,
        };
      })
      .sort(byLabel);
  }
}
