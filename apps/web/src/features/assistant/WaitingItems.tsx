import type { ItemDecision, ProposalItem } from '@crowd-control/protocol';
import { Badge, Button } from '@crowd-control/ui';
import { useEffect, useId, useRef, useState } from 'react';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { messages } from '../../messages.ts';
import { useApiClient } from '../../panelContext.ts';

const words = messages.assistant;
const VISIBLE_SHARE = 0.5;

function shown(value: unknown): string {
  if (typeof value === 'string') return value;
  if (typeof value === 'boolean') return value ? 'ligado' : 'desligado';
  return JSON.stringify(value);
}

function useMarkShown(itemId: string, element: React.RefObject<HTMLElement | null>): void {
  const client = useApiClient();
  useEffect(() => {
    const target = element.current;
    if (target === null) return undefined;
    const tell = () => {
      client.assistantItemShown(itemId).catch((error: unknown) => {
        console.warn('the service did not hear that an item was shown', error);
      });
    };
    if (typeof IntersectionObserver !== 'function') {
      tell();
      return undefined;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          tell();
        }
      },
      { threshold: VISIBLE_SHARE },
    );
    observer.observe(target);
    return () => {
      observer.disconnect();
    };
  }, [client, itemId, element]);
}

interface AnswerButtonsProps {
  item: ProposalItem;
  onAnswer: (decision: ItemDecision) => void;
  answering: boolean;
}

function AnswerButtons({ item, onAnswer, answering }: AnswerButtonsProps) {
  return (
    <div className="flex gap-2">
      <Button
        size="sm"
        className="flex-1"
        aria-label={words.denyItem(item.summary)}
        disabled={answering}
        onClick={() => {
          onAnswer('deny');
        }}
      >
        {words.deny}
      </Button>
      <Button
        size="sm"
        variant="primary"
        className="flex-1"
        aria-label={words.approveItem(item.summary)}
        disabled={answering}
        onClick={() => {
          onAnswer('approve');
        }}
      >
        {words.approve}
      </Button>
    </div>
  );
}

function WaitingItem({
  item,
  onAnswer,
  answering,
}: {
  item: ProposalItem;
  onAnswer: (decision: ItemDecision) => void;
  answering: boolean;
}) {
  const row = useRef<HTMLLIElement>(null);
  const summaryId = useId();
  useMarkShown(item.id, row);
  const screenOnly = item.gateClass === 'screen_only';
  return (
    <li
      ref={row}
      aria-labelledby={summaryId}
      data-item={item.id}
      className="flex flex-col gap-2 rounded-lg border-l-2 border-attention bg-attention-soft px-3 py-2.5"
    >
      <p id={summaryId} className="text-dense font-medium text-pretty wrap-break-word">
        {item.summary}
      </p>
      {screenOnly ? <p className="text-xs text-attention-ink">{words.itemScreenOnlyHint}</p> : null}
      {item.setting === null ? null : (
        <p className="text-xs text-ink-muted">
          {words.itemChange(shown(item.setting.before), shown(item.setting.after))}
        </p>
      )}
      <div>
        <Badge tone="neutral">{screenOnly ? words.itemScreenOnly : words.itemAuthorize}</Badge>
      </div>
      <AnswerButtons item={item} onAnswer={onAnswer} answering={answering} />
    </li>
  );
}

export function WaitingItems({ items }: { items: ProposalItem[] }) {
  const client = useApiClient();
  const headingId = useId();
  const [answering, setAnswering] = useState<string | null>(null);
  const [failure, setFailure] = useState<unknown>(null);
  if (items.length === 0) return null;
  const answer = (itemId: string, decision: ItemDecision) => {
    if (answering !== null) return;
    setAnswering(itemId);
    client
      .assistantAnswerItem(itemId, decision)
      .then(
        () => {
          setFailure(null);
        },
        (error: unknown) => {
          setFailure(error);
        },
      )
      .finally(() => {
        setAnswering(null);
      });
  };
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <h2
        id={headingId}
        className="text-xs font-semibold tracking-label text-attention-ink uppercase"
      >
        {words.itemsTitle}
      </h2>
      <ul className="flex flex-col gap-2">
        {items.map((item) => (
          <WaitingItem
            key={item.id}
            item={item}
            answering={answering === item.id}
            onAnswer={(decision) => {
              answer(item.id, decision);
            }}
          />
        ))}
      </ul>
      {failure === null ? null : <FailureNotice summary={words.answerFailed} error={failure} />}
    </section>
  );
}
