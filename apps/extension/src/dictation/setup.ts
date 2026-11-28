import {
  DICTATION_SETTINGS,
  type DictationAvailability,
  PORTUGUESE_LANGUAGE_HINT,
  SPEECH_EXTENSION_ID,
} from './availability.ts';

export interface DictationSettings {
  dictationEnabled: boolean;
  language: string;
  llmCleanup: boolean;
}

export type SetupOffer =
  | { kind: 'setting'; label: string; detail: string; key: string; value: string | boolean }
  | { kind: 'speech_extension'; label: string; detail: string; extensionId: string };

export interface DictationSetup {
  lines: string[];
  offers: SetupOffer[];
}

const AUTOMATIC_LANGUAGE = 'auto';
const PORTUGUESE_HINT_WARNING =
  'Com a dica de português, o ditado embutido do VS Code não transcreve nada. Deixe em automático.';

export function stallsTheDictation(language: string): boolean {
  return language.toLowerCase().startsWith(PORTUGUESE_LANGUAGE_HINT);
}

function availabilityLine(availability: DictationAvailability): string {
  switch (availability) {
    case 'builtin':
      return 'Ditado do VS Code: disponível nesta máquina, no próprio computador.';
    case 'speech_extension':
      return 'Ditado do VS Code: pela extensão VS Code Speech.';
    case 'disabled':
      return 'Ditado do VS Code: desligado em dictation.enabled.';
    case 'unsupported':
      return 'Ditado do VS Code: o embutido não roda nesta máquina.';
  }
}

function languageLine(language: string): string {
  if (language === AUTOMATIC_LANGUAGE) return 'Idioma (agents.voice.language): automático.';
  if (language === PORTUGUESE_LANGUAGE_HINT) return 'Idioma (agents.voice.language): português.';
  return `Idioma (agents.voice.language): ${language}.`;
}

export function dictationSetup(
  availability: DictationAvailability,
  settings: DictationSettings,
): DictationSetup {
  const lines = [
    availabilityLine(availability),
    `Ditado ligado (dictation.enabled): ${settings.dictationEnabled ? 'sim' : 'não'}.`,
    languageLine(settings.language),
    ...(stallsTheDictation(settings.language) ? [PORTUGUESE_HINT_WARNING] : []),
    `Limpeza do texto por um modelo (dictation.experimental.llmCleanup): ${settings.llmCleanup ? 'ligada' : 'desligada'}.`,
  ];
  const offers: SetupOffer[] = [];
  if (availability === 'unsupported') {
    offers.push({
      kind: 'speech_extension',
      label: 'Abrir a extensão VS Code Speech',
      detail: 'Ela traz o ditado para esta máquina.',
      extensionId: SPEECH_EXTENSION_ID,
    });
  }
  if (stallsTheDictation(settings.language)) {
    offers.push({
      kind: 'setting',
      label: 'Voltar o idioma para automático',
      detail: 'Grava agents.voice.language = auto: o ditado volta a transcrever.',
      key: DICTATION_SETTINGS.language,
      value: AUTOMATIC_LANGUAGE,
    });
  }
  if (settings.llmCleanup) {
    offers.push({
      kind: 'setting',
      label: 'Desligar a limpeza do texto',
      detail:
        'Grava dictation.experimental.llmCleanup = false: o texto ditado deixa de ir a um modelo do Copilot.',
      key: DICTATION_SETTINGS.llmCleanup,
      value: false,
    });
  }
  return { lines, offers };
}
