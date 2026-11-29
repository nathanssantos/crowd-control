import type { WorkspaceState } from '@crowd-control/core';
import {
  API_PREFIX,
  EVENTS_SOCKET_PATH,
  LOOPBACK_HOST,
  type ServerInfo,
  serverInfoSchema,
  SESSION_COOKIE,
} from '@crowd-control/protocol';

export interface ServiceAddress {
  port: number;
  token: string;
}

export type InfoAnswer =
  | { kind: 'answered'; info: ServerInfo }
  | { kind: 'refused'; status: number }
  | { kind: 'not_the_service' }
  | { kind: 'unreachable'; message: string };

export type Fetcher = (url: string, init: RequestInit) => Promise<Response>;

const REQUEST_TIMEOUT_MS = 1000 * 5; // 5 s

export function originOf(port: number): string {
  return `http://${LOOPBACK_HOST}:${String(port)}`;
}

export function serviceHeaders(address: ServiceAddress): Record<string, string> {
  return {
    cookie: `${SESSION_COOKIE}=${address.token}`,
    origin: originOf(address.port),
    accept: 'application/json',
  };
}

export function eventsSocketUrl(port: number, after: number): string {
  return `ws://${LOOPBACK_HOST}:${String(port)}${EVENTS_SOCKET_PATH}?after=${String(after)}`;
}

export async function askInfo(address: ServiceAddress, fetcher: Fetcher): Promise<InfoAnswer> {
  let response: Response;
  try {
    response = await fetcher(`${originOf(address.port)}${API_PREFIX}/info`, {
      headers: serviceHeaders(address),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    return { kind: 'unreachable', message: messageOf(error) };
  }
  if (!response.ok) return { kind: 'refused', status: response.status };
  const parsed = serverInfoSchema.safeParse(await response.json().catch(() => null));
  return parsed.success ? { kind: 'answered', info: parsed.data } : { kind: 'not_the_service' };
}

export async function fetchWorkspace(
  address: ServiceAddress,
  fetcher: Fetcher,
): Promise<WorkspaceState> {
  const response = await fetcher(`${originOf(address.port)}${API_PREFIX}/workspace`, {
    headers: serviceHeaders(address),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`the service answered ${String(response.status)}`);
  }
  return (await response.json()) as WorkspaceState;
}

export interface ServiceRequest {
  address: ServiceAddress;
  path: string;
  fetcher: Fetcher;
}

function postWith(request: ServiceRequest & { body: unknown }): Promise<Response> {
  const { address, path, body, fetcher } = request;
  return fetcher(`${originOf(address.port)}${API_PREFIX}${path}`, {
    method: 'POST',
    headers: { ...serviceHeaders(address), 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
}

export async function postToService(request: ServiceRequest & { body: unknown }): Promise<void> {
  const response = await postWith(request);
  if (!response.ok) {
    throw new Error(`the service answered ${String(response.status)}`);
  }
}

export async function postForStatus(request: ServiceRequest & { body: unknown }): Promise<number> {
  const response = await postWith(request);
  await response.body?.cancel();
  return response.status;
}

export async function askService(
  request: ServiceRequest & { method: 'GET' | 'POST' },
): Promise<unknown> {
  const { address, path, method, fetcher } = request;
  const response = await fetcher(`${originOf(address.port)}${API_PREFIX}${path}`, {
    method,
    headers: serviceHeaders(address),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`the service answered ${String(response.status)}`);
  }
  return response.json();
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
