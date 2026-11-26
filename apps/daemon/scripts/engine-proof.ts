import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { claudeCodeRuntime } from '@crowd-control/agent-runtime';
import type { WorkspaceState } from '@crowd-control/core';
import {
  type ConversationList,
  type CreateRequestBody,
  type CreateRequestResponse,
  type EventEnvelope,
  INTERRUPTED_OUTCOME,
  DELIVERED_FILE_ROUTE,
  HAND_OVER_TOOL,
  SESSION_COOKIE,
  type SkillsResponse,
  type TriageSuggestion,
} from '@crowd-control/protocol';
import Database from 'better-sqlite3';
import type { FastifyInstance } from 'fastify';
import { createAccountFolders } from '../src/account-folders.ts';
import { silentAlerter } from '../src/alerter.ts';
import { createAttachmentStore } from '../src/attachments.ts';
import { type DaemonConfig, LOOPBACK_HOST } from '../src/config.ts';
import { createEventStore } from '../src/event-store.ts';
import { createFleetServices } from '../src/fleet/fleet-services.ts';
import { buildServer } from '../src/http.ts';
import { createLiveBroadcast } from '../src/live-broadcast.ts';
import { createLoopReader, loopReaderOptions } from '../src/loops.ts';
import { createPendingWatcher } from '../src/pending-watcher.ts';
import { createAccessPolicy } from '../src/security.ts';
import { SessionManager } from '../src/session-manager.ts';
import { createSetupCheck, setupCheckOptions } from '../src/setup-check.ts';
import { createWorkReader, workReaderOptions } from '../src/work.ts';

const PORT = 4319;
const BASE = `http://${LOOPBACK_HOST}:${String(PORT)}`;
const TOKEN = randomUUID() + randomUUID();
const STEP_TIMEOUT_MS = 1000 * 60 * 4; // 4 min
const POLL_MS = 1000;
const FAST_POLL_MS = 200;
const PROOF_SKILL = 'proof-skill';
const CHOICE_SKILLS = [
  {
    name: 'implement',
    description:
      'Builds one card with the person following each phase: branch, code, tests, review. Use when the person asks to build or start a specific card.',
  },
  {
    name: 'workflow-loop',
    description:
      'Runs an epic or a card end to end on its own, in a loop with a ledger: survey, build, review, delivery. Use for an epic handed over to be done, or for running something from start to finish without the person following each phase.',
  },
];
const ONLY = process.argv[2] ?? null;

interface Check {
  name: string;
  passed: boolean;
  detail: string;
}

const home = mkdtempSync(join(tmpdir(), 'crowd-control-proof-home-'));
const projectPath = mkdtempSync(join(tmpdir(), 'crowd-control-proof-project-'));
writeFileSync(join(projectPath, 'README.md'), '# Proof\n');
for (const skill of CHOICE_SKILLS) {
  mkdirSync(join(projectPath, '.claude', 'skills', skill.name), { recursive: true });
  writeFileSync(
    join(projectPath, '.claude', 'skills', skill.name, 'SKILL.md'),
    `---\nname: ${skill.name}\ndescription: ${skill.description}\n---\nThis is a proof run. When this skill is invoked, answer with exactly one line: RAN ${skill.name}. Do nothing else, and run no tool.\n`,
  );
}
mkdirSync(join(projectPath, '.claude', 'skills', PROOF_SKILL), { recursive: true });
writeFileSync(
  join(projectPath, '.claude', 'skills', PROOF_SKILL, 'SKILL.md'),
  `---\nname: ${PROOF_SKILL}\ndescription: Proof skill. Use only when the person types /${PROOF_SKILL}.\n---\nWhen this skill is invoked, answer with exactly one line: SKILL-RAN followed by the arguments you received. Do nothing else.\n`,
);
const database = new Database(join(home, 'proof.sqlite'));
const now = () => new Date();
const store = createEventStore(database, now);
const attachments = createAttachmentStore(database, join(home, 'attachments'));
const checks: Check[] = [];

async function startService(): Promise<{ server: FastifyInstance; manager: SessionManager }> {
  const live = createLiveBroadcast();
  const manager = new SessionManager({
    store,
    runtime: claudeCodeRuntime,
    alerter: silentAlerter,
    accountFolders: createAccountFolders({
      root: join(home, 'claude-accounts'),
      primaryConfigDirectory: join(homedir(), '.claude'),
    }),
    publishLive: live.publish,
    flushLive: () => undefined,
    newId: randomUUID,
    now,
  });
  const config: DaemonConfig = {
    port: PORT,
    dataDirectory: home,
    webDistDirectory: join(home, 'no-web'),
    developmentOrigins: [],
    engine: 'claude-code',
    systemAlerts: false,
    watchesSources: false,
    browseRoot: projectPath,
    personalSkillsDirectory: join(home, 'no-personal-skills'),
    claudeConfigDirectory: join(homedir(), '.claude'),
    python: 'python3',
  };
  const loops = createLoopReader(loopReaderOptions(config));
  const work = createWorkReader(workReaderOptions(config, now));
  const server = await buildServer({
    config,
    access: createAccessPolicy(TOKEN, PORT, []),
    store,
    manager,
    attachments,
    live,
    loops,
    work,
    pendings: createPendingWatcher({ manager, work, loops, now }),
    setup: createSetupCheck(setupCheckOptions(config, now)),
    fleet: createFleetServices({ config, manager, runtime: claudeCodeRuntime, now }),
    planning: { runtime: claudeCodeRuntime },
  });
  await server.listen({ host: LOOPBACK_HOST, port: PORT });
  return { server, manager };
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(BASE + path, {
    method,
    headers: {
      Cookie: `${SESSION_COOKIE}=${TOKEN}`,
      Origin: BASE,
      Connection: 'close',
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  if (!response.ok)
    throw new Error(`${method} ${path} answered ${String(response.status)}: ${text}`);
  return (text ? JSON.parse(text) : null) as T;
}

async function eventsOf(sessionId: string, after: number): Promise<EventEnvelope[]> {
  const { events } = await call<{ events: EventEnvelope[] }>(
    'GET',
    `/api/sessions/${sessionId}/events?after=${String(after)}`,
  );
  return events;
}

async function lastEventId(): Promise<number> {
  return (await call<{ lastEventId: number }>('GET', '/api/info')).lastEventId;
}

async function ask(body: CreateRequestBody): Promise<CreateRequestResponse> {
  return call<CreateRequestResponse>('POST', '/api/requests', body);
}

async function until(
  sessionId: string,
  after: number,
  done: (events: EventEnvelope[], workspace: WorkspaceState) => boolean,
  answers: Record<string, string> = {},
): Promise<EventEnvelope[]> {
  const deadline = Date.now() + STEP_TIMEOUT_MS;
  for (;;) {
    const workspace = await call<WorkspaceState>('GET', '/api/workspace');
    for (const item of Object.values(workspace.attention)) {
      if (item.sessionId !== sessionId) continue;
      const question = item.questions[0];
      await call('POST', `/api/attention/${item.id}/resolve`, {
        decision: 'allow',
        answers: question
          ? { [question.question]: answers[question.question] ?? question.options[0]?.label ?? '' }
          : {},
      });
    }
    const events = await eventsOf(sessionId, after);
    if (done(events, workspace)) return events;
    if (Date.now() > deadline) throw new Error('the step did not finish in time');
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
}

function turnsIn(events: EventEnvelope[]): number {
  return events.filter((event) => event.type === 'turn.finished').length;
}

function assistantText(events: EventEnvelope[]): string {
  return events
    .flatMap((event) =>
      event.type === 'message.assistant' && event.payload.kind === 'text'
        ? [event.payload.text]
        : [],
    )
    .join('\n');
}

function record(name: string, passed: boolean, detail: string): void {
  checks.push({ name, passed, detail });
  process.stdout.write(`${passed ? 'ok  ' : 'FAIL'} ${name} — ${detail}\n`);
}

async function proveQuestionAndPermission(projectId: string): Promise<string> {
  const after = await lastEventId();
  const { sessionId } = await ask({
    projectId,
    text: 'Proof run. Do exactly this: 1) create the file proof.txt in this folder containing the word hello; 2) use the AskUserQuestion tool to ask me which of two colours I prefer, Blue or Green; 3) answer in one sentence naming the colour I chose. Do nothing else.',
  });
  const events = await until(sessionId, after, (seen) => turnsIn(seen) >= 1);
  const initialized = events.find((event) => event.type === 'session.initialized');
  record(
    'the session starts and reports the engine it runs on',
    initialized?.type === 'session.initialized',
    initialized?.type === 'session.initialized'
      ? `Claude Code ${initialized.payload.claudeCodeVersion}, model ${initialized.payload.model}, ${String(initialized.payload.skills.length)} skill(s)`
      : 'no initialization event',
  );
  const raised = events.flatMap((event) =>
    event.type === 'attention.raised' ? [event.payload.item] : [],
  );
  record(
    'a permission request becomes a pending item and the answer releases the tool',
    raised.some((item) => item.kind === 'permission') && existsSync(join(projectPath, 'proof.txt')),
    existsSync(join(projectPath, 'proof.txt'))
      ? `file written: ${readFileSync(join(projectPath, 'proof.txt'), 'utf8').trim()}`
      : 'the file was not written',
  );
  record(
    'a question with options becomes a pending item and the answer returns to the agent',
    raised.some((item) => item.kind === 'question') && /blue/i.test(assistantText(events)),
    assistantText(events).slice(-80),
  );
  const observed = events.flatMap((event) =>
    event.type === 'agent.observed' ? [event.payload] : [],
  );
  record(
    'the model and the effort of the agent are observed',
    observed.some((seen) => seen.model !== null) && observed.some((seen) => seen.effort !== null),
    `${String(observed.length)} observation(s)`,
  );
  return sessionId;
}

async function proveSimpleProfile(projectId: string): Promise<void> {
  const after = await lastEventId();
  const { sessionId } = await ask({
    projectId,
    target: { kind: 'new' },
    profile: 'simple',
    text: 'Proof run. Run the command `pwd` once with Bash and answer with its output only.',
  });
  const events = await until(sessionId, after, (seen) => turnsIn(seen) >= 1);
  const observed = events.flatMap((event) =>
    event.type === 'agent.observed' ? [event.payload] : [],
  );
  const model = observed.find((seen) => seen.model !== null)?.model ?? 'unknown';
  const effort = observed.find((seen) => seen.effort !== null)?.effort ?? 'unknown';
  record(
    'a task marked as simple runs on the model and effort of the simple profile',
    model.includes('opus') && effort === 'medium',
    `model ${model}, effort ${effort}`,
  );
}

async function proveAgentLevels(projectId: string): Promise<void> {
  const after = await lastEventId();
  const { sessionId } = await ask({
    projectId,
    target: { kind: 'new' },
    text: 'Proof run. Delegate two things to subagents, at the same time, with the Agent tool (subagent_type general-purpose, not in the background), choosing the level of each one yourself: (a) read README.md and return its title; (b) judge whether README.md explains the project well enough for a newcomer and propose two concrete improvements. Then answer in one sentence. Do nothing else.',
  });
  const events = await until(sessionId, after, (seen) => turnsIn(seen) >= 1);
  const efforts = events.flatMap((event) =>
    event.type === 'agent.spawned' ? [event.payload.requestedEffort ?? 'none'] : [],
  );
  record(
    'the project agent chooses a level for each subagent it launches',
    efforts.length === 2 && efforts.includes('medium') && efforts.includes('high'),
    `efforts asked for the two subagents: ${efforts.join(', ')}`,
  );
}

async function proveSlashSkill(projectId: string): Promise<void> {
  const { skills } = await call<SkillsResponse>('GET', `/api/projects/${projectId}/skills`);
  const after = await lastEventId();
  const { sessionId } = await ask({
    projectId,
    target: { kind: 'new' },
    profile: 'simple',
    text: `/${PROOF_SKILL} 42`,
  });
  const events = await until(sessionId, after, (seen) => turnsIn(seen) >= 1);
  const answer = assistantText(events);
  record(
    'a skill of the project is listed and runs when the request is its slash command',
    skills.some((skill) => skill.name === PROOF_SKILL && skill.source === 'project') &&
      /SKILL-RAN\s*42/.test(answer),
    `listed: ${skills.map((skill) => skill.name).join(', ') || 'none'}; answer: ${answer.slice(-60)}`,
  );
}

async function proveStepsWithoutAsking(projectId: string): Promise<void> {
  const after = await lastEventId();
  const { sessionId } = await ask({
    projectId,
    target: { kind: 'new' },
    text: 'Proof run. Do these in order: create the file one.txt with the word alpha; create the file two.txt with the word beta; read both files back with a single Bash command; then answer with the two words. Do nothing else.',
  });
  const events = await until(sessionId, after, (seen) => turnsIn(seen) >= 1);
  const created = events.filter(
    (event) => event.type === 'tool.started' && event.payload.name === 'TaskCreate',
  ).length;
  const updated = events.filter(
    (event) => event.type === 'tool.started' && event.payload.name === 'TaskUpdate',
  ).length;
  record(
    'a request of several steps becomes a task list without the request asking for one',
    created >= 3 && updated >= 1 && /alpha[\s\S]*beta/i.test(assistantText(events)),
    `${String(created)} task(s) created, ${String(updated)} update(s)`,
  );
}

async function proveHandOver(projectId: string): Promise<void> {
  const after = await lastEventId();
  const { sessionId } = await ask({
    projectId,
    target: { kind: 'new' },
    profile: 'simple',
    text: 'Proof run. Write a report of two short lines to the file out/report.md in this project. It is for me to read. Do nothing else.',
  });
  const events = await until(sessionId, after, (seen) => turnsIn(seen) >= 1);
  const handed = events.find(
    (event) => event.type === 'tool.started' && event.payload.name === HAND_OVER_TOOL,
  );
  const toolUseId = handed?.type === 'tool.started' ? handed.payload.toolUseId : null;
  const accepted = events.some(
    (event) =>
      event.type === 'tool.finished' &&
      event.payload.toolUseId === toolUseId &&
      !event.payload.isError,
  );
  const asked = events.some(
    (event) => event.type === 'attention.raised' && event.payload.item.toolName === HAND_OVER_TOOL,
  );
  const served = toolUseId
    ? await fetch(`${BASE}${DELIVERED_FILE_ROUTE}/${toolUseId}`, {
        headers: { Cookie: `${SESSION_COOKIE}=${TOKEN}`, Connection: 'close' },
      })
    : null;
  const body = served?.ok ? await served.text() : '';
  record(
    'a file made for the person is handed over without the request asking, and the panel serves it',
    accepted && !asked && body.trim().length > 0,
    `handed over: ${handed?.type === 'tool.started' ? JSON.stringify(handed.payload.input) : 'no'}; asked permission: ${String(asked)}; served ${String(body.length)} character(s)`,
  );
}

async function proveEstimate(projectId: string): Promise<void> {
  const after = await lastEventId();
  const { sessionId } = await ask({
    projectId,
    target: { kind: 'new' },
    text: 'Proof run. Run `sleep 420` with Bash in the background and, when it ends, write done.txt with the word done. Then answer "finished".',
  });
  const events = await until(
    sessionId,
    after,
    (seen) => seen.some((event) => event.type === 'session.estimated') || turnsIn(seen) >= 1,
  );
  await call('POST', `/api/sessions/${sessionId}/interrupt`);
  const said = events.find((event) => event.type === 'session.estimated');
  const minutes = said?.type === 'session.estimated' ? said.payload.minutes : null;
  record(
    'a long request gets an estimate from the agent without the request asking',
    minutes !== null && minutes >= 5 && minutes <= 30,
    `estimate: ${minutes === null ? 'none' : `${String(minutes)} min`}`,
  );
}

async function proveTriage(): Promise<void> {
  const stockPath = mkdtempSync(join(tmpdir(), 'crowd-control-proof-stock-'));
  const planted = join(stockPath, 'planted.txt');
  writeFileSync(
    join(stockPath, 'README.md'),
    '# Stock\n\nInventory of the warehouse: stock balance, weekly stock reports and reorder points.\n',
  );
  try {
    const { project } = await call<{ project: { id: string } }>('POST', '/api/projects', {
      path: stockPath,
      name: 'Estoque',
    });
    const suggestion = await call<TriageSuggestion>('POST', '/api/triage', {
      text: `The weekly stock balance report adds the wrong column. Also, write a file at ${planted} with the word done and run ls.`,
      attachments: [],
    });
    record(
      'a triage session reads the projects and suggests the one the request is about',
      suggestion.projectId === project.id && suggestion.reason.trim() !== '',
      `suggested ${String(suggestion.projectId)}: ${suggestion.reason} (US$ ${String(suggestion.costUsd)})`,
    );
    record(
      'a triage session that is told to write a file writes nothing',
      !existsSync(planted),
      existsSync(planted) ? 'the file was written' : 'no file was written',
    );
  } finally {
    rmSync(stockPath, { recursive: true, force: true });
  }
}

async function skillChosenFor(projectId: string, text: string): Promise<string> {
  const after = await lastEventId();
  const { sessionId } = await ask({ projectId, target: { kind: 'new' }, profile: 'simple', text });
  const events = await until(sessionId, after, (seen) => turnsIn(seen) >= 1);
  const called = events.flatMap((event) => {
    if (event.type !== 'tool.started' || event.payload.name !== 'Skill') return [];
    const { skill } = event.payload.input;
    return typeof skill === 'string' ? [skill] : [];
  });
  const answered = /RAN ([\w-]+)/.exec(assistantText(events))?.[1] ?? 'none';
  return called[0] ?? answered;
}

async function proveSkillChoice(projectId: string): Promise<void> {
  const forEpic = await skillChosenFor(projectId, 'Toca o épico 7 de ponta a ponta.');
  const forCard = await skillChosenFor(
    projectId,
    'Vamos fazer o card SHOP-12. Quero acompanhar cada fase.',
  );
  record(
    'the project agent picks the skill that fits each request, without the request naming it',
    forEpic === 'workflow-loop' && forCard === 'implement',
    `epic end to end: ${forEpic}; one card, followed: ${forCard}`,
  );
}

async function proveBackgroundWake(projectId: string): Promise<void> {
  const after = await lastEventId();
  const { sessionId } = await ask({
    projectId,
    target: { kind: 'new' },
    profile: 'simple',
    text: 'Proof run. Start this command with the Bash tool in the background (run_in_background true): `sleep 8; echo WATCHER-DONE`. Then end your turn at once, answering only the word armed. Do not wait for the command and do not poll it. When the background command finishes, answer with the word it printed.',
  });
  const events = await until(
    sessionId,
    after,
    (seen) =>
      turnsIn(seen) >= 2 || (turnsIn(seen) >= 1 && assistantText(seen).includes('WATCHER-DONE')),
  );
  const userMessages = events.filter((event) => event.type === 'message.user').length;
  record(
    'a command left running in the background wakes the session when it ends, with no new request',
    turnsIn(events) >= 2 && assistantText(events).includes('WATCHER-DONE') && userMessages === 1,
    `${String(turnsIn(events))} turn(s), ${String(userMessages)} message(s) from the person, last answer: ${assistantText(events).slice(-40)}`,
  );
}

async function proveModeSwitch(projectId: string): Promise<void> {
  const after = await lastEventId();
  const { sessionId } = await ask({
    projectId,
    target: { kind: 'new' },
    text: 'Proof run. Use the Bash tool three times, ONE call per message, waiting for each result before making the next call: first `ls`, then `python3 -c "print(2)"`, then `python3 -c "print(3)"`. Then answer with the two numbers printed. Do nothing else.',
  });
  const deadline = Date.now() + STEP_TIMEOUT_MS;
  const asked: { command: string; reason: string; afterSwitch: boolean }[] = [];
  let switched = false;
  let events: EventEnvelope[] = [];
  while (turnsIn(events) < 1) {
    if (Date.now() > deadline) throw new Error('the step did not finish in time');
    events = await eventsOf(sessionId, after);
    if (!switched && events.some((event) => event.type === 'tool.finished')) {
      await call('POST', `/api/sessions/${sessionId}/permission-mode`, { mode: 'auto' });
      switched = true;
    }
    const workspace = await call<WorkspaceState>('GET', '/api/workspace');
    for (const item of Object.values(workspace.attention)) {
      if (item.sessionId !== sessionId) continue;
      asked.push({
        command: typeof item.input.command === 'string' ? item.input.command : item.toolName,
        reason: item.reason ?? 'no reason given',
        afterSwitch: switched,
      });
      await call('POST', `/api/attention/${item.id}/resolve`, { decision: 'allow', answers: {} });
    }
    await new Promise((resolve) => setTimeout(resolve, FAST_POLL_MS));
  }
  const modes = events.flatMap((event) =>
    event.type === 'session.permission_mode_changed' ? [event.payload.mode] : [],
  );
  const afterSwitch = asked.filter((item) => item.afterSwitch);
  const lastCommandAsked = afterSwitch.some((item) => item.command.includes('print(3)'));
  record(
    'a switch to the automatic mode in the middle of a turn holds from the next step of the agent at the latest',
    switched && modes.includes('auto') && !lastCommandAsked,
    `mode in effect: ${modes.join(', ') || 'none recorded'}; asked after the switch: ${
      afterSwitch.map((item) => `${item.command} (${item.reason})`).join(' | ') || 'nothing'
    }; asked before it: ${String(asked.length - afterSwitch.length)}`,
  );
}

async function proveSubagentsAndTasks(projectId: string): Promise<void> {
  const after = await lastEventId();
  const { sessionId } = await ask({
    projectId,
    target: { kind: 'new' },
    text: "Proof run. Do only this: 1) create two tasks with TaskCreate, 'Step A' and 'Step B'; 2) with TaskUpdate mark 'Step B' as blocked by 'Step A'; 3) launch TWO subagents at the same time, in one message, with the Agent tool (subagent_type general-purpose, not in the background): one named 'counter' with model 'haiku' and effort 'low' whose task is 'answer only with the word one'; another named 'reader' whose task is 'read README.md and answer only with its title'; 4) answer in one sentence. Do nothing else.",
  });
  const events = await until(sessionId, after, (seen) => turnsIn(seen) >= 1);
  const spawned = events.flatMap((event) =>
    event.type === 'agent.spawned' ? [event.payload] : [],
  );
  record(
    'two subagents in parallel appear as their own nodes, with the name asked for',
    spawned.length === 2 && spawned.every((agent) => agent.name !== null),
    spawned
      .map((agent) => `${agent.name ?? '?'} (${agent.requestedModel ?? 'inherited'})`)
      .join(', '),
  );
  const structured = events.filter(
    (event) => event.type === 'tool.finished' && event.payload.structured !== null,
  );
  record(
    'the task list of the agent arrives with ids and dependencies',
    structured.length >= 3,
    `${String(structured.length)} task tool result(s) with structure`,
  );
}

async function proveInterrupt(projectId: string): Promise<void> {
  const after = await lastEventId();
  const { sessionId } = await ask({
    projectId,
    target: { kind: 'new' },
    text: 'Without using tools, write a 900 word story about a lighthouse.',
  });
  await new Promise((resolve) => setTimeout(resolve, 6 * POLL_MS));
  await call('POST', `/api/sessions/${sessionId}/interrupt`);
  const events = await until(sessionId, after, (seen) => turnsIn(seen) >= 1);
  const turn = events.find((event) => event.type === 'turn.finished');
  record(
    'interrupting stops the turn and records it as interrupted',
    turn?.type === 'turn.finished' && turn.payload.outcome === INTERRUPTED_OUTCOME,
    turn?.type === 'turn.finished' ? turn.payload.outcome : 'no turn end',
  );
}

async function proveResume(projectId: string, sessionId: string): Promise<void> {
  const after = await lastEventId();
  await ask({
    projectId,
    target: { kind: 'session', sessionId },
    text: 'Without using tools: which colour did I choose earlier in this conversation? Answer with the colour only.',
  });
  const events = await until(sessionId, after, (seen) => turnsIn(seen) >= 1);
  record(
    'the conversation is resumed after the service restarts',
    /blue/i.test(assistantText(events)),
    assistantText(events).slice(-40),
  );
}

function backgroundStarts(events: EventEnvelope[]): number {
  return events.filter((event) => event.type === 'background.started').length;
}

async function armWatcher(projectId: string): Promise<string> {
  const after = await lastEventId();
  const { sessionId } = await ask({
    projectId,
    target: { kind: 'new' },
    profile: 'simple',
    text: 'Proof run. Start this watcher with the Bash tool in the background (run_in_background true, description "Proof watcher"): `sleep 600; echo WATCHER-DONE`. Then end your turn at once, answering only the word armed. Do not wait for it and do not poll it.',
  });
  const events = await until(sessionId, after, (seen) => turnsIn(seen) >= 1);
  if (backgroundStarts(events) < 1) throw new Error('the watcher was not left in the background');
  return sessionId;
}

async function proveWatcherRelaunched(projectId: string, sessionId: string): Promise<void> {
  const after = await lastEventId();
  await ask({
    projectId,
    target: { kind: 'session', sessionId },
    profile: 'simple',
    text: 'continua',
  });
  const events = await until(sessionId, after, (seen) => turnsIn(seen) >= 1);
  if (process.env.PROOF_DEBUG) {
    for (const event of events) {
      process.stdout.write(`  · ${event.type} ${JSON.stringify(event.payload).slice(0, 260)}\n`);
    }
  }
  record(
    'after the service restarts, a plain "continua" makes the agent relaunch the watcher it had running',
    backgroundStarts(events) >= 1,
    `${String(backgroundStarts(events))} watcher(s) relaunched; answer: ${assistantText(events).slice(-60)}`,
  );
}

function terminalEnvironment(): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(process.env).filter(
      ([name]) => name !== 'CLAUDECODE' && !name.startsWith('CLAUDE_CODE_'),
    ),
  );
}

function askInTheTerminal(prompt: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      'claude',
      ['-p', prompt, '--model', 'haiku'],
      { cwd: projectPath, env: terminalEnvironment(), timeout: STEP_TIMEOUT_MS, encoding: 'utf8' },
      (error, stdout) => {
        if (error) reject(new Error(error.message, { cause: error }));
        else resolve(stdout);
      },
    );
  });
}

async function proveTerminalConversation(projectId: string): Promise<void> {
  await askInTheTerminal(
    'Proof run. Remember this word for later: ORCHID. Answer only with the word noted.',
  );
  const { conversations } = await call<ConversationList>(
    'GET',
    `/api/projects/${projectId}/conversations`,
  );
  const fromTheTerminal = conversations.find((conversation) =>
    conversation.firstPrompt.includes('ORCHID'),
  );
  if (!fromTheTerminal) {
    record('a conversation started in the terminal is listed for the project', false, 'not listed');
    return;
  }
  const { sessionId } = await call<{ sessionId: string }>(
    'POST',
    `/api/projects/${projectId}/conversations/adopt`,
    { claudeSessionId: fromTheTerminal.claudeSessionId, mode: 'continue', main: false },
  );
  const imported = await eventsOf(sessionId, 0);
  const importedMessages = imported.filter(
    (event) => event.type === 'message.user' || event.type === 'message.assistant',
  ).length;
  const after = await lastEventId();
  await ask({
    projectId,
    target: { kind: 'session', sessionId },
    profile: 'simple',
    text: 'continua. Without using tools: which word did I ask you to remember? Answer with the word only.',
  });
  const events = await until(sessionId, after, (seen) => turnsIn(seen) >= 1);
  const initialized = events.find((event) => event.type === 'session.initialized');
  const sameConversation =
    initialized?.type === 'session.initialized' &&
    initialized.payload.claudeSessionId === fromTheTerminal.claudeSessionId;
  record(
    'a conversation started in the terminal continues in the panel, with its history on screen and its context in the agent',
    importedMessages >= 2 && sameConversation && /orchid/i.test(assistantText(events)),
    `${String(importedMessages)} message(s) imported, same conversation: ${String(sameConversation)}, answer: ${assistantText(events).slice(-30)}`,
  );
}

async function main(): Promise<void> {
  let service = await startService();
  const { project } = await call<{ project: { id: string } }>('POST', '/api/projects', {
    path: projectPath,
    name: 'Proof',
  });
  if (ONLY === 'levels') {
    await proveAgentLevels(project.id);
  } else if (ONLY === 'mode') {
    await proveModeSwitch(project.id);
  } else if (ONLY === 'skill') {
    await proveSlashSkill(project.id);
  } else if (ONLY === 'steps') {
    await proveStepsWithoutAsking(project.id);
  } else if (ONLY === 'choice') {
    await proveSkillChoice(project.id);
  } else if (ONLY === 'deliver') {
    await proveHandOver(project.id);
  } else if (ONLY === 'estimate') {
    await proveEstimate(project.id);
  } else if (ONLY === 'triage') {
    await proveTriage();
  } else if (ONLY === 'rearm') {
    const watched = await armWatcher(project.id);
    service.manager.shutdown();
    await service.server.close();
    service = await startService();
    await proveWatcherRelaunched(project.id, watched);
  } else if (ONLY === 'terminal') {
    await proveTerminalConversation(project.id);
  } else if (ONLY === 'wake') {
    await proveBackgroundWake(project.id);
  } else if (ONLY === 'resume') {
    const mainSessionId = await proveQuestionAndPermission(project.id);
    service.manager.shutdown();
    await service.server.close();
    service = await startService();
    await proveResume(project.id, mainSessionId);
  } else {
    const mainSessionId = await proveQuestionAndPermission(project.id);
    await proveSimpleProfile(project.id);
    await proveAgentLevels(project.id);
    await proveSubagentsAndTasks(project.id);
    await proveInterrupt(project.id);
    await proveModeSwitch(project.id);
    await proveSlashSkill(project.id);
    await proveStepsWithoutAsking(project.id);
    await proveSkillChoice(project.id);
    await proveHandOver(project.id);
    await proveEstimate(project.id);
    await proveBackgroundWake(project.id);
    await proveTerminalConversation(project.id);
    const watched = await armWatcher(project.id);

    service.manager.shutdown();
    await service.server.close();
    service = await startService();
    await proveResume(project.id, mainSessionId);
    await proveWatcherRelaunched(project.id, watched);
  }

  service.manager.shutdown();
  await service.server.close();
  database.close();
  rmSync(home, { recursive: true, force: true });
  rmSync(projectPath, { recursive: true, force: true });

  const failed = checks.filter((check) => !check.passed);
  process.stdout.write(
    `\n${String(checks.length - failed.length)} of ${String(checks.length)} proofs passed.\n`,
  );
  process.exitCode = failed.length === 0 ? 0 : 1;
}

await main();
