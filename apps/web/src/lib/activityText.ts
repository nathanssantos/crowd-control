import { messages } from '../messages.ts';
import type { OngoingActivity } from '../store/panelStore.ts';
import { formatTokens } from './format.ts';

const MS_PER_SECOND = 1000;

export function activityText(activity: OngoingActivity): string {
  switch (activity.kind) {
    case 'compacting':
      return messages.activity.compacting;
    case 'requesting':
      return messages.activity.requesting;
    case 'thinking':
      return activity.tokens > 0
        ? messages.activity.thinkingTokens(formatTokens(activity.tokens))
        : messages.activity.thinking;
    case 'tool_progress':
      return messages.activity.tool(activity.toolName, Math.round(activity.elapsedSeconds));
    case 'api_retry':
      return messages.activity.retry(
        activity.status,
        Math.round(activity.retryDelayMs / MS_PER_SECOND),
        activity.attempt,
        activity.maxRetries,
      );
    case 'hook':
      return messages.activity.hook(activity.name, activity.event);
    case 'notification':
      return activity.text;
  }
}

export function countsItsOwnTime(activity: OngoingActivity): boolean {
  return activity.kind === 'tool_progress' || activity.kind === 'api_retry';
}

export function activitySpokenText(activity: OngoingActivity): string {
  if (activity.kind === 'thinking') return messages.activity.thinking;
  if (activity.kind === 'tool_progress') return messages.activity.toolName(activity.toolName);
  return activityText(activity);
}
