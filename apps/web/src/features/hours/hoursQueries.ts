export function workItemHoursQueryKey(projectId: string, cardKey: string) {
  return ['work-item-hours', projectId, cardKey] as const;
}

const entryTime = new Intl.DateTimeFormat('pt-BR', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

export function formatEntryTime(at: string): string {
  const time = new Date(at);
  return Number.isNaN(time.getTime()) ? at : entryTime.format(time);
}
