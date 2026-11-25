import type { ProjectView } from '@crowd-control/core';
import {
  AddProjectIcon,
  Button,
  cx,
  FOCUS_RING,
  HistoryIcon,
  HomeIcon,
  IconButton,
  LoopIcon,
  Menu,
  MenuItem,
  MenuSeparator,
  MoreIcon,
  RemoveIcon,
  SetupIcon,
  PlanIcon,
  TasksIcon,
  WorktreeIcon,
} from '@crowd-control/ui';
import { useMemo } from 'react';
import { NavLink, useNavigate } from 'react-router';
import { AgentIdentityLine } from '../../components/AgentIdentityLine.tsx';
import { SessionActivityText } from '../../components/SessionActivityText.tsx';
import { SessionStateChip } from '../../components/stateChips.tsx';
import { identityOfSession } from '../../lib/agentIdentity.ts';
import { projectsInOrder } from '../../lib/workspaceViews.ts';
import { messages } from '../../messages.ts';
import { usePanelStore } from '../../panelContext.ts';
import { signalGuide } from '../../guides/signals.ts';
import { AccountInUse } from '../accounts/AccountInUse.tsx';
import { worktreesPath } from '../fleet/fleetPaths.ts';
import { loopsPath } from '../loops/loopStatus.ts';
import { setupPath } from '../setup/setupPath.ts';
import { TerminalNav } from '../terminals/TerminalNav.tsx';
import { workPath } from '../work/workViews.ts';
import { useShellActions } from './shellActions.ts';

const NAV_ITEM_CLASSES = cx(
  'flex min-h-9 items-center gap-2 rounded-md px-2.5 text-sm font-medium text-ink',
  'transition-colors duration-150 hover:bg-raised max-shell:min-h-11',
  FOCUS_RING,
);
const NAV_ITEM_CURRENT_CLASSES = 'bg-accent-soft text-accent-ink hover:bg-accent-soft';

function navItemClasses({ isActive }: { isActive: boolean }): string {
  return cx(NAV_ITEM_CLASSES, isActive && NAV_ITEM_CURRENT_CLASSES);
}

interface ProjectItemProps {
  project: ProjectView;
  onNavigate: () => void;
}

function ProjectMenu({ project, onNavigate }: ProjectItemProps) {
  const { openHistory, openRemoveProject } = useShellActions();
  const navigate = useNavigate();
  return (
    <Menu
      heading={project.name}
      align="start"
      trigger={
        <IconButton
          label={messages.shell.projectMenu(project.name)}
          tooltip={false}
          data-tour="project-menu"
          className="absolute top-0.5 right-0.5 max-shell:top-0"
        >
          <MoreIcon size="button" />
        </IconButton>
      }
    >
      <MenuItem
        title={messages.shell.conversations}
        description={messages.shell.conversationsDescription}
        leading={<HistoryIcon />}
        onSelect={() => {
          onNavigate();
          openHistory(project.id);
        }}
      />
      <MenuItem
        title={messages.loops.menu}
        description={messages.loops.menuDescription}
        leading={<LoopIcon />}
        onSelect={() => {
          onNavigate();
          signalGuide('loops-opened');
          void navigate(loopsPath(project.id));
        }}
      />
      <MenuItem
        title={messages.worktrees.menu}
        description={messages.worktrees.menuDescription}
        leading={<WorktreeIcon />}
        onSelect={() => {
          onNavigate();
          void navigate(worktreesPath(project.id));
        }}
      />
      <MenuItem
        title={messages.setup.menu}
        description={messages.setup.menuDescription}
        leading={<SetupIcon />}
        onSelect={() => {
          onNavigate();
          void navigate(setupPath(project.id));
        }}
      />
      <MenuSeparator />
      <MenuItem
        title={messages.shell.removeProject}
        description={messages.shell.removeProjectDescription}
        leading={<RemoveIcon />}
        onSelect={() => {
          onNavigate();
          openRemoveProject(project.id);
        }}
      />
    </Menu>
  );
}

function ProjectItem({ project, onNavigate }: ProjectItemProps) {
  const mainSession = usePanelStore((state) =>
    project.mainSessionId === null ? undefined : state.workspace.sessions[project.mainSessionId],
  );
  return (
    <li className="relative">
      {mainSession ? (
        <NavLink
          to={`/sessions/${encodeURIComponent(mainSession.id)}`}
          onClick={onNavigate}
          className={(link) => cx(navItemClasses(link), 'flex-col items-stretch gap-0.5 py-1.5')}
        >
          <span className="flex min-h-7 items-center pr-9 max-shell:min-h-8 max-shell:pr-11">
            <span className="min-w-0 flex-1 wrap-break-word">{project.name}</span>
          </span>
          <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 pb-0.5">
            <SessionStateChip state={mainSession.state} plain />
            {mainSession.runningBackgroundIds.length === 0 ? null : (
              <span className="text-xs font-normal text-ink-muted tabular-nums">
                {messages.pendings.inBackground(mainSession.runningBackgroundIds.length)}
              </span>
            )}
          </span>
          <AgentIdentityLine
            identity={identityOfSession(mainSession)}
            stacked
            className="font-normal"
          />
          <SessionActivityText sessionId={mainSession.id} className="font-normal" />
        </NavLink>
      ) : (
        <div className="flex min-h-11 flex-col justify-center px-2.5 pr-11">
          <span className="text-sm font-medium wrap-break-word">{project.name}</span>
          <span className="text-xs text-ink-muted">{messages.shell.projectWithoutSession}</span>
        </div>
      )}
      <ProjectMenu project={project} onNavigate={onNavigate} />
      <TerminalNav projectId={project.id} projectName={project.name} onNavigate={onNavigate} />
    </li>
  );
}

export interface SidebarProps {
  onNavigate: () => void;
}

export function Sidebar({ onNavigate }: SidebarProps) {
  const workspace = usePanelStore((state) => state.workspace);
  const projects = useMemo(() => projectsInOrder(workspace), [workspace]);
  const { openAddProject, openAccounts } = useShellActions();
  return (
    <nav aria-label={messages.shell.navigation} className="flex min-h-0 flex-1 flex-col gap-5 p-3">
      <ul className="flex flex-col gap-1">
        <li>
          <NavLink to="/" end onClick={onNavigate} className={navItemClasses}>
            {({ isActive }) => (
              <>
                <HomeIcon active={isActive} />
                {messages.shell.home}
              </>
            )}
          </NavLink>
        </li>
        <li>
          <NavLink
            to={workPath()}
            data-tour="nav-work"
            onClick={() => {
              onNavigate();
              signalGuide('work-opened');
            }}
            className={navItemClasses}
          >
            {({ isActive }) => (
              <>
                <TasksIcon active={isActive} />
                {messages.shell.work}
              </>
            )}
          </NavLink>
        </li>
        <li>
          <NavLink to="/plan" onClick={onNavigate} className={navItemClasses}>
            {({ isActive }) => (
              <>
                <PlanIcon active={isActive} />
                {messages.planning.nav}
              </>
            )}
          </NavLink>
        </li>
      </ul>
      <div className="flex min-h-0 flex-1 flex-col gap-2">
        <h2 className="px-2.5 text-xs font-semibold tracking-label text-ink-muted uppercase">
          {messages.shell.projects}
        </h2>
        {projects.length === 0 ? (
          <p className="px-2.5 text-dense text-ink-muted">{messages.shell.noProjects}</p>
        ) : (
          <ul className="relative flex min-h-0 flex-col gap-1 overflow-y-auto">
            {projects.map((project) => (
              <ProjectItem key={project.id} project={project} onNavigate={onNavigate} />
            ))}
          </ul>
        )}
        <Button
          size="sm"
          variant="ghost"
          className="self-start"
          data-tour="add-project"
          onClick={() => {
            onNavigate();
            openAddProject();
          }}
        >
          <AddProjectIcon size="button" />
          {messages.shell.addProject}
        </Button>
      </div>
      <AccountInUse
        onOpen={() => {
          onNavigate();
          openAccounts();
        }}
      />
    </nav>
  );
}
