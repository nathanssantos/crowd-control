import type { ProjectView } from '@crowd-control/core';
import type { CreateRequestResponse, WorkAction } from '@crowd-control/protocol';
import {
  AddProjectIcon,
  Button,
  Dialog,
  EmptyState,
  Kbd,
  RadioGroup,
  RadioOption,
  Select,
  TextArea,
} from '@crowd-control/ui';
import {
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { useMatch, useNavigate } from 'react-router';
import { AttachButton } from '../../components/AttachButton.tsx';
import { AttachmentTray } from '../../components/AttachmentTray.tsx';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { signalGuide } from '../../guides/signals.ts';
import { imageFilesOf, toUpload } from '../../lib/attachments.ts';
import { readLastProjectId, rememberLastProjectId } from '../../lib/lastProject.ts';
import { commandKeyLabel, isCommandKey } from '../../lib/platform.ts';
import { useAttachments } from '../../lib/useAttachments.ts';
import { useGuidedMode } from '../../lib/useGuidedMode.ts';
import { projectsInOrder } from '../../lib/workspaceViews.ts';
import { messages } from '../../messages.ts';
import { usePanelStore } from '../../panelContext.ts';
import { EngineButton } from '../engine/EngineButton.tsx';
import { useEngineChoice } from '../engine/useEngineChoice.ts';
import type { RequestDraft } from '../shell/shellActions.ts';
import { SkillMenu } from '../skills/SkillMenu.tsx';
import { useSkillMenu } from '../skills/useSkillMenu.ts';
import { CommonRequests } from './CommonRequests.tsx';
import { GuidedActionForm } from './GuidedActionForm.tsx';
import { useCommonRequests } from './useCommonRequests.ts';
import { DestinationFinder } from '../triage/DestinationFinder.tsx';
import { useCreateRequest } from './useCreateRequest.ts';

type Destination = 'main' | 'new';

function isDestination(value: string): value is Destination {
  return value === 'main' || value === 'new';
}

function preselectedProjectId(projects: ProjectView[], viewedProjectId: string | null): string {
  const known = (projectId: string | null) =>
    projects.find((project) => project.id === projectId)?.id ?? null;
  return known(viewedProjectId) ?? known(readLastProjectId()) ?? projects[0]?.id ?? '';
}

function useViewedProjectId(): string | null {
  const viewedSessionId = useMatch('/sessions/:sessionId')?.params.sessionId;
  return usePanelStore((state) =>
    viewedSessionId === undefined
      ? null
      : (state.workspace.sessions[viewedSessionId]?.projectId ?? null),
  );
}

export interface RequestDialogProps {
  onClose: () => void;
  onAddProject: () => void;
  draft?: RequestDraft;
}

export function RequestDialog({ onClose, onAddProject, draft: given }: RequestDialogProps) {
  const workspace = usePanelStore((state) => state.workspace);
  const projects = useMemo(() => projectsInOrder(workspace), [workspace]);
  const viewedProjectId = useViewedProjectId();
  const navigate = useNavigate();
  const [text, setText] = useState(given?.text ?? '');
  const [projectId, setProjectId] = useState(() =>
    preselectedProjectId(projects, given?.projectId ?? viewedProjectId),
  );
  const [destination, setDestination] = useState<Destination>(
    given?.inNewSession === true ? 'new' : 'main',
  );
  const mainSession = usePanelStore((state) => {
    const mainSessionId = state.workspace.projects[projectId]?.mainSessionId;
    return mainSessionId ? state.workspace.sessions[mainSessionId] : undefined;
  });
  const engineChoice = useEngineChoice(
    destination === 'main' && mainSession
      ? {
          sessionId: mainSession.id,
          chosenModel: mainSession.chosenModel,
          chosenEffort: mainSession.chosenEffort,
        }
      : null,
  );
  const draft = useAttachments();
  const guided = useGuidedMode();
  const commonRequests = useCommonRequests(guided ? projectId : '');
  const [chosen, setChosen] = useState<WorkAction | null>(null);
  const openTheSession = (response: CreateRequestResponse) => {
    rememberLastProjectId(projectId);
    onClose();
    void navigate(`/sessions/${encodeURIComponent(response.sessionId)}`);
  };
  const request = useCreateRequest(openTheSession);

  useEffect(() => {
    signalGuide('request-dialog-opened');
  }, []);

  const skillMenu = useSkillMenu({ projectId, text, onText: setText });
  const hasContent = text.trim() !== '' || draft.attachments.length > 0;
  const canSend = projectId !== '' && hasContent && !draft.reading && !request.sending;

  const submit = () => {
    if (!canSend) return;
    request.send({
      projectId,
      text,
      target: { kind: destination },
      ...engineChoice.changed,
      attachments: draft.attachments.map(toUpload),
    });
  };

  const sendOnCommandEnter = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' || !isCommandKey(event)) return;
    event.preventDefault();
    submit();
  };

  const attachPasted = (event: ClipboardEvent) => {
    const files = imageFilesOf(event.clipboardData);
    if (files.length === 0) return;
    event.preventDefault();
    draft.add(files);
  };

  const attachDropped = (event: DragEvent) => {
    event.preventDefault();
    draft.add(imageFilesOf(event.dataTransfer));
  };

  const hasProjects = projects.length > 0;
  const projectSelect = (
    <Select
      label={messages.requestDialog.projectLabel}
      value={projectId}
      options={projects.map((project) => ({ value: project.id, label: project.name }))}
      onValueChange={(picked) => {
        setProjectId(picked);
        setChosen(null);
      }}
    />
  );
  const footer =
    hasProjects && chosen === null
      ? {
          footer: (
            <>
              <span data-tour="request-attach" className="inline-flex">
                <AttachButton onFiles={draft.add} />
              </span>
              {guided ? null : <EngineButton choice={engineChoice} disabled={request.sending} />}
              <span data-tour="request-send" className="ml-auto inline-flex">
                <Button variant="primary" disabled={!canSend} onClick={submit}>
                  {request.sending ? messages.requestDialog.sending : messages.requestDialog.send}
                  <Kbd tone="inherit">{commandKeyLabel()} ↵</Kbd>
                </Button>
              </span>
            </>
          ),
        }
      : {};

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={messages.requestDialog.title}
      description={guided ? messages.guided.requestDescription : messages.requestDialog.description}
      closeLabel={messages.close}
      onPaste={attachPasted}
      onDrop={attachDropped}
      onDragOver={(event) => {
        event.preventDefault();
      }}
      onKeyDown={sendOnCommandEnter}
      onEscapeKeyDown={(event) => {
        if (!skillMenu.open) return;
        event.preventDefault();
        skillMenu.dismiss();
      }}
      {...footer}
    >
      {hasProjects && chosen !== null ? (
        <GuidedActionForm
          projectId={projectId}
          action={chosen}
          target={{ kind: chosen.to === 'new_session' ? 'new' : 'main' }}
          onSent={openTheSession}
          onBack={() => {
            setChosen(null);
          }}
        />
      ) : hasProjects ? (
        <div className="flex flex-col gap-4">
          {guided ? (
            <>
              {projectSelect}
              <CommonRequests actions={commonRequests} onChoose={setChosen} />
              {commonRequests.length === 0 ? null : (
                <p className="text-sm font-medium">{messages.guided.otherRequest}</p>
              )}
            </>
          ) : null}
          <div data-tour="request-text" className="relative">
            <TextArea
              label={messages.requestDialog.textLabel}
              placeholder={messages.requestDialog.textPlaceholder}
              rows={4}
              value={text}
              readOnly={request.sending}
              {...skillMenu.fieldProps}
              onChange={(event) => {
                setText(event.target.value);
                if (event.target.value.trim() !== '') signalGuide('request-text-entered');
              }}
              onKeyDown={(event) => {
                skillMenu.handleKey(event);
              }}
            />
            <SkillMenu menu={skillMenu} placement="below" />
          </div>
          <AttachmentTray draft={draft} />
          <div data-tour="request-destination" className="flex flex-col gap-4">
            {guided ? null : projectSelect}
            {projects.length > 1 ? (
              <DestinationFinder
                text={text}
                uploads={() => draft.attachments.map(toUpload)}
                hasAttachments={draft.attachments.length > 0}
                projects={projects}
                onUse={setProjectId}
              />
            ) : null}
            <RadioGroup
              label={messages.requestDialog.targetLabel}
              value={destination}
              onValueChange={(value) => {
                if (isDestination(value)) setDestination(value);
              }}
            >
              <RadioOption
                value="main"
                label={messages.requestDialog.targetMain}
                description={messages.requestDialog.targetMainDescription}
              />
              <RadioOption
                value="new"
                label={messages.requestDialog.targetNew}
                description={messages.requestDialog.targetNewDescription}
              />
            </RadioGroup>
          </div>
          {request.failed ? (
            <FailureNotice summary={messages.requestDialog.failed} error={request.error} />
          ) : null}
        </div>
      ) : (
        <EmptyState
          icon={<AddProjectIcon />}
          title={messages.requestDialog.noProjectTitle}
          description={messages.requestDialog.noProjectDescription}
          action={
            <Button variant="primary" onClick={onAddProject}>
              {messages.shell.addProject}
            </Button>
          }
        />
      )}
    </Dialog>
  );
}
