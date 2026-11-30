import { ASSISTANT_TURN_REPORT_PREFIX } from '@crowd-control/protocol';
import { NOISE_FLOOR_DBFS } from '../core.ts';
import { type LiveLog, median } from './liveLog.ts';

export const SOUND_LEVEL = 10 ** (NOISE_FLOOR_DBFS / 20);

interface Envelope {
  type: string;
  payload: Record<string, unknown>;
}

interface StatusView {
  state: string;
  reason: string | null;
  muted: boolean;
  microphoneOpen: boolean;
  conversation?: string;
  window: { visible: boolean; mode: string; fullScreen: boolean; size: unknown };
}

interface CaptionView {
  role: string;
  text: string;
  outcome: string;
  cut: boolean;
}

interface ItemView {
  id: string;
  toolName: string;
  gateClass: string;
  summary: string;
}

interface TurnReport {
  isError: boolean;
  durationMs: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
  costUsd: number;
}

const ITEM_OUTCOMES: Record<string, string> = {
  'assistant.gate.expired': 'expired',
  'assistant.gate.executed': 'executed',
  'assistant.gate.refused': 'refused',
};

const FACE_EVENTS: ReadonlySet<string> = new Set([
  'assistant.status_changed',
  'assistant.caption',
  'assistant.project_voice_changed',
]);

function isEnvelope(value: unknown): value is Envelope {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as Envelope).type === 'string' &&
    typeof (value as Envelope).payload === 'object'
  );
}

export class ServiceFollower {
  private readonly items = new Map<string, ItemView>();
  private readonly firstSentenceDelays: number[] = [];
  private readonly reports: TurnReport[] = [];
  private readonly itemCounts = { proposed: 0, answered: 0, expired: 0, executed: 0, refused: 0 };
  private thinkingSince: number | null = null;
  private lastStatus: StatusView | null = null;
  private frontFolder: string | null = null;
  private readonly statusOfFolder = new Map<string, StatusView>();
  private soundAt: number | null = null;
  private assistantSpokeAt: number | null = null;
  private loudestOutput = 0;
  private voiceStarted = false;

  constructor(
    private readonly log: LiveLog,
    private readonly now: () => number,
  ) {}

  private fromTheFront({ type, payload }: Envelope): boolean {
    const { folder } = payload;
    if (typeof folder !== 'string') return true;
    if (type === 'assistant.status_changed') {
      this.statusOfFolder.set(folder, payload.status as StatusView);
    }
    return folder === this.frontFolder;
  }

  private frontChanged(folder: unknown): void {
    this.frontFolder = typeof folder === 'string' ? folder : null;
    if (this.frontFolder === null) {
      this.statusOfFolder.clear();
      return;
    }
    const shown = this.statusOfFolder.get(this.frontFolder);
    if (shown !== undefined) this.statusChanged(shown);
  }

  get status(): StatusView | null {
    return this.lastStatus;
  }

  get voiceSettled(): boolean {
    return this.voiceStarted && this.lastStatus?.reason !== 'voice_starting';
  }

  get microphoneSilent(): boolean {
    return this.lastStatus?.reason === 'microphone_silent';
  }

  get soundHeard(): boolean {
    return this.soundAt !== null;
  }

  get maximumOutput(): number {
    return this.loudestOutput;
  }

  get assistantSpoke(): boolean {
    return this.assistantSpokeAt !== null;
  }

  event(value: unknown): void {
    if (!isEnvelope(value) || !value.type.startsWith('assistant.')) return;
    const { type, payload } = value;
    if (type === 'assistant.front_window_changed') {
      this.frontChanged(payload.folder);
      return;
    }
    if (FACE_EVENTS.has(type) && !this.fromTheFront(value)) return;
    switch (type) {
      case 'assistant.status_changed':
        this.statusChanged(payload.status as StatusView);
        return;
      case 'assistant.caption': {
        const caption = payload.caption as CaptionView;
        this.log.entry('caption', {
          role: caption.role,
          text: caption.text,
          outcome: caption.outcome,
          cut: caption.cut,
        });
        return;
      }
      case 'assistant.gate.proposed': {
        const item = payload.item as ItemView;
        this.items.set(item.id, item);
        this.itemCounts.proposed += 1;
        this.log.entry('item.held', {
          itemId: item.id,
          toolName: item.toolName,
          gateClass: item.gateClass,
          summary: item.summary,
        });
        return;
      }
      case 'assistant.gate.decided': {
        const itemId = payload.itemId as string;
        this.itemCounts.answered += 1;
        this.log.entry('item.answered', {
          itemId,
          summary: this.items.get(itemId)?.summary ?? null,
          decision: payload.decision,
          source: payload.source,
        });
        return;
      }
      default:
        this.otherEvent(type, payload);
    }
  }

  private otherEvent(type: string, payload: Record<string, unknown>): void {
    const outcome = ITEM_OUTCOMES[type];
    if (outcome === undefined) {
      this.log.entry('service.event', { type });
      return;
    }
    const itemId = typeof payload.itemId === 'string' ? payload.itemId : null;
    this.itemCounts[outcome as 'expired' | 'executed' | 'refused'] += 1;
    this.log.entry(`item.${outcome}`, {
      itemId,
      summary:
        itemId === null ? (payload.summary ?? null) : (this.items.get(itemId)?.summary ?? null),
      ...(typeof payload.reason === 'string' ? { reason: payload.reason } : {}),
    });
  }

  private statusChanged(status: StatusView): void {
    const previous = this.lastStatus;
    this.lastStatus = status;
    if (status.reason === 'voice_starting') this.voiceStarted = true;
    this.log.entry('status', {
      state: status.state,
      reason: status.reason,
      muted: status.muted,
      microphoneOpen: status.microphoneOpen,
      conversation: status.conversation ?? null,
      window: {
        visible: status.window.visible,
        mode: status.window.mode,
        fullScreen: status.window.fullScreen,
        size: status.window.size,
      },
    });
    if (status.state === 'thinking' && previous?.state !== 'thinking') {
      this.thinkingSince = this.now();
    }
    if (status.state === 'speaking' && previous?.state !== 'speaking') {
      this.assistantSpokeAt ??= this.now();
      if (this.thinkingSince !== null) {
        const delay = this.now() - this.thinkingSince;
        this.firstSentenceDelays.push(delay);
        this.log.entry('turn.firstSentence', { ms: delay });
      }
      this.thinkingSince = null;
    }
  }

  levels(value: unknown): void {
    const frame = value as { input?: unknown; output?: unknown };
    if (typeof frame.input !== 'number' || typeof frame.output !== 'number') return;
    this.log.levels(frame.input, frame.output);
    this.loudestOutput = Math.max(this.loudestOutput, frame.output);
    if (this.soundAt === null && frame.input > SOUND_LEVEL) {
      this.soundAt = this.now();
      this.log.entry('microphone.sound', { input: frame.input });
    }
  }

  stderr(line: string): void {
    if (!line.startsWith(ASSISTANT_TURN_REPORT_PREFIX)) {
      this.log.entry('service.log', { line });
      return;
    }
    const report = JSON.parse(line.slice(ASSISTANT_TURN_REPORT_PREFIX.length)) as TurnReport;
    this.reports.push(report);
    this.log.entry('turn.cost', { ...report });
  }

  summary(): Record<string, unknown> {
    const total = (pick: (report: TurnReport) => number) =>
      this.reports.reduce((sum, report) => sum + pick(report), 0);
    return {
      turns: this.firstSentenceDelays.length,
      medianFirstSentenceMs: median(this.firstSentenceDelays),
      items: { ...this.itemCounts },
      brainTurns: this.reports.length,
      tokens: {
        input: total((report) => report.inputTokens),
        output: total((report) => report.outputTokens),
        cacheRead: total((report) => report.cacheReadTokens),
        cacheCreation: total((report) => report.cacheCreationTokens),
      },
      costUsd: Math.round(total((report) => report.costUsd) * 1e6) / 1e6,
    };
  }
}
