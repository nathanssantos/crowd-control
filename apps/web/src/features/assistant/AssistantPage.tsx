import {
  assistantViewOf,
  assistantViewOfWindow,
  effectiveAssistantSettings,
} from '@crowd-control/core';
import {
  type AssistantAudioDevices,
  type AssistantSettings,
  type AssistantState,
  type AssistantStatus,
  type AssistantView,
  type PendingRequestAction,
  type ProjectOptionsBody,
  speaksAloud,
  type TalkAction,
  wakePhrasesOf,
  WINDOW_ACTION_PARAMETER,
} from '@crowd-control/protocol';
import {
  Banner,
  cx,
  IconButton,
  type IconButtonSize,
  CallIcon,
  CallOpenIcon,
  ChevronIcon,
  EffortIcon,
  ListeningIcon,
  ModelIcon,
  MutedIcon,
  NotListeningIcon,
  ProblemIcon,
  ReviewBeforeSendingIcon,
  PulseDot,
  SilenceIcon,
  Select,
  Slider,
  TouchScope,
  StopSpeakingIcon,
  VolumeIcon,
  WarningIcon,
} from '@crowd-control/ui';
import {
  type PointerEvent,
  type ReactNode,
  type RefCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { FailureNotice } from '../../components/FailureNotice.tsx';
import { useDocumentTitle } from '../../lib/useDocumentTitle.ts';
import { messages } from '../../messages.ts';
import { useApiClient, usePanelStore } from '../../panelContext.ts';
import {
  type SaveOptions,
  useSaveSettings,
  withChosenAssistant,
} from '../settings/useSaveSettings.ts';
import { OpeningNotice, OpenInClaudeCodeButton } from './HandOver.tsx';
import { OscilloscopeLine } from './OscilloscopeLine.tsx';
import { THEME_LINE_COLOR } from './tokenColors.ts';
import { type Surface, useSurface } from './useSurface.ts';
import { useAssistantLevels } from './useAssistantLevels.ts';
import { useCircleControlSize } from './useCircleControlSize.ts';
import { type ImageAttachments, useImageAttachments } from './useImageAttachments.ts';
import { AttachedImagesInTheCircle, AttachedImagesRow } from './AttachedImages.tsx';
import { usePastedImages } from './usePastedImages.ts';
import {
  CIRCLE_BOTTOM_ROW,
  CIRCLE_ROW,
  type CircleRowPlace,
  ICON_HALO,
  tooltipPropsOf,
} from './circleRow.ts';
import { useMeasuredHeight } from './useMeasuredHeight.ts';
import { faceFolderOf } from './faceFolder.ts';
import {
  fullWindowFaceSmallestSideOf,
  fullWindowFaceStyle,
  type StatusText,
} from './fullWindowFace.ts';
import {
  PendingAnnouncement,
  PendingRequest,
  PendingRequestInTheCircle,
} from './PendingRequest.tsx';
import { SpeechRateSlider } from './SpeechRateSlider.tsx';
import { useOpenInClaudeCode } from './useOpenInClaudeCode.ts';
import { VoiceChoice } from './VoiceChoice.tsx';
import { useReducedMotion } from './useReducedMotion.ts';
import { useAssistantModels } from './useAssistantModels.ts';
import { AudioDeviceSelects } from './AudioDeviceSelects.tsx';
import {
  type AttachedConversation,
  type OptionsChoice,
  optionsChoiceOf,
} from './conversationOptions.ts';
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
const GLASS_TINT = 'bg-canvas/25';
const LINE_HEIGHT_WITHOUT_STATUS_ROW = 'h-47';
const PRESSED = 'aria-pressed:text-accent';
const COLUMN = 'mx-auto w-full max-w-186';
const FACE_MAKES_ROOM = 'transition-[max-height] duration-200 motion-reduce:transition-none';
const STATUS_TEXT: StatusText = 'hidden';
const STATUS_TEXT_PARAMETER = 'statusText';
const WATERMARK_SHORTEST = 3;
const WATERMARK_LETTER = 0.68;
const WATERMARK_WIDTH = 68;
const WATERMARK_HEIGHT = 42;
const WATERMARK_LARGEST_PX = 96;
const DEFAULT_EFFORT = 'default';
const NOT_READ_YET = 'not-read-yet';
const FADES_IN = 'transition-opacity duration-150 group-focus-within:opacity-100';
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

function folderName(path: string): string {
  return (
    path
      .split('/')
      .filter((part) => part !== '')
      .at(-1) ?? path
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

function useAssistantActions(folder: string | null) {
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
    stop: () => {
      send(() => client.assistantStop(folder));
    },
    interrupt: () => {
      send(() => client.assistantInterrupt(folder));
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
      send(() => client.assistantPendingRequest(action, folder));
    },
    conversationOptions: (patch: ProjectOptionsBody) => {
      send(() => client.assistantProjectOptions(patch));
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
    const search = query === '' ? '' : `?${query}`;
    window.history.replaceState(
      null,
      '',
      `${window.location.pathname}${search}${window.location.hash}`,
    );
    open();
  }, [compact, open]);
}

type Settings = ReturnType<typeof effectiveAssistantSettings>;
type Saver = ReturnType<typeof useSaveSettings>;
type Actions = ReturnType<typeof useAssistantActions>;
type HandOver = ReturnType<typeof useOpenInClaudeCode>;
type Save = (patch: Partial<AssistantSettings>, options?: SaveOptions) => void;

interface SettingControlProps {
  settings: Settings;
  saving: boolean;
  save: Save;
  size?: IconButtonSize;
  circleRow?: CircleRowPlace;
}

interface VolumePanelProps extends SettingControlProps {
  id: string;
  audioDevices: AssistantAudioDevices | null;
}

function VolumePanel({ id, audioDevices, ...control }: VolumePanelProps) {
  const { settings, saving, save } = control;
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
        <VoiceSwitch settings={settings} save={save} />
      </div>
      <SpeechRateSlider
        rate={settings.speechRate}
        saving={saving}
        onSave={(speechRate) => {
          save({ speechRate });
        }}
      />
      <AudioDeviceSelects
        audioDevices={audioDevices}
        settings={settings}
        saving={saving}
        save={save}
      />
    </div>
  );
}

function effortNameOf(effort: string | null): string {
  return words.efforts[effort ?? 'default'] ?? effort ?? '';
}

interface OptionsPatch {
  model?: string;
  effort?: string | null;
}

interface ModelChoiceSources {
  settings: Settings;
  attached: AttachedConversation;
  saver: Saver;
  actions: Actions;
}

function saveOptionsTo(
  { saver, actions }: Pick<ModelChoiceSources, 'saver' | 'actions'>,
  { target, patch }: { target: OptionsChoice['target']; patch: OptionsPatch },
): void {
  if (target === 'settings') {
    saver.save({ assistant: patch as Partial<AssistantSettings> });
    return;
  }
  if (target === 'conversation') actions.conversationOptions(patch as ProjectOptionsBody);
}

function useModelChoice({ settings, attached, saver, actions }: ModelChoiceSources) {
  const models = useAssistantModels();
  const options = optionsChoiceOf(models, {
    service: { model: settings.model, effort: settings.effort },
    attached,
  });
  return {
    ...options,
    models,
    modelLabel: options.currentModel?.label ?? options.model ?? words.notReadYet,
    saving: options.target === 'settings' && saver.saving,
    readOnlyReason: options.target === 'read_only' ? words.optionsReadOnly : null,
    save: (patch: OptionsPatch) => {
      saveOptionsTo({ saver, actions }, { target: options.target, patch });
    },
  };
}

function effortLabelOf(choice: ModelChoice): string {
  const unseen = choice.target !== 'settings' && choice.model === null;
  return unseen && choice.effortShown === null
    ? words.notReadYet
    : effortNameOf(choice.effortShown);
}

function controlNameOf(choice: ModelChoice, control: string): string {
  return choice.readOnlyReason === null
    ? control
    : words.readOnlyControl(control, choice.readOnlyReason);
}

type ModelChoice = ReturnType<typeof useModelChoice>;

function effortTooltipOf(choice: ModelChoice): string {
  if (choice.currentModel?.effortLevels.length === 0) return words.tooltips.noEffort;
  return words.tooltips.effort(effortLabelOf(choice));
}

interface ShownChoice {
  model: string;
  effort: string | null;
}

function changeHeard(before: ShownChoice, now: ShownChoice): string | null {
  if (before.model !== now.model) return words.modelChanged(now.model);
  if (before.effort !== now.effort) {
    return words.effortChanged(words.efforts[now.effort ?? 'default'] ?? '');
  }
  return null;
}

function useChoiceAnnouncement({ model, effort }: ShownChoice): string {
  const [heard, setHeard] = useState('');
  const shown = useRef({ model, effort });
  useEffect(() => {
    const before = shown.current;
    shown.current = { model, effort };
    const change = changeHeard(before, shown.current);
    if (change !== null) setHeard(change);
  }, [model, effort]);
  return heard;
}

interface TalkPressOptions {
  blocked: boolean;
  talk: (action: TalkAction) => void;
}

function useTalkPress({ blocked, talk }: TalkPressOptions) {
  const holding = useRef(false);
  useEffect(() => {
    if (blocked) holding.current = false;
  }, [blocked]);
  const press = (event: PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0 || blocked) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    holding.current = true;
    talk('press');
  };
  const release = () => {
    if (!holding.current) return;
    holding.current = false;
    talk('release');
  };
  return { press, release };
}

type TalkPress = ReturnType<typeof useTalkPress>;

interface ProjectPlace {
  projectName: string;
  whereTheVoiceIs: string | null;
  pendingDestination: string;
}

function projectPlaceOf(attachedProject: AssistantStatus['projectConversation']): ProjectPlace {
  const projectName = folderName(attachedProject?.folder ?? '');
  return {
    projectName,
    whereTheVoiceIs:
      attachedProject === null
        ? null
        : words.onProjectConversation(
            projectName,
            attachedProject.title ?? words.newProjectConversation,
          ),
    pendingDestination: words.pendingTo(projectName, attachedProject?.title ?? null),
  };
}

interface CallButtonProps {
  status: AssistantStatus;
  blocked: boolean;
  talkPress: TalkPress;
  talk: (action: TalkAction) => void;
  size?: IconButtonSize;
  circleRow?: CircleRowPlace;
}

function CallButton({ status, blocked, talkPress, talk, size = 'sm', circleRow }: CallButtonProps) {
  const open = status.conversation === 'open';
  return (
    <IconButton
      label={words.call}
      {...tooltipPropsOf(circleRow, words.tooltips.call(open))}
      size={size}
      className={cx('touch-none select-none', RECORDING)}
      aria-pressed={open || status.talk === 'hold'}
      disabled={blocked}
      onPointerDown={talkPress.press}
      onPointerUp={talkPress.release}
      onPointerCancel={talkPress.release}
      onClick={(event) => {
        if (event.detail === 0) talk('tap');
      }}
    >
      {open ? <CallOpenIcon /> : <CallIcon />}
    </IconButton>
  );
}

function WakeListeningButton({
  settings,
  saving,
  save,
  size = 'sm',
  circleRow,
}: SettingControlProps) {
  const on = settings.wakeByVoice;
  const wakePhrase = wakePhrasesOf(settings)[0] ?? settings.name;
  return (
    <IconButton
      label={words.wakeListening(wakePhrase)}
      {...tooltipPropsOf(circleRow, words.tooltips.wakeListening({ on, wakePhrase }))}
      size={size}
      className={PRESSED}
      aria-pressed={on}
      disabled={saving}
      onClick={() => {
        save({ wakeByVoice: !on });
      }}
    >
      {on ? <ListeningIcon /> : <NotListeningIcon />}
    </IconButton>
  );
}

function ChoiceAnnouncement({ heard }: { heard: string }) {
  return (
    <span className="sr-only" aria-live="polite">
      {heard}
    </span>
  );
}

interface ChoiceControlProps {
  choice: ModelChoice;
  size?: IconButtonSize;
  circleRow?: CircleRowPlace;
}

function choiceLocked(choice: ModelChoice): boolean {
  return choice.saving || choice.readOnlyReason !== null;
}

function ModelCycle({ choice, size = 'sm', circleRow }: ChoiceControlProps) {
  const { modelLabel, nextModel } = choice;
  return (
    <IconButton
      label={controlNameOf(choice, words.modelControl(modelLabel))}
      {...tooltipPropsOf(circleRow, words.tooltips.model(modelLabel))}
      size={size}
      disabled={choiceLocked(choice)}
      onClick={() => {
        if (nextModel !== undefined) choice.save({ model: nextModel.id });
      }}
    >
      <ModelIcon />
    </IconButton>
  );
}

function EffortCycle({ choice, size = 'sm', circleRow }: ChoiceControlProps) {
  return (
    <IconButton
      label={controlNameOf(choice, words.effortControl(effortLabelOf(choice)))}
      {...tooltipPropsOf(circleRow, effortTooltipOf(choice))}
      size={size}
      disabled={choiceLocked(choice) || choice.effortChoices.length < 2}
      onClick={() => {
        choice.save({ effort: choice.nextEffort });
      }}
    >
      <EffortIcon />
    </IconButton>
  );
}

function EffortSelect({ choice }: ChoiceControlProps) {
  const { effortShown, effortChoices } = choice;
  const listed = effortChoices.includes(effortShown)
    ? effortChoices
    : [effortShown, ...effortChoices];
  return (
    <Select
      label={controlNameOf(choice, words.effortLabel)}
      labelHidden
      size="sm"
      appearance="quiet"
      value={effortShown ?? DEFAULT_EFFORT}
      disabled={choiceLocked(choice) || effortChoices.length < 2}
      options={listed.map((effort) => ({
        value: effort ?? DEFAULT_EFFORT,
        label: effort === effortShown ? effortLabelOf(choice) : effortNameOf(effort),
      }))}
      onValueChange={(effort) => {
        choice.save({ effort: effort === DEFAULT_EFFORT ? null : effort });
      }}
    />
  );
}

function ModelSelect({ choice }: ChoiceControlProps) {
  const { models, currentModel, modelLabel } = choice;
  const shown = choice.model ?? NOT_READ_YET;
  return (
    <Select
      label={controlNameOf(choice, words.modelLabel)}
      labelHidden
      size="sm"
      appearance="quiet"
      value={shown}
      disabled={choiceLocked(choice)}
      options={[
        ...models.map((model) => ({ value: model.id, label: model.label })),
        ...(currentModel === undefined ? [{ value: shown, label: modelLabel }] : []),
      ]}
      onValueChange={(model) => {
        choice.save({ model });
      }}
    />
  );
}

function ModelAndEffort({
  choice,
  settings,
  saving,
  save,
}: ChoiceControlProps & SettingControlProps) {
  return (
    <div className="flex flex-wrap items-center gap-1 [&>*]:shrink-0">
      <ModelSelect choice={choice} />
      <EffortSelect choice={choice} />
      <VoiceChoice
        appearance="quiet"
        name={settings.name}
        current={settings.voice}
        saving={saving}
        onChoose={(voice, options) => {
          save({ voice }, options);
        }}
      />
    </div>
  );
}

function Failures({
  actions,
  saver,
  attachments,
}: {
  actions: Actions;
  saver: Saver;
  attachments: ImageAttachments;
}) {
  return (
    <>
      {actions.failure === null ? null : (
        <FailureNotice summary={words.actionFailed} error={actions.failure} />
      )}
      {attachments.refused === null ? null : (
        <FailureNotice summary={words.imageRefusals[attachments.refused.refusal]} error={null} />
      )}
      {attachments.failure === null ? null : (
        <FailureNotice summary={words.imageNotAttached} error={attachments.failure} />
      )}
      {saver.failed ? (
        <FailureNotice summary={messages.settings.saveFailed} error={saver.error} />
      ) : null}
    </>
  );
}

interface AssistantLayoutProps {
  view: AssistantView;
  settings: Settings;
  statusText: StatusText;
  place: ProjectPlace;
  face: ReactNode;
  heard: string;
  reducedMotion: boolean;
  pointerInside: boolean;
  onPointerInside: (inside: boolean) => void;
  blocked: boolean;
  talkPress: TalkPress;
  actions: Actions;
  saver: Saver;
  save: Save;
  choice: ModelChoice;
  handOver: HandOver;
  attachments: ImageAttachments;
  inTab: boolean;
  fillsWindow: boolean;
}

function shownWhen(visible: boolean): string {
  return visible ? 'opacity-100' : 'opacity-0';
}

type CircleRowProps = AssistantLayoutProps & { size: IconButtonSize };

function CircleTopRow(props: CircleRowProps) {
  const { view, settings, save, pointerInside, actions, choice, handOver, size } = props;
  return (
    <div
      data-window-no-drag=""
      data-controls-top=""
      className={cx(CIRCLE_ROW, 'top-[16%]', ICON_HALO, shownWhen(pointerInside))}
    >
      <ModelCycle choice={choice} size={size} circleRow="top" />
      <EffortCycle choice={choice} size={size} circleRow="top" />
      <OpenInClaudeCodeButton
        onOpen={() => {
          handOver.open(actions.openInTheLargerWindow);
        }}
        waiting={handOver.opening.kind === 'opening'}
        handedOverTo={handedOverOf({
          status: view.status,
          handOver,
          afterCommand: actions.openInTheLargerWindow,
        })}
        size={size}
        circleRow="top"
      />
      <ReviewBeforeSendingSwitch settings={settings} save={save} size={size} circleRow="top" />
    </div>
  );
}

function CircleBottomRow(props: CircleRowProps) {
  const { view, settings, pointerInside, blocked, talkPress, actions, saver, save, size } = props;
  const { status } = view;
  const control = { settings, saving: saver.saving, save, size, circleRow: 'bottom' as const };
  return (
    <div
      data-window-no-drag=""
      data-controls=""
      className={cx(CIRCLE_ROW, CIRCLE_BOTTOM_ROW, ICON_HALO, shownWhen(pointerInside))}
    >
      <CallButton
        status={status}
        blocked={blocked}
        talkPress={talkPress}
        talk={actions.talk}
        size={size}
        circleRow="bottom"
      />
      <WakeListeningButton {...control} />
      <StopButton status={status} actions={actions} size={size} circleRow="bottom" />
      <VoiceSwitch settings={settings} save={save} size={size} circleRow="bottom" />
    </div>
  );
}

function CircleControls(props: AssistantLayoutProps) {
  const size = useCircleControlSize();
  return (
    <>
      <CircleTopRow {...props} size={size} />
      <CircleBottomRow {...props} size={size} />
    </>
  );
}

function CircleCenter(props: AssistantLayoutProps) {
  const { view, settings, statusText, place, reducedMotion, pointerInside, actions } = props;
  const { status } = view;
  const pending = status.pendingRequest;
  return (
    <>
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
          where={place.whereTheVoiceIs}
          onGlass
          className="truncate text-dense font-semibold"
        />
      </div>
      {pending === null ? (
        <CircleControls {...props} />
      ) : (
        <PendingRequestInTheCircle
          pending={pending}
          destination={place.pendingDestination}
          delayMs={settings.projectRequestDelayMs}
          reducedMotion={reducedMotion}
          onSend={() => {
            actions.pendingRequest('send');
          }}
          onCancel={() => {
            actions.pendingRequest('cancel');
          }}
        />
      )}
    </>
  );
}

function ProjectMark({ projectName }: { projectName: string }) {
  return (
    <span
      aria-hidden="true"
      data-project-mark=""
      className="pointer-events-none absolute bottom-[6%] max-w-[45%] truncate text-xs text-ink-muted/70 select-none"
    >
      {projectName}
    </span>
  );
}

function CompactAssistant(props: AssistantLayoutProps) {
  const { view, settings, place, face, heard, pointerInside, onPointerInside } = props;
  return (
    <TouchScope growth="none">
      <div className="grid h-full place-items-center">
        <div
          data-window-drag=""
          data-pointer-inside={pointerInside ? 'true' : 'false'}
          onPointerEnter={() => {
            onPointerInside(true);
          }}
          onPointerLeave={() => {
            onPointerInside(false);
          }}
          className={`group relative grid size-[min(100vw,100vh)] place-items-center overflow-hidden rounded-full ${GLASS_TINT}`}
        >
          <div
            data-face-line=""
            className={cx(
              'pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 [container-type:size]',
              CIRCLE_LINE_HEIGHT,
            )}
          >
            {settings.nameWatermark ? <Watermark name={settings.name} /> : null}
            <div className={cx('absolute inset-0', CIRCLE_FADE)}>{face}</div>
          </div>
          <h1 className="sr-only">{settings.name}</h1>
          <CircleCenter {...props} />
          <AttachedImagesInTheCircle
            images={view.attachments ?? []}
            refused={props.attachments.refused}
            onRemove={props.attachments.remove}
          />
          {view.status.projectConversation === null ? null : (
            <ProjectMark projectName={place.projectName} />
          )}
          <PendingAnnouncement
            pending={view.status.pendingRequest}
            destination={place.pendingDestination}
          />
          <ChoiceAnnouncement heard={heard} />
        </div>
      </div>
    </TouchScope>
  );
}

interface HandOverControlProps {
  status: AssistantStatus;
  handOver: HandOver;
}

interface HandedOverSource {
  status: AssistantStatus;
  handOver: HandOver;
  afterCommand?: () => void;
}

function handedOverOf({ status, handOver, afterCommand }: HandedOverSource) {
  return status.handedOverTo === null
    ? null
    : {
        terminalId: status.handedOverTo,
        showCommand: (terminalId: string) => {
          handOver.showCommand(terminalId, afterCommand);
        },
      };
}

function HandOverButton({ status, handOver }: HandOverControlProps) {
  return (
    <OpenInClaudeCodeButton
      onOpen={() => {
        handOver.open();
      }}
      waiting={handOver.opening.kind === 'opening'}
      handedOverTo={handedOverOf({ status, handOver })}
    />
  );
}

function CornerControls({
  pointerInside,
  ...control
}: HandOverControlProps & { pointerInside: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <span className={cx(FADES_IN, shownWhen(pointerInside))}>
        <HandOverButton {...control} />
      </span>
    </div>
  );
}

function FullFace(props: AssistantLayoutProps & { belowTheControls: number }) {
  const { view, settings, statusText, place, face, pointerInside, handOver } = props;
  const { inTab, fillsWindow } = props;
  const { status } = view;
  const corner = (
    <CornerControls status={status} pointerInside={pointerInside} handOver={handOver} />
  );
  const stateLine = (
    <StateLine
      name={settings.name}
      state={status.state}
      conversation={status.conversation}
      statusText={statusText}
      where={place.whereTheVoiceIs}
      className="min-w-0 truncate text-dense font-semibold tracking-title"
    />
  );
  return (
    <>
      {statusText === 'shown' ? (
        <header className={cx('flex items-center justify-between gap-3', fillsWindow && COLUMN)}>
          {stateLine}
          {inTab || fillsWindow ? null : corner}
        </header>
      ) : (
        stateLine
      )}
      <div
        data-face=""
        className={cx(
          'relative shrink-0 overflow-hidden [container-type:size]',
          fillsWindow && FACE_MAKES_ROOM,
          !fillsWindow && (statusText === 'shown' ? LINE_HEIGHT : LINE_HEIGHT_WITHOUT_STATUS_ROW),
        )}
        {...(fillsWindow ? { style: fullWindowFaceStyle(statusText, props.belowTheControls) } : {})}
      >
        {settings.nameWatermark ? <Watermark name={settings.name} /> : null}
        <div data-face-line="" className="absolute inset-0">
          {face}
        </div>
        {statusText === 'shown' || inTab || fillsWindow ? null : (
          <div className="absolute top-2 right-2">{corner}</div>
        )}
      </div>
    </>
  );
}

function FullNotices(props: AssistantLayoutProps) {
  const { view, settings, place, reducedMotion, actions, handOver } = props;
  const { status } = view;
  const pending = status.pendingRequest;
  return (
    <>
      {pending === null ? null : (
        <PendingRequest
          pending={pending}
          destination={place.pendingDestination}
          delayMs={settings.projectRequestDelayMs}
          reducedMotion={reducedMotion}
          onSend={() => {
            actions.pendingRequest('send');
          }}
          onCancel={() => {
            actions.pendingRequest('cancel');
          }}
        />
      )}
      <PendingAnnouncement pending={pending} destination={place.pendingDestination} />
      <Notices status={status} wakeByVoice={settings.wakeByVoice} />
      <OpeningNotice opening={handOver.opening} />
    </>
  );
}

interface VolumeToggle {
  volumeId: string;
  volumeOpen: boolean;
  onVolumeOpen: (change: (open: boolean) => boolean) => void;
}

interface VoiceSwitchProps {
  settings: Settings;
  save: Save;
  size?: IconButtonSize;
  circleRow?: CircleRowPlace;
}

function VoiceSwitch({ settings, save, size = 'sm', circleRow }: VoiceSwitchProps) {
  const on = settings.voiceOn;
  return (
    <IconButton
      label={words.voiceOn}
      {...tooltipPropsOf(circleRow, words.tooltips.voiceSwitch(on))}
      size={size}
      role="switch"
      aria-checked={on}
      onClick={() => {
        save({ voiceOn: !on });
      }}
    >
      {speaksAloud(settings) ? <VolumeIcon /> : <SilenceIcon />}
    </IconButton>
  );
}

function ReviewBeforeSendingSwitch({ settings, save, size = 'sm', circleRow }: VoiceSwitchProps) {
  const on = settings.reviewBeforeSending;
  return (
    <IconButton
      label={words.reviewBeforeSending}
      {...tooltipPropsOf(circleRow, words.tooltips.reviewBeforeSending(on))}
      size={size}
      role="switch"
      aria-checked={on}
      onClick={() => {
        save({ reviewBeforeSending: !on });
      }}
    >
      <ReviewBeforeSendingIcon active={on} />
    </IconButton>
  );
}

function SpeakerSplitButton({
  settings,
  save,
  volumeId,
  volumeOpen,
  onVolumeOpen,
}: AssistantLayoutProps & VolumeToggle) {
  return (
    <div data-speaker="" className="inline-flex items-center">
      <VoiceSwitch settings={settings} save={save} />
      <IconButton
        label={words.volumeButton}
        size="sm"
        className={cx(
          'w-6 aria-expanded:text-accent',
          '[&_svg]:transition-transform [&_svg]:duration-150 aria-expanded:[&_svg]:rotate-90',
        )}
        aria-expanded={volumeOpen}
        aria-controls={volumeId}
        onClick={() => {
          onVolumeOpen((open) => !open);
        }}
      >
        <ChevronIcon size="dense" />
      </IconButton>
    </div>
  );
}

interface StopButtonProps {
  status: AssistantStatus;
  actions: Actions;
  size?: IconButtonSize;
  circleRow?: CircleRowPlace;
}

function StopButton({ status, actions, size = 'sm', circleRow }: StopButtonProps) {
  const stopsWork = status.rootTurnRunning;
  return (
    <IconButton
      label={stopsWork ? words.stopWork : words.stop}
      {...tooltipPropsOf(circleRow, stopsWork ? words.tooltips.stopWork : words.tooltips.stop)}
      size={size}
      disabled={!stopsWork && status.state !== 'speaking'}
      onClick={stopsWork ? actions.interrupt : actions.stop}
    >
      <StopSpeakingIcon />
    </IconButton>
  );
}

function SpeechButtons(props: AssistantLayoutProps & VolumeToggle) {
  const { view, actions } = props;
  return (
    <>
      <StopButton status={view.status} actions={actions} />
      <SpeakerSplitButton {...props} />
    </>
  );
}

function FullControls(props: AssistantLayoutProps & VolumeToggle) {
  const { view, settings, pointerInside, blocked, talkPress, actions, saver, save, choice } = props;
  const { inTab, handOver } = props;
  const control = { settings, saving: saver.saving, save };
  return (
    <div
      data-controls=""
      className={cx(
        'flex flex-wrap items-center justify-center gap-1',
        FADES_IN,
        shownWhen(inTab || pointerInside),
      )}
    >
      <CallButton
        status={view.status}
        blocked={blocked}
        talkPress={talkPress}
        talk={actions.talk}
      />
      <WakeListeningButton {...control} />
      <SpeechButtons {...props} />
      <ReviewBeforeSendingSwitch settings={settings} save={save} />
      {inTab ? <HandOverButton status={view.status} handOver={handOver} /> : null}
      <ModelAndEffort {...control} choice={choice} />
    </div>
  );
}

function FullBelowControls(props: AssistantLayoutProps & VolumeToggle) {
  const { view, settings, heard, pointerInside, actions, saver, save } = props;
  const silent = !speaksAloud(settings);
  const controlsShown = shownWhen(props.inTab || pointerInside);
  return (
    <>
      <ChoiceAnnouncement heard={heard} />
      {props.volumeOpen ? (
        <div className={cx(FADES_IN, controlsShown)}>
          <VolumePanel
            id={props.volumeId}
            audioDevices={view.audioDevices}
            settings={settings}
            saving={saver.saving}
            save={save}
          />
        </div>
      ) : null}
      {silent ? <p className="text-xs text-pretty text-ink-muted">{words.voiceOff}</p> : null}
      <WaitingItems items={view.items} />
      <Failures actions={actions} saver={saver} attachments={props.attachments} />
    </>
  );
}

function ImagesOfTheFace({ view, attachments }: AssistantLayoutProps) {
  return <AttachedImagesRow images={view.attachments ?? []} onRemove={attachments.remove} />;
}

function FullControlsColumn({
  belowRef,
  ...props
}: AssistantLayoutProps & VolumeToggle & { belowRef: RefCallback<HTMLDivElement> }) {
  if (!props.fillsWindow) {
    return (
      <div className="flex flex-col gap-3">
        <ImagesOfTheFace {...props} />
        <FullNotices {...props} />
        <FullControls {...props} />
        <FullBelowControls {...props} />
      </div>
    );
  }
  return (
    <div className={cx('flex flex-col gap-3', COLUMN)}>
      <ImagesOfTheFace {...props} />
      <FullControls {...props} />
      <div ref={belowRef} className="flex flex-col gap-3">
        <FullNotices {...props} />
        <FullBelowControls {...props} />
      </div>
    </div>
  );
}

type FullAssistantProps = AssistantLayoutProps & VolumeToggle & { surface: Surface };

function FullAssistant(props: FullAssistantProps) {
  const { surface, settings, onPointerInside, fillsWindow } = props;
  const { view, pointerInside, handOver } = props;
  const [belowRef, belowTheControls] = useMeasuredHeight<HTMLDivElement>();
  return (
    <TouchScope growth="coarse">
      <div
        {...(surface === 'widget-full' ? { 'data-window-drag': '' } : {})}
        onPointerEnter={() => {
          onPointerInside(true);
        }}
        onPointerLeave={() => {
          onPointerInside(false);
        }}
        className={cx('group h-full overflow-y-auto', fillsWindow && 'relative')}
      >
        <div
          className={cx(
            'mx-auto flex h-full flex-col px-3 py-3',
            !fillsWindow && 'min-h-104 max-w-xl',
          )}
        >
          <h1 className="sr-only">{settings.name}</h1>
          <div className={cx('flex flex-col gap-3', fillsWindow && 'my-auto')}>
            <FullFace {...props} belowTheControls={belowTheControls} />
            <FullControlsColumn {...props} belowRef={belowRef} />
          </div>
        </div>
        {fillsWindow ? (
          <div className="absolute top-5 right-5">
            <CornerControls
              status={view.status}
              pointerInside={pointerInside}
              handOver={handOver}
            />
          </div>
        ) : null}
      </div>
    </TouchScope>
  );
}

interface AssistantLineProps {
  status: AssistantStatus;
  levels: ReturnType<typeof useAssistantLevels>;
  reducedMotion: boolean;
  color: string | null;
  weightReferenceSide: number | null;
}

function AssistantLine(props: AssistantLineProps) {
  const { status, levels, reducedMotion, color, weightReferenceSide } = props;
  return (
    <OscilloscopeLine
      state={status.state}
      hearingWhileThinking={status.hearingWhileThinking}
      conversation={status.conversation}
      levels={levels}
      reducedMotion={reducedMotion}
      lineColor={color ?? THEME_LINE_COLOR}
      weightReferenceSide={weightReferenceSide}
      waitingFor={status.projectConversation?.waitingFor ?? null}
      waitEnded={status.projectConversation?.waitEnded ?? null}
    />
  );
}

function useAssistantInputs() {
  const folder = faceFolderOf(window.location.search);
  const view = usePanelStore((state) => assistantViewOfWindow(state.workspace, folder));
  const storedSettings = usePanelStore((state) =>
    effectiveAssistantSettings({
      settings: state.workspace.settings,
      assistant: assistantViewOfWindow(state.workspace, folder),
    }),
  );
  const saver = useSaveSettings();
  const settings = withChosenAssistant(storedSettings, saver.chosen);
  const surface = useSurface();
  const levels = useAssistantLevels();
  const reducedMotion = useReducedMotion();
  const actions = useAssistantActions(folder);
  const attachments = useImageAttachments(folder);
  usePastedImages({ onImages: attachments.attach, onOthers: attachments.refuseOthers });
  const handOver = useOpenInClaudeCode();
  const choice = useModelChoice({
    settings,
    attached: view.status.projectConversation,
    saver,
    actions,
  });
  const heard = useChoiceAnnouncement({
    model: choice.modelLabel,
    effort: choice.effortShown,
  });
  return {
    view,
    settings,
    surface,
    levels,
    reducedMotion,
    saver,
    actions,
    attachments,
    handOver,
    choice,
    heard,
    statusText: statusTextOf(window.location.search),
  };
}

export function AssistantPage() {
  const { surface, levels, ...inputs } = useAssistantInputs();
  const { view, settings, saver, actions, handOver } = inputs;
  const volumeId = useId();
  const [volumeOpen, setVolumeOpen] = useState(false);
  const [pointerInside, setPointerInside] = useState(false);
  const { status } = view;
  const blocked = status.reason !== null;
  const compact = surface === 'widget-compact';
  const fillsWindow = surface === 'widget-full';
  useOpenAskedByTheWindow(compact, () => {
    if (status.handedOverTo === null) handOver.open();
    else handOver.showCommand(status.handedOverTo);
  });
  useDocumentTitle(settings.name);
  const talkPress = useTalkPress({ blocked, talk: actions.talk });
  const layout: AssistantLayoutProps = {
    ...inputs,
    place: projectPlaceOf(status.projectConversation),
    face: (
      <AssistantLine
        status={status}
        levels={levels}
        reducedMotion={inputs.reducedMotion}
        color={settings.color}
        weightReferenceSide={fillsWindow ? fullWindowFaceSmallestSideOf(inputs.statusText) : null}
      />
    ),
    pointerInside,
    onPointerInside: setPointerInside,
    inTab: surface === 'tab',
    fillsWindow,
    blocked,
    talkPress,
    save: (assistant, options) => {
      saver.save({ assistant }, options);
    },
  };
  if (compact) return <CompactAssistant {...layout} />;
  return (
    <FullAssistant
      {...layout}
      surface={surface}
      volumeId={volumeId}
      volumeOpen={volumeOpen}
      onVolumeOpen={setVolumeOpen}
    />
  );
}
