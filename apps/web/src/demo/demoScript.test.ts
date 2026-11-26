import {
  agentsInOrder,
  applyToTranscript,
  applyToWorkspace,
  attentionInOrder,
  emptyTranscript,
  emptyWorkspace,
  engineInForce,
  modelTakesEffort,
  readyTaskIds,
} from '@crowd-control/core';
import {
  type AttentionResolution,
  DEFAULT_ACCOUNT_ID,
  type DomainEvent,
  type EventEnvelope,
  liveFrameSchema,
  parseEnvelope,
} from '@crowd-control/protocol';
import { describe, expect, it } from 'vitest';
import { profileMatching } from '../lib/engine.ts';
import { envelopes, FIXTURE_TIME } from '../testing/fixtures.ts';
import { type DemoStep, demoPrelude, demoScript, LOJA_SESSION_ID } from './demoScript.ts';

const ALLOWED: AttentionResolution = { decision: 'allow', remember: false, answers: {} };
const DENIED: AttentionResolution = { decision: 'deny', message: '' };

function eventsOf(steps: DemoStep[], resolution: AttentionResolution): DomainEvent[] {
  return steps.flatMap((step) =>
    step.kind === 'emit' ? step.events({ resolutionOf: () => resolution }) : [],
  );
}

function played(resolution: AttentionResolution): EventEnvelope[] {
  return envelopes([
    ...demoPrelude(FIXTURE_TIME),
    ...eventsOf(demoScript(FIXTURE_TIME, 1024), resolution),
  ]);
}

function stepsUntilTheWait(): DomainEvent[] {
  const steps = demoScript(FIXTURE_TIME, 1024);
  const waitIndex = steps.findIndex((step) => step.kind === 'wait');
  return eventsOf(steps.slice(0, waitIndex), ALLOWED);
}

describe('demo script', () => {
  it('every scripted event matches the protocol', () => {
    for (const event of [...played(ALLOWED), ...played(DENIED)]) {
      expect(parseEnvelope(event)).toEqual(event);
    }
  });

  it('the agent plans five steps and only the one without dependency can start', () => {
    const transcript = envelopes(stepsUntilTheWait()).reduce(
      applyToTranscript,
      emptyTranscript(LOJA_SESSION_ID),
    );
    expect(transcript.tasks).toHaveLength(5);
    expect(readyTaskIds(transcript.tasks)).toEqual(['5']);
  });

  it('three subagents check in parallel, one spawns another, and a fifth fixes what was found', () => {
    const transcript = played(ALLOWED).reduce(applyToTranscript, emptyTranscript(LOJA_SESSION_ID));
    const agents = agentsInOrder(transcript);
    expect(agents.filter((agent) => agent.parentAgentId === null)).toHaveLength(4);
    expect(agents.filter((agent) => agent.parentAgentId !== null)).toHaveLength(1);
    expect(agents.every((agent) => agent.status === 'completed')).toBe(true);
  });

  it('while the script waits, one agent still runs, two handed back a report and others only a summary', () => {
    const transcript = envelopes(stepsUntilTheWait()).reduce(
      applyToTranscript,
      emptyTranscript(LOJA_SESSION_ID),
    );
    const agents = agentsInOrder(transcript);
    const verdicts = agents.flatMap((agent) => (agent.report === null ? [] : [agent.report]));
    expect(agents.filter((agent) => agent.status === 'running')).toHaveLength(1);
    expect(verdicts.map((report) => report.split('\n')[0])).toEqual([
      '## Veredito: Aprovado com ressalvas',
      '## Veredito: Reprovado',
    ]);
    expect(
      agents.filter((agent) => agent.status === 'completed' && agent.report === null).length,
    ).toBeGreaterThan(0);
  });

  it('no agent is left without type or model, and one of them runs a model that takes no effort', () => {
    const transcript = envelopes(stepsUntilTheWait()).reduce(
      applyToTranscript,
      emptyTranscript(LOJA_SESSION_ID),
    );
    const agents = agentsInOrder(transcript);
    expect(agents.every((agent) => agent.agentType !== null && agent.model !== null)).toBe(true);
    const takingEffort = agents.filter(
      (agent) => modelTakesEffort(transcript.models, agent.model) !== false,
    );
    expect(agents.length - takingEffort.length).toBe(1);
    expect(takingEffort.every((agent) => agent.effort !== null)).toBe(true);
  });

  it('every session of the demo has a model and an effort in force', () => {
    const workspace = envelopes([...demoPrelude(FIXTURE_TIME), ...stepsUntilTheWait()]).reduce(
      applyToWorkspace,
      emptyWorkspace(),
    );
    const engines = Object.values(workspace.sessions).map((session) => engineInForce(session));
    expect(engines.length).toBeGreaterThan(1);
    expect(engines.every((engine) => engine.model !== null && engine.effort !== null)).toBe(true);
  });

  it('the script stops with a permission and a question open', () => {
    const workspace = envelopes([...demoPrelude(FIXTURE_TIME), ...stepsUntilTheWait()]).reduce(
      applyToWorkspace,
      emptyWorkspace(),
    );
    expect(attentionInOrder(workspace).map((item) => item.kind)).toEqual([
      'permission',
      'question',
    ]);
    expect(workspace.sessions[LOJA_SESSION_ID]?.state).toBe('waiting');
  });

  it('an allowed session ends with a file, a review and a page as deliverables', () => {
    const transcript = played(ALLOWED).reduce(applyToTranscript, emptyTranscript(LOJA_SESSION_ID));
    expect(transcript.deliverables.map((deliverable) => deliverable.kind)).toEqual([
      'file',
      'review',
      'page',
    ]);
    expect(transcript.tasks.find((task) => task.id === '1')?.status).toBe('completed');
  });

  it('a file is delivered by a subagent and delivered again by the main agent', () => {
    const transcript = played(ALLOWED).reduce(applyToTranscript, emptyTranscript(LOJA_SESSION_ID));
    const cards = transcript.items.flatMap((item) =>
      item.kind === 'deliverable' && item.deliverable.kind === 'file'
        ? [{ isUpdate: item.isUpdate, byMainAgent: item.deliverable.byMainAgent }]
        : [],
    );
    expect(cards).toEqual([
      { isUpdate: false, byMainAgent: false },
      { isUpdate: true, byMainAgent: true },
    ]);
  });

  it('a loop finishes in the session, with its report', () => {
    const transcript = played(ALLOWED).reduce(applyToTranscript, emptyTranscript(LOJA_SESSION_ID));
    expect(transcript.items.find((item) => item.kind === 'loop_finished')).toMatchObject({
      loop: { scope: 'epic-9', reportUrl: 'https://example.test/relatorios/epic-9' },
    });
  });

  it('a denied permission leaves the first step unfinished and the tool failed', () => {
    const transcript = played(DENIED).reduce(applyToTranscript, emptyTranscript(LOJA_SESSION_ID));
    expect(transcript.tasks.find((task) => task.id === '1')?.status).toBe('in_progress');
    expect(transcript.items.find((item) => item.id === 'tool-pr-ready')).toMatchObject({
      status: 'failed',
    });
  });

  it('the session ends idle, with the cost of the turn and a rate limit warning', () => {
    const events = played(ALLOWED);
    const workspace = events.reduce(applyToWorkspace, emptyWorkspace());
    const transcript = events.reduce(applyToTranscript, emptyTranscript(LOJA_SESSION_ID));
    expect(workspace.sessions[LOJA_SESSION_ID]).toMatchObject({ state: 'idle', costUsd: 0.42 });
    expect(transcript.items.at(-1)).toMatchObject({ kind: 'notice', code: 'rate_limited' });
  });

  it('the warning at the end names its window and how much of it was used', () => {
    const workspace = played(ALLOWED).reduce(applyToWorkspace, emptyWorkspace());
    expect(workspace.limits[DEFAULT_ACCOUNT_ID]).toMatchObject({
      five_hour: { status: 'allowed_warning', utilization: 0.86 },
    });
    expect(workspace.limits[DEFAULT_ACCOUNT_ID]).not.toHaveProperty('unknown');
  });

  it('every live frame of the script matches the protocol', () => {
    const frames = demoScript(FIXTURE_TIME, 1024).flatMap((step) =>
      step.kind === 'live' ? step.frames : [],
    );
    expect(frames.length).toBeGreaterThan(0);
    for (const frame of frames) expect(liveFrameSchema.parse(frame)).toEqual(frame);
  });

  it('after the first answers, an action the automatic mode blocked waits as its own item', () => {
    const steps = demoScript(FIXTURE_TIME, 1024);
    const secondWait = steps.findLastIndex((step) => step.kind === 'wait');
    const workspace = envelopes([
      ...demoPrelude(FIXTURE_TIME),
      ...eventsOf(steps.slice(0, secondWait), ALLOWED),
    ]).reduce(applyToWorkspace, emptyWorkspace());
    expect(attentionInOrder(workspace).map((item) => item.origin)).toContain('auto_denied');
    expect(workspace.sessions[LOJA_SESSION_ID]?.state).toBe('waiting');
  });

  it('the session reports its models and agent types, and the profile it runs on', () => {
    const events = played(ALLOWED);
    const transcript = events.reduce(applyToTranscript, emptyTranscript(LOJA_SESSION_ID));
    const workspace = events.reduce(applyToWorkspace, emptyWorkspace());
    expect(transcript.models.map((model) => model.value)).toEqual(['opus', 'sonnet', 'haiku']);
    expect(transcript.agentTypes.map((agentType) => agentType.model)).toEqual(['haiku', null]);
    expect(workspace.sessions[LOJA_SESSION_ID]?.profile).toBe('complex');
  });

  it('one request of the prelude went as a simple task', () => {
    const workspace = envelopes(demoPrelude(FIXTURE_TIME)).reduce(
      applyToWorkspace,
      emptyWorkspace(),
    );
    expect(Object.values(workspace.sessions).map((session) => session.profile)).toContain('simple');
  });

  it('one subagent runs on the simple level and another on neither level', () => {
    const transcript = played(ALLOWED).reduce(applyToTranscript, emptyTranscript(LOJA_SESSION_ID));
    const { profiles } = emptyWorkspace().settings;
    const levels = agentsInOrder(transcript).map((agent) => profileMatching(profiles, agent));
    expect(levels).toContain('simple');
    expect(levels).toContain(null);
  });

  it('the session reports the instruction files it loaded, and one answer comes recommended', () => {
    const transcript = played(ALLOWED).reduce(applyToTranscript, emptyTranscript(LOJA_SESSION_ID));
    expect(transcript.instructions.map((instruction) => instruction.scope)).toEqual([
      'user',
      'project',
      'local',
    ]);
    const workspace = envelopes([...demoPrelude(FIXTURE_TIME), ...stepsUntilTheWait()]).reduce(
      applyToWorkspace,
      emptyWorkspace(),
    );
    const labels = attentionInOrder(workspace).flatMap((item) =>
      item.questions.flatMap((question) => question.options.map((option) => option.label)),
    );
    expect(labels).toContain('2 horas (Recomendado)');
  });
});
