import { spawn } from 'node:child_process';
import { closeSync, mkdirSync, openSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  SERVICE_FILE,
  type ServiceRecord,
  serviceRecordSchema,
  TOKEN_FILE,
} from '@crowd-control/protocol';
import {
  app,
  BrowserWindow,
  dialog,
  Menu,
  nativeImage,
  session,
  shell,
  Tray,
  type WebContents,
} from 'electron';
import { decideLink, HARDENED_WEB_PREFERENCES, mayLoad, mayUse } from './panelGuard.ts';
import { agentsAtWork, cookieHeader, isRefusalOfTheService, panelCookie } from './panelSession.ts';
import { pathOfLoginShell, searchPathFrom } from './searchPath.ts';
import { createServiceControl, type ProbeAnswer, type ServiceChild } from './serviceControl.ts';
import { servicePlan } from './servicePlan.ts';
import { shellSettings } from './shellSettings.ts';
import { trayMenu } from './trayMenu.ts';
import { words } from './words.ts';

const PANEL_PARTITION = 'persist:panel';
const SERVICE_LOG = 'service.log';
const PROBE_TIMEOUT_MS = 2000;
const OWNER_ONLY_DIRECTORY = 0o700;
const OWNER_ONLY_FILE = 0o600;
const WINDOW = { width: 1280, height: 820, minWidth: 390, minHeight: 600 };
const CONFIRM = 0;

const settings = shellSettings(process.env, homedir(), textOrNothing);
const assets = app.isPackaged
  ? join(process.resourcesPath, 'assets')
  : join(import.meta.dirname, '..', 'assets');
const logFile = join(settings.dataDirectory, SERVICE_LOG);

let window: BrowserWindow | null = null;
let tray: Tray | null = null;
let leaving = false;
let searchPath = process.env.PATH ?? '';

const service = createServiceControl({
  port: settings.port,
  launch: launchService,
  probe,
  record: serviceRecord,
  isAlive,
  wait: (milliseconds) => new Promise((done) => setTimeout(done, milliseconds)),
  onChange: drawTray,
});

function textOrNothing(path: string): string {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return '';
  }
}

function serviceRecord(): ServiceRecord | null {
  try {
    const text = textOrNothing(join(settings.dataDirectory, SERVICE_FILE));
    return serviceRecordSchema.parse(JSON.parse(text));
  } catch {
    return null;
  }
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function probe(): Promise<ProbeAnswer> {
  try {
    const response = await fetch(`${settings.origin}/api/info`, {
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
      redirect: 'manual',
    });
    const body: unknown = await response.json().catch(() => null);
    return isRefusalOfTheService(response.status, body) ? 'service' : 'other';
  } catch (error) {
    return error instanceof Error && error.name === 'TimeoutError' ? 'other' : 'silent';
  }
}

function launchService(): ServiceChild {
  const plan = servicePlan({
    packaged: app.isPackaged,
    resourcesDirectory: process.resourcesPath,
    repositoryDirectory: resolve(import.meta.dirname, '..', '..', '..'),
    executable: process.execPath,
    node: process.env.npm_node_execpath ?? 'node',
    settings,
    parentEnvironment: process.env,
    searchPath,
  });
  mkdirSync(settings.dataDirectory, { recursive: true, mode: OWNER_ONLY_DIRECTORY });
  const log = openSync(logFile, 'w', OWNER_ONLY_FILE);
  const child = spawn(plan.file, plan.arguments, {
    cwd: plan.directory,
    env: plan.environment,
    stdio: ['ignore', log, log],
  });
  closeSync(log);
  return {
    pid: child.pid ?? 0,
    onExit: (listener) => {
      child.once('exit', listener);
      child.once('error', listener);
    },
    kill: (signal) => {
      child.kill(signal);
    },
  };
}

function installationToken(): string {
  return textOrNothing(join(settings.dataDirectory, TOKEN_FILE)).trim();
}

async function busyAgents(): Promise<number> {
  try {
    const response = await fetch(`${settings.origin}/api/workspace`, {
      headers: cookieHeader(installationToken()),
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    return agentsAtWork(await response.json());
  } catch {
    return 0;
  }
}

async function confirmsStop(action: string): Promise<boolean> {
  const working = await busyAgents();
  if (working === 0) return true;
  const { response } = await dialog.showMessageBox({
    type: 'warning',
    message: words.stopTitle,
    detail: words.stopDetail(working),
    buttons: [action, words.cancel],
    defaultId: 1,
    cancelId: 1,
  });
  return response === CONFIRM;
}

function guard(contents: WebContents): void {
  const stay = (event: { preventDefault: () => void }, address: string) => {
    if (decideLink(address, settings.origin) !== 'panel') event.preventDefault();
  };
  contents.on('will-navigate', (event) => {
    stay(event, event.url);
  });
  contents.on('will-redirect', (event) => {
    stay(event, event.url);
  });
  contents.on('will-frame-navigate', (event) => {
    stay(event, event.url);
  });
  contents.on('will-attach-webview', (event) => {
    event.preventDefault();
  });
  contents.setWindowOpenHandler(({ url }) => {
    const decision = decideLink(url, settings.origin);
    if (decision === 'browser') void shell.openExternal(url);
    if (decision !== 'panel') return { action: 'deny' };
    return {
      action: 'allow',
      overrideBrowserWindowOptions: {
        webPreferences: { ...HARDENED_WEB_PREFERENCES, partition: PANEL_PARTITION },
      },
    };
  });
}

function guardSession(): void {
  const panel = session.fromPartition(PANEL_PARTITION);
  panel.webRequest.onBeforeRequest((details, answer) => {
    answer({ cancel: !mayLoad(details.url, settings.origin) });
  });
  panel.setPermissionRequestHandler((_contents, permission, answer, details) => {
    answer(mayUse(permission, details.requestingUrl, settings.origin));
  });
  panel.setPermissionCheckHandler((_contents, permission, requester) =>
    mayUse(permission, requester, settings.origin),
  );
}

async function openPanel(): Promise<void> {
  const state = service.state();
  if (state !== 'running' && state !== 'adopted') return;
  if (window) {
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
    return;
  }
  const opened = new BrowserWindow({
    ...WINDOW,
    title: words.productName,
    show: false,
    webPreferences: { ...HARDENED_WEB_PREFERENCES, partition: PANEL_PARTITION },
  });
  window = opened;
  opened.on('closed', () => {
    window = null;
    app.dock?.hide();
  });
  opened.once('ready-to-show', () => {
    opened.show();
  });
  await app.dock?.show();
  await session
    .fromPartition(PANEL_PARTITION)
    .cookies.set(panelCookie(settings.origin, installationToken()));
  await opened.loadURL(`${settings.origin}/`);
}

function drawTray(): void {
  if (!tray) return;
  const state = service.state();
  tray.setToolTip(`${words.productName}: ${words.states[state]}`);
  tray.setContextMenu(
    Menu.buildFromTemplate(
      trayMenu({
        state,
        openAtLogin: app.getLoginItemSettings().openAtLogin,
        canOpenAtLogin: app.isPackaged,
        actions: {
          openPanel: () => {
            void openPanel();
          },
          startService: () => {
            void startService(true);
          },
          stopService: () => {
            void stopService();
          },
          setOpenAtLogin: (openAtLogin) => {
            app.setLoginItemSettings({ openAtLogin });
            drawTray();
          },
          quit: () => {
            app.quit();
          },
        },
      }),
    ),
  );
}

async function startService(opensPanel: boolean): Promise<void> {
  const state = await service.start();
  if (state === 'running' || state === 'adopted') {
    if (opensPanel) await openPanel();
    return;
  }
  dialog.showErrorBox(
    words.failedTitle,
    state === 'port_taken' ? words.portTakenDetail(settings.port) : words.failedDetail(logFile),
  );
}

async function stopService(): Promise<void> {
  if (!(await confirmsStop(words.stopConfirm))) return;
  window?.close();
  await service.stop();
}

async function leave(): Promise<void> {
  if (service.state() === 'running' && !(await confirmsStop(words.quitConfirm))) return;
  leaving = true;
  await service.stop();
  app.quit();
}

async function begin(): Promise<void> {
  app.setName(words.productName);
  guardSession();
  const icon = nativeImage.createFromPath(join(assets, 'trayTemplate.png'));
  icon.setTemplateImage(true);
  tray = new Tray(icon);
  drawTray();
  searchPath = searchPathFrom(
    app.isPackaged ? await pathOfLoginShell(process.env.SHELL) : (process.env.PATH ?? null),
    process.env.PATH,
  );
  await startService(!app.getLoginItemSettings().wasOpenedAtLogin);
}

app.enableSandbox();

if (app.requestSingleInstanceLock()) {
  app.on('second-instance', () => {
    void openPanel();
  });
  app.on('activate', () => {
    void openPanel();
  });
  app.on('web-contents-created', (_event, contents) => {
    guard(contents);
  });
  app.on('window-all-closed', () => undefined);
  app.on('before-quit', (event) => {
    if (leaving) return;
    event.preventDefault();
    void leave();
  });
  void app.whenReady().then(begin);
} else {
  app.exit(0);
}
