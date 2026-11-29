import {
  ArrowBendLeftUpIcon as ArrowBendLeftUpGlyph,
  ArrowDownIcon as ArrowDownGlyph,
  ArrowSquareOutIcon as ArrowSquareOutGlyph,
  ArrowsClockwiseIcon as ArrowsClockwiseGlyph,
  CaretRightIcon as CaretRightGlyph,
  CaretUpDownIcon as CaretUpDownGlyph,
  CheckIcon as CheckGlyph,
  CheckCircleIcon as CheckCircleGlyph,
  BellSimpleRingingIcon as BellSimpleRingingGlyph,
  BrainIcon as BrainGlyph,
  BellSimpleSlashIcon as BellSimpleSlashGlyph,
  ChecksIcon as ChecksGlyph,
  CircleIcon as CircleGlyph,
  CircleDashedIcon as CircleDashedGlyph,
  CircleNotchIcon as CircleNotchGlyph,
  CloudArrowDownIcon as CloudArrowDownGlyph,
  ClockIcon as ClockGlyph,
  CloudSlashIcon as CloudSlashGlyph,
  DotsThreeIcon as DotsThreeGlyph,
  EarIcon as EarGlyph,
  EarSlashIcon as EarSlashGlyph,
  FastForwardIcon as FastForwardGlyph,
  FolderIcon as FolderGlyph,
  GaugeIcon as GaugeGlyph,
  HandPalmIcon as HandPalmGlyph,
  HardDriveIcon as HardDriveGlyph,
  HeadphonesIcon as HeadphonesGlyph,
  KeyIcon as KeyGlyph,
  LightningIcon as LightningGlyph,
  ListChecksIcon as ListChecksGlyph,
  MagnifyingGlassIcon as MagnifyingGlassGlyph,
  MicrophoneIcon as MicrophoneGlyph,
  MicrophoneSlashIcon as MicrophoneSlashGlyph,
  PackageIcon as PackageGlyph,
  PaperPlaneRightIcon as PaperPlaneRightGlyph,
  PhoneIcon as PhoneGlyph,
  PhoneCallIcon as PhoneCallGlyph,
  PlugsIcon as PlugsGlyph,
  RepeatIcon as RepeatGlyph,
  SlidersHorizontalIcon as SlidersHorizontalGlyph,
  SparkleIcon as SparkleGlyph,
  SpeakerHighIcon as SpeakerHighGlyph,
  SpeakerSlashIcon as SpeakerSlashGlyph,
  StopCircleIcon as StopCircleGlyph,
  TerminalWindowIcon as TerminalWindowGlyph,
  TrashIcon as TrashGlyph,
  TreeStructureIcon as TreeStructureGlyph,
  WarningIcon as WarningGlyph,
  WarningCircleIcon as WarningCircleGlyph,
  WaveformIcon as WaveformGlyph,
  WaveformSlashIcon as WaveformSlashGlyph,
  WifiSlashIcon as WifiSlashGlyph,
  XIcon as XGlyph,
  XCircleIcon as XCircleGlyph,
  type Icon as Glyph,
  IconContext,
  type IconWeight,
} from '@phosphor-icons/react';
import { createElement, type ReactNode, useContext, useMemo } from 'react';
import { cx } from './cx.ts';

export type IconSize = 'small' | 'dense' | 'button' | 'header' | 'illustration';

const PIXELS: Record<IconSize, number> = {
  small: 14,
  dense: 16,
  button: 18,
  header: 20,
  illustration: 36,
};

const BOLD_UP_TO_PIXELS = 14;
const DUOTONE_FROM_PIXELS = 32;
const SELECTED_WEIGHT: IconWeight = 'fill';

export interface IconProps {
  size?: IconSize;
  active?: boolean;
  className?: string;
}

function weightOf(pixels: number, selected: boolean): IconWeight {
  if (pixels >= DUOTONE_FROM_PIXELS) return 'duotone';
  if (selected) return SELECTED_WEIGHT;
  return pixels <= BOLD_UP_TO_PIXELS ? 'bold' : 'regular';
}

export function Drawn({ glyph, size, active, className }: IconProps & { glyph: Glyph }) {
  const scope = useContext(IconContext);
  const scopePixels = typeof scope.size === 'number' ? scope.size : PIXELS.dense;
  const pixels = size === undefined ? scopePixels : PIXELS[size];
  const selected = active ?? scope.weight === SELECTED_WEIGHT;
  return createElement(glyph, {
    'aria-hidden': true,
    size: pixels,
    weight: weightOf(pixels, selected),
    className: cx('shrink-0', className),
  });
}

export interface IconScopeProps {
  size?: IconSize;
  selected?: boolean;
  children: ReactNode;
}

export function IconScope({ size, selected = false, children }: IconScopeProps) {
  const outer = useContext(IconContext);
  const value = useMemo(
    () => ({
      ...outer,
      ...(size === undefined ? {} : { size: PIXELS[size] }),
      weight: selected ? SELECTED_WEIGHT : ('regular' as const),
    }),
    [outer, size, selected],
  );
  return createElement(IconContext.Provider, { value }, children);
}

export function FolderIcon(props: IconProps) {
  return createElement(Drawn, { glyph: FolderGlyph, ...props });
}

export function RootFolderIcon(props: IconProps) {
  return createElement(Drawn, { glyph: HardDriveGlyph, ...props });
}

export function UpLevelIcon(props: IconProps) {
  return createElement(Drawn, { glyph: ArrowBendLeftUpGlyph, ...props });
}

export function ClaudeConfigIcon(props: IconProps) {
  return createElement(Drawn, { glyph: SparkleGlyph, ...props });
}

export function WaitingIcon(props: IconProps) {
  return createElement(Drawn, { glyph: HandPalmGlyph, ...props });
}

export function WorkingIcon(props: IconProps) {
  return createElement(Drawn, { glyph: CircleNotchGlyph, ...props });
}

export function IdleIcon(props: IconProps) {
  return createElement(Drawn, { glyph: CircleDashedGlyph, ...props });
}

export function DoneIcon(props: IconProps) {
  return createElement(Drawn, { glyph: CheckCircleGlyph, ...props });
}

export function FailedIcon(props: IconProps) {
  return createElement(Drawn, { glyph: XCircleGlyph, ...props });
}

export function StoppedIcon(props: IconProps) {
  return createElement(Drawn, { glyph: StopCircleGlyph, ...props });
}

export function QueuedIcon(props: IconProps) {
  return createElement(Drawn, { glyph: ClockGlyph, ...props });
}

export function PendingIcon(props: IconProps) {
  return createElement(Drawn, { glyph: CircleGlyph, ...props });
}

export function CheckIcon(props: IconProps) {
  return createElement(Drawn, { glyph: CheckGlyph, ...props });
}

export function CloseIcon(props: IconProps) {
  return createElement(Drawn, { glyph: XGlyph, ...props });
}

export function ChevronIcon(props: IconProps) {
  return createElement(Drawn, { glyph: CaretRightGlyph, ...props });
}

export function ChooseIcon(props: IconProps) {
  return createElement(Drawn, { glyph: CaretUpDownGlyph, ...props });
}

export function JumpToEndIcon(props: IconProps) {
  return createElement(Drawn, { glyph: ArrowDownGlyph, ...props });
}

export function ProblemIcon(props: IconProps) {
  return createElement(Drawn, { glyph: WarningCircleGlyph, ...props });
}

export function WarningIcon(props: IconProps) {
  return createElement(Drawn, { glyph: WarningGlyph, ...props });
}

export function OutsideLinkIcon(props: IconProps) {
  return createElement(Drawn, { glyph: ArrowSquareOutGlyph, ...props });
}

export function StepsIcon(props: IconProps) {
  return createElement(Drawn, { glyph: ListChecksGlyph, ...props });
}

export function DeliverableIcon(props: IconProps) {
  return createElement(Drawn, { glyph: PackageGlyph, ...props });
}

export function NotFoundIcon(props: IconProps) {
  return createElement(Drawn, { glyph: MagnifyingGlassGlyph, ...props });
}

export function CommandIcon(props: IconProps) {
  return createElement(Drawn, { glyph: TerminalWindowGlyph, ...props });
}

export function SkillIcon(props: IconProps) {
  return createElement(Drawn, { glyph: LightningGlyph, ...props });
}

export function OfflineIcon(props: IconProps) {
  return createElement(Drawn, { glyph: WifiSlashGlyph, ...props });
}

export function SignInIcon(props: IconProps) {
  return createElement(Drawn, { glyph: KeyGlyph, ...props });
}

export function ServiceDownIcon(props: IconProps) {
  return createElement(Drawn, { glyph: CloudSlashGlyph, ...props });
}

export function MoreIcon(props: IconProps) {
  return createElement(Drawn, { glyph: DotsThreeGlyph, ...props });
}

export function RemoveIcon(props: IconProps) {
  return createElement(Drawn, { glyph: TrashGlyph, ...props });
}

export function ConnectorIcon(props: IconProps) {
  return createElement(Drawn, { glyph: PlugsGlyph, ...props });
}

export function SubagentIcon(props: IconProps) {
  return createElement(Drawn, { glyph: TreeStructureGlyph, ...props });
}

export function LoopIcon(props: IconProps) {
  return createElement(Drawn, { glyph: RepeatGlyph, ...props });
}

export function SetupIcon(props: IconProps) {
  return createElement(Drawn, { glyph: SlidersHorizontalGlyph, ...props });
}

export function RefreshIcon(props: IconProps) {
  return createElement(Drawn, { glyph: ArrowsClockwiseGlyph, ...props });
}

export function CheckStepIcon(props: IconProps) {
  return createElement(Drawn, { glyph: ChecksGlyph, ...props });
}

export function TalkIcon(props: IconProps) {
  return createElement(Drawn, { glyph: MicrophoneGlyph, ...props });
}

export function CallIcon(props: IconProps) {
  return createElement(Drawn, { glyph: PhoneGlyph, ...props });
}

export function CallOpenIcon(props: IconProps) {
  return createElement(Drawn, { glyph: PhoneCallGlyph, ...props });
}

export function MutedIcon(props: IconProps) {
  return createElement(Drawn, { glyph: MicrophoneSlashGlyph, ...props });
}

export function SilenceIcon(props: IconProps) {
  return createElement(Drawn, { glyph: SpeakerSlashGlyph, ...props });
}

export function VolumeIcon(props: IconProps) {
  return createElement(Drawn, { glyph: SpeakerHighGlyph, ...props });
}

export function VoiceIcon(props: IconProps) {
  return createElement(Drawn, { glyph: WaveformGlyph, ...props });
}

export function WakeIcon(props: IconProps) {
  return createElement(Drawn, { glyph: BellSimpleRingingGlyph, ...props });
}

export function WakeOffIcon(props: IconProps) {
  return createElement(Drawn, { glyph: BellSimpleSlashGlyph, ...props });
}

export function VoiceOffIcon(props: IconProps) {
  return createElement(Drawn, { glyph: WaveformSlashGlyph, ...props });
}

export function ListeningIcon(props: IconProps) {
  return createElement(Drawn, { glyph: EarGlyph, ...props });
}

export function NotListeningIcon(props: IconProps) {
  return createElement(Drawn, { glyph: EarSlashGlyph, ...props });
}

export function StopSpeakingIcon(props: IconProps) {
  return createElement(Drawn, { glyph: StopCircleGlyph, ...props });
}

export function ManualModeIcon(props: IconProps) {
  return createElement(Drawn, { glyph: HandPalmGlyph, ...props });
}

export function ModelIcon(props: IconProps) {
  return createElement(Drawn, { glyph: BrainGlyph, ...props });
}

export function EffortIcon(props: IconProps) {
  return createElement(Drawn, { glyph: GaugeGlyph, ...props });
}

export function SendNowIcon(props: IconProps) {
  return createElement(Drawn, { glyph: PaperPlaneRightGlyph, ...props });
}

export function CancelRequestIcon(props: IconProps) {
  return createElement(Drawn, { glyph: XGlyph, ...props });
}

export function PreviewVoiceIcon(props: IconProps) {
  return createElement(Drawn, { glyph: HeadphonesGlyph, ...props });
}

export function InstallVoiceIcon(props: IconProps) {
  return createElement(Drawn, { glyph: CloudArrowDownGlyph, ...props });
}

export function AutoModeIcon(props: IconProps) {
  return createElement(Drawn, { glyph: FastForwardGlyph, ...props });
}
