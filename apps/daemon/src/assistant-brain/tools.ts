import {
  situationText,
  type SituationInput,
  type ToolAnswer,
} from '@crowd-control/assistant-brain';
import {
  answerLanguageOf,
  isSettingKey,
  SETTINGS,
  settingChangedText,
  settingRangeSentence,
  type SettingsListInput,
  settingsListText,
} from '@crowd-control/assistant-gate';
import { pendingsInOrder, type WorkspaceState } from '@crowd-control/core';
import {
  type AssistantSettingKey,
  type AssistantSettingsPatch,
  assistantSettingSchemas,
  type AssistantToolInput,
  type AssistantToolName,
  assistantSettingsPatchSchema,
  type IdentityPatch,
  identityPatchSchema,
} from '@crowd-control/protocol';
import { PERSONA_TRAIT_NAMES } from '@crowd-control/assistant-runtime';
import type { PersonaChange } from '../assistant/persona-file.ts';
import type { WakeDiagnosticsControl } from '../assistant/wake-diagnostics.ts';
import type { LoopReader } from '../loops.ts';
import type { CommandChannel } from './command-channel.ts';
import type { AssistantDesktop } from './desktop.ts';
import type { Memory } from './memory.ts';
import type { ProjectCards } from './project-cards.ts';
import type { ProjectFiles } from './project-files.ts';
import { opensShellMode, SHELL_MODE_REFUSED } from './shell-mode.ts';
import {
  WAKE_DIAGNOSTICS_DID_NOT_TURN_ON,
  WAKE_DIAGNOSTICS_OFF,
  WAKE_DIAGNOSTICS_UNAVAILABLE,
  wakeDiagnosticsOnText,
  wakeHeardText,
} from './wake-heard-text.ts';

export const NOT_AVAILABLE_YET = 'Esta ferramenta ainda não está disponível neste serviço.';
const CONVERSATION_ALREADY_OPEN = 'A conversa já está aberta no Claude Code.';
const CONVERSATION_NOT_OPEN = 'A conversa não está aberta no Claude Code.';
const PAUSED_BY_THE_ASSISTANT = 'Pausado pelo assistente, a pedido da pessoa.';
const MAX_JSON_CHARS = 4_000;

export interface ToolExecutorDependencies {
  workspace: () => WorkspaceState;
  situation: () => Promise<SituationInput>;
  projectPath: (projectId: string) => string;
  loops: Pick<LoopReader, 'read' | 'pause' | 'resume' | 'setMode'>;
  commands: CommandChannel;
  answerChannel: CommandChannel;
  updateAssistantSettings: (patch: AssistantSettingsPatch) => void;
  changeIdentity: (patch: IdentityPatch) => void;
  voiceRefusal?: (voiceId: string) => string | null;
  saveProjectVoice?: (voice: string) => boolean;
  settingValue: (key: AssistantSettingKey) => unknown;
  identityDeclares: (key: AssistantSettingKey) => boolean;
  changePersona: (change: PersonaChange) => void;
  voices: () => SettingsListInput['voices'];
  models: () => SettingsListInput['models'];
  mute: () => void;
  stopSpeaking: () => void;
  askYou: (what: string) => void;
  memory: Memory;
  cards: Pick<ProjectCards, 'read'>;
  files: ProjectFiles;
  saidAt: (utteranceId: string) => string;
  openSession: (input: AssistantToolInput<'open_session'>) => Promise<ToolAnswer>;
  desktop: () => AssistantDesktop | null;
  conversation?: { open: () => boolean; close: () => Promise<boolean> };
  realBrowser: () => string | null;
  readRuleSource: (input: AssistantToolInput<'read_rule_source'>) => string;
  wakeDiagnostics?: () => WakeDiagnosticsControl | null;
}

type Executor<N extends AssistantToolName> = (input: AssistantToolInput<N>) => Promise<ToolAnswer>;
export type ToolExecutors = { [N in AssistantToolName]?: Executor<N> };

function said(text: string): ToolAnswer {
  return { text, isError: false };
}

function refused(text: string): ToolAnswer {
  return { text, isError: true };
}

function asJson(value: unknown): string {
  return JSON.stringify(value).slice(0, MAX_JSON_CHARS);
}

function sessionOf(dependencies: ToolExecutorDependencies, sessionId: string) {
  return dependencies.workspace().terminals[sessionId] ?? null;
}

function desktopExecutors(dependencies: ToolExecutorDependencies): ToolExecutors {
  const onDesktop = async (
    act: (desktop: AssistantDesktop) => Promise<string>,
  ): Promise<ToolAnswer> => {
    const desktop = dependencies.desktop();
    return desktop === null ? refused(NOT_AVAILABLE_YET) : said(await act(desktop));
  };
  return {
    browser_navigate: ({ url }) => {
      const browser = dependencies.realBrowser();
      if (browser !== null) {
        return Promise.resolve(
          refused(`Há um navegador de verdade nesta sessão: use ${browser} para abrir ${url}.`),
        );
      }
      return onDesktop(async (desktop) => {
        await desktop.openAddress(url);
        return `Abri ${url} no navegador.`;
      });
    },
    open_app: ({ app }) =>
      onDesktop(async (desktop) => {
        await desktop.openApp(app);
        return `Abri ${app}.`;
      }),
    focus_window: ({ windowId }) =>
      onDesktop(async (desktop) => {
        await desktop.focus({ windowId });
        return 'A janela está na frente.';
      }),
    list_windows: () => onDesktop(async (desktop) => asJson(await desktop.listWindows())),
    notify: ({ title, body }) =>
      onDesktop(async (desktop) => {
        await desktop.notify(title, body);
        return 'Aviso mostrado.';
      }),
  };
}

function sessionSummary(dependencies: ToolExecutorDependencies, sessionId: string): ToolAnswer {
  const found = sessionOf(dependencies, sessionId);
  if (found === null) return refused(`Não há sessão ${sessionId}.`);
  return said(
    asJson({
      title: found.title,
      state: found.state,
      waiting: found.waiting,
      agents: found.agents.length,
      lastActivityAt: found.lastActivityAt,
    }),
  );
}

function agentExecutors(dependencies: ToolExecutorDependencies): ToolExecutors {
  const { commands, answerChannel } = dependencies;
  const typed = async (
    channel: CommandChannel,
    { sessionId, text }: { sessionId: string; text: string },
  ): Promise<ToolAnswer> => {
    if (opensShellMode(text)) return refused(SHELL_MODE_REFUSED);
    const result = await channel.run({ kind: 'type_into_session', sessionId, text });
    return result.outcome === 'done'
      ? said('Entregue no terminal da sessão.')
      : refused(result.message ?? 'O terminal da sessão não recebeu o texto.');
  };
  return {
    read_session: ({ sessionId }) => Promise.resolve(sessionSummary(dependencies, sessionId)),
    focus_terminal: async ({ sessionId }) => {
      const result = await commands.run({ kind: 'focus_terminal', sessionId });
      return result.outcome === 'done'
        ? said('O terminal está na frente.')
        : refused(result.message ?? 'O terminal não veio para a frente.');
    },
    agent_request: ({ sessionId, text }) => {
      const found = sessionOf(dependencies, sessionId);
      if (found === null) return Promise.resolve(refused(`Não há sessão ${sessionId}.`));
      if (found.waiting !== null || found.state !== 'idle') {
        return Promise.resolve(
          refused('A sessão não está parada esperando um pedido. Nada foi digitado.'),
        );
      }
      return typed(commands, { sessionId, text });
    },
    agent_answer: ({ sessionId, answer }) => {
      const found = sessionOf(dependencies, sessionId);
      if (found === null) return Promise.resolve(refused(`Não há sessão ${sessionId}.`));
      if (found.waiting?.kind !== 'question') {
        return Promise.resolve(
          refused('A sessão não está esperando uma resposta. Nada foi digitado.'),
        );
      }
      return typed(answerChannel, { sessionId, text: answer });
    },
  };
}

function loopExecutors(dependencies: ToolExecutorDependencies): ToolExecutors {
  const { loops } = dependencies;
  const loopAt = (projectId: string, scope: string) => ({
    projectPath: dependencies.projectPath(projectId),
    scope,
  });
  return {
    read_loop: async ({ projectId, scope }) =>
      said(asJson(await loops.read(loopAt(projectId, scope)))),
    read_pendings: ({ projectId }) =>
      Promise.resolve(
        said(
          asJson(
            pendingsInOrder(dependencies.workspace())
              .filter((pending) => pending.projectId === projectId)
              .map(({ kind, title, reference, count }) => ({ kind, title, reference, count })),
          ),
        ),
      ),
    loop_pause: async ({ projectId, scope }) => {
      await loops.pause(loopAt(projectId, scope), PAUSED_BY_THE_ASSISTANT);
      return said(`Loop ${scope} pausado.`);
    },
    loop_resume: async ({ projectId, scope }) => {
      await loops.resume(loopAt(projectId, scope));
      return said(`Loop ${scope} retomado.`);
    },
    loop_set_mode: async ({ projectId, scope, mode }) => {
      await loops.setMode(loopAt(projectId, scope), mode);
      return said(`Loop ${scope} no modo ${mode}.`);
    },
  };
}

function answerLanguageNow(dependencies: ToolExecutorDependencies) {
  return answerLanguageOf(
    dependencies.settingValue('answerLanguage'),
    dependencies.settingValue('voice'),
  );
}

function changeInThePersona(
  dependencies: ToolExecutorDependencies,
  { key, value }: { key: AssistantSettingKey; value: unknown },
): string | null {
  if (key === 'personaText') {
    dependencies.changePersona({ text: value as string });
    return null;
  }
  const traits = value as Record<string, number>;
  const traitNames: readonly string[] = PERSONA_TRAIT_NAMES;
  const unknown = Object.keys(traits).filter((trait) => !traitNames.includes(trait));
  if (unknown.length > 0) return settingRangeSentence(key);
  dependencies.changePersona({ traits });
  return null;
}

function applySetting(
  dependencies: ToolExecutorDependencies,
  { key, value }: { key: AssistantSettingKey; value: unknown },
): string | null {
  if (key === 'voice' && typeof value === 'string') {
    const voiceRefused = dependencies.voiceRefusal?.(value) ?? null;
    if (voiceRefused !== null) return voiceRefused;
    if (dependencies.saveProjectVoice?.(value) === true) return null;
  }
  const { stored } = SETTINGS[key];
  if (stored === 'persona') return changeInThePersona(dependencies, { key, value });
  if (stored === 'identity' && dependencies.identityDeclares(key)) {
    const identity = identityPatchSchema.strict().safeParse({ [key]: value });
    if (!identity.success) return settingRangeSentence(key);
    dependencies.changeIdentity(identity.data);
    return null;
  }
  const patch = assistantSettingsPatchSchema.strict().safeParse({ [key]: value });
  if (!patch.success) return settingRangeSentence(key);
  dependencies.updateAssistantSettings(patch.data);
  return null;
}

function listSettings(
  dependencies: ToolExecutorDependencies,
  { key }: AssistantToolInput<'settings_list'>,
): ToolAnswer {
  if (key !== undefined && !isSettingKey(key)) return refused(`There is no setting ${key}.`);
  return said(
    settingsListText({
      values: dependencies.settingValue,
      voices: dependencies.voices(),
      models: dependencies.models(),
      ...(key === undefined ? {} : { only: key }),
    }),
  );
}

function changeSetting(
  dependencies: ToolExecutorDependencies,
  { key, value }: AssistantToolInput<'setting_change'>,
): ToolAnswer {
  if (!isSettingKey(key)) return refused(`There is no setting ${key}.`);
  if (!assistantSettingSchemas[key].safeParse(value).success) {
    return refused(settingRangeSentence(key));
  }
  const before = dependencies.settingValue(key);
  const languageBefore = answerLanguageNow(dependencies);
  const refusal = applySetting(dependencies, { key, value });
  if (refusal !== null) return refused(refusal);
  return said(
    settingChangedText({
      key,
      before,
      after: dependencies.settingValue(key),
      languageBefore,
      languageAfter: answerLanguageNow(dependencies),
    }),
  );
}

function assistantExecutors(dependencies: ToolExecutorDependencies): ToolExecutors {
  return {
    read_situation: async () => said(situationText(await dependencies.situation())),
    ask_you: ({ what }) => {
      dependencies.askYou(what);
      return Promise.resolve(said('Pedido mostrado na cara. Espere a pessoa dizer que terminou.'));
    },
    mute: () => {
      dependencies.mute();
      return Promise.resolve(said('No mudo.'));
    },
    stop_speaking: () => {
      dependencies.stopSpeaking();
      return Promise.resolve(said('Parei de falar.'));
    },
    conversation_open: () =>
      Promise.resolve(
        dependencies.conversation?.open() === true
          ? said('A conversa abre no Claude Code assim que esta resposta terminar.')
          : refused(CONVERSATION_ALREADY_OPEN),
      ),
    conversation_close: async () =>
      (await dependencies.conversation?.close()) === true
        ? said('A conversa fecha no Claude Code e volta para cá.')
        : refused(CONVERSATION_NOT_OPEN),
    quiet_mode: ({ on }) => {
      dependencies.updateAssistantSettings({ voiceOn: !on });
      return Promise.resolve(said(on ? 'Sem voz: respondo só em texto.' : 'Voz de volta.'));
    },
    settings_list: (input) => Promise.resolve(listSettings(dependencies, input)),
    setting_change: (input) => Promise.resolve(changeSetting(dependencies, input)),
  };
}

function wakeDiagnosticsExecutors(dependencies: ToolExecutorDependencies): ToolExecutors {
  const withDiagnostics = async (
    act: (diagnostics: WakeDiagnosticsControl) => Promise<ToolAnswer>,
  ): Promise<ToolAnswer> => {
    const diagnostics = dependencies.wakeDiagnostics?.() ?? null;
    return diagnostics === null ? refused(WAKE_DIAGNOSTICS_UNAVAILABLE) : act(diagnostics);
  };
  return {
    wake_diagnose: ({ on }) =>
      withDiagnostics(async (diagnostics) => {
        if (!on) {
          await diagnostics.turnOff();
          return said(WAKE_DIAGNOSTICS_OFF);
        }
        const { untilAt } = await diagnostics.turnOn();
        return untilAt === null
          ? refused(WAKE_DIAGNOSTICS_DID_NOT_TURN_ON)
          : said(wakeDiagnosticsOnText(untilAt));
      }),
    read_wake_heard: () =>
      withDiagnostics((diagnostics) => Promise.resolve(said(wakeHeardText(diagnostics.view())))),
  };
}

function memoryExecutors(dependencies: ToolExecutorDependencies): ToolExecutors {
  const { memory } = dependencies;
  return {
    read_memory: ({ note }) => {
      if (note === null) return Promise.resolve(said(memory.index()));
      const text = memory.read(note);
      return Promise.resolve(text === null ? refused(`Não há memória ${note}.`) : said(text));
    },
    memory_write: async ({ title, quote, utteranceId }) => {
      const note = await memory.write({ title, quote, saidAt: dependencies.saidAt(utteranceId) });
      return said(`Guardado na memória como ${note}.`);
    },
    memory_correct: async ({ note, quote, utteranceId }) => {
      const slug = await memory.correct(note, { quote, saidAt: dependencies.saidAt(utteranceId) });
      return said(`Memória ${slug} corrigida.`);
    },
    memory_remove: async ({ note }) => said(`Memória ${await memory.remove(note)} apagada.`),
    memory_undo: async () => said(`Desfeito: ${await memory.undo()}.`),
  };
}

function projectExecutors(dependencies: ToolExecutorDependencies): ToolExecutors {
  const { files } = dependencies;
  return {
    read_project_card: async ({ project }) => said(await dependencies.cards.read(project)),
    read_rule_source: (input) => Promise.resolve(said(dependencies.readRuleSource(input))),
    open_session: (input) => dependencies.openSession(input),
    read_env_names: ({ project }) => Promise.resolve(said(files.envNames(project))),
    read_file: (input) => Promise.resolve(said(files.readFile(input))),
    list_folder: ({ path }) => Promise.resolve(said(files.listFolder(path))),
    search_files: (input) => Promise.resolve(said(files.search(input))),
  };
}

export function createToolExecutors(dependencies: ToolExecutorDependencies): ToolExecutors {
  return {
    ...assistantExecutors(dependencies),
    ...desktopExecutors(dependencies),
    ...agentExecutors(dependencies),
    ...loopExecutors(dependencies),
    ...memoryExecutors(dependencies),
    ...projectExecutors(dependencies),
    ...wakeDiagnosticsExecutors(dependencies),
  };
}

export async function executeTool(
  executors: ToolExecutors,
  { name, input }: { name: AssistantToolName; input: Record<string, unknown> },
): Promise<ToolAnswer> {
  const executor = executors[name] as ((input: unknown) => Promise<ToolAnswer>) | undefined;
  if (!executor) return refused(NOT_AVAILABLE_YET);
  try {
    return await executor(input);
  } catch (error) {
    return refused(error instanceof Error ? error.message : String(error));
  }
}
