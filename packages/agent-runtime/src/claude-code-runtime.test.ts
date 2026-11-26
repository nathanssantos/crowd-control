import { describe, expect, it } from 'vitest';
import {
  CLIENT_APP,
  createEffortObserver,
  environmentForSession,
  instructionsLoadedEvent,
  toSdkUserMessage,
} from './claude-code-runtime.ts';
import { QUESTION_TOOL, questionsOf, toPermissionResult } from './permission-gate.ts';

const suggestions = [
  {
    type: 'addRules' as const,
    rules: [{ toolName: 'Bash', ruleContent: 'gh pr view:*' }],
    behavior: 'allow' as const,
    destination: 'session' as const,
  },
];

describe('permission result', () => {
  it('a denial without reason still tells the agent who declined', () => {
    const result = toPermissionResult(
      { decision: 'deny', message: '  ' },
      { toolName: 'Bash', input: {} },
      undefined,
    );
    expect(result).toMatchObject({ behavior: 'deny' });
    expect(result && 'message' in result && result.message.length).toBeGreaterThan(0);
  });

  it('a denial carries the reason the person wrote', () => {
    const result = toPermissionResult(
      { decision: 'deny', message: 'Wait for the release.' },
      { toolName: 'Bash', input: {} },
      undefined,
    );
    expect(result).toEqual({ behavior: 'deny', message: 'Wait for the release.' });
  });

  it('an approval keeps the tool input untouched', () => {
    const input = { command: 'gh pr ready 12' };
    const result = toPermissionResult(
      { decision: 'allow', remember: false, answers: {} },
      { toolName: 'Bash', input },
      suggestions,
    );
    expect(result).toEqual({ behavior: 'allow', updatedInput: input });
  });

  it('an approval to remember returns the suggested rules', () => {
    const result = toPermissionResult(
      { decision: 'allow', remember: true, answers: {} },
      { toolName: 'Bash', input: {} },
      suggestions,
    );
    expect(result).toMatchObject({ behavior: 'allow', updatedPermissions: suggestions });
  });

  it('the answers of a question go back inside the tool input', () => {
    const input = { questions: [{ question: 'How many hours?', options: [] }] };
    const result = toPermissionResult(
      { decision: 'allow', remember: false, answers: { 'How many hours?': '2' } },
      { toolName: QUESTION_TOOL, input },
      undefined,
    );
    expect(result).toEqual({
      behavior: 'allow',
      updatedInput: { ...input, answers: { 'How many hours?': '2' } },
    });
  });

  it('answers are not added to the input of another tool', () => {
    const result = toPermissionResult(
      { decision: 'allow', remember: false, answers: { stray: 'x' } },
      { toolName: 'Bash', input: { command: 'ls' } },
      undefined,
    );
    expect(result).toEqual({ behavior: 'allow', updatedInput: { command: 'ls' } });
  });
});

describe('questions of a tool call', () => {
  it('reads the question, the header, the options and the selection mode', () => {
    const questions = questionsOf(QUESTION_TOOL, {
      questions: [
        {
          question: 'Which card?',
          header: 'Card',
          multiSelect: true,
          options: [{ label: 'Story', description: 'The story card' }, { label: 'Epic' }],
        },
      ],
    });
    expect(questions).toEqual([
      {
        question: 'Which card?',
        header: 'Card',
        multiSelect: true,
        options: [
          { label: 'Story', description: 'The story card' },
          { label: 'Epic', description: '' },
        ],
      },
    ]);
  });

  it('another tool has no questions', () => {
    expect(questionsOf('Bash', { questions: [{ question: 'x', options: [] }] })).toEqual([]);
  });
});

describe('message sent to the agent', () => {
  it('images come before the text and keep their media type', () => {
    const message = toSdkUserMessage({
      messageId: 'message-1',
      text: 'Finish this:',
      images: [{ mediaType: 'image/png', dataBase64: 'AAAA' }],
      priority: 'now',
    });
    expect(message.priority).toBe('now');
    expect(message.uuid).toBe('message-1');
    expect(message.message.content).toEqual([
      { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'AAAA' } },
      { type: 'text', text: 'Finish this:' },
    ]);
  });

  it('a message with only an image has no empty text block', () => {
    const message = toSdkUserMessage({
      messageId: 'message-2',
      text: '',
      images: [{ mediaType: 'image/png', dataBase64: 'AAAA' }],
      priority: 'next',
    });
    expect(message.message.content).toHaveLength(1);
  });
});

describe('environment of a session', () => {
  it('drops the variables that tie a process to the session that launched it', () => {
    const environment = environmentForSession({
      PATH: '/usr/bin',
      CLAUDECODE: '1',
      CLAUDE_CODE_SESSION_ID: 'parent',
      CLAUDE_CODE_USE_BEDROCK: '1',
    });
    expect(environment).toMatchObject({ PATH: '/usr/bin', CLAUDE_CODE_USE_BEDROCK: '1' });
    expect(environment).not.toHaveProperty('CLAUDECODE');
    expect(environment).not.toHaveProperty('CLAUDE_CODE_SESSION_ID');
  });

  it('points the engine at the folder of an account when there is one', () => {
    expect(environmentForSession({}, '/accounts/personal')).toMatchObject({
      CLAUDE_CONFIG_DIR: '/accounts/personal',
    });
    expect(environmentForSession({ CLAUDE_CONFIG_DIR: '/from/parent' }, null)).toMatchObject({
      CLAUDE_CONFIG_DIR: '/from/parent',
    });
  });

  it('identifies the panel, asks for session state events and tells the hooks of the terminal to stay quiet', () => {
    expect(environmentForSession({})).toEqual({
      CLAUDE_AGENT_SDK_CLIENT_APP: CLIENT_APP,
      CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS: '1',
      CROWD_CONTROL_MANAGED: '1',
    });
  });
});

describe('effort seen on a tool use', () => {
  function hookInput(extra: Record<string, unknown>) {
    return {
      hook_event_name: 'PreToolUse',
      session_id: 'claude-1',
      transcript_path: '/tmp/t.jsonl',
      cwd: '/repos/shop',
      tool_name: 'Bash',
      tool_input: {},
      tool_use_id: 't1',
      ...extra,
    } as Parameters<ReturnType<typeof createEffortObserver>>[0];
  }

  it('the effort of the project agent is reported once', () => {
    const observe = createEffortObserver('s1');
    expect(observe(hookInput({ effort: { level: 'high' } }))).toEqual({
      type: 'agent.observed',
      payload: {
        sessionId: 's1',
        agentId: null,
        agentToolUseId: null,
        model: null,
        effort: 'high',
      },
    });
    expect(observe(hookInput({ effort: { level: 'high' } }))).toBeNull();
  });

  it('a subagent has its own effort', () => {
    const observe = createEffortObserver('s1');
    observe(hookInput({ effort: { level: 'high' } }));
    expect(observe(hookInput({ agent_id: 'task-1', effort: { level: 'low' } }))).toMatchObject({
      payload: { agentId: 'task-1', effort: 'low' },
    });
  });

  it('a change of effort is reported again', () => {
    const observe = createEffortObserver('s1');
    observe(hookInput({ effort: { level: 'high' } }));
    expect(observe(hookInput({ effort: { level: 'max' } }))).toMatchObject({
      payload: { effort: 'max' },
    });
  });

  it('a tool use without effort reports nothing', () => {
    expect(createEffortObserver('s1')(hookInput({}))).toBeNull();
  });

  it('the type the engine gave a subagent is reported with its effort, once', () => {
    const observe = createEffortObserver('s1');
    const call = hookInput({
      agent_id: 'task-1',
      agent_type: 'general-purpose',
      effort: { level: 'low' },
    });
    expect(observe(call)).toMatchObject({
      payload: { agentId: 'task-1', effort: 'low', agentType: 'general-purpose' },
    });
    expect(observe(call)).toBeNull();
  });

  it('a subagent on a model without effort still reports its type', () => {
    const observe = createEffortObserver('s1');
    expect(observe(hookInput({ agent_id: 'task-2', agent_type: 'Explore' }))).toMatchObject({
      payload: { agentId: 'task-2', effort: null, agentType: 'Explore' },
    });
  });

  it('the type is of subagents only: the project agent reports none', () => {
    const observe = createEffortObserver('s1');
    const event = observe(hookInput({ agent_type: 'reviewer', effort: { level: 'high' } }));
    expect(event?.type === 'agent.observed' && 'agentType' in event.payload).toBe(false);
  });
});

describe('instructions the engine loaded', () => {
  it('a loaded file is reported with its path, where it comes from and why', () => {
    const event = instructionsLoadedEvent('s1', {
      hook_event_name: 'InstructionsLoaded',
      session_id: 'claude-1',
      transcript_path: '/tmp/t.jsonl',
      cwd: '/repos/shop',
      file_path: '/repos/shop/CLAUDE.local.md',
      memory_type: 'Local',
      load_reason: 'session_start',
    });
    expect(event).toEqual({
      type: 'session.instructions_loaded',
      payload: {
        sessionId: 's1',
        instruction: {
          path: '/repos/shop/CLAUDE.local.md',
          scope: 'local',
          reason: 'session_start',
        },
      },
    });
  });

  it('another kind of hook reports no instruction', () => {
    const event = instructionsLoadedEvent('s1', {
      hook_event_name: 'PreToolUse',
      session_id: 'claude-1',
      transcript_path: '/tmp/t.jsonl',
      cwd: '/repos/shop',
      tool_name: 'Bash',
      tool_input: {},
      tool_use_id: 't1',
    });
    expect(event).toBeNull();
  });
});
