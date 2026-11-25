import type { MainAgent, SessionSummary, TranscriptState } from '@crowd-control/core';
import { type PermissionMode, permissionModeSchema } from '@crowd-control/protocol';
import {
  Badge,
  Button,
  cx,
  FOCUS_RING,
  HistoryIcon,
  IconButton,
  InterruptIcon,
  MoreIcon,
  PanelIcon,
  Popover,
  Select,
  TOUCH_TARGET,
} from '@crowd-control/ui';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { AgentIdentityLine } from '../../components/AgentIdentityLine.tsx';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { SessionStateChip } from '../../components/stateChips.tsx';
import { onGuidePreparation, signalGuide } from '../../guides/signals.ts';
import { identityOfSession } from '../../lib/agentIdentity.ts';
import { formatCost } from '../../lib/format.ts';
import { useBreakpoint } from '../../lib/useBreakpoint.ts';
import { useGuidedMode } from '../../lib/useGuidedMode.ts';
import { useBriefNotice } from '../../lib/useBriefNotice.ts';
import { useSessionAccountName } from '../accounts/useSessionAccountName.ts';
import { AgentEstimate } from '../timings/AgentEstimate.tsx';
import { StageForecast } from '../timings/StageForecast.tsx';
import { EngineButton } from '../engine/EngineButton.tsx';
import type { EngineChoiceState } from '../engine/useEngineChoice.ts';
import { messages } from '../../messages.ts';
import { useApiClient, usePanelStore } from '../../panelContext.ts';

const PERMISSION_MODE_OPTIONS = permissionModeSchema.options.map((mode) => ({
  value: mode,
  label: messages.permissionModes[mode],
}));

const INTERRUPTIBLE_STATES: readonly string[] = ['working', 'waiting'];

export interface SessionHeaderProps {
  session: SessionSummary;
  projectName?: string;
  observedAgent?: MainAgent;
  engineChoice?: EngineChoiceState;
  onOpenPanel?: () => void;
  onOpenHistory?: () => void;
  flowLine?: string;
  onOpenFlow?: () => void;
  transcript?: TranscriptState;
}

export function SessionHeader({
  session,
  projectName,
  observedAgent,
  engineChoice,
  onOpenPanel,
  onOpenHistory,
  flowLine = '',
  onOpenFlow,
  transcript,
}: SessionHeaderProps) {
  const client = useApiClient();
  const guided = useGuidedMode();
  const roomy = useBreakpoint('sm');
  const [optionsOpen, setOptionsOpen] = useState(false);
  const interruptInFlight = useRef(false);
  const accountName = useSessionAccountName(session.accountId);
  const midTurnNotice = useBriefNotice();
  const working = session.state === 'working';
  const sayWhenItTakesEffect = () => {
    if (working) midTurnNotice.show();
  };

  const interruption = useMutation({
    mutationFn: () => client.interruptSession(session.id),
    onSettled: () => {
      interruptInFlight.current = false;
    },
  });
  const modeChange = useMutation({
    mutationFn: (mode: PermissionMode) => client.setPermissionMode(session.id, mode),
    onSuccess: () => {
      signalGuide('permission-mode-changed');
      sayWhenItTakesEffect();
    },
  });

  useEffect(
    () =>
      onGuidePreparation((preparation) => {
        if (preparation === 'open-session-options' && !roomy) setOptionsOpen(true);
      }),
    [roomy],
  );

  const interrupt = () => {
    if (interruptInFlight.current) return;
    interruptInFlight.current = true;
    interruption.mutate();
  };

  const defaultMode = usePanelStore((state) => state.workspace.settings.defaultPermissionMode);
  const knownMode = permissionModeSchema.safeParse(session.permissionMode);
  const modePlaceholder = knownMode.success
    ? {}
    : { placeholder: session.permissionMode ?? messages.permissionModes[defaultMode] };
  const interruptible = INTERRUPTIBLE_STATES.includes(session.state);

  const title = (
    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
      <p className="flex items-center gap-x-2 text-xs text-ink-muted sm:flex-wrap">
        {projectName === undefined ? null : <span className="truncate">{projectName}</span>}
        {session.main && roomy ? <Badge tone="accent">{messages.home.mainSession}</Badge> : null}
      </p>
      <h1 className="truncate text-xl font-semibold tracking-title">{session.title}</h1>
    </div>
  );
  const cost = (
    <span className="text-xs text-ink-muted tabular-nums">
      {messages.session.cost}:{' '}
      <span className="font-medium text-ink">{formatCost(session.costUsd)}</span>
    </span>
  );
  const panelButton =
    onOpenPanel === undefined ? null : (
      <IconButton
        label={messages.session.openPanel}
        variant="outline"
        size="sm"
        onClick={onOpenPanel}
      >
        <PanelIcon size="button" />
      </IconButton>
    );
  const identity = (
    <span className="flex min-w-0 flex-wrap items-baseline gap-x-1.5 max-sm:basis-full">
      <AgentIdentityLine identity={identityOfSession(session, observedAgent)} />
      {accountName === null ? null : (
        <span className="text-xs text-ink-muted">
          <span aria-hidden="true" className="text-line-strong">
            ·{' '}
          </span>
          {messages.accounts.sessionAccount(accountName)}
        </span>
      )}
    </span>
  );
  const modeSelect = (
    <Select
      label={messages.session.permissionMode}
      labelHidden
      prefix={messages.session.permissionModeInside}
      size="sm"
      value={knownMode.success ? knownMode.data : ''}
      options={PERMISSION_MODE_OPTIONS}
      disabled={modeChange.isPending}
      onValueChange={(value) => {
        const mode = permissionModeSchema.safeParse(value);
        if (mode.success) modeChange.mutate(mode.data);
      }}
      {...modePlaceholder}
    />
  );
  const engineButton =
    engineChoice === undefined ? null : <EngineButton choice={engineChoice} size="sm" keepsModel />;
  const forecast = (
    <>
      <AgentEstimate estimate={session.estimate} />
      {transcript === undefined ? null : <StageForecast transcript={transcript} />}
    </>
  );
  const notices = (
    <>
      {midTurnNotice.shown ? (
        <p role="status" className="basis-full text-xs text-ink-muted">
          {messages.session.appliesAtNextStep}
        </p>
      ) : null}
      {interruption.isError ? (
        <FailureNotice summary={messages.session.interruptFailed} error={interruption.error} />
      ) : null}
      {modeChange.isError ? (
        <FailureNotice summary={messages.session.permissionModeFailed} error={modeChange.error} />
      ) : null}
    </>
  );

  if (!roomy) {
    return (
      <header className="flex flex-col gap-2 border-b border-line bg-surface px-4 py-3">
        <div className="flex items-center gap-2">
          {title}
          <SessionStateChip state={session.state} compact />
          <span data-tour="interrupt" className="inline-flex empty:hidden">
            {interruptible ? (
              <IconButton
                label={messages.session.interrupt}
                variant="outline"
                size="sm"
                disabled={interruption.isPending}
                onClick={interrupt}
              >
                <InterruptIcon size="button" />
              </IconButton>
            ) : null}
          </span>
          <Popover
            title={messages.session.optionsTitle}
            open={optionsOpen}
            onOpenChange={setOptionsOpen}
            trigger={
              <IconButton label={messages.session.moreOptions} variant="outline" size="sm">
                <MoreIcon size="button" />
              </IconButton>
            }
          >
            {guided ? null : (
              <>
                {cost}
                {engineButton}
                <div data-tour="permission-mode">{modeSelect}</div>
              </>
            )}
            {onOpenHistory === undefined ? null : (
              <Button
                size="sm"
                onClick={() => {
                  setOptionsOpen(false);
                  onOpenHistory();
                }}
              >
                <HistoryIcon size="button" />
                {messages.session.openHistory}
              </Button>
            )}
          </Popover>
          {panelButton}
        </div>
        {guided ? null : identity}
        {forecast}
        {notices}
      </header>
    );
  }

  return (
    <header className="flex flex-col gap-2 border-b border-line bg-surface px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {title}
        {guided ? null : cost}
        <SessionStateChip state={session.state} />
        <span data-tour="interrupt" className="inline-flex empty:hidden">
          {interruptible ? (
            <Button size="sm" disabled={interruption.isPending} onClick={interrupt}>
              <InterruptIcon size="button" />
              {messages.session.interrupt}
            </Button>
          ) : null}
        </span>
        {onOpenHistory === undefined ? null : (
          <IconButton
            label={messages.session.openHistory}
            variant="outline"
            size="sm"
            onClick={onOpenHistory}
          >
            <HistoryIcon size="button" />
          </IconButton>
        )}
        {panelButton}
      </div>
      {guided ? null : (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <div className="min-w-0 flex-1 basis-64">{identity}</div>
          <span className="ml-auto inline-flex flex-wrap items-center justify-end gap-2">
            {engineButton}
            <span data-tour="permission-mode" className="inline-flex">
              {modeSelect}
            </span>
          </span>
        </div>
      )}
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 empty:hidden">
        {flowLine === '' || onOpenFlow === undefined ? null : (
          <button
            type="button"
            data-tour="flow-summary"
            onClick={onOpenFlow}
            className={cx(
              'inline-flex min-h-6 min-w-0 items-center rounded-sm text-left text-xs text-ink-muted',
              'tabular-nums underline-offset-2 hover:text-ink hover:underline',
              TOUCH_TARGET,
              FOCUS_RING,
            )}
          >
            {messages.session.openFlow(flowLine)}
          </button>
        )}
        {forecast}
      </div>
      {notices}
    </header>
  );
}
