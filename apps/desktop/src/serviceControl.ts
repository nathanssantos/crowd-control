import type { ServiceRecord } from '@crowd-control/protocol';

export type ServiceState = 'stopped' | 'starting' | 'running' | 'adopted' | 'port_taken' | 'failed';

export type ProbeAnswer = 'service' | 'other' | 'silent';

export interface ServiceChild {
  pid: number;
  onExit: (listener: () => void) => void;
  kill: (signal: 'SIGTERM' | 'SIGKILL') => void;
}

export interface ServiceControlOptions {
  port: number;
  launch: () => ServiceChild;
  probe: (port: number) => Promise<ProbeAnswer>;
  record: () => ServiceRecord | null;
  isAlive: (pid: number) => boolean;
  wait: (milliseconds: number) => Promise<void>;
  onChange: (state: ServiceState) => void;
}

export interface ServiceControl {
  state: () => ServiceState;
  start: () => Promise<ServiceState>;
  stop: () => Promise<void>;
}

const POLL_MS = 250;
const START_POLLS = 240;
const STOP_POLLS = 40;

export function createServiceControl(options: ServiceControlOptions): ServiceControl {
  let state: ServiceState = 'stopped';
  let child: ServiceChild | null = null;
  let starting: Promise<ServiceState> | null = null;

  function become(next: ServiceState): ServiceState {
    if (state !== next) {
      state = next;
      options.onChange(next);
    }
    return next;
  }

  async function answersAsOurs(pid: number): Promise<boolean> {
    const record = options.record();
    return (
      record?.pid === pid &&
      record.port === options.port &&
      (await options.probe(options.port)) === 'service'
    );
  }

  async function adopted(): Promise<boolean> {
    const record = options.record();
    if (record?.port !== options.port || !options.isAlive(record.pid)) return false;
    return (await options.probe(options.port)) === 'service';
  }

  async function launch(): Promise<ServiceState> {
    if (await adopted()) return become('adopted');
    if ((await options.probe(options.port)) !== 'silent') return become('port_taken');
    become('starting');
    const launched = options.launch();
    child = launched;
    launched.onExit(() => {
      if (child !== launched) return;
      child = null;
      become(state === 'starting' ? 'failed' : 'stopped');
    });
    for (let poll = 0; poll < START_POLLS; poll += 1) {
      if (child !== launched) return state;
      if (await answersAsOurs(launched.pid)) return become('running');
      await options.wait(POLL_MS);
    }
    launched.kill('SIGTERM');
    child = null;
    return become('failed');
  }

  return {
    state: () => state,

    start() {
      if (state === 'running' || state === 'adopted') return Promise.resolve(state);
      starting ??= launch().finally(() => {
        starting = null;
      });
      return starting;
    },

    async stop() {
      const stopped = child;
      if (!stopped) return;
      const ending = { gone: false };
      stopped.onExit(() => {
        ending.gone = true;
      });
      stopped.kill('SIGTERM');
      for (let poll = 0; poll < STOP_POLLS && !ending.gone; poll += 1) {
        await options.wait(POLL_MS);
      }
      if (!ending.gone) stopped.kill('SIGKILL');
      child = null;
      become('stopped');
    },
  };
}
