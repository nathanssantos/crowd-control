import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SESSION_COOKIE, type TerminalSession, TOKEN_FILE } from '@crowd-control/protocol';
import { VSCODE_E2E_HOME, VSCODE_E2E_PORT } from './playwright.config.ts';

export interface ServiceTarget {
  home: string;
  port: number;
}

const MAIN: ServiceTarget = { home: VSCODE_E2E_HOME, port: VSCODE_E2E_PORT };
const SCRIPTED_USAGE_FILE = 'scripted-usage.json';
const SCRIPTED_LOGIN_FILE = 'scripted-login';

function originOf(target: ServiceTarget): string {
  return `http://127.0.0.1:${String(target.port)}`;
}

function headers(target: ServiceTarget): Record<string, string> {
  const token = readFileSync(join(target.home, TOKEN_FILE), 'utf8').trim();
  return {
    cookie: `${SESSION_COOKIE}=${token}`,
    origin: originOf(target),
    'content-type': 'application/json',
  };
}

async function call<T>(
  target: ServiceTarget,
  method: string,
  path: string,
  body?: unknown,
): Promise<T> {
  const response = await fetch(`${originOf(target)}/api${path}`, {
    method,
    headers: headers(target),
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!response.ok) throw new Error(`${method} ${path} answered ${String(response.status)}`);
  return response.status === 204 ? (undefined as T) : ((await response.json()) as T);
}

export async function registerProject(
  path: string,
  name: string,
  target: ServiceTarget = MAIN,
): Promise<string> {
  const { project } = await call<{ project: { id: string } }>(target, 'POST', '/projects', {
    path,
    name,
  });
  return project.id;
}

export async function checkPendings(
  projectId: string,
  target: ServiceTarget = MAIN,
): Promise<{ id: string; title: string }[]> {
  const { pendings } = await call<{ pendings: { id: string; title: string }[] }>(
    target,
    'POST',
    `/projects/${projectId}/pendings/check`,
  );
  return pendings;
}

interface WorkspaceSeen {
  projects: Record<string, { id: string; path: string }>;
  terminals: Record<string, TerminalSession>;
  limits: Record<string, Record<string, { utilization: number | null }>>;
}

export function workspaceOf(target: ServiceTarget = MAIN): Promise<WorkspaceSeen> {
  return call<WorkspaceSeen>(target, 'GET', '/workspace');
}

export async function terminalSessionIds(target: ServiceTarget = MAIN): Promise<string[]> {
  return Object.keys((await workspaceOf(target)).terminals);
}

export interface SignedInAccount {
  id: string;
  configDirectory: string;
}

export async function addAccount(label: string, target: ServiceTarget): Promise<SignedInAccount> {
  const { account } = await call<{ account: { id: string; configDirectory: string } }>(
    target,
    'POST',
    '/accounts',
    { label },
  );
  return account;
}

export interface OpeningSeen {
  terminalId: string;
  command: string;
  end: string | null;
  exitCode: number | null;
}

export async function terminalOpenings(target: ServiceTarget): Promise<OpeningSeen[]> {
  return (await call<{ openings: OpeningSeen[] }>(target, 'GET', '/terminals')).openings;
}

export async function addSignedInAccount(
  label: string,
  target: ServiceTarget,
): Promise<SignedInAccount> {
  const account = await addAccount(label, target);
  writeFileSync(join(account.configDirectory, SCRIPTED_LOGIN_FILE), '');
  await checkAccount(account.id, target);
  return account;
}

export async function orderAccounts(accountIds: string[], target: ServiceTarget): Promise<void> {
  await call(target, 'POST', '/accounts/order', { accountIds });
}

async function checkAccount(accountId: string, target: ServiceTarget): Promise<void> {
  await call(target, 'POST', `/accounts/${accountId}/check`);
}

export async function useOf(
  folder: string,
  accountId: string,
  windows: Record<string, number>,
  target: ServiceTarget,
): Promise<void> {
  writeFileSync(join(folder, SCRIPTED_USAGE_FILE), JSON.stringify(windows));
  await checkAccount(accountId, target);
}
