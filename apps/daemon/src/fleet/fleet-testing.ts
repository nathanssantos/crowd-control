import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { DomainEvent, RequestTarget } from '@crowd-control/protocol';
import type { SessionManager } from '../session-manager.ts';
import { createTestBench, type TestBench } from '../testing.ts';

export interface FleetBench {
  bench: TestBench;
  manager: SessionManager;
  projectId: string;
  otherProjectId: string;
}

export function fleetBench(panelFile?: object): FleetBench {
  const bench = createTestBench();
  const manager = bench.newManager();
  const projectId = manager.registerProject(bench.projectPath, 'Shop').id;
  const other = mkdtempSync(join(tmpdir(), 'crowd-control-other-'));
  const otherProjectId = manager.registerProject(other, 'Stock').id;
  if (panelFile) {
    for (const path of [bench.projectPath, other]) {
      mkdirSync(join(path, '.claude'), { recursive: true });
      writeFileSync(join(path, '.claude', 'crowd-control.json'), JSON.stringify(panelFile));
    }
  }
  return { bench, manager, projectId, otherProjectId };
}

export function ask(
  manager: SessionManager,
  projectId: string,
  target: RequestTarget = { kind: 'main' },
  text = 'Finish this',
) {
  return manager.createRequest({ projectId, text, target, priority: 'next', attachments: [] });
}

export function turnFinished(sessionId: string, answeredMessageIds: string[] = []): DomainEvent {
  return {
    type: 'turn.finished',
    payload: {
      sessionId,
      outcome: 'success',
      isError: false,
      result: '',
      costUsd: 0.1,
      durationMs: 10,
      turns: 1,
      inputTokens: 1,
      outputTokens: 1,
      answeredMessageIds,
    },
  };
}

export function agentSpawned(sessionId: string, agentId: string): DomainEvent {
  return {
    type: 'agent.spawned',
    payload: {
      sessionId,
      agentId,
      toolUseId: null,
      parentAgentId: null,
      name: null,
      description: '',
      agentType: null,
      taskType: null,
      requestedModel: null,
      requestedEffort: null,
      background: true,
    },
  };
}

export function bashStarted(
  sessionId: string,
  toolUseId: string,
  command: string,
  inBackground = false,
): DomainEvent {
  return {
    type: 'tool.started',
    payload: {
      sessionId,
      toolUseId,
      agentToolUseId: null,
      name: 'Bash',
      input: { command, ...(inBackground ? { run_in_background: true } : {}) },
    },
  };
}

export function toolFinished(sessionId: string, toolUseId: string): DomainEvent {
  return {
    type: 'tool.finished',
    payload: {
      sessionId,
      toolUseId,
      isError: false,
      output: '',
      truncated: false,
      structured: null,
    },
  };
}

export function settled(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}
