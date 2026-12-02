import {
  askForMicrophone,
  type MicrophoneAnswer,
  type MicrophoneStatus,
  microphoneStatus,
} from './microphone-permission.ts';
import { describeFirstAudio, type PipelineContext, VOICE_PROCESSING } from './pipelineContext.ts';
import {
  CAPTURE_RETRY_DELAYS_MS,
  FIRST_AUDIO_MS,
  MICROPHONE_ASKING_REASON,
  MICROPHONE_PERMISSION_REASON,
  MICROPHONE_SILENT_REASON,
  MICROPHONE_UNASKED_REASON,
  MICROPHONE_WENT_SILENT_REASON,
  type MicrophoneState,
  NOISE_FLOOR_DBFS,
  PERMISSION_RECHECK_MS,
  SILENT_MICROPHONE_MS,
  VOICE_CAPTURE_WAIT_MS,
} from './pipelineTypes.ts';

const PROBLEM_OF_REASON: Readonly<
  Record<string, 'permission' | 'permission_unasked' | 'permission_pending'>
> = {
  [MICROPHONE_PERMISSION_REASON]: 'permission',
  [MICROPHONE_UNASKED_REASON]: 'permission_unasked',
  [MICROPHONE_ASKING_REASON]: 'permission_pending',
};

function captureWanted({ state }: PipelineContext): boolean {
  return !state.muted && (state.microphoneWanted || state.pushToTalk !== 'none');
}

interface MicrophoneChange {
  state: MicrophoneState;
  reason?: string | null;
}

export function setMicrophone(
  context: PipelineContext,
  { state: next, reason = null }: MicrophoneChange,
): void {
  const { state } = context;
  if (next === state.microphoneState && reason === state.microphoneReason) return;
  state.microphoneState = next;
  state.microphoneReason = reason;
  for (const listener of [...context.healthListeners]) {
    listener({ kind: 'microphone', state: next, reason });
  }
  const problem = (reason === null ? undefined : PROBLEM_OF_REASON[reason]) ?? 'silent';
  const health = next === 'failed' ? problem : 'delivering';
  if (health === state.microphoneHealth) return;
  state.microphoneHealth = health;
  context.emit(
    next === 'failed'
      ? { kind: 'microphone_health', delivering: false, problem }
      : { kind: 'microphone_health', delivering: true },
  );
}

interface OutputChange {
  state: 'live' | 'failed';
  reason?: string | null;
}

export function setOutput(
  context: PipelineContext,
  { state: next, reason = null }: OutputChange,
): void {
  if (next === context.state.outputState && reason === null) return;
  context.state.outputState = next;
  for (const listener of [...context.healthListeners]) {
    listener({ kind: 'output', state: next, reason });
  }
}

export function setCapturing(context: PipelineContext, capturing: boolean): void {
  if (context.state.capturing === capturing) return;
  context.state.capturing = capturing;
  context.emit({ kind: 'capture_flowing', flowing: capturing });
}

export function clearMicrophoneTimers({ state }: PipelineContext): void {
  state.cancelRetry?.();
  state.cancelRetry = null;
  state.cancelFirstAudio?.();
  state.cancelFirstAudio = null;
  state.cancelVoiceWait?.();
  state.cancelVoiceWait = null;
}

function retryAt(context: PipelineContext, at: number): void {
  const { state, options } = context;
  state.cancelRetry?.();
  state.cancelRetry = options.clock.after(Math.max(0, at - options.clock.now().getTime()), () => {
    state.cancelRetry = null;
    void reconcileCapture(context);
  });
}

function scheduleRetry(context: PipelineContext): void {
  const { state, options } = context;
  const delay =
    CAPTURE_RETRY_DELAYS_MS[Math.min(state.retryAttempt, CAPTURE_RETRY_DELAYS_MS.length - 1)] ?? 0;
  state.retryAttempt += 1;
  state.nextStartAt = options.clock.now().getTime() + delay;
  retryAt(context, state.nextStartAt);
}

function permissionChecked(context: PipelineContext, granted: boolean): void {
  if (!granted) {
    watchPermission(context);
    return;
  }
  context.state.permissionMissing = false;
  context.state.nextStartAt = 0;
  if (!captureWanted(context)) setMicrophone(context, { state: 'off' });
  void reconcileCapture(context);
}

function watchPermission(context: PipelineContext): void {
  const { state, options } = context;
  if (state.cancelPermissionWatch !== null) return;
  state.cancelPermissionWatch = options.clock.after(PERMISSION_RECHECK_MS, () => {
    state.cancelPermissionWatch = null;
    void options.helper
      .command('permissions.status', { includeNotifications: false })
      .then((status) => status.microphone === 'granted')
      .catch(() => false)
      .then((granted) => {
        permissionChecked(context, granted);
      });
  });
}

function sleepOn(context: PipelineContext): (ms: number) => Promise<void> {
  return (ms) =>
    new Promise<void>((resolve) => {
      context.options.clock.after(ms, resolve);
    });
}

function microphoneAnswered(context: PipelineContext, answer: MicrophoneAnswer): void {
  context.state.asking = false;
  if (answer === 'granted') {
    permissionChecked(context, true);
    return;
  }
  setMicrophone(context, {
    state: 'failed',
    reason: answer === 'denied' ? MICROPHONE_PERMISSION_REASON : MICROPHONE_UNASKED_REASON,
  });
  watchPermission(context);
}

function askNow(context: PipelineContext): void {
  const { state, options } = context;
  state.mayAsk = false;
  state.asking = true;
  state.cancelPermissionWatch?.();
  state.cancelPermissionWatch = null;
  setMicrophone(context, { state: 'failed', reason: MICROPHONE_ASKING_REASON });
  void askForMicrophone(options.helper, {
    now: () => options.clock.now().getTime(),
    sleep: sleepOn(context),
  }).then((answer) => {
    microphoneAnswered(context, answer);
  });
}

async function permissionRefused(context: PipelineContext): Promise<void> {
  const { state } = context;
  const status = await microphoneStatus(context.options.helper).catch(
    (): MicrophoneStatus => 'undetermined',
  );
  if (status === 'refused') {
    setMicrophone(context, { state: 'failed', reason: MICROPHONE_PERMISSION_REASON });
    watchPermission(context);
    return;
  }
  if (status === 'granted') {
    state.permissionMissing = false;
    scheduleRetry(context);
    return;
  }
  if (state.mayAsk) {
    askNow(context);
    return;
  }
  if (!state.asking) setMicrophone(context, { state: 'failed', reason: MICROPHONE_UNASKED_REASON });
  watchPermission(context);
}

export function personWantsMicrophone(context: PipelineContext): void {
  const { state } = context;
  if (state.asking) return;
  state.mayAsk = true;
  if (state.permissionMissing && state.microphoneReason === MICROPHONE_UNASKED_REASON) {
    askNow(context);
  }
}

function restartCapture(context: PipelineContext, reason: string): void {
  const { state } = context;
  setMicrophone(context, { state: 'failed', reason });
  state.captureChain = state.captureChain.then(async () => {
    await context.callHelper('capture.stop');
    setCapturing(context, false);
    scheduleRetry(context);
  });
}

function awaitFirstAudio(context: PipelineContext): void {
  const { state, options } = context;
  state.cancelFirstAudio?.();
  state.heardSilenceOnly = false;
  state.silentSince = null;
  state.cancelFirstAudio = options.clock.after(FIRST_AUDIO_MS, () => {
    state.cancelFirstAudio = null;
    if (!state.capturing || state.microphoneState === 'live') return;
    restartCapture(
      context,
      state.heardSilenceOnly
        ? MICROPHONE_SILENT_REASON
        : 'the microphone started but no audio arrived',
    );
  });
}

function awaitVoiceCapture(context: PipelineContext): void {
  const { state, options } = context;
  if (state.cancelVoiceWait !== null || state.voiceCaptureConnected) return;
  state.cancelVoiceWait = options.clock.after(VOICE_CAPTURE_WAIT_MS, () => {
    state.cancelVoiceWait = null;
    if (captureWanted(context) && !state.voiceCaptureConnected) {
      setMicrophone(context, {
        state: 'failed',
        reason: 'the voice process is not reading the capture',
      });
    }
  });
}

function captureStartFailure(context: PipelineContext): Promise<string | null> {
  return context.options.helper
    .command('capture.start', { voiceProcessing: VOICE_PROCESSING })
    .then((started) => {
      const line = describeFirstAudio(started.firstAudio);
      if (line !== null) context.options.logger.info?.(line);
      return null;
    })
    .catch((error: unknown) => {
      const code = (error as { code?: string }).code;
      if (code === 'capture.alreadyRunning') return null;
      if (code === 'permission.missing') return MICROPHONE_PERMISSION_REASON;
      context.warn('capture.start')(error);
      return error instanceof Error ? error.message : String(error);
    });
}

async function captureStarted(context: PipelineContext, failure: string | null): Promise<void> {
  if (failure === null) {
    context.state.mayAsk = false;
    setCapturing(context, true);
    awaitFirstAudio(context);
    return;
  }
  if (failure === MICROPHONE_PERMISSION_REASON) {
    context.state.permissionMissing = true;
    await permissionRefused(context);
    return;
  }
  setMicrophone(context, { state: 'failed', reason: failure });
  scheduleRetry(context);
}

async function startCapture(context: PipelineContext): Promise<void> {
  const { state, options } = context;
  if (state.permissionMissing) {
    watchPermission(context);
    return;
  }
  if (options.clock.now().getTime() < state.nextStartAt) {
    if (state.cancelRetry === null) retryAt(context, state.nextStartAt);
    return;
  }
  if (state.microphoneState === 'off') setMicrophone(context, { state: 'starting' });
  if (!state.voiceCaptureConnected) {
    awaitVoiceCapture(context);
    return;
  }
  state.cancelVoiceWait?.();
  state.cancelVoiceWait = null;
  await context.callVoice('capture.reset');
  if (!captureWanted(context)) return;
  await captureStarted(context, await captureStartFailure(context));
}

async function stopCapture(context: PipelineContext): Promise<void> {
  context.state.mayAsk = false;
  clearMicrophoneTimers(context);
  if (context.state.capturing) {
    await context.callHelper('capture.stop');
    setCapturing(context, false);
  }
  if (!context.state.permissionMissing) setMicrophone(context, { state: 'off' });
}

function reconcileStep(context: PipelineContext): Promise<void> {
  const wanted = captureWanted(context);
  if (wanted && !context.state.capturing) return startCapture(context);
  if (!wanted) return stopCapture(context);
  return Promise.resolve();
}

export function reconcileCapture(context: PipelineContext): Promise<void> {
  const { state } = context;
  state.captureChain = state.captureChain.then(() => reconcileStep(context));
  return state.captureChain;
}

function microphoneHeard(context: PipelineContext): void {
  const { state } = context;
  state.heardSilenceOnly = false;
  state.silentSince = null;
  if (state.microphoneState === 'live') return;
  state.cancelFirstAudio?.();
  state.cancelFirstAudio = null;
  state.retryAttempt = 0;
  setMicrophone(context, { state: 'live' });
}

export function captureLevel(context: PipelineContext, inputDbfs: number): void {
  const { state, options } = context;
  if (!state.capturing) return;
  if (inputDbfs > NOISE_FLOOR_DBFS) {
    microphoneHeard(context);
    return;
  }
  state.heardSilenceOnly = true;
  if (state.microphoneState !== 'live') return;
  state.silentSince ??= options.clock.now().getTime();
  if (options.clock.now().getTime() - state.silentSince < SILENT_MICROPHONE_MS) return;
  state.silentSince = null;
  restartCapture(context, MICROPHONE_WENT_SILENT_REASON);
}
