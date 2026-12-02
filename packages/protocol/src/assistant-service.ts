import { z } from 'zod';
import { ROOT_ASSISTANT_ID } from './assistant-defaults.ts';
import { waitEndSchema, waitKindSchema } from './observation.ts';

export const ASSISTANT_TOOLS_PATH = '/mcp/assistant';
export const ASSISTANT_TOOLS_SECRET_FILE = 'assistant-tools.secret';
export const ASSISTANT_COMMANDS_ROUTE = '/api/assistant/commands';
export const ASSISTANT_ITEMS_ROUTE = '/api/assistant/items';
export const OPEN_IN_CLAUDE_CODE_ROUTE = '/api/assistant/open-in-claude-code';
export const TAKE_BACK_ROUTE = '/api/assistant/take-back';
export const COMMAND_DEADLINE_MS = 1000 * 15; // 15 s
export const PROJECT_CONVERSATION_HOOK_PATH = '/hooks/project-conversation';

const name = z.string().trim().min(1);

export const PROJECT_CONVERSATION_ORIGINS = ['opened', 'running'] as const;
export const PROJECT_OPTIONS_CONTROLS = ['restart', 'typed', 'read_only'] as const;

export const projectConversationSchema = z.object({
  folder: name,
  sessionId: name.nullable(),
  terminalId: name.nullable(),
  origin: z.enum(PROJECT_CONVERSATION_ORIGINS),
  title: z.string().nullable(),
  canType: z.boolean(),
  model: z.string().nullable().optional(),
  effort: z.string().nullable().optional(),
  waitingInTerminal: z.boolean().optional(),
  waitingFor: waitKindSchema.nullable().optional(),
  waitEnded: waitEndSchema.nullable().optional(),
  optionsControl: z.enum(PROJECT_OPTIONS_CONTROLS).optional(),
});
export type ProjectConversation = z.infer<typeof projectConversationSchema>;

export const PROJECT_CONVERSATION_ENDS = [
  'asked',
  'terminal_closed',
  'session_ended',
  'replaced',
] as const;

export const assistantCommandSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('type_into_session'),
    sessionId: name,
    text: name,
    submit: z.boolean().optional(),
  }),
  z.object({ kind: z.literal('focus_terminal'), sessionId: name }),
  z.object({
    kind: z.literal('type_into_terminal'),
    terminalId: name,
    text: name,
    submit: z.boolean().optional(),
  }),
  z.object({ kind: z.literal('interrupt_terminal'), terminalId: name }),
  z.object({ kind: z.literal('interrupt_session'), sessionId: name }),
  z.object({ kind: z.literal('open_terminal'), terminalId: name, directory: name }),
  z.object({
    kind: z.literal('open_session'),
    projectId: name.nullable(),
    directory: name,
    request: name,
    accountId: name.nullable(),
  }),
]);
export type AssistantCommand = z.infer<typeof assistantCommandSchema>;

export const commandOutcomeSchema = z.enum(['done', 'failed', 'expired']);
export type CommandOutcome = z.infer<typeof commandOutcomeSchema>;

export const commandClaimBodySchema = z.object({ windowId: name });
export type CommandClaimBody = z.infer<typeof commandClaimBodySchema>;

export const commandResultBodySchema = z.object({
  windowId: name,
  ok: z.boolean(),
  message: z.string().max(500).nullable().default(null),
});
export type CommandResultBody = z.infer<typeof commandResultBodySchema>;

export const itemAnswerBodySchema = z.object({ decision: z.enum(['approve', 'deny']) });
export type ItemAnswerBody = z.infer<typeof itemAnswerBodySchema>;

export const takeBackReasonSchema = z.enum(['session_ended', 'terminal_closed', 'asked']);
export type TakeBackReason = z.infer<typeof takeBackReasonSchema>;

export const handOverSchema = z.object({ terminalId: name, sessionId: name });
export type HandOver = z.infer<typeof handOverSchema>;

export const openedConversationSchema = z.object({
  terminalId: name,
  inVsCode: z.boolean(),
  command: z.string(),
});
export type OpenedConversation = z.infer<typeof openedConversationSchema>;

export const openInClaudeCodeResultSchema = handOverSchema.extend({
  opened: openedConversationSchema,
});
export type OpenInClaudeCodeResult = z.infer<typeof openInClaudeCodeResultSchema>;

export const assistantServiceEventPayloadSchemas = {
  'assistant.conversation_started': z.object({ sessionId: name }),
  'assistant.handed_over': handOverSchema,
  'assistant.taken_back': z.object({ sessionId: name, reason: takeBackReasonSchema }),
  'assistant.terminal_seen': z.object({ permissionMode: name }),
  'assistant.project_conversation_attached': projectConversationSchema,
  'assistant.project_conversation_detached': z.object({
    folder: name,
    reason: z.enum(PROJECT_CONVERSATION_ENDS),
  }),
  'assistant.asked_you': z.object({ what: name }),
  'assistant.secret_files_changed': z.object({
    secretFiles: z.record(name, z.enum(['names', 'read'])),
  }),
  'assistant.command_requested': z.object({
    commandId: name,
    assistantId: name.default(ROOT_ASSISTANT_ID),
    command: assistantCommandSchema,
    deadline: z.iso.datetime(),
  }),
  'assistant.command_claimed': z.object({ commandId: name, windowId: name }),
  'assistant.command_finished': z.object({
    commandId: name,
    outcome: commandOutcomeSchema,
    message: z.string().nullable(),
  }),
} as const;
