import type { HelperPort } from '../core.ts';
import {
  askForMicrophone,
  microphoneStatus,
  PERMISSION_ANSWER_WAIT_MS,
} from '../microphone-permission.ts';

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
const LINE_OF_ANSWER: Readonly<Record<MicrophoneDecision, string>> = {
  granted: GRANTED_LINE,
  denied: DENIED_LINE,
  timeout: TIMEOUT_LINE,
};

export interface MicrophoneRequest {
  io: PermissionIo;
  waitMs?: number;
  mayAsk?: boolean;
}

export async function ensureMicrophone(
  helper: Pick<HelperPort, 'command'>,
  { io, waitMs = PERMISSION_ANSWER_WAIT_MS, mayAsk = true }: MicrophoneRequest,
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
  const answer = await askForMicrophone(helper, { now: io.now, sleep: io.sleep, waitMs });
  io.print(LINE_OF_ANSWER[answer]);
  return answer;
}
