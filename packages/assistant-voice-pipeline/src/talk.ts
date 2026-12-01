import { CONTINUE_WINDOW_MS, type VoiceEvent } from '@crowd-control/assistant-runtime';
import { reconcileCapture } from './capture.ts';
import type { PipelineContext } from './pipelineContext.ts';
import {
  ECHO_TAIL_MS,
  LONGEST_TEXT_WAIT_MS,
  TAP_MS,
  TAP_TIMEOUT_SECONDS,
  type TalkAction,
} from './pipelineTypes.ts';
import { isoFromEpochMs } from './mapping.ts';

const SHORTEST_FOLLOW_UP_MS = 1000;

interface PushToTalkOpening {
  mode: 'hold' | 'tap';
  timeoutSeconds?: number;
  endOfSpeechMs?: number;
  continuation?: boolean;
}

interface FollowUpClosing {
  keepCapturedSpeech?: boolean;
}

export function endPushToTalk(
  context: PipelineContext,
  command: 'ptt.close' | 'ptt.cancel' | null,
): void {
  context.state.pushToTalk = 'none';
  if (command !== null) void context.callVoice(command);
  void reconcileCapture(context);
}

function openPushToTalk(
  context: PipelineContext,
  {
    mode,
    timeoutSeconds = TAP_TIMEOUT_SECONDS,
    endOfSpeechMs,
    continuation = false,
  }: PushToTalkOpening,
): void {
  context.state.pushToTalk = mode;
  context.state.hungUp = false;
  const glossary = context.options.settings().glossary;
  void context.callVoice(
    'ptt.open',
    mode === 'hold'
      ? { glossary, mode }
      : {
          glossary,
          mode,
          timeoutSeconds,
          ...(endOfSpeechMs === undefined ? {} : { endOfSpeechMs }),
          ...(continuation ? { continuation } : {}),
        },
  );
  void reconcileCapture(context);
}

function followUpMayOpen({ state, pending }: PipelineContext): boolean {
  return (
    state.followUpUntil !== null &&
    !state.muted &&
    state.pushToTalk !== 'hold' &&
    pending.size === 0 &&
    state.cancelWakeWait === null &&
    state.pushToTalk === 'none'
  );
}

function openFollowUpNow(context: PipelineContext): void {
  const { state, options } = context;
  state.cancelFollowUpOpen = null;
  if (!followUpMayOpen(context) || state.followUpUntil === null) return;
  const remainingMs = state.followUpUntil - options.clock.now().getTime();
  if (remainingMs < SHORTEST_FOLLOW_UP_MS) {
    state.followUpUntil = null;
    return;
  }
  state.followUpTap = true;
  openPushToTalk(context, {
    mode: 'tap',
    timeoutSeconds: Math.round(remainingMs / 100) / 10,
    ...(state.followUpEndOfSpeechMs === undefined
      ? {}
      : { endOfSpeechMs: state.followUpEndOfSpeechMs }),
  });
}

export function openFollowUp(context: PipelineContext): void {
  const { state, options } = context;
  state.cancelFollowUpOpen?.();
  state.cancelFollowUpOpen = null;
  if (!followUpMayOpen(context)) return;
  state.cancelFollowUpOpen = options.clock.after(ECHO_TAIL_MS, () => {
    openFollowUpNow(context);
  });
}

export function openContinuation(context: PipelineContext): void {
  const { state, pending } = context;
  if (state.hungUp || state.muted || state.pushToTalk !== 'none' || pending.size > 0) return;
  state.continuationTap = true;
  openPushToTalk(context, {
    mode: 'tap',
    timeoutSeconds: CONTINUE_WINDOW_MS / 1000,
    continuation: true,
  });
}

export function closeContinuation(context: PipelineContext): void {
  const { state } = context;
  if (!state.continuationTap) return;
  state.continuationTap = false;
  if (state.pushToTalk === 'tap' && !state.speechOpen) endPushToTalk(context, 'ptt.cancel');
}

export function pauseFollowUpForSpeech(context: PipelineContext): void {
  const { state } = context;
  if (!state.followUpTap || state.speechOpen) return;
  state.followUpTap = false;
  if (state.pushToTalk === 'tap') endPushToTalk(context, 'ptt.cancel');
}

function tapEndKeepingSpeech({ state }: PipelineContext): 'ptt.close' | 'ptt.cancel' {
  return state.pushToTalk === 'tap' && state.speechOpen ? 'ptt.close' : 'ptt.cancel';
}

function hangUp(context: PipelineContext): void {
  const { state } = context;
  const listening = (state.followUpTap || state.continuationTap) && state.pushToTalk === 'tap';
  state.hungUp = true;
  state.followUpTap = false;
  state.continuationTap = false;
  if (listening) endPushToTalk(context, tapEndKeepingSpeech(context));
}

export function closeFollowUp(
  context: PipelineContext,
  { keepCapturedSpeech = false }: FollowUpClosing = {},
): void {
  const { state } = context;
  state.followUpUntil = null;
  state.cancelFollowUpOpen?.();
  state.cancelFollowUpOpen = null;
  if (keepCapturedSpeech) {
    hangUp(context);
    return;
  }
  if (state.followUpTap && state.pushToTalk === 'tap') endPushToTalk(context, 'ptt.cancel');
  state.followUpTap = false;
}

interface SpeechEnd {
  speechId: string;
  completed: boolean;
}

export function finishSpeech(context: PipelineContext, { speechId, completed }: SpeechEnd): void {
  if (!context.pending.delete(speechId)) return;
  context.emit({ kind: 'spoken', speechId, completed });
  if (context.pending.size === 0) openFollowUp(context);
}

export function abandonSpeeches(context: PipelineContext): void {
  for (const speechId of [...context.pending]) {
    finishSpeech(context, { speechId, completed: false });
  }
}

function holdStarted(context: PipelineContext): void {
  const { state, options } = context;
  if (state.muted) return;
  state.continuationTap = false;
  if (state.pushToTalk !== 'none') void context.callVoice(tapEndKeepingSpeech(context));
  state.pressedAt = options.clock.now().getTime();
  openPushToTalk(context, { mode: 'hold' });
}

function holdEnded(context: PipelineContext): void {
  const { state, options } = context;
  if (state.pushToTalk !== 'hold') return;
  if (options.clock.now().getTime() - state.pressedAt < TAP_MS) {
    void context.callVoice('ptt.cancel');
    openPushToTalk(context, { mode: 'tap' });
    return;
  }
  state.closedByThePerson = true;
  endPushToTalk(context, 'ptt.close');
}

export function cancelHold(context: PipelineContext): void {
  if (context.state.pushToTalk === 'hold') endPushToTalk(context, 'ptt.cancel');
  openFollowUp(context);
}

function tapped(context: PipelineContext): void {
  const { state } = context;
  if (state.muted) return;
  if (state.pushToTalk === 'none') {
    openPushToTalk(context, { mode: 'tap' });
    return;
  }
  state.closedByThePerson = true;
  endPushToTalk(context, 'ptt.close');
}

export function talk(context: PipelineContext, action: TalkAction): void {
  if (action === 'press') holdStarted(context);
  else if (action === 'release') holdEnded(context);
  else tapped(context);
}

export function pressed(context: PipelineContext): void {
  context.emit({ kind: 'push_to_talk', pressed: true });
  holdStarted(context);
}

export function released(context: PipelineContext): void {
  context.emit({ kind: 'push_to_talk', pressed: false });
  holdEnded(context);
}

export function releaseSpeechStart({ state, emit }: PipelineContext): void {
  state.awaitingText = false;
  state.cancelTextWait?.();
  state.cancelTextWait = null;
  const held = state.heldSpeechStart;
  const heldEnd = state.heldSpeechEnd;
  state.heldSpeechStart = null;
  state.heldSpeechEnd = null;
  if (held !== null) emit(held);
  if (heldEnd !== null) emit(heldEnd);
}

export function requestAudioEnded(context: PipelineContext): void {
  const { state, options } = context;
  state.awaitingText = true;
  state.cancelTextWait?.();
  state.cancelTextWait = options.clock.after(LONGEST_TEXT_WAIT_MS, () => {
    releaseSpeechStart(context);
  });
  if (state.closedByThePerson) return;
  openContinuation(context);
}

interface SpeechStart {
  audioAt: number;
  overlapsAssistant: boolean;
}

export function speechStarted(
  { state, emit }: PipelineContext,
  { audioAt, overlapsAssistant }: SpeechStart,
): void {
  if (state.speechOpen) return;
  state.speechOpen = true;
  const started: VoiceEvent = {
    kind: 'speech_started',
    at: isoFromEpochMs(audioAt),
    overlapsAssistant,
  };
  if (state.awaitingText && !overlapsAssistant) {
    state.heldSpeechStart = started;
    state.heldSpeechEnd = null;
    return;
  }
  emit(started);
}
