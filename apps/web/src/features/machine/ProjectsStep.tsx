import type { ProjectView } from '@crowd-control/core';
import type { MachineCheck } from '@crowd-control/protocol';
import { Button, DoneIcon, StateChip, TextLink } from '@crowd-control/ui';
import { useState } from 'react';
import { Link } from 'react-router';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { messages } from '../../messages.ts';
import { useApiClient } from '../../panelContext.ts';
import { setupPath } from '../setup/setupPath.ts';
import { useOnceAtATime } from '../setup/steps/useOnceAtATime.ts';
import { ProjectsFolderDialog } from './ProjectsFolderDialog.tsx';

const words = messages.machine;

export interface ProjectsStepProps {
  check: MachineCheck;
  projects: ProjectView[];
  onFolderChosen: () => void;
}

export function ProjectsStep({ check, projects, onFolderChosen }: ProjectsStepProps) {
  const client = useApiClient();
  const adding = useOnceAtATime();
  const [choosingFolder, setChoosingFolder] = useState(false);
  const inPanel = new Map(projects.map((project) => [project.path, project]));

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="flex min-w-0 flex-1 basis-56 flex-col gap-0.5">
          <span className="text-sm font-medium">{words.projectsFolder}</span>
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
      {check.adaptedProjects.length === 0 ? (
        <p className="text-dense text-pretty text-ink-muted">{words.projectsNone}</p>
      ) : (
        <div className="flex flex-col gap-1">
          <h3 className="text-xs font-semibold tracking-label text-ink-muted uppercase">
            {words.projectsReady}
          </h3>
          <ul aria-label={words.projectsReady} className="flex flex-col divide-y divide-line">
            {check.adaptedProjects.map((found) => {
              const registered = inPanel.get(found.path);
              return (
                <li key={found.path} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-2.5">
                  <span className="min-w-0 flex-1 basis-40 text-sm font-medium wrap-break-word">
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
                      <StateChip
                        tone="success"
                        icon={<DoneIcon size="small" />}
                        label={words.projectAdded}
                      />
                      <TextLink asChild className="text-dense max-shell:min-h-11">
                        <Link to={setupPath(registered.id)}>
                          {words.projectSetup(registered.name)}
                        </Link>
                      </TextLink>
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      )}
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
