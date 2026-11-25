import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { _electron as electron } from '@playwright/test';
import { electronBinary, ROOT, run } from './electron.js';

const PORT = process.env.CROWD_CONTROL_PROOF_PORT ?? '4333';
const ORIGIN = `http://127.0.0.1:${PORT}`;
const home = mkdtempSync(join(tmpdir(), 'crowd-control-desktop-'));
const checks = [];

function check(name, passed, detail = '') {
  checks.push({ name, passed, detail });
}

if (!process.env.CROWD_CONTROL_PROOF_APP) run('pnpm', ['bundle'], { cwd: ROOT });
const environment = {
  ...process.env,
  CROWD_CONTROL_HOME: home,
  CROWD_CONTROL_PORT: PORT,
  CROWD_CONTROL_ENGINE: 'scripted',
  CROWD_CONTROL_SYSTEM_ALERTS: 'off',
  CROWD_CONTROL_SOURCE_WATCH: 'off',
  ...(process.env.CROWD_CONTROL_WEB_DIST
    ? { CROWD_CONTROL_WEB_DIST: process.env.CROWD_CONTROL_WEB_DIST }
    : {}),
};
const packagedApp = process.env.CROWD_CONTROL_PROOF_APP;
const launchOf = () =>
  packagedApp ? { file: packagedApp, args: [] } : { file: electronBinary(), args: [ROOT] };
const app = await electron.launch({
  executablePath: launchOf().file,
  args: launchOf().args,
  env: environment,
  timeout: 120_000,
});
try {
  const page = await app.firstWindow({ timeout: 120_000 });
  const failedFiles = [];
  page.on('response', (response) => {
    if (
      response.url().startsWith(ORIGIN) &&
      response.status() >= 400 &&
      !response.url().includes('/api/')
    ) {
      failedFiles.push(`${String(response.status())} ${response.url()}`);
    }
  });
  await page.waitForLoadState('domcontentloaded');
  await page
    .getByRole('heading', { name: 'Precisa de você' })
    .or(page.getByRole('dialog'))
    .first()
    .waitFor({ timeout: 60_000 });
  check(
    'the window opens the panel of the local service',
    page.url().startsWith(`${ORIGIN}/`),
    page.url(),
  );
  check('the address never carries the token', !page.url().includes('token'), page.url());

  const firstSteps = page.getByRole('button', { name: 'Agora não' });
  if (await firstSteps.isVisible().catch(() => false)) await firstSteps.click();
  await page.getByRole('button', { name: 'Configurações' }).click();
  await page.getByRole('link', { name: 'Configuração da máquina' }).click();
  const machine = page.getByRole('heading', { level: 1, name: 'Configuração desta máquina' });
  await machine.waitFor({ timeout: 30_000 });
  await page.getByRole('tab', { name: 'Terminal' }).click();
  check(
    'the setup of the machine opens inside the window, with its lazy files',
    await machine.isVisible(),
  );
  await page.reload();
  await machine.waitFor({ timeout: 30_000 });
  check(
    'every file of the panel is served, also after a reload on an inner page',
    failedFiles.length === 0,
    failedFiles.join(', '),
  );
  const missing = await page.evaluate(() =>
    fetch('/assets/not-there.js').then((response) => response.status),
  );
  check(
    'a missing file of the panel is told as missing, not as the page',
    missing === 404,
    String(missing),
  );

  const preferences = await app.evaluate(({ BrowserWindow }) => {
    const [window] = BrowserWindow.getAllWindows();
    const given = window.webContents.getLastWebPreferences();
    return {
      contextIsolation: given.contextIsolation,
      nodeIntegration: given.nodeIntegration,
      sandbox: given.sandbox,
      webviewTag: given.webviewTag,
    };
  });
  check(
    'the window is isolated, sandboxed and without node',
    preferences.contextIsolation === true &&
      preferences.nodeIntegration === false &&
      preferences.sandbox === true &&
      preferences.webviewTag === false,
    JSON.stringify(preferences),
  );
  const reach = await page.evaluate(() => ({
    require: typeof globalThis.require,
    process: typeof globalThis.process,
    cookie: document.cookie,
  }));
  check(
    'the page reaches neither node nor the session cookie',
    reach.require === 'undefined' && reach.process === 'undefined' && reach.cookie === '',
    JSON.stringify(reach),
  );

  const outside = await page.evaluate(() =>
    fetch('https://example.com/', { mode: 'no-cors' }).then(
      () => 'reached',
      () => 'blocked',
    ),
  );
  check('the panel cannot reach outside the machine', outside === 'blocked', outside);

  await page.evaluate(() => {
    window.location.href = 'https://example.com/';
  });
  await page.waitForTimeout(800);
  check('a navigation away from the panel is refused', page.url().startsWith(ORIGIN), page.url());

  const record = JSON.parse(readFileSync(join(home, 'service.json'), 'utf8'));
  const shellPid = await app.evaluate(() => process.pid);
  check(
    'the service is a process apart from the shell',
    record.pid !== shellPid && record.port === Number(PORT),
    JSON.stringify({ service: record.pid, shell: shellPid }),
  );

  const second = spawn(launchOf().file, launchOf().args, { env: environment, stdio: 'ignore' });
  const secondEnded = await new Promise((resolve) => {
    const timer = setTimeout(() => {
      second.kill();
      resolve(false);
    }, 15_000);
    second.once('exit', () => {
      clearTimeout(timer);
      resolve(true);
    });
  });
  check('a second copy of the app gives way to the first', secondEnded);

  const menu = await app.evaluate(
    async ({ BrowserWindow }) => BrowserWindow.getAllWindows().length,
  );
  check(
    'the second copy brought the window back instead of opening another',
    menu === 1,
    String(menu),
  );

  await app.evaluate(({ BrowserWindow }) => {
    BrowserWindow.getAllWindows()[0]?.close();
  });
  await new Promise((resolve) => setTimeout(resolve, 500));
  const stillServing = await fetch(`${ORIGIN}/api/info`).then((response) => response.status);
  check(
    'closing the window keeps the service and its agents running',
    stillServing === 401,
    String(stillServing),
  );

  const exited = new Promise((resolve) => app.process().once('exit', resolve));
  await app.evaluate(({ app: shell }) => {
    shell.quit();
  });
  await exited;
  await new Promise((resolve) => setTimeout(resolve, 1500));
  const gone = await fetch(`${ORIGIN}/api/info`).then(
    () => false,
    () => true,
  );
  check(
    'quitting the app stops the service it started',
    gone && !existsSync(join(home, 'service.json')),
  );
} catch (error) {
  check('the proof ran to the end', false, String(error).slice(0, 300));
} finally {
  await app.close().catch(() => undefined);
}

for (const { name, passed, detail } of checks) {
  process.stdout.write(`${passed ? 'ok  ' : 'FAIL'} ${name}${passed ? '' : `  (${detail})`}\n`);
}
process.stdout.write(
  `${String(checks.filter((one) => one.passed).length)} of ${String(checks.length)}\n`,
);
process.exitCode = checks.every((one) => one.passed) ? 0 : 1;
