import {
  assistantChangeNotice,
  assistantViewOf,
  effectiveAssistantSettings,
} from '@crowd-control/core';
import {
  type AssistantCaption,
  type AssistantSettings,
  type AssistantState,
  type AssistantStatus,
  type AssistantConversations,
  type AssistantView,
  type PendingRequestAction,
  speaksAloud,
  type TalkAction,
  wakePhrasesOf,
  WINDOW_ACTION_PARAMETER,
} from '@crowd-control/protocol';
import {
  Banner,
  Button,
  cx,
  FOCUS_RING,
  IconButton,
  AutoModeIcon,
  EffortIcon,
  ListeningIcon,
  ManualModeIcon,
  ModelIcon,
  MutedIcon,
  NotListeningIcon,
  ProblemIcon,
  PulseDot,
  SilenceIcon,
  Select,
  Slider,
  TextField,
  TouchScope,
  StopSpeakingIcon,
  TalkIcon,
  VoiceIcon,
  VoiceOffIcon,
  VolumeIcon,
  WakeIcon,
  WakeOffIcon,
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
import { useMutation } from '@tanstack/react-query';
import { ApiError } from '../../api/errors.ts';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { useDocumentTitle } from '../../lib/useDocumentTitle.ts';
import { messages } from '../../messages.ts';
import { useApiClient, usePanelStore } from '../../panelContext.ts';
import { useSaveSettings } from '../settings/useSaveSettings.ts';
import { HandedOverNotice, OpeningNotice, OpenInClaudeCodeButton } from './HandOver.tsx';
import { OscilloscopeLine } from './OscilloscopeLine.tsx';
import { THEME_LINE_COLOR } from './tokenColors.ts';
import { useSurface } from './useSurface.ts';
import { useAssistantLevels } from './useAssistantLevels.ts';
import {
  PendingAnnouncement,
  PendingRequest,
  PendingRequestInTheCircle,
} from './PendingRequest.tsx';
import { SpeechRateSlider } from './SpeechRateSlider.tsx';
import { useOpenInClaudeCode } from './useOpenInClaudeCode.ts';
import { VoiceChoice } from './VoiceChoice.tsx';
import { useReducedMotion } from './useReducedMotion.ts';
import {
  chosenConversationOf,
  NEW_CONVERSATION,
  NEW_PROJECT_CONVERSATION,
  projectValueOf,
  useAssistantConversations,
} from './useAssistantConversations.ts';
import { effortAccepted, useAssistantModels } from './useAssistantModels.ts';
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

const LINE_HEIGHT = 'h-36';
const CIRCLE_LINE_HEIGHT = 'h-[86%]';
const GLASS_TINT = 'bg-canvas/20';
const CONTROLS_BACKING = 'bg-canvas/70';
const LINE_HEIGHT_WITHOUT_STATUS_ROW = 'h-47';
const PRESSED = 'aria-pressed:text-accent';
type StatusText = 'shown' | 'hidden';
const STATUS_TEXT: StatusText = 'hidden';
const STATUS_TEXT_PARAMETER = 'statusText';
const WATERMARK_SHORTEST = 3;
const WATERMARK_LETTER = 0.68;
const WATERMARK_WIDTH = 68;
const WATERMARK_HEIGHT = 42;
const WATERMARK_LARGEST_PX = 96;
const DEFAULT_EFFORT = 'default';
const FADES_IN = 'transition-opacity duration-150 group-focus-within:opacity-100';
const MUTED = 'aria-pressed:text-attention-ink';
const CIRCLE_FADE = [
  '[--line-fade-solid:30%] [--line-fade-clear:72%]',
  '[&:has(canvas[data-sign=drawing])]:[--line-fade-solid:75%] [&:has(canvas[data-sign=drawing])]:[--line-fade-clear:100%]',
  '[mask-image:radial-gradient(closest-side,black_var(--line-fade-solid),transparent_var(--line-fade-clear))]',
  '[-webkit-mask-image:radial-gradient(closest-side,black_var(--line-fade-solid),transparent_var(--line-fade-clear))]',
  'transition-[--line-fade-solid,--line-fade-clear] duration-150 motion-reduce:transition-none',
].join(' ');
const RECORDING = 'aria-pressed:text-accent aria-pressed:ring-2 aria-pressed:ring-accent';

const LIVELY: ReadonlySet<AssistantState> = new Set(['listening', 'speaking', 'waiting']);

function statusTextOf(search: string): StatusText {
  const asked = new URLSearchParams(search).get(STATUS_TEXT_PARAMETER);
  return asked === 'shown' || asked === 'hidden' ? asked : STATUS_TEXT;
}

function StateLine({
  name,
  state,
  conversation,
  statusText,
  where = null,
  onGlass = false,
  className,
}: {
  name: string;
  state: AssistantState;
  conversation: AssistantStatus['conversation'];
  statusText: StatusText;
  where?: string | null;
  onGlass?: boolean;
  className?: string;
}) {
  const open = conversation === 'open' && state === 'idle';
  return (
    <p
      role="status"
      aria-live="polite"
      data-status-text={statusText}
      className={cx(
        statusText === 'shown' ? 'flex shrink-0 items-center gap-1.5' : 'sr-only',
        className ?? 'text-xs font-medium',
        onGlass ? 'text-ink' : STATE_TONES[state],
      )}
    >
      {LIVELY.has(state) || open ? (
        <PulseDot />
      ) : (
        <span aria-hidden="true" className="size-2 rounded-full bg-current" />
      )}
      <span className="sr-only">{`${name}:`}</span>{' '}
      {open ? words.conversationOpen : words.states[state]}
      {where === null ? null : <span className="sr-only">{`, ${where}`}</span>}
    </p>
  );
}

function Watermark({ name }: { name: string }) {
  const letters = Math.max(name.length, WATERMARK_SHORTEST);
  return (
    <span
      aria-hidden="true"
      data-watermark=""
      className="pointer-events-none absolute inset-0 grid place-items-center overflow-hidden font-black whitespace-nowrap text-ink/5 uppercase select-none"
      style={{
        fontSize: `min(calc(${String(WATERMARK_WIDTH)}cqw / ${String(letters * WATERMARK_LETTER)}), ${String(WATERMARK_HEIGHT)}cqh, ${String(WATERMARK_LARGEST_PX)}px)`,
        lineHeight: 1,
      }}
    >
      {name}
    </span>
  );
}

function ReopenHere({
  sessionId,
  onOpened,
}: {
  sessionId: string;
  onOpened: (opened: AssistantConversations['opened']) => void;
}) {
  const client = useApiClient();
  const reopen = useMutation({
    mutationFn: () => client.assistantReopenProjectConversation(sessionId),
    onSuccess: (answer) => {
      onOpened(answer.opened);
    },
  });
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs text-pretty text-ink-muted">{words.cannotTypeHere}</p>
        <Button
          size="sm"
          disabled={reopen.isPending}
          onClick={() => {
            reopen.mutate();
          }}
        >
          {words.reopenHere}
        </Button>
      </div>
      {reopen.isError ? (
        <p role="alert" className="text-xs text-pretty text-danger-ink">
          {reopen.error instanceof ApiError ? reopen.error.message : words.reopenFailed}
        </p>
      ) : null}
    </div>
  );
}

function folderName(path: string): string {
  return (
    path
      .split('/')
      .filter((part) => part !== '')
      .at(-1) ?? path
  );
}

function changeNoticeOf(view: AssistantView): string | null {
  const change = view.assistantChange;
  if (change === null) return null;
  if (view.captions.some((caption) => caption.at > change.at)) return null;
  return assistantChangeNotice(change.from, change.to);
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
  const notSent = caption.role === 'person' && caption.outcome === 'canceled';
  return (
    <li className="flex flex-col gap-0.5" data-role={caption.role}>
      <span className="text-xs font-medium text-ink-muted">
        {caption.role === 'person' ? words.you : name}
      </span>
      {caption.text === '' ? null : (
        <p
          className={cx(
            'text-sm text-pretty wrap-break-word',
            notSent && 'text-ink-muted line-through',
          )}
        >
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
        <p className="text-xs text-ink-muted">{notSent ? words.notSent : words.canceled}</p>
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
    openInTheLargerWindow: () => {
      send(() =>
        client.assistantShowWindow({
          visible: true,
          format: 'window',
          action: 'open_in_claude_code',
        }),
      );
    },
    pendingRequest: (action: PendingRequestAction) => {
      send(() => client.assistantPendingRequest(action));
    },
    write: (text: string, onSent: () => void) => {
      send(async () => {
        await client.assistantWrite(text);
        onSent();
      });
    },
  };
}

function useOpenAskedByTheWindow(compact: boolean, open: () => void) {
  const asked = useRef(false);
  useEffect(() => {
    if (compact || asked.current) return;
    const parameters = new URLSearchParams(window.location.search);
    if (parameters.get(WINDOW_ACTION_PARAMETER) !== 'open_in_claude_code') return;
    asked.current = true;
    parameters.delete(WINDOW_ACTION_PARAMETER);
    const query = parameters.toString();
    window.history.replaceState(
      null,
      '',
      `${window.location.pathname}${query === '' ? '' : `?${query}`}${window.location.hash}`,
    );
    open();
  }, [compact, open]);
}

function WriteBox({
  name,
  onWrite,
}: {
  name: string;
  onWrite: (text: string, onSent: () => void) => void;
}) {
  const [text, setText] = useState('');
  return (
    <TextField
      size="sm"
      labelHidden
      label={words.writeLabel(name)}
      placeholder={words.writePlaceholder}
      enterKeyHint="send"
      autoComplete="off"
      value={text}
      onChange={(event) => {
        setText(event.target.value);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          setText('');
          return;
        }
        if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
        event.preventDefault();
        const asked = text.trim();
        if (asked === '') return;
        onWrite(asked, () => {
          setText((current) => (current.trim() === asked ? '' : current));
        });
      }}
    />
  );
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
      <div className="flex items-end gap-2">
        <Slider
          size="sm"
          className="min-w-0 flex-1"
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
        <IconButton
          label={words.voiceOn}
          tooltip={words.voiceOnDescription}
          size="sm"
          className={PRESSED}
          aria-pressed={settings.voiceOn}
          disabled={saving}
          onClick={() => {
            save({ voiceOn: !settings.voiceOn });
          }}
        >
          {settings.voiceOn ? <VoiceIcon /> : <VoiceOffIcon />}
        </IconButton>
      </div>
      <SpeechRateSlider
        rate={settings.speechRate}
        saving={saving}
        onSave={(speechRate) => {
          save({ speechRate });
        }}
      />
    </div>
  );
}

export function AssistantPage() {
  const view = usePanelStore((state) => assistantViewOf(state.workspace));
  const settings = usePanelStore((state) => effectiveAssistantSettings(state.workspace));
  const surface = useSurface();
  const levels = useAssistantLevels();
  const reducedMotion = useReducedMotion();
  const saver = useSaveSettings();
  const actions = useAssistantActions();
  const handOver = useOpenInClaudeCode();
  const holding = useRef(false);
  const volumeId = useId();
  const [volumeOpen, setVolumeOpen] = useState(false);
  const [pointerInside, setPointerInside] = useState(false);
  const models = useAssistantModels();
  const lastAnswer = view.captions.findLast((each) => each.role === 'assistant');
  const { conversations, choose } = useAssistantConversations(lastAnswer?.id ?? '');
  const currentModel = models.find((model) => model.id === settings.model);
  const modelLabel = currentModel?.label ?? settings.model;
  const effortShown = effortAccepted(currentModel, settings.effort) ? settings.effort : null;
  const effortName = (effort: string | null) => words.efforts[effort ?? 'default'] ?? effort ?? '';
  const [heard, setHeard] = useState('');
  const shown = useRef({ autonomy: settings.autonomy, model: modelLabel, effort: effortShown });
  useEffect(() => {
    const before = shown.current;
    shown.current = { autonomy: settings.autonomy, model: modelLabel, effort: effortShown };
    if (before.autonomy !== settings.autonomy) {
      setHeard(words.modeChanged(settings.autonomy === 'auto'));
    } else if (before.model !== modelLabel) {
      setHeard(words.modelChanged(modelLabel));
    } else if (before.effort !== effortShown) {
      setHeard(words.effortChanged(words.efforts[effortShown ?? 'default'] ?? ''));
    }
  }, [settings.autonomy, modelLabel, effortShown]);
  const { status } = view;
  const blocked = status.muted || status.reason !== null;
  const compact = surface === 'widget-compact';
  const inTab = surface === 'tab';
  useOpenAskedByTheWindow(compact, () => {
    if (status.handedOverTo === null) handOver.open();
    else handOver.showCommand(status.handedOverTo);
  });
  const statusText = statusTextOf(window.location.search);
  const changeNotice = changeNoticeOf(view);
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

  const line = (
    <OscilloscopeLine
      state={status.state}
      conversation={status.conversation}
      levels={levels}
      reducedMotion={reducedMotion}
      lineColor={settings.color ?? THEME_LINE_COLOR}
    />
  );
  const talkButton = (
    <IconButton
      label={words.talk}
      tooltip={words.talkHint}
      size="sm"
      className={cx('touch-none select-none', RECORDING)}
      aria-pressed={status.talk !== 'none'}
      disabled={blocked}
      onPointerDown={press}
      onPointerUp={release}
      onPointerCancel={release}
      onClick={(event) => {
        if (event.detail === 0) actions.talk('tap');
      }}
    >
      <TalkIcon />
    </IconButton>
  );
  const muteButton = (
    <IconButton
      label={words.mute}
      tooltip={words.muteHint(status.muted)}
      size="sm"
      className={MUTED}
      aria-pressed={status.muted}
      disabled={status.reason !== null}
      onClick={() => {
        actions.mute(!status.muted);
      }}
    >
      {status.muted ? <NotListeningIcon /> : <ListeningIcon />}
    </IconButton>
  );
  const auto = settings.autonomy === 'auto';
  const modeButton = (
    <IconButton
      label={words.modeLabel(auto)}
      tooltip={words.modeHint(auto)}
      size="sm"
      className={PRESSED}
      aria-pressed={auto}
      disabled={saver.saving}
      onClick={() => {
        save({ autonomy: auto ? 'manual' : 'auto' });
      }}
    >
      {auto ? <AutoModeIcon /> : <ManualModeIcon />}
    </IconButton>
  );
  const modeAnnouncement = (
    <span className="sr-only" aria-live="polite">
      {heard}
    </span>
  );
  const effortChoices: (string | null)[] = [null, ...(currentModel?.effortLevels ?? [])];
  const nextModel =
    models[(models.findIndex((model) => model.id === settings.model) + 1) % models.length];
  const nextEffort =
    effortChoices[(effortChoices.indexOf(effortShown) + 1) % effortChoices.length] ?? null;
  const effortTooltip =
    currentModel?.effortLevels.length === 0
      ? words.noEffort(modelLabel)
      : `${words.effortHint(effortName(effortShown), effortName(nextEffort))}${
          effortShown === settings.effort ? '' : ` ${words.effortNotAccepted(modelLabel)}`
        }`;
  const modelCycle = (
    <IconButton
      label={words.modelControl(modelLabel)}
      tooltip={words.modelHint(modelLabel, nextModel?.label ?? modelLabel)}
      size="sm"
      disabled={saver.saving}
      onClick={() => {
        if (nextModel !== undefined) save({ model: nextModel.id });
      }}
    >
      <ModelIcon />
    </IconButton>
  );
  const effortCycle = (
    <IconButton
      label={words.effortControl(effortName(effortShown))}
      tooltip={effortTooltip}
      size="sm"
      disabled={saver.saving || effortChoices.length < 2}
      onClick={() => {
        save({ effort: nextEffort as AssistantSettings['effort'] });
      }}
    >
      <EffortIcon />
    </IconButton>
  );
  const modelAndEffort = (
    <div className="flex flex-wrap items-center gap-1">
      <Select
        label={words.modelLabel}
        labelHidden
        size="sm"
        value={settings.model}
        disabled={saver.saving}
        options={[
          ...models.map((model) => ({ value: model.id, label: model.label })),
          ...(currentModel === undefined ? [{ value: settings.model, label: settings.model }] : []),
        ]}
        onValueChange={(model) => {
          save({ model });
        }}
      />
      <Select
        label={words.effortLabel}
        labelHidden
        size="sm"
        value={effortShown ?? DEFAULT_EFFORT}
        disabled={saver.saving || effortChoices.length < 2}
        options={effortChoices.map((effort) => ({
          value: effort ?? DEFAULT_EFFORT,
          label: effortName(effort),
        }))}
        onValueChange={(effort) => {
          save({
            effort: (effort === DEFAULT_EFFORT ? null : effort) as AssistantSettings['effort'],
          });
        }}
      />
      <VoiceChoice
        name={settings.name}
        current={settings.voice}
        saving={saver.saving}
        onChoose={(voice) => {
          save({ voice });
        }}
      />
    </div>
  );
  const attachedProject = status.projectConversation;
  const projectName = folderName(attachedProject?.folder ?? conversations?.project?.folder ?? '');
  const whereTheVoiceIs =
    attachedProject === null
      ? null
      : words.onProjectConversation(
          projectName,
          attachedProject.title ?? words.newProjectConversation,
        );
  const pending = status.pendingRequest;
  const pendingDestination = words.pendingTo(projectName, attachedProject?.title ?? null);
  const sendPending = () => {
    actions.pendingRequest('send');
  };
  const cancelPending = () => {
    actions.pendingRequest('cancel');
  };
  const chosenConversation =
    conversations === null
      ? null
      : attachedProject === null
        ? chosenConversationOf(conversations)
        : projectValueOf(attachedProject.sessionId);
  const projectSessions = conversations?.project?.sessions ?? [];
  const conversationOptions =
    conversations === null || chosenConversation === null
      ? []
      : [
          {
            value: NEW_CONVERSATION,
            label: words.newConversation,
            group: words.assistantConversations,
          },
          ...conversations.conversations.map((each) => ({
            value: each.sessionId,
            label: words.conversationFrom(each.startedAt),
            group: words.assistantConversations,
          })),
          ...(conversations.project === undefined
            ? []
            : [
                {
                  value: NEW_PROJECT_CONVERSATION,
                  label: words.newProjectConversation,
                  group: words.projectPlaces.vscode(projectName),
                },
                ...(['vscode', 'elsewhere', 'history'] as const).flatMap((place) =>
                  projectSessions
                    .filter((each) => each.place === place)
                    .map((each) => ({
                      value: projectValueOf(each.sessionId),
                      label: words.projectSession(
                        projectName,
                        each.title ?? words.conversationFrom(each.lastActivityAt),
                      ),
                      group: words.projectPlaces[place](projectName),
                    })),
                ),
              ]),
        ];
  const conversationChoice =
    chosenConversation === null ? null : (
      <div className="flex flex-col gap-1">
        <Select
          label={words.conversationLabel}
          labelHidden
          size="sm"
          value={chosenConversation}
          disabled={choose.isPending || status.handedOverTo !== null}
          options={[
            ...conversationOptions,
            ...(conversationOptions.some((option) => option.value === chosenConversation)
              ? []
              : [{ value: chosenConversation, label: words.olderConversation }]),
          ]}
          onValueChange={(value) => {
            choose.mutate(value, {
              onSuccess: (answer) => {
                handOver.showOpened(answer.opened);
              },
            });
          }}
        />
        {attachedProject?.canType === false && attachedProject.sessionId !== null ? (
          <ReopenHere
            sessionId={attachedProject.sessionId}
            onOpened={(opened) => {
              handOver.showOpened(opened);
            }}
          />
        ) : null}
      </div>
    );
  const failures = (
    <>
      {actions.failure === null ? null : (
        <FailureNotice summary={words.actionFailed} error={actions.failure} />
      )}
      {saver.failed ? (
        <FailureNotice summary={messages.settings.saveFailed} error={saver.error} />
      ) : null}
    </>
  );

  const stateLine = (
    <StateLine
      name={settings.name}
      state={status.state}
      conversation={status.conversation}
      statusText={statusText}
      where={whereTheVoiceIs}
      className="min-w-0 truncate text-base font-semibold tracking-title"
    />
  );
  const openInClaudeCodeButton = (
    <OpenInClaudeCodeButton
      onOpen={() => {
        handOver.open();
      }}
      disabled={status.handedOverTo !== null}
      waiting={handOver.opening.kind === 'opening'}
    />
  );
  const cornerControls = (
    <div className="flex items-center gap-2">
      <span className={cx(FADES_IN, pointerInside ? 'opacity-100' : 'opacity-0')}>
        {openInClaudeCodeButton}
      </span>
    </div>
  );

  if (compact) {
    return (
      <TouchScope growth="none">
        <div className="grid h-full place-items-center">
          <div
            data-window-drag=""
            data-pointer-inside={pointerInside ? 'true' : 'false'}
            onPointerEnter={() => {
              setPointerInside(true);
            }}
            onPointerLeave={() => {
              setPointerInside(false);
            }}
            className={`group relative grid size-[min(100vw,100vh)] place-items-center overflow-hidden rounded-full ${GLASS_TINT}`}
          >
            <div
              className={cx(
                'pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 [container-type:size]',
                CIRCLE_LINE_HEIGHT,
              )}
            >
              {settings.nameWatermark ? <Watermark name={settings.name} /> : null}
              <div className={cx('absolute inset-0', CIRCLE_FADE)}>{line}</div>
            </div>
            <h1 className="sr-only">{settings.name}</h1>
            <div
              data-status-place=""
              className={cx(
                'absolute top-[18%] flex max-w-[70%] items-center gap-1 transition-opacity duration-150 group-focus-within:opacity-0',
                pointerInside && 'opacity-0',
              )}
            >
              <StateLine
                name={settings.name}
                state={status.state}
                conversation={status.conversation}
                statusText={statusText}
                where={whereTheVoiceIs}
                onGlass
                className="truncate text-sm font-semibold"
              />
            </div>
            {pending === null ? (
              <>
                <div
                  data-window-no-drag=""
                  data-controls-top=""
                  className={cx(
                    'absolute top-[16%] flex items-center gap-0.5 rounded-full transition-opacity duration-150 group-focus-within:opacity-100',
                    CONTROLS_BACKING,
                    pointerInside ? 'opacity-100' : 'opacity-0',
                  )}
                >
                  {modelCycle}
                  {effortCycle}
                  <OpenInClaudeCodeButton
                    onOpen={() => {
                      handOver.open(actions.openInTheLargerWindow);
                    }}
                    disabled={status.handedOverTo !== null}
                    waiting={handOver.opening.kind === 'opening'}
                    tooltip={status.handedOverTo === null ? undefined : words.handedOver}
                  />
                </div>
                <div
                  data-window-no-drag=""
                  data-controls=""
                  className={cx(
                    'absolute bottom-[18%] flex items-center gap-0.5 rounded-full transition-opacity duration-150 group-focus-within:opacity-100',
                    CONTROLS_BACKING,
                    pointerInside ? 'opacity-100' : 'opacity-0',
                  )}
                >
                  {talkButton}
                  {muteButton}
                  {modeButton}
                </div>
              </>
            ) : (
              <PendingRequestInTheCircle
                pending={pending}
                destination={pendingDestination}
                delayMs={settings.projectRequestDelayMs}
                reducedMotion={reducedMotion}
                onSend={sendPending}
                onCancel={cancelPending}
              />
            )}
            <PendingAnnouncement pending={pending} destination={pendingDestination} />
            {modeAnnouncement}
          </div>
        </div>
      </TouchScope>
    );
  }

  const controlsShown = inTab || pointerInside ? 'opacity-100' : 'opacity-0';

  return (
    <TouchScope growth="coarse">
      <div
        {...(surface === 'widget-full' ? { 'data-window-drag': '' } : {})}
        onPointerEnter={() => {
          setPointerInside(true);
        }}
        onPointerLeave={() => {
          setPointerInside(false);
        }}
        className="group h-full overflow-y-auto"
      >
        <div
          className={cx(
            'mx-auto flex h-full flex-col gap-3 px-3 py-3',
            surface === 'widget-full' ? 'max-w-3xl' : 'min-h-104 max-w-xl',
          )}
        >
          <h1 className="sr-only">{settings.name}</h1>
          {statusText === 'shown' ? (
            <header className="flex items-center justify-between gap-3">
              {stateLine}
              {inTab ? null : cornerControls}
            </header>
          ) : (
            stateLine
          )}
          <div
            data-face=""
            className={cx(
              'relative shrink-0 overflow-hidden [container-type:size]',
              !inTab && 'rounded-xl bg-surface',
              statusText === 'shown' ? LINE_HEIGHT : LINE_HEIGHT_WITHOUT_STATUS_ROW,
            )}
          >
            {settings.nameWatermark ? <Watermark name={settings.name} /> : null}
            <div className="absolute inset-0">{line}</div>
            {statusText === 'shown' || inTab ? null : (
              <div className="absolute top-2 right-2">{cornerControls}</div>
            )}
          </div>
          {pending === null ? null : (
            <PendingRequest
              pending={pending}
              destination={pendingDestination}
              delayMs={settings.projectRequestDelayMs}
              reducedMotion={reducedMotion}
              onSend={sendPending}
              onCancel={cancelPending}
            />
          )}
          <PendingAnnouncement pending={pending} destination={pendingDestination} />
          {changeNotice === null ? null : (
            <Banner tone="accent" icon={<WarningIcon />}>
              {changeNotice}
            </Banner>
          )}
          <Notices status={status} wakeByVoice={settings.wakeByVoice} />
          <OpeningNotice opening={handOver.opening} />
          <div
            data-controls=""
            className={cx(
              'flex flex-wrap items-center justify-center gap-1',
              FADES_IN,
              controlsShown,
            )}
          >
            {talkButton}
            {muteButton}
            <IconButton
              label={words.stop}
              tooltip={words.stopHint}
              size="sm"
              disabled={status.state !== 'speaking'}
              onClick={actions.stop}
            >
              <StopSpeakingIcon />
            </IconButton>
            <IconButton
              label={words.volumeButton}
              tooltip={words.volumeHint(!silent, Math.round(settings.speechVolume * WHOLE))}
              size="sm"
              className="aria-expanded:text-accent"
              aria-expanded={volumeOpen}
              aria-controls={volumeId}
              onClick={() => {
                setVolumeOpen((open) => !open);
              }}
            >
              {silent ? <SilenceIcon /> : <VolumeIcon />}
            </IconButton>
            <IconButton
              label={words.wakeByVoice}
              tooltip={words.wakeByVoiceDescription(wakePhrasesOf(settings)[0] ?? settings.name)}
              size="sm"
              className={PRESSED}
              aria-pressed={settings.wakeByVoice}
              disabled={saver.saving}
              onClick={() => {
                save({ wakeByVoice: !settings.wakeByVoice });
              }}
            >
              {settings.wakeByVoice ? <WakeIcon /> : <WakeOffIcon />}
            </IconButton>
            {modeButton}
            {inTab ? openInClaudeCodeButton : null}
            {modelAndEffort}
          </div>
          <div data-write="" className={cx('flex flex-col gap-2', FADES_IN, controlsShown)}>
            {conversationChoice}
            <WriteBox name={settings.name} onWrite={actions.write} />
          </div>
          {modeAnnouncement}
          {volumeOpen ? (
            <div className={cx(FADES_IN, controlsShown)}>
              <VolumePanel id={volumeId} settings={settings} saving={saver.saving} save={save} />
            </div>
          ) : null}
          {status.muted || silent ? (
            <p className="text-xs text-pretty text-ink-muted">
              {status.muted ? words.mutedHint : words.voiceOff}
            </p>
          ) : null}
          <WaitingItems items={view.items} />
          {failures}
          {inTab ? null : <Captions captions={view.captions} name={settings.name} />}
        </div>
      </div>
    </TouchScope>
  );
}
