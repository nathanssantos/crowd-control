import { useParams } from 'react-router';
import { usePanelStore } from '../../panelContext.ts';

export interface RouteProject {
  id: string;
  name: string;
}

export function useRouteProject(): RouteProject | null {
  const { projectId } = useParams();
  const name = usePanelStore((state) =>
    projectId === undefined ? undefined : state.workspace.projects[projectId]?.name,
  );
  return projectId === undefined || name === undefined ? null : { id: projectId, name };
}
