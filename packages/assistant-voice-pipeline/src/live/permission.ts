import type { HelperPort } from '../core.ts';

export type MicrophoneDecision = 'granted' | 'denied' | 'timeout';

export interface PermissionIo {
  print: (line: string) => void;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
}

export const DIALOG_LINE =
  'Vai aparecer um diálogo do macOS chamado "Crowd Control" pedindo o microfone: clique em "Permitir".';
export const DENIED_LINE =
  'O microfone está negado para o Crowd Control: a sessão segue sem microfone. Para liberar, use Ajustes do Sistema > Privacidade e Segurança > Microfone.';
export const TIMEOUT_LINE =
  'Ninguém respondeu ao diálogo do microfone: a sessão segue sem microfone.';
export const GRANTED_LINE = 'Microfone liberado.';
export const NOT_ASKING_LINE =
  'O microfone não está liberado para este processo, e o modo de desenvolvimento nunca abre o diálogo: a sessão segue sem microfone.';
const PERMISSION_WAIT_MS = 1000 * 90; // 90 s
const PERMISSION_POLL_MS = 500;

type Status = 'granted' | 'refused' | 'open';

async function microphoneStatus(helper: Pick<HelperPort, 'command'>): Promise<Status> {
  const status = await helper.command('permissions.status', { includeNotifications: false });
  if (status.microphone === 'granted') return 'granted';
  if (status.microphone === 'denied' || status.microphone === 'restricted') return 'refused';
  return 'open';
}

export interface MicrophoneRequest {
  io: PermissionIo;
  waitMs?: number;
  mayAsk?: boolean;
}

export async function ensureMicrophone(
  helper: Pick<HelperPort, 'command'>,
  { io, waitMs = PERMISSION_WAIT_MS, mayAsk = true }: MicrophoneRequest,
): Promise<MicrophoneDecision> {
  const first = await microphoneStatus(helper);
  if (first === 'granted') return 'granted';
  if (!mayAsk) {
    io.print(NOT_ASKING_LINE);
    return 'denied';
  }
  if (first === 'refused') {
    io.print(DENIED_LINE);
    return 'denied';
  }
  io.print(DIALOG_LINE);
  await helper.command('permissions.request', { which: 'microphone' }).catch(() => undefined);
  const deadline = io.now() + waitMs;
  while (io.now() < deadline) {
    const status = await microphoneStatus(helper);
    if (status === 'granted') {
      io.print(GRANTED_LINE);
      return 'granted';
    }
    if (status === 'refused') {
      io.print(DENIED_LINE);
      return 'denied';
    }
    await io.sleep(PERMISSION_POLL_MS);
  }
  io.print(TIMEOUT_LINE);
  return 'timeout';
}
