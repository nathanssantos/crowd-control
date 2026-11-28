import { describe, expect, it } from 'vitest';
import { terminal, workspaceWith } from '../testing/workspaces.ts';
import {
  dictationAvailability,
  dictationBlock,
  hasBuiltinDictation,
  type MachineDictation,
} from './availability.ts';
import {
  type Recording,
  recordingAfter,
  recordingOf,
  recordingStatus,
  sessionInTerminal,
  speakable,
} from './recording.ts';
import { dictationSetup } from './setup.ts';

const APPLE_SILICON: MachineDictation = {
  platform: 'darwin',
  arch: 'arm64',
  dictationEnabled: true,
  speechExtensionInstalled: false,
};
const INTEL_MAC: MachineDictation = { ...APPLE_SILICON, arch: 'x64' };

describe('where the VS Code dictation runs', () => {
  it('runs built in on Apple silicon, Linux and Windows, never on an Intel Mac', () => {
    expect(hasBuiltinDictation(APPLE_SILICON)).toBe(true);
    expect(hasBuiltinDictation({ platform: 'linux', arch: 'x64' })).toBe(true);
    expect(hasBuiltinDictation({ platform: 'win32', arch: 'arm64' })).toBe(true);
    expect(hasBuiltinDictation(INTEL_MAC)).toBe(false);
  });

  it('uses the built-in dictation, then the VS Code Speech extension', () => {
    expect(dictationAvailability(APPLE_SILICON)).toBe('builtin');
    expect(dictationAvailability({ ...INTEL_MAC, speechExtensionInstalled: true })).toBe(
      'speech_extension',
    );
    expect(
      dictationAvailability({
        ...APPLE_SILICON,
        dictationEnabled: false,
        speechExtensionInstalled: true,
      }),
    ).toBe('speech_extension');
  });

  it('tells a machine with the dictation turned off from one where it cannot run', () => {
    expect(dictationAvailability({ ...APPLE_SILICON, dictationEnabled: false })).toBe('disabled');
    expect(dictationAvailability(INTEL_MAC)).toBe('unsupported');
  });

  it('blocks the microphone with the reason, and points an Intel Mac to VS Code Speech', () => {
    expect(dictationBlock('builtin')).toBeNull();
    expect(dictationBlock('speech_extension')).toBeNull();
    expect(dictationBlock('disabled')).toEqual({
      kind: 'disabled',
      message: 'O ditado do VS Code está desligado no ajuste dictation.enabled.',
      setting: 'dictation.enabled',
    });
    expect(dictationBlock('unsupported')).toMatchObject({
      kind: 'unsupported',
      extensionId: 'ms-vscode.vscode-speech',
    });
  });
});

describe('preparing the dictation', () => {
  const DEFAULTS = { dictationEnabled: true, language: 'auto', llmCleanup: true };

  it('shows the state and offers to stop the cleanup, saying what it writes', () => {
    const setup = dictationSetup('builtin', DEFAULTS);
    expect(setup.lines).toEqual([
      'Ditado do VS Code: disponível nesta máquina, no próprio computador.',
      'Ditado ligado (dictation.enabled): sim.',
      'Idioma (agents.voice.language): automático.',
      'Limpeza do texto por um modelo (dictation.experimental.llmCleanup): ligada.',
    ]);
    expect(setup.offers).toEqual([
      {
        kind: 'setting',
        label: 'Desligar a limpeza do texto',
        detail:
          'Grava dictation.experimental.llmCleanup = false: o texto ditado deixa de ir a um modelo do Copilot.',
        key: 'dictation.experimental.llmCleanup',
        value: false,
      },
    ]);
  });

  it('warns that a Portuguese hint stalls the dictation and offers the automatic language back', () => {
    for (const language of ['pt', 'pt-BR']) {
      const setup = dictationSetup('builtin', { ...DEFAULTS, language, llmCleanup: false });
      expect(setup.lines).toContain(
        'Com a dica de português, o ditado embutido do VS Code não transcreve nada. Deixe em automático.',
      );
      expect(setup.offers).toEqual([
        {
          kind: 'setting',
          label: 'Voltar o idioma para automático',
          detail: 'Grava agents.voice.language = auto: o ditado volta a transcrever.',
          key: 'agents.voice.language',
          value: 'auto',
        },
      ]);
    }
    expect(dictationSetup('builtin', { ...DEFAULTS, language: 'pt' }).lines).toContain(
      'Idioma (agents.voice.language): português.',
    );
  });

  it('offers nothing that is already right', () => {
    const setup = dictationSetup('builtin', { ...DEFAULTS, llmCleanup: false });
    expect(setup.offers).toEqual([]);
    expect(setup.lines).toContain(
      'Limpeza do texto por um modelo (dictation.experimental.llmCleanup): desligada.',
    );
  });

  it('names another language as it is, and says when the dictation is off', () => {
    const setup = dictationSetup('disabled', {
      ...DEFAULTS,
      dictationEnabled: false,
      language: 'en',
    });
    expect(setup.lines).toEqual([
      'Ditado do VS Code: desligado em dictation.enabled.',
      'Ditado ligado (dictation.enabled): não.',
      'Idioma (agents.voice.language): en.',
      'Limpeza do texto por um modelo (dictation.experimental.llmCleanup): ligada.',
    ]);
  });

  it('offers the VS Code Speech extension where the built-in one cannot run', () => {
    expect(dictationSetup('unsupported', DEFAULTS).offers[0]).toEqual({
      kind: 'speech_extension',
      label: 'Abrir a extensão VS Code Speech',
      detail: 'Ela traz o ditado para esta máquina.',
      extensionId: 'ms-vscode.vscode-speech',
    });
    expect(dictationSetup('speech_extension', DEFAULTS).lines[0]).toBe(
      'Ditado do VS Code: pela extensão VS Code Speech.',
    );
  });
});

describe('which session gets the microphone', () => {
  it('gives it to a session in a VS Code terminal, never to one outside', () => {
    expect(speakable(terminal({ termProgram: 'vscode' }))).toBe(true);
    expect(speakable(terminal())).toBe(true);
    expect(speakable(terminal({ termProgram: 'iTerm.app' }))).toBe(false);
  });

  it('finds the session of the focused terminal by the process chain, the latest first', () => {
    const workspace = workspaceWith({
      terminals: [
        terminal({ id: 'old', pid: 501, lastActivityAt: '2026-11-27T12:01:00.000Z' }),
        terminal({ id: 'recent', pid: 502, lastActivityAt: '2026-11-27T12:09:00.000Z' }),
        terminal({ id: 'elsewhere', pid: 601 }),
        terminal({ id: 'unknown' }),
      ],
    });
    const chains: Record<number, number[]> = { 501: [501, 40], 502: [502, 40], 601: [601, 50] };
    const chainOf = (pid: number) => chains[pid] ?? [];
    expect(sessionInTerminal(40, workspace, chainOf)?.id).toBe('recent');
    expect(sessionInTerminal(50, workspace, chainOf)?.id).toBe('elsewhere');
    expect(sessionInTerminal(70, workspace, chainOf)).toBeNull();
    expect(sessionInTerminal(null, workspace, chainOf)).toBeNull();
    expect(sessionInTerminal(40, null, chainOf)).toBeNull();
  });
});

describe('while recording', () => {
  const NOW = new Date('2026-11-28T12:00:00.000Z');
  const workspace = workspaceWith({ terminals: [terminal()] });
  const recording: Recording<string> = recordingOf('terminal-1', terminal(), workspace, NOW);

  it('names the session and its project in the status bar, and says a click stops', () => {
    expect(recording).toEqual({
      terminal: 'terminal-1',
      sessionId: 't1',
      title: 'Corrige o total',
      place: 'Loja',
      startedAt: '2026-11-28T12:00:00.000Z',
    });
    expect(recordingStatus(recording)).toEqual({
      text: '● Gravando · Loja',
      accessibleName: 'Gravando para a sessão Corrige o total, em Loja. Clique para parar.',
      tooltip:
        'Gravando para a sessão Corrige o total, em Loja.\nO texto entra no terminal sem Enter: confira e envie você.\nClique para parar.',
    });
    expect(recordingStatus(null)).toBeNull();
  });

  it('says terminal when the focused terminal has no session, or the session no project', () => {
    const bare = recordingOf('terminal-2', null, workspace, NOW);
    expect(recordingStatus(bare)?.text).toBe('● Gravando · terminal');
    expect(recordingStatus(bare)?.accessibleName).toBe('Gravando no terminal. Clique para parar.');
    const loose = recordingOf('terminal-3', terminal({ projectId: null, title: null }), null, NOW);
    expect(loose).toMatchObject({ place: 'terminal', title: 'Sessão sem título' });
    const gone = recordingOf('terminal-4', terminal({ projectId: 'p-gone' }), workspace, NOW);
    expect(gone.place).toBe('terminal');
  });

  it('ends when stopped, when another terminal takes over, when its terminal closes, or after 20 min', () => {
    expect(recordingAfter(recording, { kind: 'stopped' })).toBeNull();
    expect(recordingAfter(recording, { kind: 'active_terminal', terminal: 'terminal-1' })).toBe(
      recording,
    );
    expect(
      recordingAfter(recording, { kind: 'active_terminal', terminal: 'terminal-9' }),
    ).toBeNull();
    expect(recordingAfter(recording, { kind: 'active_terminal', terminal: undefined })).toBeNull();
    expect(recordingAfter(recording, { kind: 'terminal_closed', terminal: 'terminal-9' })).toBe(
      recording,
    );
    expect(
      recordingAfter(recording, { kind: 'terminal_closed', terminal: 'terminal-1' }),
    ).toBeNull();
    const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60 * 1000);
    expect(recordingAfter(recording, { kind: 'tick', now: later(19) })).toBe(recording);
    expect(recordingAfter(recording, { kind: 'tick', now: later(20) })).toBeNull();
    expect(recordingAfter(null, { kind: 'stopped' })).toBeNull();
  });
});
