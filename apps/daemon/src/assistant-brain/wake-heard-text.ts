import type { WakeHeard, WakeOutcome } from '@crowd-control/assistant-voice-pipeline';
import type { WakeDiagnosticsView } from '../assistant/wake-diagnostics.ts';

export const WAKE_DIAGNOSTICS_UNAVAILABLE =
  'The voice is not running in this service, so there is no wake listening to diagnose.';
export const WAKE_DIAGNOSTICS_OFF = 'Wake diagnostics are off; what was heard is forgotten.';
export const WAKE_DIAGNOSTICS_DID_NOT_TURN_ON =
  'The voice process did not turn wake diagnostics on.';

const OUTCOME_SENTENCES: Readonly<Record<WakeOutcome, string>> = {
  woke: 'woke you',
  noWakePhrase: 'did not wake you: the small whisper wrote no wake phrase',
  tooLittleVoice: 'did not wake you: too little voice, thrown away before any transcription',
};

function quotedOrNothing(text: string | null): string {
  return text === null ? 'nothing' : `“${text}”`;
}

function heardLine(heard: WakeHeard): string {
  const lone =
    heard.lonePhraseText === null
      ? ''
      : `; the second hearing, with only the wake phrases, wrote ${quotedOrNothing(heard.lonePhraseText)}`;
  return `- ${heard.audioEndAt}, ${String(heard.seconds)} s: ${OUTCOME_SENTENCES[heard.outcome]}; the small whisper wrote ${quotedOrNothing(heard.text)}${lone}`;
}

export function wakeDiagnosticsOnText(untilAt: string): string {
  return `Wake diagnostics are on until ${untilAt}. Ask the person to call you the way that failed, then read with read_wake_heard.`;
}

export function wakeHeardText(view: WakeDiagnosticsView): string {
  if (view.untilAt === null) {
    return 'Wake diagnostics are off, so nothing is kept. Turn them on with wake_diagnose, then ask the person to call you again.';
  }
  const opening = `Wake diagnostics are on until ${view.untilAt}.`;
  if (view.heard.length === 0) return `${opening} Nothing heard yet outside a conversation.`;
  return [
    `${opening} Heard ${String(view.heard.length)}, oldest first:`,
    ...view.heard.map(heardLine),
  ].join('\n');
}
