import { z } from 'zod';
import { oneLine, withSecretsMasked } from './masked-text.ts';

export const QUESTION_TOOL = 'AskUserQuestion';
const ASKED_TEXT_LENGTH = 600;
const TITLE_LENGTH = 120;
const OPTIONS_SHOWN = 8;
const MESSAGES_OF_THE_ENGINE = '<';
const ASKING_NOTIFICATIONS: ReadonlyMap<string, AskedThePerson['kind']> = new Map([
  ['permission_prompt', 'permission'],
  ['elicitation_dialog', 'question'],
  ['elicitation_url_dialog', 'question'],
  ['agent_needs_input', 'question'],
]);
const IDLE_NOTIFICATION = 'idle_prompt';

const identifier = z.string().min(1).max(200);

const commonSchema = z.object({
  hook_event_name: z.string(),
  session_id: identifier,
  cwd: z.string().min(1).max(4_096),
  transcript_path: z.string().max(4_096).optional(),
  session_title: z.string().optional(),
  agent_id: identifier.nullish(),
  agent_type: z.string().max(200).nullish(),
});

const promptSchema = z.object({ prompt: z.string() });
const requestSchema = z.object({ tool_name: z.string(), tool_input: z.unknown() });
const notificationSchema = z.object({ notification_type: z.string(), message: z.string() });
const stopSchema = z.object({ background_tasks: z.array(z.unknown()).optional() });
const questionsSchema = z.object({
  questions: z.array(
    z.object({
      question: z.string(),
      options: z.array(z.object({ label: z.string() })).default([]),
    }),
  ),
});

export interface AskedThePerson {
  kind: 'question' | 'permission' | 'other';
  toolName: string | null;
  text: string;
  options: string[];
}

export type Happened =
  | { kind: 'started' }
  | { kind: 'prompted'; title: string | null }
  | { kind: 'asked'; asked: AskedThePerson }
  | { kind: 'reminded'; message: string; asks: AskedThePerson['kind'] }
  | { kind: 'acted' }
  | { kind: 'went_idle' }
  | { kind: 'finished'; failed: boolean; nothingInBackground: boolean }
  | { kind: 'agent_started'; agentId: string; agentType: string | null }
  | { kind: 'agent_stopped'; agentId: string }
  | { kind: 'ended' };

export interface Observation {
  terminalId: string;
  directory: string;
  transcriptPath: string | null;
  title: string | null;
  agentId: string | null;
  happened: Happened;
}

function askedOf(toolName: string, toolInput: unknown): AskedThePerson {
  if (toolName === QUESTION_TOOL) {
    const parsed = questionsSchema.safeParse(toolInput);
    const questions = parsed.success ? parsed.data.questions : [];
    const only = questions.length === 1 ? questions[0] : undefined;
    return {
      kind: 'question',
      toolName,
      text: questions
        .map((entry) => oneLine(entry.question, ASKED_TEXT_LENGTH))
        .join('\n')
        .slice(0, ASKED_TEXT_LENGTH),
      options: (only?.options ?? [])
        .slice(0, OPTIONS_SHOWN)
        .map((option) => oneLine(option.label, TITLE_LENGTH)),
    };
  }
  return { kind: 'permission', toolName, text: detailOf(toolInput), options: [] };
}

function detailOf(toolInput: unknown): string {
  if (typeof toolInput !== 'object' || toolInput === null) return '';
  const fields = toolInput as Record<string, unknown>;
  const known = [fields.command, fields.file_path, fields.url, fields.path].find(
    (value) => typeof value === 'string' && value.length > 0,
  );
  return typeof known === 'string'
    ? withSecretsMasked(known).slice(0, ASKED_TEXT_LENGTH)
    : oneLine(JSON.stringify(fields), ASKED_TEXT_LENGTH);
}

function titleOfPrompt(prompt: string): string | null {
  const text = prompt.trim();
  if (text.length === 0 || text.startsWith(MESSAGES_OF_THE_ENGINE)) return null;
  return oneLine(text, TITLE_LENGTH);
}

function notificationHappened(raw: unknown): Happened | null {
  const notification = notificationSchema.parse(raw);
  if (notification.notification_type === IDLE_NOTIFICATION) return { kind: 'went_idle' };
  const asks = ASKING_NOTIFICATIONS.get(notification.notification_type);
  return asks === undefined
    ? null
    : { kind: 'reminded', message: oneLine(notification.message, ASKED_TEXT_LENGTH), asks };
}

function agentHappened(common: z.infer<typeof commonSchema>): Happened | null {
  if (!common.agent_id) return null;
  if (common.hook_event_name === 'SubagentStop') {
    return { kind: 'agent_stopped', agentId: common.agent_id };
  }
  return { kind: 'agent_started', agentId: common.agent_id, agentType: common.agent_type ?? null };
}

function happenedIn(raw: unknown, common: z.infer<typeof commonSchema>): Happened | null {
  switch (common.hook_event_name) {
    case 'SessionStart':
      return { kind: 'started' };
    case 'UserPromptSubmit':
      return { kind: 'prompted', title: titleOfPrompt(promptSchema.parse(raw).prompt) };
    case 'PermissionRequest': {
      const request = requestSchema.parse(raw);
      return { kind: 'asked', asked: askedOf(request.tool_name, request.tool_input) };
    }
    case 'PostToolBatch':
      return { kind: 'acted' };
    case 'Notification':
      return notificationHappened(raw);
    case 'Stop':
      return {
        kind: 'finished',
        failed: false,
        nothingInBackground: stopSchema.parse(raw).background_tasks?.length === 0,
      };
    case 'StopFailure':
      return { kind: 'finished', failed: true, nothingInBackground: false };
    case 'SubagentStart':
    case 'SubagentStop':
      return agentHappened(common);
    case 'SessionEnd':
      return { kind: 'ended' };
    default:
      return null;
  }
}

export function observationOf(raw: unknown): Observation | null {
  const common = commonSchema.safeParse(raw);
  if (!common.success) return null;
  let happened: Happened | null;
  try {
    happened = happenedIn(raw, common.data);
  } catch {
    return null;
  }
  if (!happened) return null;
  const { session_id, cwd, transcript_path, session_title, agent_id } = common.data;
  return {
    terminalId: session_id,
    directory: cwd,
    transcriptPath: transcript_path ?? null,
    title: session_title ? oneLine(session_title, TITLE_LENGTH) : null,
    agentId: agent_id ?? null,
    happened,
  };
}
