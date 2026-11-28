import { assistantViewOf } from '@crowd-control/core';
import {
  type AssistantCaption,
  type AssistantSettings,
  type AssistantState,
  type AssistantStatus,
  assistantSettingsOf,
  speaksAloud,
  type TalkAction,
  wakePhrasesOf,
} from '@crowd-control/protocol';
import {
  Banner,
  Button,
  cx,
  FOCUS_RING,
  IconButton,
  MutedIcon,
  ProblemIcon,
  PulseDot,
  SilenceIcon,
  Slider,
  Switch,
  TalkIcon,
  VolumeIcon,
  WarningIcon,
} from '@crowd-control/ui';
import {
  type PointerEvent,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { useDocumentTitle } from '../../lib/useDocumentTitle.ts';
import { messages } from '../../messages.ts';
import { useApiClient, usePanelStore } from '../../panelContext.ts';
import { useSaveSettings } from '../settings/useSaveSettings.ts';
import { HandedOverNotice, OpeningNotice, OpenInClaudeCodeButton } from './HandOver.tsx';
import { OscilloscopeLine } from './OscilloscopeLine.tsx';
import { type Surface, useSurface } from './useSurface.ts';
import { useAssistantLevels } from './useAssistantLevels.ts';
import { useOpenInClaudeCode } from './useOpenInClaudeCode.ts';
import { useReducedMotion } from './useReducedMotion.ts';
import { WaitingItems } from './WaitingItems.tsx';

const words = messages.assistant;
const WHOLE = 100;

const STATE_TONES: Record<AssistantState, string> = {
  idle: 'text-ink-muted',
  listening: 'text-accent-ink',
  thinking: 'text-accent-ink',
  speaking: 'text-accent-ink',
  waiting: 'text-attention-ink',
  muted: 'text-ink-muted',
  handed_over: 'text-accent-ink',
  unavailable: 'text-ink-muted',
};

const LINE_HEIGHTS: Record<Surface, string> = {
  panel: 'h-36',
  'widget-compact': 'h-24',
  'widget-full': 'h-72',
};

const LIVELY: ReadonlySet<AssistantState> = new Set(['listening', 'speaking', 'waiting']);

function StateLine({ name, state }: { name: string; state: AssistantState }) {
  return (
    <p
      role="status"
      aria-live="polite"
      className={cx('flex shrink-0 items-center gap-1.5 text-xs font-medium', STATE_TONES[state])}
    >
      {LIVELY.has(state) ? (
        <PulseDot />
      ) : (
        <span aria-hidden="true" className="size-2 rounded-full bg-current" />
      )}
      <span className="sr-only">{`${name}:`}</span> {words.states[state]}
    </p>
  );
}

function Notices({ status, wakeByVoice }: { status: AssistantStatus; wakeByVoice: boolean }) {
  const persona = usePanelStore((state) => assistantViewOf(state.workspace).persona);
  const notices: ReactNode[] = [];
  if (status.reason !== null) {
    notices.push(
      <Banner key="unavailable" tone="neutral" icon={<WarningIcon />}>
        {words.unavailable[status.reason]}
      </Banner>,
    );
  }
  if (status.handedOverTo !== null) {
    notices.push(<HandedOverNotice key="handed" terminalId={status.handedOverTo} />);
  }
  if (persona?.problem) {
    notices.push(
      <Banner key="persona" tone="attention" role="alert" icon={<ProblemIcon />}>
        {words.personaProblem(
          words.personaLine(persona.problem.line),
          words.personaProblems[persona.problem.problem],
        )}
      </Banner>,
    );
  }
  if (status.microphoneTakenBy !== null) {
    notices.push(
      <Banner key="taken" tone="neutral" icon={<MutedIcon />}>
        {words.microphoneTaken(status.microphoneTakenBy)}
      </Banner>,
    );
  }
  if (wakeByVoice && status.outsideListeningHours) {
    notices.push(
      <Banner key="hours" tone="neutral" icon={<MutedIcon />}>
        {words.outsideHours}
      </Banner>,
    );
  }
  return <>{notices}</>;
}

function CaptionLine({ caption, name }: { caption: AssistantCaption; name: string }) {
  const said = caption.text.slice(0, caption.voiced);
  const rest = caption.text.slice(caption.voiced);
  const voiceCut = caption.role === 'assistant' && caption.cut;
  return (
    <li className="flex flex-col gap-0.5" data-role={caption.role}>
      <span className="text-xs font-medium text-ink-muted">
        {caption.role === 'person' ? words.you : name}
      </span>
      {caption.text === '' ? null : (
        <p className="text-sm text-pretty wrap-break-word">
          {voiceCut ? (
            <>
              {said}
              <span className="text-ink-muted">{rest}</span>
            </>
          ) : (
            caption.text
          )}
        </p>
      )}
      {voiceCut ? <p className="text-xs text-ink-muted">{words.cutHere}</p> : null}
      {caption.outcome === 'failed' ? (
        <p className="text-xs text-danger-ink">{words.failed}</p>
      ) : null}
      {caption.outcome === 'canceled' ? (
        <p className="text-xs text-ink-muted">{words.canceled}</p>
      ) : null}
    </li>
  );
}

function Captions({ captions, name }: { captions: AssistantCaption[]; name: string }) {
  const list = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const element = list.current;
    if (element !== null) element.scrollTop = element.scrollHeight;
  }, [captions]);
  return (
    <section
      ref={list}
      aria-label={words.captionLabel}
      tabIndex={0}
      className={cx(
        'min-h-24 flex-1 basis-0 overflow-y-auto border-t border-line pt-3',
        FOCUS_RING,
      )}
    >
      {captions.length === 0 ? (
        <p className="text-sm text-ink-muted">{words.nothingYet}</p>
      ) : (
        <ol className="flex flex-col gap-3">
          {captions.map((caption) => (
            <CaptionLine key={caption.id} caption={caption} name={name} />
          ))}
        </ol>
      )}
    </section>
  );
}

function useAssistantActions() {
  const client = useApiClient();
  const queue = useRef<Promise<void>>(Promise.resolve());
  const [failure, setFailure] = useState<unknown>(null);
  const send = (call: () => Promise<unknown>) => {
    queue.current = queue.current.then(call).then(
      () => {
        setFailure(null);
      },
      (error: unknown) => {
        setFailure(error);
      },
    );
  };
  return {
    failure,
    talk: (action: TalkAction) => {
      send(() => client.assistantTalk(action));
    },
    mute: (muted: boolean) => {
      send(() => client.assistantMute(muted));
    },
    stop: () => {
      send(() => client.assistantStop());
    },
  };
}

function VolumePanel({
  id,
  settings,
  saving,
  save,
}: {
  id: string;
  settings: AssistantSettings;
  saving: boolean;
  save: (patch: Partial<AssistantSettings>) => void;
}) {
  const [moving, setMoving] = useState<number | null>(null);
  const percent = Math.round((moving ?? settings.speechVolume) * WHOLE);
  return (
    <div id={id} className="flex flex-col gap-3 rounded-lg bg-surface px-3 py-3">
      <Slider
        label={words.volume}
        value={percent}
        valueText={words.percent(percent)}
        disabled={saving}
        onValueChange={(value) => {
          setMoving(value / WHOLE);
        }}
        onValueCommit={(value) => {
          setMoving(null);
          save({ speechVolume: value / WHOLE });
        }}
      />
      <Switch
        label={words.voiceOn}
        description={words.voiceOnDescription}
        checked={settings.voiceOn}
        disabled={saving}
        onCheckedChange={(voiceOn) => {
          save({ voiceOn });
        }}
      />
    </div>
  );
}

export function AssistantPage() {
  const view = usePanelStore((state) => assistantViewOf(state.workspace));
  const settings = usePanelStore((state) => assistantSettingsOf(state.workspace.settings));
  const surface = useSurface();
  const levels = useAssistantLevels();
  const reducedMotion = useReducedMotion();
  const saver = useSaveSettings();
  const actions = useAssistantActions();
  const handOver = useOpenInClaudeCode();
  const holding = useRef(false);
  const volumeId = useId();
  const [volumeOpen, setVolumeOpen] = useState(false);
  const [captionOpen, setCaptionOpen] = useState(false);
  const { status } = view;
  const blocked = status.muted || status.reason !== null || status.handedOverTo !== null;
  const compact = surface === 'widget-compact';
  const silent = !speaksAloud(settings);
  const save = (assistant: Partial<AssistantSettings>) => {
    saver.save({ assistant });
  };
  useDocumentTitle(settings.name);

  useEffect(() => {
    if (blocked) holding.current = false;
  }, [blocked]);

  const press = (event: PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0 || blocked) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    holding.current = true;
    actions.talk('press');
  };
  const release = () => {
    if (!holding.current) return;
    holding.current = false;
    actions.talk('release');
  };

  return (
    <div className={cx('h-full', compact ? 'overflow-hidden' : 'overflow-y-auto')}>
      <div
        className={cx(
          'mx-auto flex h-full flex-col gap-3 px-3 py-3',
          compact ? 'max-w-sm' : surface === 'widget-full' ? 'max-w-3xl' : 'min-h-104 max-w-xl',
        )}
      >
        <header
          className={cx(
            'flex items-center justify-between gap-3',
            compact && 'rounded-lg bg-canvas/80 px-2.5 py-1',
          )}
        >
          <h1 className="min-w-0 truncate text-base font-semibold tracking-title">
            {settings.name}
          </h1>
          <div className="flex items-center gap-2">
            <StateLine name={settings.name} state={status.state} />
            {compact ? null : (
              <OpenInClaudeCodeButton
                onOpen={handOver.open}
                disabled={handOver.opening.kind === 'opening' || status.handedOverTo !== null}
              />
            )}
          </div>
        </header>
        <div
          className={cx(
            'relative shrink-0 overflow-hidden rounded-xl',
            LINE_HEIGHTS[surface],
            compact ? 'bg-transparent' : 'bg-surface',
          )}
        >
          <OscilloscopeLine state={status.state} levels={levels} reducedMotion={reducedMotion} />
        </div>
        {compact ? null : <Notices status={status} wakeByVoice={settings.wakeByVoice} />}
        {compact ? null : <OpeningNotice opening={handOver.opening} />}
        <div className="flex items-center gap-2">
          <Button
            variant="primary"
            className="min-w-0 flex-1 touch-none select-none aria-pressed:bg-accent-hover"
            aria-pressed={status.talk !== 'none'}
            disabled={blocked}
            onPointerDown={press}
            onPointerUp={release}
            onPointerCancel={release}
            onClick={(event) => {
              if (event.detail === 0) actions.talk('tap');
            }}
          >
            <TalkIcon size="button" />
            {words.talk}
          </Button>
          <IconButton
            label={words.mute}
            variant="outline"
            className="aria-pressed:bg-raised"
            aria-pressed={status.muted}
            disabled={status.reason !== null}
            onClick={() => {
              actions.mute(!status.muted);
            }}
          >
            <MutedIcon />
          </IconButton>
          {compact ? null : (
            <>
              <IconButton
                label={words.stop}
                variant="outline"
                disabled={status.state !== 'speaking'}
                onClick={actions.stop}
              >
                <SilenceIcon />
              </IconButton>
              <IconButton
                label={words.volumeButton}
                variant="outline"
                className="aria-expanded:bg-raised"
                aria-expanded={volumeOpen}
                aria-controls={volumeId}
                onClick={() => {
                  setVolumeOpen((open) => !open);
                }}
              >
                <VolumeIcon />
              </IconButton>
            </>
          )}
        </div>
        {volumeOpen && !compact ? (
          <VolumePanel id={volumeId} settings={settings} saving={saver.saving} save={save} />
        ) : null}
        {compact ? null : (
          <p className="text-xs text-pretty text-ink-muted">
            {status.muted ? words.mutedHint : silent ? words.voiceOff : words.talkHint}
          </p>
        )}
        {compact ? null : (
          <Switch
            label={words.wakeByVoice}
            description={words.wakeByVoiceDescription(wakePhrasesOf(settings)[0] ?? settings.name)}
            checked={settings.wakeByVoice}
            disabled={saver.saving}
            onCheckedChange={(wakeByVoice) => {
              save({ wakeByVoice });
            }}
          />
        )}
        {compact ? null : <WaitingItems items={view.items} />}
        {actions.failure === null ? null : (
          <FailureNotice summary={words.actionFailed} error={actions.failure} />
        )}
        {saver.failed ? (
          <FailureNotice summary={messages.settings.saveFailed} error={saver.error} />
        ) : null}
        {compact ? (
          <Button
            size="sm"
            variant="ghost"
            aria-expanded={captionOpen}
            onClick={() => {
              setCaptionOpen((open) => !open);
            }}
          >
            {captionOpen ? words.hideCaption : words.showCaption}
          </Button>
        ) : null}
        {!compact || captionOpen ? (
          <Captions captions={view.captions} name={settings.name} />
        ) : null}
      </div>
    </div>
  );
}
