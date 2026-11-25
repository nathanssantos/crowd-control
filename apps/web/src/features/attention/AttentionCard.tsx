import type { AttentionItem, ResolveAttentionBody } from '@crowd-control/protocol';
import { Button, cx, DoneIcon, PermissionIcon, QuestionIcon, TextLink } from '@crowd-control/ui';
import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { AgentIdentityLine } from '../../components/AgentIdentityLine.tsx';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { signalGuide } from '../../guides/signals.ts';
import { identityOfAsker } from '../../lib/agentIdentity.ts';
import { useGuidedMode } from '../../lib/useGuidedMode.ts';
import { messages } from '../../messages.ts';
import { useApiClient, usePanelStore } from '../../panelContext.ts';
import { ACTIONS_IN_REACH_CLASSES } from './actionRow.ts';
import { attentionTitle, isBlockedByAutoMode, reasonToShow } from './permissionDetail.ts';
import { PermissionForm } from './PermissionForm.tsx';
import { QuestionForm } from './QuestionForm.tsx';

function AttentionOrigin({ item }: { item: AttentionItem }) {
  const projectName = usePanelStore((state) => state.workspace.projects[item.projectId]?.name);
  const sessionTitle = usePanelStore((state) => state.workspace.sessions[item.sessionId]?.title);
  const place = [projectName, sessionTitle].filter(Boolean).join(' · ');
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-muted">
      <span>
        {messages.attention.origin}: {place}
      </span>
      <TextLink asChild className="max-shell:min-h-11">
        <Link to={`/sessions/${encodeURIComponent(item.sessionId)}`}>
          {messages.attention.openSession}
        </Link>
      </TextLink>
    </p>
  );
}

export interface AttentionCardProps {
  item: AttentionItem;
  showOrigin?: boolean;
  focusRequest?: string | null;
  pinned?: boolean;
  fitted?: boolean;
  collapsible?: boolean;
}

export function AttentionCard({
  item,
  showOrigin = true,
  focusRequest = null,
  pinned = false,
  fitted = false,
  collapsible = false,
}: AttentionCardProps) {
  const client = useApiClient();
  const guided = useGuidedMode();
  const session = usePanelStore((state) => state.workspace.sessions[item.sessionId]);
  const requestInFlight = useRef(false);
  const card = useRef<HTMLElement>(null);
  const [opened, setOpened] = useState(false);
  const collapsed = collapsible && !opened && focusRequest === null;

  useEffect(() => {
    if (focusRequest === null) return;
    card.current?.scrollIntoView({ block: 'nearest' });
    card.current?.focus();
  }, [focusRequest]);

  const resolution = useMutation({
    mutationFn: (body: ResolveAttentionBody) => client.resolveAttention(item.id, body),
    onSuccess: () => {
      signalGuide('attention-resolved');
    },
    onError: () => {
      requestInFlight.current = false;
    },
  });

  const resolve = (body: ResolveAttentionBody) => {
    if (requestInFlight.current) return;
    requestInFlight.current = true;
    resolution.mutate(body);
  };

  const busy = resolution.isPending || resolution.isSuccess;
  const isQuestion = item.kind === 'question';
  const failedBody = resolution.isError ? resolution.variables : undefined;
  const title = attentionTitle(item);
  const sameAsTheKind = isQuestion && title === messages.attention.questionFallbackTitle;
  const KindIcon = isQuestion ? QuestionIcon : PermissionIcon;
  const actionsClassName = pinned && !collapsed ? ACTIONS_IN_REACH_CLASSES : '';
  const reason = reasonToShow(item);
  const kindLabel = isBlockedByAutoMode(item)
    ? messages.attention.autoDeniedKind
    : messages.attention.permissionKind;

  return (
    <article
      ref={card}
      tabIndex={-1}
      aria-label={title}
      data-tour="attention-card"
      className={cx(
        '@container flex rounded-lg border border-l-4 border-attention/45 border-l-attention bg-attention-soft focus:outline-2 focus:outline-offset-2 focus:outline-focus',
        collapsed
          ? 'flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5'
          : cx('flex-col', isQuestion ? 'gap-3' : 'gap-4', pinned ? 'px-4 pt-4' : 'p-4'),
        fitted && 'overflow-y-auto',
      )}
    >
      {collapsed ? (
        <header className="flex min-w-0 flex-1 basis-40 flex-wrap items-baseline gap-x-2 max-sm:basis-full">
          <h3 className="flex min-w-0 items-center gap-1.5 text-sm font-semibold text-attention-ink">
            <KindIcon active />
            <span className="truncate text-ink">{title}</span>
          </h3>
          <span className="truncate text-xs text-ink-muted">
            {identityOfAsker(item.asker, session).name}
          </span>
        </header>
      ) : (
        <header className="flex flex-col gap-1.5">
          <div
            className={cx(
              'flex gap-x-3 gap-y-1.5',
              isQuestion ? 'flex-wrap items-center' : 'flex-col',
            )}
          >
            <p className="inline-flex items-center gap-1.5 text-xs font-semibold tracking-label text-attention-ink uppercase">
              <KindIcon active />
              {isQuestion ? messages.attention.questionKind : kindLabel}
            </p>
            <h3
              className={cx(
                'text-base font-semibold tracking-title wrap-break-word text-balance',
                isQuestion && 'basis-full',
                sameAsTheKind && 'sr-only',
                isQuestion && !sameAsTheKind && 'order-last',
              )}
            >
              {title}
            </h3>
            <AgentIdentityLine identity={identityOfAsker(item.asker, session)} />
          </div>
          {item.description ? (
            <p className="text-sm wrap-break-word whitespace-pre-wrap text-pretty text-ink-muted">
              {item.description}
            </p>
          ) : null}
          {reason === null ? null : (
            <p className="text-sm wrap-break-word whitespace-pre-wrap text-pretty text-ink-muted">
              <span className="font-medium text-ink">{messages.attention.reason}:</span> {reason}
            </p>
          )}
        </header>
      )}
      {isQuestion ? (
        <QuestionForm
          questions={item.questions}
          busy={busy}
          onResolve={resolve}
          actionsClassName={actionsClassName}
          partOfTheCardColumn={fitted}
          collapsed={collapsed}
          big={guided}
        />
      ) : (
        <PermissionForm
          item={item}
          busy={busy}
          onResolve={resolve}
          actionsClassName={actionsClassName}
          collapsed={collapsed}
          guided={guided}
          onExpand={() => {
            setOpened(true);
          }}
        />
      )}
      {collapsible ? (
        <Button
          size="sm"
          variant="ghost"
          aria-expanded={!collapsed}
          className={collapsed ? 'shrink-0' : 'order-first -mb-2 self-end'}
          onClick={() => {
            setOpened(collapsed);
          }}
        >
          {collapsed ? messages.attention.seeRequest : messages.attention.hideRequest}
        </Button>
      ) : null}
      <div
        className={cx(
          'flex flex-col gap-3 empty:hidden',
          collapsed ? 'order-last basis-full' : pinned && 'pb-4',
        )}
      >
        {resolution.isSuccess ? (
          <p role="status" className="flex items-center gap-1.5 text-sm text-success-ink">
            <DoneIcon />
            {messages.attention.sent}
          </p>
        ) : null}
        {failedBody === undefined ? null : (
          <FailureNotice
            summary={messages.attention.failed}
            error={resolution.error}
            onRetry={() => {
              resolve(failedBody);
            }}
          />
        )}
        {showOrigin ? <AttentionOrigin item={item} /> : null}
      </div>
    </article>
  );
}
