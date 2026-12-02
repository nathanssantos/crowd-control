import type { VoiceEvent } from '@crowd-control/assistant-runtime';
import { reconcileCapture, setCapturing, setOutput } from './capture.ts';
import { isoFromEpochMs, utteranceFrom } from './mapping.ts';
import { type PipelineContext, VOICE_PROCESSING } from './pipelineContext.ts';
import { OUTPUT_START_MS, WAKE_REQUEST_WAIT_MS } from './pipelineTypes.ts';
import {
  abandonSpeeches,
  closeContinuation,
  endPushToTalk,
  finishSpeech,
  openContinuation,
  openFollowUp,
  releaseSpeechStart,
  requestAudioEnded,
  speechStarted,
} from './talk.ts';
import { describeDropped, describeHeard } from './utteranceLog.ts';
import { installRefusalOf, settleInstall } from './voiceInstall.ts';
import { type VoiceProcessEvent, voiceHelloSchema } from './voiceProtocol.ts';
import {
  endWakeDiagnosticsTheVoiceLost,
  forwardWakeHeard,
  wakeDiagnosticsEnded,
} from './wakeDiagnostics.ts';

const INSTALL_FAILED_CODE = 'voice.installFailed';
const TRANSCRIPTION_FAILED_CODE = 'transcription.failed';

type VoiceEventName = VoiceProcessEvent['name'];
type VoiceEventOf<E extends VoiceEventName> = Extract<VoiceProcessEvent, { name: E }>;
type VoiceEventHandlers = {
  [E in VoiceEventName]: (context: PipelineContext, event: VoiceEventOf<E>) => void;
};

export function configureVoice(
  context: PipelineContext,
  { force = false }: { force?: boolean } = {},
): Promise<void> {
  const { state } = context;
  const current = context.options.settings();
  const body = {
    name: current.name,
    wakePhrases: current.wakePhrases,
    glossary: current.glossary,
    voice: current.voice,
    playbackSampleRate: state.playbackSampleRate,
    echoCancelled: VOICE_PROCESSING,
    ...(current.endOfSpeechMs === undefined ? {} : { endOfSpeechMs: current.endOfSpeechMs }),
    ...(current.rate === undefined ? {} : { rate: current.rate }),
  };
  const signature = JSON.stringify(body);
  if (!force && signature === state.configured) return Promise.resolve();
  state.configured = signature;
  return context.callVoice('configure', body).then(() => undefined);
}

function wakeHeard(context: PipelineContext, event: VoiceEventOf<'wake'>): void {
  const { state, options } = context;
  state.hungUp = false;
  state.cancelWakeWait?.();
  state.cancelWakeWait = options.clock.after(WAKE_REQUEST_WAIT_MS, () => {
    state.cancelWakeWait = null;
    openFollowUp(context);
  });
  const requestFollows = (event.data.utteranceId ?? null) !== null;
  context.emit({
    kind: 'wake',
    phrase: event.data.phrase,
    at: isoFromEpochMs(event.data.audioEndAt ?? event.at),
    ...(requestFollows ? { requestFollows: true } : {}),
  });
  if (requestFollows) requestAudioEnded(context);
}

function pushToTalkClosed(context: PipelineContext, event: VoiceEventOf<'ptt.closed'>): void {
  const { state } = context;
  const wasFollowUp = state.followUpTap || state.continuationTap;
  state.followUpTap = false;
  state.continuationTap = false;
  if (state.pushToTalk === 'tap') endPushToTalk(context, null);
  if (event.data.reason === 'speechEnded' || event.data.reason === 'maximumLength') {
    requestAudioEnded(context);
  } else if (wasFollowUp) {
    openFollowUp(context);
  }
}

function utteranceHeard(context: PipelineContext, event: VoiceEventOf<'utterance'>): void {
  const { state } = context;
  const { data } = event;
  context.options.logger.info?.(describeHeard(data));
  if (data.source !== 'pushToTalk') {
    state.cancelWakeWait?.();
    state.cancelWakeWait = null;
  }
  const spoken = data.text.trim() !== '';
  if (spoken) {
    state.followUpUntil = null;
  } else {
    closeContinuation(context);
    if (data.source === 'pushToTalk') openFollowUp(context);
  }
  context.emit({ kind: 'utterance', utterance: utteranceFrom(data) });
  if (spoken) {
    const ended = state.closedByThePerson && data.source === 'pushToTalk';
    state.closedByThePerson = false;
    if (!ended && !state.continuationTap) openContinuation(context);
  }
  releaseSpeechStart(context);
}

function voiceFailed(context: PipelineContext, event: VoiceEventOf<'error'>): void {
  const { data } = event;
  if (data.code === INSTALL_FAILED_CODE && data.voice !== undefined) {
    settleInstall(context, {
      id: data.voice,
      result: { installed: false, reason: installRefusalOf(data) },
    });
  }
  if (data.speechId !== undefined) {
    finishSpeech(context, { speechId: data.speechId, completed: false });
  }
  if (data.code === TRANSCRIPTION_FAILED_CODE) {
    context.emit({ kind: 'utterance_dropped', reason: TRANSCRIPTION_FAILED_CODE });
    releaseSpeechStart(context);
  }
}

function speakingStarted(context: PipelineContext, event: VoiceEventOf<'speak.started'>): void {
  const { outputWatches, options } = context;
  const speechId = event.data.id;
  outputWatches.get(speechId)?.();
  outputWatches.set(
    speechId,
    options.clock.after(OUTPUT_START_MS, () => {
      outputWatches.delete(speechId);
      setOutput(context, { state: 'failed', reason: 'the speech did not reach the output' });
    }),
  );
}

const VOICE_EVENT_HANDLERS: VoiceEventHandlers = {
  'audio.capture': (context, event) => {
    context.state.voiceCaptureConnected = event.data.connected;
    if (!event.data.connected) setCapturing(context, false);
    void reconcileCapture(context);
  },
  wake: wakeHeard,
  'speech.overAssistant': (context, event) => {
    speechStarted(context, { audioAt: event.data.audioAt, overlapsAssistant: true });
  },
  'speech.started': (context, event) => {
    speechStarted(context, {
      audioAt: event.data.audioAt,
      overlapsAssistant: event.data.overAssistant,
    });
  },
  'speech.ended': (context, event) => {
    const { state } = context;
    state.speechOpen = false;
    const ended: VoiceEvent = { kind: 'speech_ended', at: isoFromEpochMs(event.data.audioEndAt) };
    if (state.heldSpeechStart === null) context.emit(ended);
    else state.heldSpeechEnd = ended;
  },
  'ptt.closed': pushToTalkClosed,
  utterance: utteranceHeard,
  'utterance.dropped': (context, event) => {
    context.options.logger.info?.(describeDropped(event.data));
    closeContinuation(context);
    context.emit({ kind: 'utterance_dropped', reason: event.data.reason });
    releaseSpeechStart(context);
  },
  'speak.finished': (context, event) => {
    if (event.data.reason !== 'done') {
      finishSpeech(context, { speechId: event.data.id, completed: false });
    }
  },
  'voice.installed': (context, event) => {
    settleInstall(context, {
      id: event.data.id,
      result: { installed: true, sizeBytes: event.data.sizeBytes },
    });
  },
  error: voiceFailed,
  'speak.started': speakingStarted,
  'model.state': () => undefined,
  'wake.heard': forwardWakeHeard,
  'wake.diagnostics': (context) => {
    wakeDiagnosticsEnded(context);
  },
};

function onVoiceEvent(context: PipelineContext, event: VoiceProcessEvent): void {
  const handler = VOICE_EVENT_HANDLERS[event.name] as (
    context: PipelineContext,
    event: VoiceProcessEvent,
  ) => void;
  handler(context, event);
}

export async function applyVoiceState(context: PipelineContext): Promise<void> {
  const { state } = context;
  const hello = voiceHelloSchema.safeParse(await context.callVoice('voice.hello'));
  if (hello.success) {
    state.voiceCaptureConnected = hello.data.captureConnected;
    endWakeDiagnosticsTheVoiceLost(context, hello.data.wakeDiagnosticsUntilAt ?? null);
  }
  await configureVoice(context, { force: true });
  await context.callVoice('wake.set', { enabled: state.wakeEnabled });
  state.pushToTalk = 'none';
  await reconcileCapture(context);
}

export function subscribeVoice(context: PipelineContext): void {
  const { options, state } = context;
  context.subscriptions.push(
    options.voice.listen((event) => {
      onVoiceEvent(context, event);
    }),
    options.voice.onConnectionChange((connection) => {
      if (connection === 'connected') {
        void applyVoiceState(context);
        return;
      }
      state.voiceCaptureConnected = false;
      state.speechOpen = false;
      abandonSpeeches(context);
    }),
  );
}
