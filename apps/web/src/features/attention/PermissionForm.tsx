import type { AttentionItem, ResolveAttentionBody } from '@crowd-control/protocol';
import { Button, Collapsible, cx, ScrollArea, TextArea } from '@crowd-control/ui';
import { type RefObject, useEffect, useRef, useState } from 'react';
import { messages } from '../../messages.ts';
import { ACTION_ROW_CLASSES } from './actionRow.ts';
import {
  isBlockedByAutoMode,
  permissionDetail,
  type PermissionDetailKind,
  plainConsequence,
} from './permissionDetail.ts';

const DETAIL_LABELS: Record<PermissionDetailKind, string> = {
  command: messages.attention.commandDetail,
  file: messages.attention.fileDetail,
  input: messages.attention.inputDetail,
};

const BLOCKED_DETAIL_LABELS: Record<PermissionDetailKind, string> = {
  command: messages.attention.blockedCommandDetail,
  file: messages.attention.blockedFileDetail,
  input: messages.attention.blockedInputDetail,
};

function isTyping(element: Element | null): boolean {
  return (
    element instanceof HTMLInputElement ||
    element instanceof HTMLTextAreaElement ||
    (element instanceof HTMLElement && element.isContentEditable)
  );
}

export interface PermissionFormProps {
  item: AttentionItem;
  busy: boolean;
  onResolve: (body: ResolveAttentionBody) => void;
  actionsClassName?: string;
  collapsed?: boolean;
  onExpand?: () => void;
  guided?: boolean;
}

interface AskedPermissionActionsProps extends PermissionFormProps {
  denyButton: RefObject<HTMLButtonElement | null>;
}

function AskedPermissionActions({
  item,
  busy,
  denyButton,
  onResolve,
  actionsClassName,
  collapsed = false,
  onExpand,
}: AskedPermissionActionsProps) {
  const [denying, setDenying] = useState(false);
  const [reason, setReason] = useState('');
  const allowVariant = item.startsOnDecline ? 'secondary' : 'primary';
  const denyVariant = item.startsOnDecline ? 'primary' : 'secondary';
  return (
    <>
      {denying && !collapsed ? (
        <div className="flex flex-col gap-3">
          <TextArea
            label={messages.attention.denyReason}
            hint={messages.attention.denyReasonHint}
            rows={2}
            value={reason}
            disabled={busy}
            autoFocus
            onChange={(event) => {
              setReason(event.target.value);
            }}
          />
          <div className={cx(ACTION_ROW_CLASSES, actionsClassName)}>
            <Button
              variant="danger"
              disabled={busy}
              onClick={() => {
                const message = reason.trim();
                onResolve(message === '' ? { decision: 'deny' } : { decision: 'deny', message });
              }}
            >
              {messages.attention.confirmDeny}
            </Button>
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => {
                setDenying(false);
              }}
            >
              {messages.attention.backFromDeny}
            </Button>
          </div>
        </div>
      ) : (
        <div className={cx(ACTION_ROW_CLASSES, actionsClassName)}>
          <Button
            size={collapsed ? 'sm' : 'md'}
            variant={allowVariant}
            disabled={busy}
            onClick={() => {
              onResolve({ decision: 'allow' });
            }}
          >
            {messages.attention.allow}
          </Button>
          <Button
            size={collapsed ? 'sm' : 'md'}
            ref={denyButton}
            variant={denyVariant}
            disabled={busy}
            onClick={() => {
              setDenying(true);
              onExpand?.();
            }}
          >
            {messages.attention.deny}
          </Button>
          {item.canRemember && !collapsed ? (
            <Button
              variant="ghost"
              disabled={busy}
              onClick={() => {
                onResolve({ decision: 'allow', remember: true });
              }}
            >
              {messages.attention.allowAlways}
            </Button>
          ) : null}
        </div>
      )}
    </>
  );
}

function GuidedPermissionForm({
  item,
  busy,
  onResolve,
  actionsClassName,
}: Omit<PermissionFormProps, 'guided' | 'collapsed' | 'onExpand'>) {
  const words = messages.guided;
  const denyButton = useRef<HTMLButtonElement>(null);
  const detail = permissionDetail(item);
  const blocked = isBlockedByAutoMode(item);

  useEffect(() => {
    if (item.startsOnDecline && !isTyping(document.activeElement)) denyButton.current?.focus();
  }, [item.startsOnDecline]);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        {blocked ? <p className="text-base font-medium">{words.blockedBecause}</p> : null}
        <p className="text-base">{plainConsequence(item)}</p>
      </div>
      <Collapsible
        summary={words.technicalDetails}
        triggerClassName="min-h-8 text-dense text-ink-muted max-shell:min-h-11"
        contentClassName="pt-1.5"
      >
        <pre className="rounded-md border border-line bg-surface p-3 font-mono text-dense break-all whitespace-pre-wrap">
          {detail.text}
        </pre>
      </Collapsible>
      <div className={cx(ACTION_ROW_CLASSES, actionsClassName)}>
        <Button
          size="lg"
          variant={item.startsOnDecline ? 'secondary' : 'primary'}
          disabled={busy}
          onClick={() => {
            onResolve({ decision: 'allow' });
          }}
        >
          {blocked ? words.allowBlocked : words.allow}
        </Button>
        <Button
          size="lg"
          ref={denyButton}
          variant={item.startsOnDecline ? 'primary' : 'secondary'}
          disabled={busy}
          onClick={() => {
            onResolve({ decision: 'deny' });
          }}
        >
          {blocked ? words.keepBlocked : words.deny}
        </Button>
      </div>
    </div>
  );
}

export function PermissionForm({
  item,
  busy,
  onResolve,
  actionsClassName,
  collapsed = false,
  onExpand,
  guided = false,
}: PermissionFormProps) {
  if (guided && !collapsed) {
    return (
      <GuidedPermissionForm
        item={item}
        busy={busy}
        onResolve={onResolve}
        {...(actionsClassName === undefined ? {} : { actionsClassName })}
      />
    );
  }
  return (
    <FullPermissionForm
      item={item}
      busy={busy}
      onResolve={onResolve}
      collapsed={collapsed}
      {...(actionsClassName === undefined ? {} : { actionsClassName })}
      {...(onExpand === undefined ? {} : { onExpand })}
    />
  );
}

function FullPermissionForm({
  item,
  busy,
  onResolve,
  actionsClassName,
  collapsed = false,
  onExpand,
}: PermissionFormProps) {
  const denyButton = useRef<HTMLButtonElement>(null);
  const detail = permissionDetail(item);
  const blocked = isBlockedByAutoMode(item);
  const detailLabel = (blocked ? BLOCKED_DETAIL_LABELS : DETAIL_LABELS)[detail.kind];

  useEffect(() => {
    if (item.startsOnDecline && !isTyping(document.activeElement)) denyButton.current?.focus();
  }, [item.startsOnDecline]);

  return (
    <div className={collapsed ? 'contents' : 'flex flex-col gap-4'}>
      <div className={cx('flex min-w-0 flex-col gap-1.5', collapsed && 'order-last basis-full')}>
        <span className={collapsed ? 'sr-only' : 'text-xs font-medium text-ink-muted'}>
          {detailLabel}
        </span>
        <ScrollArea
          label={detailLabel}
          className="rounded-md border border-line bg-surface"
          viewportClassName={collapsed ? 'max-h-12' : 'max-h-detail'}
        >
          <pre
            className={cx(
              'font-mono text-dense break-all whitespace-pre-wrap text-ink',
              collapsed ? 'px-2 py-1' : 'p-3',
            )}
          >
            {detail.text}
          </pre>
        </ScrollArea>
      </div>
      {blocked ? (
        <div className={cx(ACTION_ROW_CLASSES, actionsClassName)}>
          <Button
            size={collapsed ? 'sm' : 'md'}
            variant="primary"
            disabled={busy}
            onClick={() => {
              onResolve({ decision: 'allow' });
            }}
          >
            {messages.attention.autoDeniedAllow}
          </Button>
          <Button
            size={collapsed ? 'sm' : 'md'}
            ref={denyButton}
            disabled={busy}
            onClick={() => {
              onResolve({ decision: 'deny' });
            }}
          >
            {messages.attention.autoDeniedKeep}
          </Button>
        </div>
      ) : (
        <AskedPermissionActions
          item={item}
          busy={busy}
          denyButton={denyButton}
          onResolve={onResolve}
          collapsed={collapsed}
          {...(onExpand === undefined ? {} : { onExpand })}
          {...(actionsClassName === undefined ? {} : { actionsClassName })}
        />
      )}
    </div>
  );
}
