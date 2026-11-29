import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  HOOK_SECRET_FILE,
  LOOPBACK_HOST,
  OBSERVATION_CONFIG_DIRECTORY_HEADER,
  OBSERVATION_PID_HEADER,
  OBSERVATION_ROUTE,
  OBSERVATION_SECRET_HEADER,
  OBSERVATION_TERM_PROGRAM_HEADER,
  SERVICE_FILE,
  serviceRecordSchema,
} from '@crowd-control/protocol';

export interface SimulatorTarget {
  home: string;
  port: number;
}

export interface SimulatedSession {
  sessionId: string;
  cwd: string;
  pid?: number;
  configDirectory?: string;
  termProgram?: string;
  prompt?: string;
  transcriptPath?: string;
}

export type HookPayload = Record<string, unknown> & { hook_event_name: string };

export const QUESTION = 'Arredondar o total para cima ou para baixo?';
const QUESTION_OPTIONS = ['Para cima', 'Para baixo'];
export const PERMISSION_COMMAND = 'pnpm test --filter loja';
export const FIRST_PROMPT = 'Corrige o total do carrinho';

const STEPS = {
  start: { hook_event_name: 'SessionStart', source: 'startup' },
  work: { hook_event_name: 'UserPromptSubmit', prompt: FIRST_PROMPT },
  ask: {
    hook_event_name: 'PermissionRequest',
    tool_name: 'AskUserQuestion',
    tool_input: {
      questions: [
        {
          question: QUESTION,
          header: 'Total',
          multiSelect: false,
          options: QUESTION_OPTIONS.map((label) => ({ label, description: '' })),
        },
      ],
    },
  },
  permission: {
    hook_event_name: 'PermissionRequest',
    tool_name: 'Bash',
    tool_input: { command: PERMISSION_COMMAND, description: 'Roda os testes da loja' },
  },
  answer: { hook_event_name: 'PostToolBatch' },
  finish: { hook_event_name: 'Stop', stop_hook_active: false, background_tasks: [] },
  agent_start: { hook_event_name: 'SubagentStart', agent_id: 'agent-1', agent_type: 'reviewer' },
  agent_stop: { hook_event_name: 'SubagentStop', agent_id: 'agent-1' },
  finish_busy: {
    hook_event_name: 'Stop',
    stop_hook_active: false,
    background_tasks: [{ id: 'agent-1' }],
  },
  fail: { hook_event_name: 'StopFailure' },
  end: { hook_event_name: 'SessionEnd', reason: 'prompt_input_exit' },
} satisfies Record<string, HookPayload>;

export type Step = keyof typeof STEPS;

export const SCENARIOS: Readonly<Record<string, readonly Step[]>> = {
  ...(Object.fromEntries(Object.keys(STEPS).map((step) => [step, [step]])) as Record<Step, Step[]>),
  full: ['start', 'work', 'ask', 'answer', 'permission', 'answer', 'finish', 'end'],
};

export function targetOf(home: string, port?: number): SimulatorTarget {
  if (port !== undefined) return { home, port };
  const record = serviceRecordSchema.parse(
    JSON.parse(readFileSync(join(home, SERVICE_FILE), 'utf8')),
  );
  return { home, port: record.port };
}

function payloadOf(step: Step, session: SimulatedSession): HookPayload {
  const prompt = step === 'work' && session.prompt !== undefined ? { prompt: session.prompt } : {};
  const transcript =
    session.transcriptPath === undefined ? {} : { transcript_path: session.transcriptPath };
  return {
    ...STEPS[step],
    ...prompt,
    ...transcript,
    session_id: session.sessionId,
    cwd: session.cwd,
  };
}

export async function sendStep(
  target: SimulatorTarget,
  session: SimulatedSession,
  step: Step,
): Promise<void> {
  const secret = readFileSync(join(target.home, HOOK_SECRET_FILE), 'utf8').trim();
  const response = await fetch(
    `http://${LOOPBACK_HOST}:${String(target.port)}${OBSERVATION_ROUTE}`,
    {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        [OBSERVATION_SECRET_HEADER]: secret,
        ...(session.pid === undefined ? {} : { [OBSERVATION_PID_HEADER]: String(session.pid) }),
        ...(session.configDirectory === undefined
          ? {}
          : { [OBSERVATION_CONFIG_DIRECTORY_HEADER]: session.configDirectory }),
        ...(session.termProgram === undefined
          ? {}
          : { [OBSERVATION_TERM_PROGRAM_HEADER]: session.termProgram }),
      },
      body: JSON.stringify(payloadOf(step, session)),
    },
  );
  if (response.status !== 204) {
    throw new Error(`the service refused ${step}: ${String(response.status)}`);
  }
}

export async function runScenario(
  target: SimulatorTarget,
  session: SimulatedSession,
  scenario: string,
  options: { pauseMs: number; onStep?: (step: Step) => void },
): Promise<void> {
  const steps = SCENARIOS[scenario];
  if (!steps) throw new Error(`unknown scenario: ${scenario}`);
  for (const [index, step] of steps.entries()) {
    if (index > 0 && options.pauseMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, options.pauseMs));
    }
    await sendStep(target, session, step);
    options.onStep?.(step);
  }
}
