import type { SpeechEvidence, VoiceProcessEvent } from './voiceProtocol.ts';

type HeardUtterance = Extract<VoiceProcessEvent, { name: 'utterance' }>['data'];
type DroppedUtterance = Extract<VoiceProcessEvent, { name: 'utterance.dropped' }>['data'];

function decibelsOrUnknown(value: number | null, unit: string): string {
  return value === null ? 'unknown' : `${value.toFixed(1)} ${unit}`;
}

export function describeEvidence(evidence: SpeechEvidence | undefined): string {
  if (evidence === undefined) return 'no evidence';
  return (
    `voiced ${String(evidence.voicedFrames)} frames, ` +
    `speech ${evidence.speechProbability.toFixed(2)}, ` +
    `level ${decibelsOrUnknown(evidence.levelDb, 'dBFS')}, ` +
    `floor ${decibelsOrUnknown(evidence.floorDb, 'dBFS')}, ` +
    `snr ${decibelsOrUnknown(evidence.snrDb, 'dB')}`
  );
}

function describeStrippedTail(characters: number | undefined): string {
  return characters ? `subtitle tail of ${String(characters)} characters cut, ` : '';
}

export function describeHeard(
  utterance: Pick<HeardUtterance, 'source' | 'text' | 'strippedTailCharacters' | 'evidence'>,
): string {
  return (
    `voice heard (${utterance.source}): ${String(utterance.text.length)} characters, ` +
    describeStrippedTail(utterance.strippedTailCharacters) +
    describeEvidence(utterance.evidence)
  );
}

export function describeDropped(
  dropped: Pick<DroppedUtterance, 'reason' | 'source' | 'rawText' | 'evidence'>,
): string {
  const source = dropped.source ?? 'unknown';
  const text = dropped.rawText === undefined ? '' : ` ${JSON.stringify(dropped.rawText)},`;
  return (
    `voice dropped (${dropped.reason}, ${source}):${text} ` + describeEvidence(dropped.evidence)
  );
}
