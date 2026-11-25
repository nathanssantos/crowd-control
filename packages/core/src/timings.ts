import type { TranscriptState } from './transcript.ts';

export const LONG_RUN_MS = 1000 * 30; // 30 s
export const LONG_COMMAND_MS = 1000 * 60; // 1 min
const RUNS_KEPT = 5;
const COMMAND_KEY_LENGTH = 80;
const DEFAULT_AGENT_TYPE = 'general-purpose';

export interface Timing {
  key: string;
  kind: 'agent' | 'command';
  label: string;
  typicalMs: number;
  shortestMs: number;
  longestMs: number;
  runs: number;
  lastAt: string;
}

export type Timings = Record<string, Timing>;

interface Run {
  key: string;
  kind: Timing['kind'];
  label: string;
  durationMs: number;
  at: string;
}

export function agentTimingKey(agentType: string | null): string {
  return `agent:${agentType ?? DEFAULT_AGENT_TYPE}`;
}

const SETS_THE_SCENE = /^(?:cd|export|source|\.|set|unset|pushd|popd)\s/;
const ASSIGNMENT = /^[a-z_]\w*=(?:"[^"]*"|'[^']*'|\S*)\s+/i;
const HEREDOC = /<<-?\s*['"]?(\w+)['"]?/;
const ENDS_A_STEP = new Set(['&&', '||', ';', '|', '>', '<', '\n']);

function withoutAssignments(step: string): string {
  let rest = step;
  while (ASSIGNMENT.test(rest)) rest = rest.replace(ASSIGNMENT, '');
  return rest;
}

function withoutHeredocBodies(command: string): string {
  const kept: string[] = [];
  let untilTag: string | null = null;
  for (const line of command.split('\n')) {
    if (untilTag !== null) {
      if (line.trim() === untilTag) untilTag = null;
      continue;
    }
    kept.push(line);
    untilTag = HEREDOC.exec(line)?.[1] ?? null;
  }
  return kept.join('\n');
}

interface Piece {
  text: string;
  endedBy: string;
}

function piecesOf(command: string): Piece[] {
  const pieces: Piece[] = [];
  let text = '';
  let quote: string | null = null;
  for (let index = 0; index < command.length; index += 1) {
    const character = command[index] ?? '';
    if (quote !== null) {
      if (character === quote) quote = null;
      text += character;
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      text += character;
      continue;
    }
    const two = command.slice(index, index + 2);
    const mark = ENDS_A_STEP.has(two) ? two : ENDS_A_STEP.has(character) ? character : null;
    if (mark === null) {
      text += character;
      continue;
    }
    pieces.push({ text, endedBy: mark });
    text = '';
    index += mark.length - 1;
  }
  pieces.push({ text, endedBy: '' });
  return pieces;
}

const STARTS_A_STEP = new Set(['&&', '||', ';', '\n', '']);

export function commandSteps(command: string): string[] {
  const pieces = piecesOf(withoutHeredocBodies(command));
  return pieces
    .filter((_, index) => STARTS_A_STEP.has(index === 0 ? '' : (pieces[index - 1]?.endedBy ?? '')))
    .map((piece) => withoutAssignments(piece.text.trim().replace(/\s\d$/, '')).trim())
    .filter((step) => step.length > 0 && !SETS_THE_SCENE.test(`${step} `))
    .map((step) => step.replace(/\s+/g, ' '));
}

export function commandLabel(command: string): string | null {
  const label = commandSteps(command).at(-1);
  return label ? label.slice(0, COMMAND_KEY_LENGTH) : null;
}

export function commandTimingKey(command: string): string | null {
  const label = commandLabel(command);
  return label === null ? null : `command:${label}`;
}

function elapsed(startedAt: string, finishedAt: string): number {
  return Date.parse(finishedAt) - Date.parse(startedAt);
}

function runsOf(transcript: TranscriptState): Run[] {
  const commandOfCall = new Map<string, string>();
  const runs: Run[] = [];
  for (const agent of Object.values(transcript.agents)) {
    if (agent.status !== 'completed' || agent.finishedAt === null) continue;
    runs.push({
      key: agentTimingKey(agent.agentType),
      kind: 'agent',
      label: agent.agentType ?? DEFAULT_AGENT_TYPE,
      durationMs: elapsed(agent.startedAt, agent.finishedAt),
      at: agent.finishedAt,
    });
  }
  const inBackground = new Set(
    Object.values(transcript.background).flatMap((work) => work.toolUseId ?? []),
  );
  for (const item of transcript.items) {
    if (item.kind !== 'tool' || item.name !== 'Bash') continue;
    const { command } = item.input;
    if (typeof command !== 'string' || item.agentToolUseId !== null) continue;
    commandOfCall.set(item.id, command);
    if (item.status !== 'done' || item.finishedAt === null || inBackground.has(item.id)) continue;
    const label = commandLabel(command);
    if (label === null) continue;
    runs.push({
      key: `command:${label}`,
      kind: 'command',
      label,
      durationMs: elapsed(item.ranSince ?? item.at, item.finishedAt),
      at: item.finishedAt,
    });
  }
  for (const work of Object.values(transcript.background)) {
    if (work.status !== 'completed' || work.finishedAt === null || work.toolUseId === null)
      continue;
    const label = commandLabel(commandOfCall.get(work.toolUseId) ?? '');
    if (label === null) continue;
    runs.push({
      key: `command:${label}`,
      kind: 'command',
      label,
      durationMs: elapsed(work.startedAt, work.finishedAt),
      at: work.finishedAt,
    });
  }
  return runs.filter(
    (run) =>
      Number.isFinite(run.durationMs) &&
      run.durationMs >= (run.kind === 'agent' ? LONG_RUN_MS : LONG_COMMAND_MS),
  );
}

function median(sorted: number[]): number {
  const middle = Math.floor(sorted.length / 2);
  const upper = sorted[middle] ?? 0;
  return sorted.length % 2 === 1 ? upper : Math.round(((sorted[middle - 1] ?? upper) + upper) / 2);
}

export function timingsOf(transcripts: TranscriptState[]): Timings {
  const byKey = new Map<string, Run[]>();
  for (const run of transcripts.flatMap(runsOf)) {
    byKey.set(run.key, [...(byKey.get(run.key) ?? []), run]);
  }
  const timings: Timings = {};
  for (const [key, all] of byKey) {
    const latest = all.sort((a, b) => a.at.localeCompare(b.at)).slice(-RUNS_KEPT);
    const durations = latest.map((run) => run.durationMs).sort((a, b) => a - b);
    const last = latest.at(-1);
    if (!last) continue;
    timings[key] = {
      key,
      kind: last.kind,
      label: last.label,
      typicalMs: median(durations),
      shortestMs: durations[0] ?? 0,
      longestMs: durations.at(-1) ?? 0,
      runs: latest.length,
      lastAt: last.at,
    };
  }
  return timings;
}

export interface Forecast {
  typicalMs: number;
  runs: number;
  endsAt: string;
  overdue: boolean;
}

export function forecastOf(
  timing: Timing | undefined,
  startedAt: string,
  now: Date,
): Forecast | null {
  if (!timing) return null;
  const endsAt = new Date(Date.parse(startedAt) + timing.typicalMs);
  if (Number.isNaN(endsAt.getTime())) return null;
  return {
    typicalMs: timing.typicalMs,
    runs: timing.runs,
    endsAt: endsAt.toISOString(),
    overdue: endsAt.getTime() < now.getTime(),
  };
}

export interface SessionForecast {
  endsAt: string | null;
  overdue: boolean;
  measured: number;
  unmeasured: number;
}

export function sessionForecast(
  transcript: TranscriptState,
  timings: Timings,
  now: Date,
): SessionForecast | null {
  const running = [
    ...Object.values(transcript.agents)
      .filter((agent) => agent.status === 'running')
      .map((agent) => forecastOf(timings[agentTimingKey(agent.agentType)], agent.startedAt, now)),
    ...Object.values(transcript.background)
      .filter((work) => work.status === 'running')
      .map((work) =>
        forecastOf(timings[backgroundKey(transcript, work.toolUseId)], work.startedAt, now),
      ),
  ];
  if (running.length === 0) return null;
  const known = running.flatMap((forecast) => forecast ?? []);
  const latest =
    known
      .map((forecast) => forecast.endsAt)
      .sort()
      .at(-1) ?? null;
  return {
    endsAt: latest,
    overdue: latest !== null && Date.parse(latest) < now.getTime(),
    measured: known.length,
    unmeasured: running.length - known.length,
  };
}

function backgroundKey(transcript: TranscriptState, toolUseId: string | null): string {
  const index = toolUseId === null ? undefined : transcript.toolIndex[toolUseId];
  const call = index === undefined ? undefined : transcript.items[index];
  const command = call?.kind === 'tool' ? call.input.command : undefined;
  return (typeof command === 'string' ? commandTimingKey(command) : null) ?? '';
}

export function backgroundTimingKey(
  transcript: TranscriptState,
  toolUseId: string | null,
): string | null {
  return backgroundKey(transcript, toolUseId) || null;
}
