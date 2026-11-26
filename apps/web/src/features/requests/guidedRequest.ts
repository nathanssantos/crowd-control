import { type ActionPlaceholder, requestOfAction } from '@crowd-control/core';
import type { WorkAction } from '@crowd-control/protocol';

export type GuidedValues = Record<ActionPlaceholder, string>;

export function guidedRequestText(
  action: WorkAction,
  values: GuidedValues,
  details: string,
): string {
  const request = requestOfAction(action.request, {
    key: values.key.trim(),
    title: values.title.trim(),
    url: values.url.trim() === '' ? null : values.url.trim(),
  });
  const more = details.trim();
  return more === '' ? request : `${request}\n\n${more}`;
}
