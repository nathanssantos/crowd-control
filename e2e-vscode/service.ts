import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SESSION_COOKIE, TOKEN_FILE } from '@crowd-control/protocol';
import { VSCODE_E2E_HOME, VSCODE_E2E_PORT } from './playwright.config.ts';

const ORIGIN = `http://127.0.0.1:${String(VSCODE_E2E_PORT)}`;

function headers(): Record<string, string> {
  const token = readFileSync(join(VSCODE_E2E_HOME, TOKEN_FILE), 'utf8').trim();
  return {
    cookie: `${SESSION_COOKIE}=${token}`,
    origin: ORIGIN,
    'content-type': 'application/json',
  };
}

export async function registerProject(path: string, name: string): Promise<string> {
  const response = await fetch(`${ORIGIN}/api/projects`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({ path, name }),
  });
  if (!response.ok) throw new Error(`the project was not registered: ${String(response.status)}`);
  const { project } = (await response.json()) as { project: { id: string } };
  return project.id;
}

export async function checkPendings(projectId: string): Promise<{ id: string; title: string }[]> {
  const response = await fetch(`${ORIGIN}/api/projects/${projectId}/pendings/check`, {
    method: 'POST',
    headers: headers(),
  });
  if (!response.ok) throw new Error(`the pendings were not checked: ${String(response.status)}`);
  const { pendings } = (await response.json()) as { pendings: { id: string; title: string }[] };
  return pendings;
}

export async function terminalSessionIds(): Promise<string[]> {
  const response = await fetch(`${ORIGIN}/api/workspace`, { headers: headers() });
  const workspace = (await response.json()) as { terminals: Record<string, unknown> };
  return Object.keys(workspace.terminals);
}
