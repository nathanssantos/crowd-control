import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  API_PREFIX,
  ASSISTANT_ROUTE,
  ASSISTANTS_ROUTE,
  type AssistantSettingsPatch,
  type AssistantSnapshot,
  type AssistantsResponse,
  type FolderAssistant,
  LOOPBACK_HOST,
  SESSION_COOKIE,
  type SimulateBody,
  type SimulatedAnswer,
  type TalkAction,
  TOKEN_FILE,
} from '@crowd-control/protocol';
import type { SimulatorTarget } from './session-simulator.ts';

const POLL_EVERY_MS = 100;
const WAIT_FOR_STATE_MS = 1000 * 20; // 20 s

function originOf(target: SimulatorTarget): string {
  return `http://${LOOPBACK_HOST}:${String(target.port)}`;
}

async function call(
  target: SimulatorTarget,
  method: string,
  path: string,
  body?: unknown,
  prefix: string = ASSISTANT_ROUTE,
) {
  const token = readFileSync(join(target.home, TOKEN_FILE), 'utf8').trim();
  const response = await fetch(`${originOf(target)}${prefix}${path}`, {
    method,
    headers: {
      cookie: `${SESSION_COOKIE}=${token}`,
      origin: originOf(target),
      'content-type': 'application/json',
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!response.ok) {
    throw new Error(
      `${method} ${path} answered ${String(response.status)}: ${await response.text()}`,
    );
  }
  return response.status === 204 ? null : ((await response.json()) as unknown);
}

export async function assistantsOf(target: SimulatorTarget): Promise<FolderAssistant[]> {
  return ((await call(target, 'GET', ASSISTANTS_ROUTE, undefined, '')) as AssistantsResponse)
    .assistants;
}

export async function assistantOf(target: SimulatorTarget): Promise<AssistantSnapshot> {
  return (await call(target, 'GET', '')) as AssistantSnapshot;
}

export async function simulate(target: SimulatorTarget, body: SimulateBody): Promise<boolean> {
  return ((await call(target, 'POST', '/simulate', body)) as SimulatedAnswer).heard;
}

export async function changeAssistant(
  target: SimulatorTarget,
  patch: AssistantSettingsPatch,
): Promise<void> {
  await call(target, 'POST', '/settings', { assistant: patch }, API_PREFIX);
}

export async function mute(target: SimulatorTarget, muted: boolean): Promise<void> {
  await call(target, 'POST', '/mute', { muted });
}

export async function talk(target: SimulatorTarget, action: TalkAction): Promise<void> {
  await call(target, 'POST', '/talk', { action });
}

export async function untilState(
  target: SimulatorTarget,
  state: AssistantSnapshot['view']['status']['state'],
): Promise<void> {
  const deadline = Date.now() + WAIT_FOR_STATE_MS;
  while ((await assistantOf(target)).view.status.state !== state) {
    if (Date.now() > deadline) throw new Error(`the assistant never reached ${state}`);
    await new Promise((resolve) => setTimeout(resolve, POLL_EVERY_MS));
  }
}

export const ASSISTANT_SCENARIOS = {
  talk: 'Aperta e solta o botão de falar: começa a ouvir',
  wake: 'Diz a frase de chamada (só vale com a chamada por voz ligada)',
  say: 'Diz uma frase ao microfone (--text)',
  'speak-over': 'Fala por cima da voz dele (--text, padrão: para)',
  noise: 'Um ruído curto, sem frase',
  'mic-taken': 'Outro processo pega o microfone (--by)',
  'mic-released': 'O outro processo solta o microfone',
  conversation: 'Aperta, diz a frase (--text) e espera a resposta',
  'story-and-stop': 'Pede uma história e manda parar no meio da fala',
} as const;

export type AssistantScenario = keyof typeof ASSISTANT_SCENARIOS;

export function isAssistantScenario(name: string): name is AssistantScenario {
  return Object.hasOwn(ASSISTANT_SCENARIOS, name);
}

export async function runAssistantScenario(
  target: SimulatorTarget,
  scenario: AssistantScenario,
  options: { text?: string; by?: string; durationMs?: number },
): Promise<string[]> {
  const said = (text: string) =>
    simulate(target, {
      kind: 'say',
      text,
      ...(options.durationMs === undefined ? {} : { durationMs: options.durationMs }),
    });
  switch (scenario) {
    case 'talk':
      await talk(target, 'tap');
      return ['ouvindo'];
    case 'wake':
      return [(await simulate(target, { kind: 'wake' })) ? 'acordou' : 'não ouviu a chamada'];
    case 'say':
      return [(await said(options.text ?? 'oi')) ? 'ouviu' : 'microfone fechado: não ouviu'];
    case 'speak-over':
      return [(await said(options.text ?? 'para')) ? 'ouviu' : 'microfone fechado: não ouviu'];
    case 'noise':
      return [(await simulate(target, { kind: 'noise' })) ? 'ruído' : 'microfone fechado'];
    case 'mic-taken':
      await simulate(target, { kind: 'microphone_taken', by: options.by ?? 'Outro aplicativo' });
      return ['microfone tomado'];
    case 'mic-released':
      await simulate(target, { kind: 'microphone_released' });
      return ['microfone solto'];
    case 'conversation':
      await talk(target, 'tap');
      await said(options.text ?? 'oi');
      await untilState(target, 'idle');
      return ['respondeu'];
    case 'story-and-stop':
      await talk(target, 'tap');
      await said('conta uma história');
      await untilState(target, 'speaking');
      await said('para');
      await untilState(target, 'idle');
      return ['contou', 'parou'];
  }
}
