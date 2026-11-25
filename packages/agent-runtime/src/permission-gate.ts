import type { CanUseTool, HookCallback, HookJSONOutput } from '@anthropic-ai/claude-agent-sdk';
import type { AttentionResolution, Question } from '@crowd-control/protocol';
import type { PermissionRequest, SessionHandlers } from './runtime.ts';

export const QUESTION_TOOL = 'AskUserQuestion';
export const AUTO_DENIED_WAIT_SECONDS = 60 * 60 * 12; // 12 h
const AUTO_MODE = 'auto';
const CLASSIFIER_DENIAL = 'classifier';

const DECLINED_BY_PERSON = 'The person declined this action in the Crowd Control panel.';
const APPROVED_BY_PERSON = 'The person approved this exact action in the Crowd Control panel.';

export interface PermissionGate {
  canUseTool: CanUseTool;
  onPermissionDenied: HookCallback;
  preApproval(toolName: string, toolInput: unknown): HookJSONOutput | null;
  noteDenial(toolUseId: string, reasonType: string | undefined): void;
  forgetApprovals(): void;
}

export function createPermissionGate(
  handlers: Pick<SessionHandlers, 'onPermissionRequest' | 'onPermissionAborted'>,
): PermissionGate {
  const approved = new Set<string>();
  const alreadyOffered = new Set<string>();
  const denialTypes = new Map<string, string>();

  async function askPerson(
    request: PermissionRequest,
    signal: AbortSignal,
  ): Promise<AttentionResolution> {
    const onAbort = () => {
      handlers.onPermissionAborted(request.requestId);
    };
    signal.addEventListener('abort', onAbort, { once: true });
    try {
      return await handlers.onPermissionRequest(request);
    } finally {
      signal.removeEventListener('abort', onAbort);
    }
  }

  return {
    async canUseTool(toolName, toolInput, context) {
      const request: PermissionRequest = {
        requestId: context.requestId,
        origin: 'ask',
        toolName,
        toolUseId: context.toolUseID,
        agentId: context.agentID ?? null,
        title: context.title ?? '',
        description: context.description ?? '',
        reason: context.decisionReason ?? null,
        input: toolInput,
        questions: questionsOf(toolName, toolInput),
        canRemember:
          Boolean(context.suggestions?.length) && context.suppressAlwaysAllowRule !== true,
        startsOnDecline: context.defaultToNo === true,
      };
      const resolution = await askPerson(request, context.signal);
      return toPermissionResult(resolution, request, context.suggestions);
    },

    async onPermissionDenied(input, _toolUseId, { signal }) {
      if (input.hook_event_name !== 'PermissionDenied') return {};
      const key = fingerprint(input.tool_name, input.tool_input);
      const deniedByClassifier =
        (denialTypes.get(input.tool_use_id) ?? CLASSIFIER_DENIAL) === CLASSIFIER_DENIAL;
      denialTypes.delete(input.tool_use_id);
      if (input.permission_mode !== AUTO_MODE || !deniedByClassifier || alreadyOffered.has(key)) {
        return {};
      }
      alreadyOffered.add(key);
      const resolution = await askPerson(
        {
          requestId: `auto-denied:${input.tool_use_id}`,
          origin: 'auto_denied',
          toolName: input.tool_name,
          toolUseId: input.tool_use_id,
          agentId: input.agent_id ?? null,
          title: '',
          description: input.reason,
          reason: input.reason,
          input: asRecord(input.tool_input),
          questions: [],
          canRemember: false,
          startsOnDecline: true,
        },
        signal,
      );
      if (resolution.decision !== 'allow') return {};
      approved.add(key);
      return { hookSpecificOutput: { hookEventName: 'PermissionDenied', retry: true } };
    },

    preApproval(toolName, toolInput) {
      const key = fingerprint(toolName, toolInput);
      if (!approved.delete(key)) return null;
      return {
        hookSpecificOutput: {
          hookEventName: 'PreToolUse',
          permissionDecision: 'allow',
          permissionDecisionReason: APPROVED_BY_PERSON,
        },
      };
    },

    noteDenial(toolUseId, reasonType) {
      if (reasonType) denialTypes.set(toolUseId, reasonType);
    },

    forgetApprovals() {
      approved.clear();
      alreadyOffered.clear();
      denialTypes.clear();
    },
  };
}

export function questionsOf(toolName: string, input: Record<string, unknown>): Question[] {
  if (toolName !== QUESTION_TOOL || !Array.isArray(input.questions)) return [];
  return input.questions.flatMap((entry) => {
    if (!isRecord(entry) || typeof entry.question !== 'string') return [];
    const options = Array.isArray(entry.options) ? entry.options : [];
    return [
      {
        question: entry.question,
        header: typeof entry.header === 'string' ? entry.header : '',
        multiSelect: entry.multiSelect === true,
        options: options.flatMap((option) =>
          isRecord(option) && typeof option.label === 'string'
            ? [
                {
                  label: option.label,
                  description: typeof option.description === 'string' ? option.description : '',
                },
              ]
            : [],
        ),
      },
    ];
  });
}

export function toPermissionResult(
  resolution: AttentionResolution,
  request: Pick<PermissionRequest, 'toolName' | 'input'>,
  suggestions: Parameters<CanUseTool>[2]['suggestions'],
): Awaited<ReturnType<CanUseTool>> {
  if (resolution.decision === 'deny') {
    return { behavior: 'deny', message: resolution.message.trim() || DECLINED_BY_PERSON };
  }
  const updatedInput =
    request.toolName === QUESTION_TOOL
      ? { ...request.input, answers: resolution.answers }
      : request.input;
  return resolution.remember && suggestions
    ? { behavior: 'allow', updatedInput, updatedPermissions: suggestions }
    : { behavior: 'allow', updatedInput };
}

export function fingerprint(toolName: string, toolInput: unknown): string {
  return `${toolName}\u0000${stableJson(toolInput)}`;
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (isRecord(value)) {
    const entries = Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableJson(value[key])}`);
    return `{${entries.join(',')}}`;
  }
  return value === undefined ? 'null' : JSON.stringify(value);
}

function asRecord(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
