import type { SpeechLanguage } from '@crowd-control/assistant-gate';

const WAITING_FOR_YOU: Readonly<Record<SpeechLanguage, string>> = {
  'pt-BR': 'Espera sua autorização',
  en: 'Waiting for your approval',
};

const REST_ON_SCREEN: Readonly<Record<SpeechLanguage, string>> = {
  'pt-BR': 'O resto está na tela.',
  en: 'The rest is on the screen.',
};

const ANSWERED_IN_THE_TERMINAL: Readonly<Record<SpeechLanguage, string>> = {
  'pt-BR': 'Respondi no terminal.',
  en: 'I answered in the terminal.',
};

const NOTICE_MARK: Readonly<Record<SpeechLanguage, string>> = {
  'pt-BR': 'Aviso:',
  en: 'Notice:',
};

export function noticeMark(language: SpeechLanguage): string {
  return NOTICE_MARK[language];
}

export function answeredInTheTerminal(language: SpeechLanguage): string {
  return ANSWERED_IN_THE_TERMINAL[language];
}

export function heldSentence(spoken: string, language: SpeechLanguage): string {
  return `${WAITING_FOR_YOU[language]}: ${spoken}.`;
}

export function restOnScreen(language: SpeechLanguage): string {
  return REST_ON_SCREEN[language];
}
