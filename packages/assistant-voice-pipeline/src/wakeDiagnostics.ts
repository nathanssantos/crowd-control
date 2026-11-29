import { isoFromEpochMs } from './mapping.ts';
import type { PipelineContext } from './pipelineContext.ts';
import type { WakeDiagnosticsEvent, WakeDiagnosticsWindow } from './pipelineTypes.ts';
import { type VoiceProcessEvent, wakeDiagnoseResultSchema } from './voiceProtocol.ts';

type WakeHeardEvent = Extract<VoiceProcessEvent, { name: 'wake.heard' }>;

function emitWakeDiagnostics(context: PipelineContext, event: WakeDiagnosticsEvent): void {
  for (const listener of [...context.wakeDiagnosticsListeners]) listener(event);
}

export async function diagnoseWake(
  context: PipelineContext,
  enabled: boolean,
): Promise<WakeDiagnosticsWindow> {
  const answer = await context.options.voice.command('wake.diagnose', { enabled });
  const { untilAt } = wakeDiagnoseResultSchema.parse(answer);
  context.state.wakeDiagnosing = untilAt !== null;
  return { untilAt: untilAt === null ? null : isoFromEpochMs(untilAt) };
}

export function forwardWakeHeard(context: PipelineContext, event: WakeHeardEvent): void {
  const { data } = event;
  emitWakeDiagnostics(context, {
    kind: 'heard',
    heard: {
      outcome: data.outcome,
      text: data.text,
      lonePhraseText: data.lonePhraseText,
      seconds: data.seconds,
      audioStartAt: isoFromEpochMs(data.audioStartAt),
      audioEndAt: isoFromEpochMs(data.audioEndAt),
    },
  });
}

export function wakeDiagnosticsEnded(context: PipelineContext): void {
  context.state.wakeDiagnosing = false;
  emitWakeDiagnostics(context, { kind: 'ended' });
}

export function endWakeDiagnosticsTheVoiceLost(
  context: PipelineContext,
  untilAtInTheVoice: number | null,
): void {
  if (context.state.wakeDiagnosing && untilAtInTheVoice === null) wakeDiagnosticsEnded(context);
}
