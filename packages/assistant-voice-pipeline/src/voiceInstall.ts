import type { VoiceInstallRefusal } from '@crowd-control/protocol';
import type { PipelineContext } from './pipelineContext.ts';
import { VOICE_INSTALL_WAIT_MS, type VoiceInstallResult } from './pipelineTypes.ts';
import { VoiceCommandError } from './voiceCommandError.ts';
import type { InstallFailureReason } from './voiceProtocol.ts';

const UNKNOWN_VOICE_CODE = 'param.invalid';
const CHECKSUM_FAILURE = /\b(?:sha256|size|checksum)\b/u;

export function installRefusalOf(data: {
  message: string;
  tls?: boolean;
  reason?: InstallFailureReason;
}): VoiceInstallRefusal {
  if (data.reason !== undefined) return data.reason;
  if (data.tls === true) return 'tls';
  return CHECKSUM_FAILURE.test(data.message) ? 'checksum' : 'network';
}

interface InstallOutcome {
  id: string;
  result: VoiceInstallResult;
}

export function settleInstall({ installs }: PipelineContext, { id, result }: InstallOutcome): void {
  const waiting = installs.get(id) ?? [];
  installs.delete(id);
  for (const resolve of waiting) resolve(result);
}

export function installVoice(context: PipelineContext, id: string): Promise<VoiceInstallResult> {
  const { installs, options } = context;
  return new Promise((resolve) => {
    let cancelTimeout: () => void = () => undefined;
    const done = (result: VoiceInstallResult) => {
      cancelTimeout();
      resolve(result);
    };
    installs.set(id, [...(installs.get(id) ?? []), done]);
    cancelTimeout = options.clock.after(VOICE_INSTALL_WAIT_MS, () => {
      settleInstall(context, { id, result: { installed: false, reason: 'network' } });
    });
    options.voice.command('voice.install', { id }).catch((error: unknown) => {
      const unknown = error instanceof VoiceCommandError && error.code === UNKNOWN_VOICE_CODE;
      settleInstall(context, {
        id,
        result: { installed: false, reason: unknown ? 'unknown_voice' : 'network' },
      });
    });
  });
}
