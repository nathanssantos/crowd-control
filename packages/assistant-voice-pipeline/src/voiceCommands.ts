import type { VoiceCommand } from '@crowd-control/assistant-runtime';
import { personWantsMicrophone, reconcileCapture } from './capture.ts';
import type { PipelineContext } from './pipelineContext.ts';
import { DUCK_LEVEL } from './pipelineTypes.ts';
import {
  cancelHold,
  closeContinuation,
  closeFollowUp,
  endPushToTalk,
  finishSpeech,
  openFollowUp,
  pauseFollowUpForSpeech,
  talk,
} from './talk.ts';
import { configureVoice } from './voiceEvents.ts';
import { speakStopSchema } from './voiceProtocol.ts';

type VoiceCommandKind = VoiceCommand['kind'];
type VoiceCommandOf<K extends VoiceCommandKind> = Extract<VoiceCommand, { kind: K }>;
type VoiceCommandHandlers = {
  [K in VoiceCommandKind]: (context: PipelineContext, command: VoiceCommandOf<K>) => void;
};

async function stopSpeaking(context: PipelineContext): Promise<void> {
  const cut = [...context.pending];
  const stopped = speakStopSchema.safeParse(await context.callVoice('speak.stop'));
  await context.callHelper('play.stop');
  for (const speechId of new Set([...cut, ...(stopped.success ? stopped.data.stopped : [])])) {
    finishSpeech(context, { speechId, completed: false });
  }
}

export async function setSpeechVolume(context: PipelineContext, volume: number): Promise<void> {
  context.state.speechVolume = Math.min(1, Math.max(0, volume));
  await context.callHelper('play.setVolume', { volume: context.state.speechVolume });
}

function speak(context: PipelineContext, command: VoiceCommandOf<'speak'>): void {
  closeContinuation(context);
  pauseFollowUpForSpeech(context);
  context.pending.add(command.speechId);
  void context.options.voice
    .command('speak', {
      id: command.speechId,
      text: command.text,
      voice: command.voice,
      ...(command.rate === undefined ? {} : { rate: command.rate }),
    })
    .catch((error: unknown) => {
      context.warn('speak')(error);
      finishSpeech(context, { speechId: command.speechId, completed: false });
    });
}

function followUp(context: PipelineContext, command: VoiceCommandOf<'follow_up'>): void {
  if (command.seconds === null) {
    closeFollowUp(context, { keepCapturedSpeech: command.keepCapturedSpeech === true });
    return;
  }
  context.state.followUpUntil = context.options.clock.now().getTime() + command.seconds * 1000;
  context.state.followUpEndOfSpeechMs = command.endOfSpeechMs;
  openFollowUp(context);
}

const VOICE_COMMAND_HANDLERS: VoiceCommandHandlers = {
  open_microphone: (context) => {
    context.state.microphoneWanted = true;
    void reconcileCapture(context);
  },
  close_microphone: (context) => {
    context.state.microphoneWanted = false;
    if (context.state.pushToTalk !== 'none') endPushToTalk(context, 'ptt.cancel');
    void reconcileCapture(context);
  },
  wake_by_voice: (context, command) => {
    context.state.wakeEnabled = command.enabled;
    void configureVoice(context).then(() =>
      context.callVoice('wake.set', { enabled: command.enabled }),
    );
  },
  mute: (context, command) => {
    context.state.muted = command.muted;
    if (context.state.muted && context.state.pushToTalk !== 'none') {
      endPushToTalk(context, 'ptt.cancel');
    }
    void reconcileCapture(context);
  },
  speak,
  stop_speaking: (context) => {
    void stopSpeaking(context);
  },
  duck: (context, command) => {
    context.state.ducked = command.ducked;
    void (context.state.ducked
      ? context.callHelper('play.duck', { level: DUCK_LEVEL })
      : context.callHelper('play.unduck'));
  },
  volume: (context, command) => {
    void setSpeechVolume(context, command.volume);
  },
  talk: (context, command) => {
    talk(context, command.action);
  },
  cancel_hold: (context) => {
    cancelHold(context);
  },
  ask_microphone: (context) => {
    personWantsMicrophone(context);
  },
  follow_up: followUp,
  tone: (context, command) => {
    if (context.pending.size > 0) return;
    void context.callHelper('play.tone', { tone: command.tone });
  },
};

export function sendVoiceCommand(context: PipelineContext, command: VoiceCommand): void {
  const handler = VOICE_COMMAND_HANDLERS[command.kind] as (
    context: PipelineContext,
    command: VoiceCommand,
  ) => void;
  handler(context, command);
}
