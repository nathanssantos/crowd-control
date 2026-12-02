import { describe, expect, it } from 'vitest';
import { adapterResponseSchema, schemaNodeSchema } from './adapter.ts';
import {
  DEFAULT_ASSISTANT_SETTINGS,
  itemAnswerRoute,
  itemShownRoute,
  projectOptionsBodySchema,
  settingsWithIdentity,
  voiceInstallPath,
} from './assistant.ts';
import { featureIsOn } from './model.ts';
import { PLAN_APPROVAL_TOOL, waitKindOf } from './observation.ts';
import { DEFAULT_PORT, LOOPBACK_HOST, serviceRecordSchema } from './service.ts';
import {
  connectionFixSchema,
  decideSetupNoteBodySchema,
  MAX_SECRET_LENGTH,
  saveSetupIdentityBodySchema,
  saveSetupKeyBodySchema,
  SETUP_KEY_NAME,
} from './setup.ts';
import { sourceItemSchema } from './sources.ts';
import { workSnapshotSchema } from './work.ts';

const OTHER_NAME = 'Case';

describe('service record', () => {
  it('the service listens on the loopback address and its default port', () => {
    expect(LOOPBACK_HOST).toBe('127.0.0.1');
    expect(serviceRecordSchema.parse({ pid: 42, port: DEFAULT_PORT, startedAt: 'now' })).toEqual({
      pid: 42,
      port: DEFAULT_PORT,
      startedAt: 'now',
    });
  });

  it.each([0, 65_536, 1.5])('a port of %d is refused', (port) => {
    expect(serviceRecordSchema.safeParse({ pid: 42, port, startedAt: 'now' }).success).toBe(false);
  });

  it('a pid that is not a positive integer is refused', () => {
    expect(serviceRecordSchema.safeParse({ pid: 0, port: 80, startedAt: 'now' }).success).toBe(
      false,
    );
  });
});

describe('setup bodies', () => {
  it('a key value is either a secret up to the limit or the choice of the default, never both', () => {
    expect(saveSetupKeyBodySchema.safeParse({ value: 'x'.repeat(MAX_SECRET_LENGTH) }).success).toBe(
      true,
    );
    expect(saveSetupKeyBodySchema.safeParse({ useDefault: true }).success).toBe(true);
    expect(
      saveSetupKeyBodySchema.safeParse({ value: 'x'.repeat(MAX_SECRET_LENGTH + 1) }).success,
    ).toBe(false);
    expect(saveSetupKeyBodySchema.safeParse({ value: '' }).success).toBe(false);
    expect(saveSetupKeyBodySchema.safeParse({ value: 'x', useDefault: true }).success).toBe(false);
    expect(saveSetupKeyBodySchema.safeParse({ useDefault: false }).success).toBe(false);
  });

  it('the identity login is trimmed and every email must be an email', () => {
    expect(
      saveSetupIdentityBodySchema.parse({ login: '  octo  ', emails: ['dev@example.com'] }),
    ).toEqual({ login: 'octo', emails: ['dev@example.com'] });
    expect(saveSetupIdentityBodySchema.safeParse({ login: null, emails: ['nope'] }).success).toBe(
      false,
    );
  });

  it('at most twenty emails are kept for an identity', () => {
    const emails = Array.from({ length: 21 }, (_, index) => `dev${String(index)}@example.com`);
    expect(saveSetupIdentityBodySchema.safeParse({ login: null, emails }).success).toBe(false);
  });

  it('a key name starts with a letter or underscore and holds only word characters', () => {
    expect(SETUP_KEY_NAME.test('GITHUB_TOKEN')).toBe(true);
    expect(SETUP_KEY_NAME.test('_private')).toBe(true);
    expect(SETUP_KEY_NAME.test('1TOKEN')).toBe(false);
    expect(SETUP_KEY_NAME.test('MY-TOKEN')).toBe(false);
  });

  it('a note decision is remove or move, on a positive line, with the text it decides', () => {
    expect(
      decideSetupNoteBodySchema.safeParse({ line: 3, text: 'keep it', decision: 'move' }).success,
    ).toBe(true);
    expect(
      decideSetupNoteBodySchema.safeParse({ line: 0, text: 'keep it', decision: 'move' }).success,
    ).toBe(false);
    expect(
      decideSetupNoteBodySchema.safeParse({ line: 3, text: 'keep it', decision: 'edit' }).success,
    ).toBe(false);
  });

  it('a connection fix names the key only when the fix is about a key', () => {
    expect(connectionFixSchema.parse({ kind: 'missing_key', key: 'TOKEN' })).toEqual({
      kind: 'missing_key',
      key: 'TOKEN',
    });
    expect(connectionFixSchema.safeParse({ kind: 'refused_key' }).success).toBe(false);
    expect(connectionFixSchema.parse({ kind: 'certificate' })).toEqual({ kind: 'certificate' });
  });
});

describe('adapter schema', () => {
  it('a schema node is read with its nested properties and items, and keeps unknown keys', () => {
    const node = {
      type: 'object',
      properties: {
        reviewers: { type: 'array', items: { type: 'string', enum: ['a', 'b'] } },
        delivery: { type: ['object', 'null'], properties: { gate: { type: 'string' } } },
      },
      required: ['reviewers'],
      $comment: 'kept',
    };
    expect(schemaNodeSchema.parse(node)).toEqual(node);
  });

  it('a nested node with a wrong type is refused', () => {
    expect(schemaNodeSchema.safeParse({ properties: { gate: { required: 'gate' } } }).success).toBe(
      false,
    );
  });

  it('an adapter response can carry problems without a schema or a file', () => {
    const response = {
      file: '.claude/projeto.json',
      schema: null,
      schemaPath: null,
      current: null,
      version: null,
      problems: [{ code: 'schema_not_readable', detail: 'missing' }],
    };
    expect(adapterResponseSchema.parse(response)).toEqual(response);
    expect(
      adapterResponseSchema.safeParse({
        ...response,
        problems: [{ code: 'unknown', detail: 'missing' }],
      }).success,
    ).toBe(false);
  });
});

describe('source items and work', () => {
  const item = {
    id: 'board:1',
    source: 'board',
    kind: 'task',
    reference: 'CC-1',
    title: 'Card',
    url: null,
    status: { raw: 'Doing', category: 'in_progress' },
    parentId: null,
    updatedAt: null,
    due: null,
    boardKey: null,
  };

  it('a source item needs an id and a source', () => {
    expect(sourceItemSchema.parse(item)).toEqual(item);
    expect(sourceItemSchema.safeParse({ ...item, id: '' }).success).toBe(false);
    expect(sourceItemSchema.safeParse({ ...item, source: '' }).success).toBe(false);
  });

  it('a status category outside the four known ones is refused', () => {
    expect(
      sourceItemSchema.safeParse({ ...item, status: { raw: 'x', category: 'blocked' } }).success,
    ).toBe(false);
  });

  it('a work snapshot reads the pendings found, without project or staleness', () => {
    const pending = {
      id: 'p1',
      source: 'code',
      kind: 'review_requested',
      reference: 'shop#12',
      title: 'Review',
      url: null,
      count: null,
      detail: null,
    };
    const snapshot = {
      collectedAt: 'now',
      board: { name: null, columns: [] },
      items: [],
      reviews: [],
      sources: { tasks: { state: 'ok' }, code: { state: 'error', message: 'down' } },
      pendings: [pending],
    };
    expect(workSnapshotSchema.parse(snapshot)).toEqual(snapshot);
    expect(
      workSnapshotSchema.safeParse({ ...snapshot, pendings: [{ ...pending, kind: 'other' }] })
        .success,
    ).toBe(false);
  });
});

describe('assistant routes and identity', () => {
  it('the item routes encode the id so a slash cannot reach another route', () => {
    expect(itemShownRoute('a/b c')).toBe('/api/assistant/items/a%2Fb%20c/shown');
    expect(itemAnswerRoute('a/b c')).toBe('/api/assistant/items/a%2Fb%20c/answer');
    expect(voiceInstallPath('pm/alex')).toBe('/api/assistant/voices/pm%2Falex/install');
  });

  it('an identity changes only the fields it names', () => {
    expect(settingsWithIdentity(DEFAULT_ASSISTANT_SETTINGS, {})).toEqual(
      DEFAULT_ASSISTANT_SETTINGS,
    );
    expect(settingsWithIdentity(DEFAULT_ASSISTANT_SETTINGS, { name: OTHER_NAME })).toEqual({
      ...DEFAULT_ASSISTANT_SETTINGS,
      name: OTHER_NAME,
    });
  });

  it('an identity with every field replaces each of them', () => {
    const identity = {
      name: OTHER_NAME,
      wakePhrases: ['ei case'],
      voice: 'other-voice',
      color: '#123456',
      model: 'other-model',
    };
    expect(settingsWithIdentity(DEFAULT_ASSISTANT_SETTINGS, identity)).toEqual({
      ...DEFAULT_ASSISTANT_SETTINGS,
      ...identity,
    });
  });
});

describe('feature switches', () => {
  it('a feature with no switch saved is on, and a saved switch decides', () => {
    expect(featureIsOn({}, 'loops')).toBe(true);
    expect(featureIsOn({ features: { loops: false } }, 'loops')).toBe(false);
    expect(featureIsOn({ features: { loops: false } }, 'assistant')).toBe(true);
  });
});

describe('project conversation options', () => {
  it('a change needs a model or an effort, and refuses an empty body', () => {
    expect(projectOptionsBodySchema.safeParse({ model: 'opus' }).success).toBe(true);
    expect(projectOptionsBodySchema.safeParse({ effort: 'high' }).success).toBe(true);
    expect(projectOptionsBodySchema.safeParse({}).success).toBe(false);
  });
});

describe('what a session of the terminal waits for', () => {
  it('a plan approval is told apart from a permission, and the other kinds stay as they are', () => {
    expect(waitKindOf({ kind: 'permission', toolName: PLAN_APPROVAL_TOOL })).toBe('plan');
    expect(waitKindOf({ kind: 'permission', toolName: 'Bash' })).toBe('permission');
    expect(waitKindOf({ kind: 'question', toolName: 'AskUserQuestion' })).toBe('question');
    expect(waitKindOf({ kind: 'other', toolName: null })).toBe('other');
  });
});
