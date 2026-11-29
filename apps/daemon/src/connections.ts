import { join } from 'node:path';
import type { Connection, ConnectionFix, ConnectionsResponse } from '@crowd-control/protocol';
import { z } from 'zod';
import type { DescribedSource, SetupBridge } from './setup-bridge.ts';
import { SetupCheckFailed } from './setup-check.ts';
import { type RunPython, skillDirectoryWith } from './skill-files.ts';

const QUEUE_SKILL = 'queue';
const COLLECT_SCRIPT = 'collect.py';
const COLLECT_TIMEOUT_MS = 1000 * 60 * 5; // 5 min
const REFUSED_CREDENTIAL = /\bHTTP 40[13]\b/;
const REFUSED_CERTIFICATE = /certificate verify failed|CERTIFICATE_VERIFY_FAILED/i;
const MESSAGE_LIMIT = 400;
const ADDRESS_CREDENTIALS = /\/\/[^\s/@]+@/g;
const ADDRESS_DETAILS = /(https?:\/\/[^\s?#]+)[?#]\S*/g;

const collectedSchema = z.record(z.string(), z.unknown());
const failedSchema = z.object({ error: z.string() });
const unconfiguredSchema = z.object({ not_configured: z.literal(true) });

export interface ConnectionsReader {
  latest: (projectPath: string) => ConnectionsResponse;
  check: (projectPath: string) => Promise<ConnectionsResponse>;
}

export interface ConnectionsOptions {
  bridge: SetupBridge;
  run: RunPython;
  personalSkillsDirectory: string;
  now: () => Date;
}

const UNAVAILABLE: ConnectionsResponse = { available: false, checkedAt: null, connections: [] };
const NEVER_CHECKED: ConnectionsResponse = { available: true, checkedAt: null, connections: [] };

function collectScriptOf(options: ConnectionsOptions, projectPath: string): string | null {
  const skill = skillDirectoryWith(options, {
    projectPath,
    skill: QUEUE_SKILL,
    file: COLLECT_SCRIPT,
  });
  return skill ? join(skill, COLLECT_SCRIPT) : null;
}

async function collect(
  options: ConnectionsOptions,
  {
    script,
    projectPath,
    sources,
  }: { script: string; projectPath: string; sources: DescribedSource[] },
): Promise<Record<string, unknown>> {
  try {
    const output = await options.run([script, ...sources.map((source) => source.source)], {
      cwd: projectPath,
      timeoutMs: COLLECT_TIMEOUT_MS,
    });
    return collectedSchema.parse(JSON.parse(output));
  } catch {
    throw new SetupCheckFailed('The queue skill did not answer as expected.');
  }
}

async function checkConnections(
  options: ConnectionsOptions,
  projectPath: string,
): Promise<ConnectionsResponse> {
  const script = collectScriptOf(options, projectPath);
  const described = script ? await options.bridge.describe(projectPath) : null;
  if (!script || !described) return UNAVAILABLE;
  const sources = described.sources;
  const collected = await collect(options, { script, projectPath, sources });
  return {
    available: true,
    checkedAt: options.now().toISOString(),
    connections: sources.map((source) => connectionOf(source, collected[source.source])),
  };
}

export function createConnections(options: ConnectionsOptions): ConnectionsReader {
  const lastChecks = new Map<string, ConnectionsResponse>();
  const inFlight = new Map<string, Promise<ConnectionsResponse>>();

  return {
    latest(projectPath) {
      if (!collectScriptOf(options, projectPath)) return UNAVAILABLE;
      return lastChecks.get(projectPath) ?? NEVER_CHECKED;
    },

    check(projectPath) {
      const running = inFlight.get(projectPath);
      if (running) return running;
      const started = checkConnections(options, projectPath)
        .then((response) => {
          if (response.available) lastChecks.set(projectPath, response);
          return response;
        })
        .finally(() => {
          inFlight.delete(projectPath);
        });
      inFlight.set(projectPath, started);
      return started;
    },
  };
}

function connectionOf(source: DescribedSource, collected: unknown): Connection {
  const base = { source: source.source, provider: source.provider };
  if (collected === undefined || unconfiguredSchema.safeParse(collected).success) {
    return { ...base, state: 'not_configured', message: null, fix: null };
  }
  const failed = failedSchema.safeParse(collected);
  if (!failed.success) return { ...base, state: 'ok', message: null, fix: null };
  const message = withoutAddressDetails(failed.data.error).slice(0, MESSAGE_LIMIT);
  return { ...base, state: 'error', message, fix: fixOf(source, message) };
}

function fixOf(source: DescribedSource, message: string): ConnectionFix | null {
  if (REFUSED_CERTIFICATE.test(message)) return { kind: 'certificate' };
  if (source.key === null) return null;
  if (!source.hasCredential) return { kind: 'missing_key', key: source.key };
  return REFUSED_CREDENTIAL.test(message) ? { kind: 'refused_key', key: source.key } : null;
}

function withoutAddressDetails(message: string): string {
  return message.replace(ADDRESS_CREDENTIALS, '//').replace(ADDRESS_DETAILS, '$1');
}
