import type { RuntimeClock } from '@crowd-control/assistant-runtime';
import type { VoicePipelineController, WakeHeard } from '@crowd-control/assistant-voice-pipeline';

export const WAKE_HEARD_KEPT = 20;

export type WakeDiagnosticsVoice = Pick<
  VoicePipelineController,
  'diagnoseWake' | 'listenWakeDiagnostics'
>;

export interface WakeDiagnosticsView {
  untilAt: string | null;
  heard: readonly WakeHeard[];
}

export interface WakeDiagnostics {
  turnOn: () => Promise<WakeDiagnosticsView>;
  turnOff: () => Promise<WakeDiagnosticsView>;
  view: () => WakeDiagnosticsView;
  stop: () => void;
}

export type WakeDiagnosticsControl = Pick<WakeDiagnostics, 'turnOn' | 'turnOff' | 'view'>;

interface DiagnosticsState {
  untilAt: string | null;
  heard: WakeHeard[];
  cancelEnd: () => void;
}

const NOTHING_TO_CANCEL = () => undefined;

export function createWakeDiagnostics(
  voice: WakeDiagnosticsVoice,
  clock: RuntimeClock,
): WakeDiagnostics {
  const state: DiagnosticsState = { untilAt: null, heard: [], cancelEnd: NOTHING_TO_CANCEL };
  const view = (): WakeDiagnosticsView => ({ untilAt: state.untilAt, heard: [...state.heard] });
  const end = () => {
    state.cancelEnd();
    state.cancelEnd = NOTHING_TO_CANCEL;
    state.untilAt = null;
    state.heard = [];
  };
  const endAt = (untilAt: string) => {
    state.cancelEnd();
    const waitMs = Math.max(0, Date.parse(untilAt) - clock.now().getTime());
    state.cancelEnd = clock.after(waitMs, end);
  };
  const stopListening = voice.listenWakeDiagnostics((event) => {
    if (event.kind === 'ended') {
      end();
      return;
    }
    if (state.untilAt === null) return;
    state.heard = [...state.heard, event.heard].slice(-WAKE_HEARD_KEPT);
  });
  return {
    turnOn: async () => {
      const { untilAt } = await voice.diagnoseWake(true);
      if (untilAt === null) end();
      else {
        state.untilAt = untilAt;
        endAt(untilAt);
      }
      return view();
    },
    turnOff: async () => {
      end();
      await voice.diagnoseWake(false);
      return view();
    },
    view,
    stop: () => {
      end();
      stopListening();
    },
  };
}
