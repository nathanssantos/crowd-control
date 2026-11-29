import { effectiveAssistantSettings } from '@crowd-control/core';
import { TextLink } from '@crowd-control/ui';
import { type ReactNode, useId, useMemo } from 'react';
import { Link } from 'react-router';
import { useDocumentTitle } from '../../lib/useDocumentTitle.ts';
import { projectsInOrder } from '../../lib/workspaceViews.ts';
import { messages } from '../../messages.ts';
import { usePanelStore } from '../../panelContext.ts';
import {
  ACCOUNTS_PATH,
  ASSISTANT_PATH,
  MACHINE_PATH,
  OBSERVATION_PATH,
  SETTINGS_PATH,
  setupPath,
} from '../../screenPaths.ts';
import { adapterPath } from '../adapter/adapterQuery.ts';
import { loopsPath } from '../loops/loopStatus.ts';

const words = messages.screens;

interface ScreenLink {
  to: string;
  label: string;
}

function LinkGroup({ title, links }: { title: string; links: ScreenLink[] }) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <h2 id={headingId} className="text-dense font-semibold tracking-title wrap-break-word">
        {title}
      </h2>
      <ul className="flex flex-col gap-1">
        {links.map((link) => (
          <li key={link.to}>
            <TextLink asChild className="min-h-6 text-dense max-shell:min-h-11">
              <Link to={link.to}>{link.label}</Link>
            </TextLink>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function ScreenList(): ReactNode {
  const workspace = usePanelStore((state) => state.workspace);
  const projects = useMemo(() => projectsInOrder(workspace), [workspace]);
  useDocumentTitle(words.title);

  return (
    <div className="relative h-full overflow-y-auto">
      <div className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-6">
        <h1 className="text-sm font-semibold tracking-title">{words.title}</h1>
        <LinkGroup
          title={words.machine}
          links={[
            { to: MACHINE_PATH, label: messages.machine.title },
            { to: ACCOUNTS_PATH, label: messages.accounts.title },
            { to: SETTINGS_PATH, label: messages.settings.title },
            { to: OBSERVATION_PATH, label: messages.observation.title },
            { to: ASSISTANT_PATH, label: effectiveAssistantSettings(workspace).name },
          ]}
        />
        {projects.length === 0 ? (
          <p className="text-dense text-ink-muted">{words.noProjects}</p>
        ) : (
          projects.map((project) => (
            <LinkGroup
              key={project.id}
              title={project.name}
              links={[
                { to: loopsPath(project.id), label: words.loops },
                { to: setupPath(project.id), label: words.setup },
                { to: adapterPath(project.id), label: words.adapter },
              ]}
            />
          ))
        )}
      </div>
    </div>
  );
}
