import { type ChildProcess, spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import {
  API_PREFIX,
  ASSISTANT_ANNOUNCE_ROUTE,
  ASSISTANT_LEVELS_SOCKET_PATH,
  ASSISTANT_ROUTE,
  ASSISTANT_WINDOW_ROUTE,
  DEFAULT_PORT,
  EVENTS_SOCKET_PATH,
  EVENTS_TICKET_PARAMETER,
  EVENTS_TICKET_ROUTE,
  LOOPBACK_HOST,
  TOKEN_HEADER,
} from '@crowd-control/protocol';
import type { LiveBrain } from './options.ts';

export interface PrivateServicePlan {
  repository: string;
  dataFolder: string;
  port: number;
  brain: LiveBrain;
  projectsFolder: string;
  helperBinary: string | null;
  ownerPid: number;
}

export function privateHome(dataFolder: string): string {
  return join(dataFolder, 'assistant-home');
}

export function liveWindowState(repository: string): string {
  return join(repository, '.local', 'assistant-live', 'window.json');
}

export function serviceEnvironment(
  plan: PrivateServicePlan,
  inherited: NodeJS.ProcessEnv,
): NodeJS.ProcessEnv {
  const environment: NodeJS.ProcessEnv = {
    ...inherited,
    CROWD_CONTROL_PORT: String(plan.port),
    CROWD_CONTROL_HOME: plan.dataFolder,
    CROWD_CONTROL_ENGINE: 'scripted',
    CROWD_CONTROL_ASSISTANT: 'native',
    CROWD_CONTROL_ASSISTANT_BRAIN: plan.brain,
    CROWD_CONTROL_ASSISTANT_HOME: privateHome(plan.dataFolder),
    CROWD_CONTROL_BROWSE_ROOT: plan.projectsFolder,
    CROWD_CONTROL_PERSONAL_SKILLS: join(plan.dataFolder, 'personal-skills'),
    CROWD_CONTROL_SYSTEM_ALERTS: 'off',
    CROWD_CONTROL_SOURCE_WATCH: 'off',
    CROWD_CONTROL_HELPER_BINARY: plan.helperBinary ?? '',
    CROWD_CONTROL_HELPER_WINDOW_STATE: liveWindowState(plan.repository),
    CROWD_CONTROL_OWNER_PID: String(plan.ownerPid),
  };
  delete environment.CROWD_CONTROL_DEV_ORIGINS;
  delete environment.CROWD_CONTROL_WEB_DIST;
  if (plan.brain === 'echo') environment.CLAUDE_CONFIG_DIR = join(plan.dataFolder, 'claude');
  return environment;
}

export interface ServiceAddress {
  origin: string;
  token: string;
}

const OPEN_LINE = /^Open: (http:\/\/[^/\s]+)\/auth\?token=(\S+)$/u;

export function serviceAddressOf(line: string): ServiceAddress | null {
  const match = OPEN_LINE.exec(line.trim());
  if (match === null) return null;
  return { origin: match[1] ?? '', token: match[2] ?? '' };
}

export function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, LOOPBACK_HOST, () => {
      const address = server.address();
      const port = typeof address === 'object' && address !== null ? address.port : DEFAULT_PORT;
      server.close(() => {
        resolve(port);
      });
    });
  });
}

export interface PrivateService {
  address: ServiceAddress;
  process: ChildProcess;
  stop: () => Promise<void>;
}

const SERVICE_START_MS = 1000 * 60; // 1 min
const SERVICE_STOP_MS = 1000 * 10; // 10 s

export async function startPrivateService(
  plan: PrivateServicePlan,
  onStderr: (line: string) => void,
): Promise<PrivateService> {
  if (plan.port === DEFAULT_PORT)
    throw new Error('the private service never uses the default port');
  const child = spawn(
    join(plan.repository, 'apps', 'daemon', 'node_modules', '.bin', 'tsx'),
    [join(plan.repository, 'apps', 'daemon', 'src', 'main.ts')],
    {
      cwd: join(plan.repository, 'apps', 'daemon'),
      env: serviceEnvironment(plan, process.env),
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  createInterface({ input: child.stderr }).on('line', onStderr);
  const exited = new Promise<void>((resolve) => {
    child.once('exit', () => {
      resolve();
    });
  });
  const stop = async () => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    child.kill('SIGTERM');
    const timer = setTimeout(() => child.kill('SIGKILL'), SERVICE_STOP_MS);
    await exited;
    clearTimeout(timer);
  };
  const address = await new Promise<ServiceAddress>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('o serviço não disse onde atende em 1 min'));
    }, SERVICE_START_MS);
    createInterface({ input: child.stdout }).on('line', (line) => {
      const found = serviceAddressOf(line);
      if (found === null) return;
      clearTimeout(timer);
      resolve(found);
    });
    void exited.then(() => {
      clearTimeout(timer);
      reject(new Error(`o serviço saiu antes de atender (código ${String(child.exitCode)})`));
    });
  }).catch(async (error: unknown) => {
    await stop();
    throw error;
  });
  return { address, process: child, stop };
}

export class ServiceClient {
  constructor(private readonly address: ServiceAddress) {}

  private headers(): Record<string, string> {
    return {
      [TOKEN_HEADER]: `Bearer ${this.address.token}`,
      origin: this.address.origin,
      'content-type': 'application/json',
    };
  }

  async get<T>(path: string): Promise<T> {
    const response = await fetch(`${this.address.origin}${path}`, { headers: this.headers() });
    if (!response.ok) throw new Error(`GET ${path}: ${String(response.status)}`);
    return (await response.json()) as T;
  }

  async post<T>(path: string, body: unknown): Promise<T | null> {
    const response = await fetch(`${this.address.origin}${path}`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify(body),
    });
    if (!response.ok) {
      throw new Error(`POST ${path}: ${String(response.status)} ${await response.text()}`);
    }
    return response.status === 204 ? null : ((await response.json()) as T);
  }

  settings(patch: unknown) {
    return this.post(`${API_PREFIX}/settings`, patch);
  }

  registerProject(path: string) {
    return this.post(`${API_PREFIX}/projects`, { path });
  }

  showWindow(visible: boolean) {
    return this.post(ASSISTANT_WINDOW_ROUTE, { visible });
  }

  async announce(text: string): Promise<string | null> {
    const response = await fetch(`${this.address.origin}${ASSISTANT_ANNOUNCE_ROUTE}`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({ text }),
    });
    if (response.ok) return null;
    const body = (await response.json().catch(() => ({}))) as { error?: unknown };
    return typeof body.error === 'string' ? body.error : String(response.status);
  }

  mute(muted: boolean) {
    return this.post(`${ASSISTANT_ROUTE}/mute`, { muted });
  }

  async socket(path: string, onMessage: (data: unknown) => void): Promise<() => void> {
    const ticket = await this.post<{ ticket: string }>(EVENTS_TICKET_ROUTE, {});
    const url = new URL(path, this.address.origin.replace(/^http/u, 'ws'));
    url.searchParams.set(EVENTS_TICKET_PARAMETER, ticket?.ticket ?? '');
    if (path === EVENTS_SOCKET_PATH) url.searchParams.set('after', '0');
    const socket = new WebSocket(url, { headers: { origin: this.address.origin } });
    socket.addEventListener('message', (event: MessageEvent) => {
      onMessage(JSON.parse(String(event.data)));
    });
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener('open', () => {
        resolve();
      });
      socket.addEventListener('error', () => {
        reject(new Error(`the socket ${path} did not open`));
      });
    });
    return () => {
      socket.close();
    };
  }

  events(onEvent: (event: unknown) => void) {
    return this.socket(EVENTS_SOCKET_PATH, onEvent);
  }

  levels(onFrame: (frame: unknown) => void) {
    return this.socket(ASSISTANT_LEVELS_SOCKET_PATH, onFrame);
  }
}
