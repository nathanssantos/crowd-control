import type { MachineCheck, Project } from '@crowd-control/protocol';
import { Button, DoneIcon, StateChip, TextLink } from '@crowd-control/ui';
import { useState } from 'react';
import { Link } from 'react-router';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { messages } from '../../messages.ts';
import { useApiClient } from '../../panelContext.ts';
import { setupPath } from '../../screenPaths.ts';
import { useOnceAtATime } from '../setup/steps/useOnceAtATime.ts';
import { ProjectsFolderDialog } from './ProjectsFolderDialog.tsx';

const words = messages.machine;

export interface ProjectsStepProps {
  check: MachineCheck;
  projects: Project[];
  onFolderChosen: () => void;
}

type AdaptedProject = MachineCheck['adaptedProjects'][number];
type Adding = ReturnType<typeof useOnceAtATime>;

interface AdaptedProjectRowProps {
  found: AdaptedProject;
  registered: Project | undefined;
  adding: Adding;
}

function AdaptedProjectRow({ found, registered, adding }: AdaptedProjectRowProps) {
  const client = useApiClient();
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2.5">
      <span className="min-w-0 flex-1 basis-40 text-dense font-medium wrap-break-word">
        {found.name}
      </span>
      {registered === undefined ? (
        <Button
          size="sm"
          aria-label={words.projectAddFor(found.name)}
          disabled={adding.busy}
          onClick={() => {
            adding.run(async () => {
              await client.registerProject({ path: found.path });
            });
          }}
        >
          {adding.busy ? words.projectAdding : words.projectAdd}
        </Button>
      ) : (
        <span className="flex flex-wrap items-center gap-3">
          <StateChip tone="success" icon={<DoneIcon size="small" />} label={words.projectAdded} />
          <TextLink asChild className="text-dense max-shell:min-h-11">
            <Link to={setupPath(registered.id)}>{words.projectSetup(registered.name)}</Link>
          </TextLink>
        </span>
      )}
    </li>
  );
}

interface AdaptedProjectsProps {
  check: MachineCheck;
  projects: Project[];
  adding: Adding;
}

function AdaptedProjects({ check, projects, adding }: AdaptedProjectsProps) {
  const inPanel = new Map(projects.map((project) => [project.path, project]));
  if (check.adaptedProjects.length === 0) {
    return <p className="text-dense text-pretty text-ink-muted">{words.projectsNone}</p>;
  }
  return (
    <div className="flex flex-col gap-1">
      <h3 className="text-xs font-semibold tracking-label text-ink-muted uppercase">
        {words.projectsReady}
      </h3>
      <ul aria-label={words.projectsReady} className="flex flex-col divide-y divide-line">
        {check.adaptedProjects.map((found) => (
          <AdaptedProjectRow
            key={found.path}
            found={found}
            registered={inPanel.get(found.path)}
            adding={adding}
          />
        ))}
      </ul>
    </div>
  );
}

export function ProjectsStep({ check, projects, onFolderChosen }: ProjectsStepProps) {
  const adding = useOnceAtATime();
  const [choosingFolder, setChoosingFolder] = useState(false);

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="flex min-w-0 flex-1 basis-56 flex-col gap-0.5">
          <span className="text-dense font-medium">{words.projectsFolder}</span>
          <span className="font-mono text-dense break-all">{check.projectsFolder.path}</span>
          <span className="text-xs text-pretty text-ink-muted">{words.projectsFolderHint}</span>
        </span>
        <Button
          size="sm"
          onClick={() => {
            setChoosingFolder(true);
          }}
        >
          {words.projectsChange}
        </Button>
      </div>
      <AdaptedProjects check={check} projects={projects} adding={adding} />
      {adding.failure === null ? null : (
        <FailureNotice summary={words.projectAddFailed} error={adding.failure} />
      )}
      {choosingFolder ? (
        <ProjectsFolderDialog
          onClose={() => {
            setChoosingFolder(false);
          }}
          onChosen={() => {
            setChoosingFolder(false);
            onFolderChosen();
          }}
        />
      ) : null}
    </>
  );
}
