import type { ObservationState, ObservationStatus } from '@crowd-control/protocol';
import {
  Banner,
  Button,
  DoneIcon,
  IdleIcon,
  ProblemIcon,
  RefreshIcon,
  SkeletonRows,
  StateChip,
  type Tone,
  WarningIcon,
} from '@crowd-control/ui';
import { type UseQueryResult, useQuery, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, useId, useState } from 'react';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { retryOnlyWhenTheServiceDidNotAnswer } from '../../lib/apiFailure.ts';
import { formatRelativeTime } from '../../lib/format.ts';
import { useDocumentTitle } from '../../lib/useDocumentTitle.ts';
import { useNow } from '../../lib/useNow.ts';
import { messages } from '../../messages.ts';
import { useApiClient } from '../../panelContext.ts';
import { type SingleMutation, useSingleMutation } from './useSingleMutation.ts';

const words = messages.observation;
const STATUS_KEY = ['observation'];
const STATUS_REFRESH_MS = 1000 * 10; // 10 s

const STATE_LOOKS: Record<ObservationState, { tone: Tone; icon: ReactNode }> = {
  not_installed: { tone: 'neutral', icon: <IdleIcon size="small" /> },
  installed: { tone: 'success', icon: <DoneIcon size="small" /> },
  outdated: { tone: 'neutral', icon: <RefreshIcon size="small" /> },
  unreadable: { tone: 'danger', icon: <ProblemIcon size="small" /> },
};

function Region({ title, children }: { title: string; children: ReactNode }) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <h2 id={headingId} className="text-dense font-semibold tracking-title">
        {title}
      </h2>
      {children}
    </section>
  );
}

function PathLine({ label, path, note }: { label: string; path: string; note: string }) {
  return (
    <div className="flex flex-col gap-0.5 px-4 py-3">
      <dt className="text-xs font-medium text-ink-muted">{label}</dt>
      <dd className="flex flex-col gap-0.5">
        <span className="font-mono text-dense break-all">{path}</span>
        <span className="text-dense text-ink-muted">{note}</span>
      </dd>
    </div>
  );
}

function Warnings({ status }: { status: ObservationStatus }) {
  const warnings = [
    status.state === 'unreadable' ? words.unreadable : null,
    status.state === 'outdated' ? words.outdated : null,
    status.hooksDisabled ? words.hooksDisabled : null,
    status.claudeVersionSupported === false
      ? words.tooOld(status.claudeVersion ?? '', status.oldestClaudeVersion)
      : null,
    status.claudeVersionSupported === null && status.state !== 'installed'
      ? words.unknownVersion
      : null,
    status.rewritesLayout && status.state === 'not_installed' ? words.rewritesLayout : null,
  ].filter((warning) => warning !== null);
  return warnings.map((warning) => (
    <Banner key={warning} tone="neutral" icon={<WarningIcon active />}>
      {warning}
    </Banner>
  ));
}

function WhatIsWritten({ status }: { status: ObservationStatus }) {
  return (
    <Region title={status.state === 'installed' ? words.writtenTitle : words.whatTitle}>
      <dl className="flex flex-col divide-y divide-line rounded-lg border border-line bg-surface">
        <PathLine
          label={words.whatWhere}
          path={status.settingsFile}
          note={status.settingsFileExists ? words.keepsYours(status.otherHooks) : words.newFile}
        />
        <PathLine label={words.secretTitle} path={status.secretFile} note={words.secretNote} />
        <PathLine label={words.backupTitle} path={status.backupDirectory} note={words.backupNote} />
      </dl>
      <h3 className="text-dense font-medium">{words.addsTitle}</h3>
      <pre
        tabIndex={0}
        aria-label={words.addsTitle}
        className="max-h-80 overflow-auto rounded-lg bg-raised p-3 font-mono text-xs wrap-anywhere whitespace-pre-wrap focus-visible:outline-2 focus-visible:outline-focus"
      >
        {status.adds}
      </pre>
    </Region>
  );
}

function Limits() {
  return (
    <Region title={words.limitsTitle}>
      <ul className="flex list-disc flex-col gap-1 pl-5 text-dense">
        {words.limits.map((limit) => (
          <li key={limit}>{limit}</li>
        ))}
      </ul>
    </Region>
  );
}

function LastEvent({ status }: { status: ObservationStatus }) {
  const now = useNow();
  const when =
    status.lastEventAt === null || now === null
      ? null
      : formatRelativeTime(status.lastEventAt, now);
  return (
    <p className="text-dense text-ink-muted">
      {when === null ? words.noEvent : words.lastEvent(when)}
    </p>
  );
}

interface ObservationControlsProps {
  status: ObservationStatus;
  onChange: () => void;
  onChanged: (note: string) => void;
}

function installWord(install: SingleMutation<string>, state: ObservationState): string {
  if (install.running) return words.installing;
  return state === 'outdated' ? words.update : words.install;
}

interface ChangeRowProps {
  status: ObservationStatus;
  change: SingleMutation<string>;
  onChange: () => void;
}

function InstallRow({ status, change, onChange }: ChangeRowProps) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <Button
        variant="primary"
        disabled={change.running || status.claudeVersionSupported === false}
        onClick={() => {
          onChange();
          change.run(status.fingerprint);
        }}
      >
        {installWord(change, status.state)}
      </Button>
      <span className="text-dense text-ink-muted">{words.installNote}</span>
    </div>
  );
}

function UndoRow({ status, change, onChange }: ChangeRowProps) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <Button
        disabled={change.running}
        onClick={() => {
          onChange();
          change.run(status.fingerprint);
        }}
      >
        {change.running ? words.uninstalling : words.uninstall}
      </Button>
      <span className="text-dense text-ink-muted">{words.uninstallNote}</span>
    </div>
  );
}

function ObservationControls({ status, onChange, onChanged }: ObservationControlsProps) {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const changed = (note: string) => (after: ObservationStatus) => {
    queryClient.setQueryData(STATUS_KEY, after);
    onChanged(note);
  };
  const install = useSingleMutation(
    (fingerprint: string) => client.installObservation(fingerprint),
    changed(words.installed),
  );
  const uninstall = useSingleMutation(
    (fingerprint: string) => client.uninstallObservation(fingerprint),
    changed(words.undone),
  );
  const mayInstall = status.state === 'not_installed' || status.state === 'outdated';
  const mayUndo = status.state === 'installed' || status.state === 'outdated';
  const failure = [install, uninstall].find((each) => each.failed) ?? null;
  return (
    <div className="flex flex-col gap-2">
      {mayInstall ? <InstallRow status={status} change={install} onChange={onChange} /> : null}
      {mayUndo ? <UndoRow status={status} change={uninstall} onChange={onChange} /> : null}
      {status.state === 'installed' ? <LastEvent status={status} /> : null}
      {status.lastBackup === null ? null : (
        <p className="text-xs break-all text-ink-muted">{words.lastBackup(status.lastBackup)}</p>
      )}
      {failure === null ? null : (
        <FailureNotice summary={words.changeFailed} error={failure.error} />
      )}
    </div>
  );
}

type StatusQuery = UseQueryResult<ObservationStatus, unknown>;

function ObservationHeader({ status }: { status: StatusQuery }) {
  const look = status.data === undefined ? null : STATE_LOOKS[status.data.state];
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <h1 className="min-w-0 flex-1 text-sm font-semibold tracking-title">{words.title}</h1>
      {look === null || status.data === undefined ? null : (
        <StateChip tone={look.tone} icon={look.icon} label={words.states[status.data.state]} />
      )}
      <Button
        size="sm"
        disabled={status.isFetching}
        onClick={() => {
          void status.refetch();
        }}
      >
        <RefreshIcon size="button" />
        {words.reload}
      </Button>
    </div>
  );
}

interface ObservationBodyProps {
  status: StatusQuery;
  done: string | null;
  notes: Omit<ObservationControlsProps, 'status'>;
}

function ObservationBody({ status, done, notes }: ObservationBodyProps) {
  if (status.data === undefined) {
    if (!status.isError) return <SkeletonRows label={words.loading} rows={5} />;
    return (
      <FailureNotice
        summary={words.loadFailed}
        error={status.error}
        onRetry={() => {
          void status.refetch();
        }}
      />
    );
  }
  return (
    <>
      {done === null ? null : (
        <Banner tone="success" role="status" icon={<DoneIcon />}>
          {done}
        </Banner>
      )}
      <Warnings status={status.data} />
      {status.data.state === 'installed' ? (
        <>
          <ObservationControls status={status.data} {...notes} />
          <Limits />
          <WhatIsWritten status={status.data} />
        </>
      ) : (
        <>
          <WhatIsWritten status={status.data} />
          <Limits />
          <ObservationControls status={status.data} {...notes} />
        </>
      )}
    </>
  );
}

export function ObservationPage() {
  const client = useApiClient();
  const [done, setDone] = useState<string | null>(null);
  const status = useQuery({
    queryKey: STATUS_KEY,
    queryFn: () => client.observation(),
    refetchInterval: STATUS_REFRESH_MS,
    retry: retryOnlyWhenTheServiceDidNotAnswer,
  });
  useDocumentTitle(words.title);
  const notes = {
    onChange: () => {
      setDone(null);
    },
    onChanged: setDone,
  };
  return (
    <div className="relative h-full overflow-y-auto">
      <div className="mx-auto flex max-w-3xl flex-col gap-6 px-4 py-6">
        <ObservationHeader status={status} />
        <p className="text-dense text-pretty text-ink-muted">{words.intro}</p>
        <ObservationBody status={status} done={done} notes={notes} />
      </div>
    </div>
  );
}
