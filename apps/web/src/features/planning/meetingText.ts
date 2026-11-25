import type { BlockerFact, MeetingSummary, MovedFact, WaitingFact } from '@crowd-control/protocol';
import { formatFullDate, formatHours } from '../../lib/format.ts';
import { messages } from '../../messages.ts';

const words = messages.meeting;

export interface MeetingSection {
  title: string;
  lines: string[];
}

function projectOf(summary: MeetingSummary, projectId: string): string {
  return summary.projects[projectId] ?? projectId;
}

function movedLine(summary: MeetingSummary, fact: MovedFact): string {
  const project = projectOf(summary, fact.projectId);
  switch (fact.kind) {
    case 'card_moved':
      return (fact.reached ? words.cardMoved : words.cardStopped)(
        project,
        fact.reference,
        fact.title,
        fact.from,
        fact.to,
      );
    case 'request_finished':
      return words.requestFinished(project, fact.title);
    case 'loop_finished':
      return words.loopFinished(project, fact.title, fact.done);
    case 'hours_logged':
      return words.hoursLogged(project, fact.reference, formatHours(fact.hours));
  }
}

function waitingLine(summary: MeetingSummary, fact: WaitingFact): string {
  const project = projectOf(summary, fact.projectId);
  if (fact.on === 'others') return words.waitsForOthers(project, fact.reference, fact.title);
  const forYou = words.waitsForYou;
  switch (fact.kind) {
    case 'question':
    case 'permission':
      return forYou[fact.kind](project, fact.reference);
    case 'loop_paused':
      return forYou.loop_paused(project, fact.reference);
    case 'review_requested':
    case 'open_threads':
    case 'changes_requested':
    case 'ready_to_merge':
    case 'card_rejected':
    case 'card_to_move':
      return forYou[fact.kind](project, fact.reference, fact.title);
    default:
      return forYou.other(project, fact.reference, fact.title);
  }
}

function blockerLine(summary: MeetingSummary, fact: BlockerFact): string {
  return words.blocked[fact.kind](projectOf(summary, fact.projectId), fact.reference);
}

export function meetingSections(summary: MeetingSummary): MeetingSection[] {
  return [
    { title: words.moved, lines: summary.moved.map((fact) => movedLine(summary, fact)) },
    { title: words.waiting, lines: summary.waiting.map((fact) => waitingLine(summary, fact)) },
    { title: words.blockers, lines: summary.blockers.map((fact) => blockerLine(summary, fact)) },
    {
      title: words.running,
      lines: summary.running.map((fact) =>
        words.runningNow(projectOf(summary, fact.projectId), fact.title),
      ),
    },
  ];
}

export function meetingText(summary: MeetingSummary): string {
  const since = formatFullDate(summary.since) ?? summary.since;
  const sections = meetingSections(summary).map(({ title, lines }) =>
    [
      title,
      ...(lines.length === 0 ? [`- ${words.nothing}`] : lines.map((line) => `- ${line}`)),
    ].join('\n'),
  );
  return [words.heading(since), ...sections].join('\n\n');
}
