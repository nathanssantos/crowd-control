export const BUILTIN_DICTATION_PLATFORMS: ReadonlySet<string> = new Set([
  'darwin-arm64',
  'linux-x64',
  'linux-arm64',
  'win32-x64',
  'win32-arm64',
]);

export const SPEECH_EXTENSION_ID = 'ms-vscode.vscode-speech';
export const PORTUGUESE_LANGUAGE_HINT = 'pt';

export const DICTATION_SETTINGS = {
  enabled: 'dictation.enabled',
  language: 'agents.voice.language',
  llmCleanup: 'dictation.experimental.llmCleanup',
} as const;

export interface MachineDictation {
  platform: string;
  arch: string;
  dictationEnabled: boolean;
  speechExtensionInstalled: boolean;
}

export type DictationAvailability = 'builtin' | 'speech_extension' | 'disabled' | 'unsupported';

export function hasBuiltinDictation(machine: Pick<MachineDictation, 'platform' | 'arch'>): boolean {
  return BUILTIN_DICTATION_PLATFORMS.has(`${machine.platform}-${machine.arch}`);
}

export function dictationAvailability(machine: MachineDictation): DictationAvailability {
  if (hasBuiltinDictation(machine) && machine.dictationEnabled) return 'builtin';
  if (machine.speechExtensionInstalled) return 'speech_extension';
  return hasBuiltinDictation(machine) ? 'disabled' : 'unsupported';
}

export type DictationBlock =
  | { kind: 'disabled'; message: string; setting: string }
  | { kind: 'unsupported'; message: string; extensionId: string };

export function dictationBlock(availability: DictationAvailability): DictationBlock | null {
  if (availability === 'disabled') {
    return {
      kind: 'disabled',
      message: 'O ditado do VS Code está desligado no ajuste dictation.enabled.',
      setting: DICTATION_SETTINGS.enabled,
    };
  }
  if (availability === 'unsupported') {
    return {
      kind: 'unsupported',
      message:
        'O ditado embutido do VS Code não roda nesta máquina. Instale a extensão VS Code Speech para falar com as sessões.',
      extensionId: SPEECH_EXTENSION_ID,
    };
  }
  return null;
}
