import type {
  CommandName,
  CommandParams,
  CommandResult,
} from '@crowd-control/assistant-helper-client';

export interface HelperCommands {
  command<C extends CommandName>(name: C, params?: CommandParams<C>): Promise<CommandResult<C>>;
}

export type MicrophoneStatus = 'granted' | 'refused' | 'undetermined';
export type MicrophoneAnswer = 'granted' | 'denied' | 'timeout';

export const PERMISSION_ANSWER_WAIT_MS = 1000 * 90; // 90 s
export const PERMISSION_ANSWER_POLL_MS = 500;

export interface AnswerWait {
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  waitMs?: number;
  pollMs?: number;
}

export async function microphoneStatus(helper: HelperCommands): Promise<MicrophoneStatus> {
  const status = await helper.command('permissions.status', { includeNotifications: false });
  if (status.microphone === 'granted') return 'granted';
  if (status.microphone === 'denied' || status.microphone === 'restricted') return 'refused';
  return 'undetermined';
}

export async function askForMicrophone(
  helper: HelperCommands,
  wait: AnswerWait,
): Promise<MicrophoneAnswer> {
  void helper.command('permissions.request', { which: 'microphone' }).catch(() => undefined);
  const deadline = wait.now() + (wait.waitMs ?? PERMISSION_ANSWER_WAIT_MS);
  while (wait.now() < deadline) {
    await wait.sleep(wait.pollMs ?? PERMISSION_ANSWER_POLL_MS);
    const status = await microphoneStatus(helper).catch((): MicrophoneStatus => 'undetermined');
    if (status === 'granted') return 'granted';
    if (status === 'refused') return 'denied';
  }
  return 'timeout';
}
