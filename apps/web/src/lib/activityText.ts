import { messages } from '../messages.ts';
import type { OngoingActivity } from '../store/panelStore.ts';
import { formatTokens } from './format.ts';
import { categoryOf } from './toolCategory.ts';

const MS_PER_SECOND = 1000;

export interface ActivityWords {
  words: string;
  figures: string | null;
}

export function toolActivityWords(toolName: string, seconds: number): ActivityWords {
  return {
    words: messages.activity.toolSince(toolName),
    figures: messages.activity.toolSeconds(Math.round(seconds)),
  };
}

export function activityWords(activity: OngoingActivity): ActivityWords {
  switch (activity.kind) {
    case 'compacting':
      return { words: messages.activity.compacting, figures: null };
    case 'requesting':
      return { words: messages.activity.requesting, figures: null };
    case 'thinking':
      return {
        words: messages.activity.thinking,
        figures:
          activity.tokens > 0
            ? messages.activity.thinkingTokens(formatTokens(activity.tokens))
            : null,
      };
    case 'tool_progress':
      return toolActivityWords(activity.toolName, activity.elapsedSeconds);
    case 'api_retry':
      return {
        words: messages.activity.retry(activity.status),
        figures: messages.activity.retryFigures(
          Math.round(activity.retryDelayMs / MS_PER_SECOND),
          activity.attempt,
          activity.maxRetries,
        ),
      };
    case 'hook':
      return { words: messages.activity.hook(activity.name, activity.event), figures: null };
    case 'notification':
      return { words: activity.text, figures: null };
  }
}

export function activityText(activity: OngoingActivity): string {
  const { words, figures } = activityWords(activity);
  return figures === null ? words : `${words} ${figures}`;
}

export function countsItsOwnTime(activity: OngoingActivity): boolean {
  return activity.kind === 'tool_progress' || activity.kind === 'api_retry';
}

export function saysTheAgentWorks(activity: OngoingActivity): boolean {
  return activity.kind !== 'notification';
}

export function activitySpokenText(activity: OngoingActivity): string {
  if (activity.kind === 'thinking') return messages.activity.thinking;
  if (activity.kind === 'tool_progress') return messages.activity.toolName(activity.toolName);
  return activityText(activity);
}

export function plainActivityWords(activity: OngoingActivity): ActivityWords {
  switch (activity.kind) {
    case 'requesting':
      return { words: messages.guided.requesting, figures: null };
    case 'compacting':
      return { words: messages.guided.compacting, figures: null };
    case 'hook':
      return { words: messages.guided.hook, figures: null };
    case 'tool_progress':
      return plainToolActivityWords(activity.toolName, activity.elapsedSeconds);
    default:
      return activityWords(activity);
  }
}

export function plainToolActivityWords(toolName: string, seconds: number): ActivityWords {
  return {
    words: messages.guided.doing[categoryOf(toolName)],
    figures: messages.activity.toolSeconds(Math.round(seconds)),
  };
}
