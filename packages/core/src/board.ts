import type { BoardRules, MoveRefusal, Request } from '@crowd-control/protocol';

function folded(name: string): string {
  return name
    .normalize('NFD')
    .replaceAll(/\p{Mn}/gu, '')
    .trim()
    .toLowerCase();
}

export function sameColumn(one: string, other: string): boolean {
  return folded(one) === folded(other);
}

export function moveDestinations(rules: BoardRules, status: string): string[] {
  if (rules.mover === 'none') return [];
  const open = rules.columns
    .filter((column) => column.closed === null && !sameColumn(column.name, status))
    .map((column) => column.name);
  if (rules.mover === 'move') return open;
  const last = rules.claimPath.at(-1);
  const onThePath = rules.claimPath.slice(0, -1).some((step) => sameColumn(step, status));
  return last !== undefined && onThePath ? open.filter((name) => sameColumn(name, last)) : [];
}

export function whyNotOffered(
  rules: BoardRules,
  status: string,
  destination: string,
): MoveRefusal | null {
  if (rules.blockedBy !== null) return rules.blockedBy;
  if (sameColumn(status, destination)) return 'already_there';
  const column = rules.columns.find((known) => sameColumn(known.name, destination));
  if (!column) return 'unknown_column';
  if (column.closed !== null) return column.closed;
  return moveDestinations(rules, status).some((name) => sameColumn(name, destination))
    ? null
    : 'outside_the_claim_path';
}

const PART_OF_A_WORD = /[\p{L}\p{N}]/u;

function citesWholeWord(text: string, cited: string): boolean {
  const haystack = text.toLowerCase();
  const needle = cited.toLowerCase();
  if (needle.length === 0) return false;
  for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, at + 1)) {
    const before = haystack.charAt(at - 1);
    const after = haystack.charAt(at + needle.length);
    if (!PART_OF_A_WORD.test(before) && !PART_OF_A_WORD.test(after)) return true;
  }
  return false;
}

export interface CitedCard {
  projectId: string;
  key: string;
  url: string | null;
}

export interface CitingSession {
  sessionId: string;
  requestIds: string[];
}

export function citesCard(text: string, card: Pick<CitedCard, 'key' | 'url'>): boolean {
  return citesWholeWord(text, card.key) || (card.url !== null && citesWholeWord(text, card.url));
}

type CitableRequest = Pick<Request, 'id' | 'projectId' | 'sessionId' | 'text' | 'createdAt'>;

export function sessionsCiting(
  requests: Record<string, CitableRequest>,
  card: CitedCard,
): CitingSession[] {
  const citing = Object.values(requests)
    .filter((request) => request.projectId === card.projectId && citesCard(request.text, card))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const bySession = new Map<string, string[]>();
  for (const request of citing) {
    bySession.set(request.sessionId, [...(bySession.get(request.sessionId) ?? []), request.id]);
  }
  return [...bySession].map(([sessionId, requestIds]) => ({ sessionId, requestIds }));
}

export interface ActionSubject {
  key: string;
  title: string;
  url: string | null;
}

const PLACEHOLDER = /\{(key|title|url)\}/g;

export type ActionPlaceholder = 'key' | 'title' | 'url';

export function placeholdersOf(template: string): ActionPlaceholder[] {
  const found = [...template.matchAll(PLACEHOLDER)].map((match) => match[1] as ActionPlaceholder);
  return [...new Set(found)];
}

export function requestOfAction(template: string, subject: ActionSubject): string {
  return template
    .replaceAll(PLACEHOLDER, (_whole, name: 'key' | 'title' | 'url') => subject[name] ?? '')
    .trim();
}
