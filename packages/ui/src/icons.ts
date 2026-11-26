import {
  ArrowBendLeftUpIcon as ArrowBendLeftUpGlyph,
  ArrowDownIcon as ArrowDownGlyph,
  ArrowSquareOutIcon as ArrowSquareOutGlyph,
  ArrowsClockwiseIcon as ArrowsClockwiseGlyph,
  ArrowsInSimpleIcon as ArrowsInSimpleGlyph,
  ArrowsLeftRightIcon as ArrowsLeftRightGlyph,
  BarbellIcon as BarbellGlyph,
  BellIcon as BellGlyph,
  BellRingingIcon as BellRingingGlyph,
  BellSlashIcon as BellSlashGlyph,
  BrainIcon as BrainGlyph,
  BroadcastIcon as BroadcastGlyph,
  CalendarDotsIcon as CalendarDotsGlyph,
  CaretDownIcon as CaretDownGlyph,
  CaretRightIcon as CaretRightGlyph,
  CaretUpIcon as CaretUpGlyph,
  CaretUpDownIcon as CaretUpDownGlyph,
  ChatCircleDotsIcon as ChatCircleDotsGlyph,
  ChatsCircleIcon as ChatsCircleGlyph,
  CheckIcon as CheckGlyph,
  CheckCircleIcon as CheckCircleGlyph,
  ChecksIcon as ChecksGlyph,
  CircleIcon as CircleGlyph,
  CircleDashedIcon as CircleDashedGlyph,
  CircleNotchIcon as CircleNotchGlyph,
  ClockIcon as ClockGlyph,
  ClockCounterClockwiseIcon as ClockCounterClockwiseGlyph,
  CloudSlashIcon as CloudSlashGlyph,
  CompassIcon as CompassGlyph,
  CopySimpleIcon as CopySimpleGlyph,
  CpuIcon as CpuGlyph,
  DesktopTowerIcon as DesktopTowerGlyph,
  DotsThreeIcon as DotsThreeGlyph,
  FilePlusIcon as FilePlusGlyph,
  FileTextIcon as FileTextGlyph,
  FolderIcon as FolderGlyph,
  FolderPlusIcon as FolderPlusGlyph,
  FolderSimpleIcon as FolderSimpleGlyph,
  FootprintsIcon as FootprintsGlyph,
  GaugeIcon as GaugeGlyph,
  GearSixIcon as GearSixGlyph,
  GitBranchIcon as GitBranchGlyph,
  GitForkIcon as GitForkGlyph,
  GitPullRequestIcon as GitPullRequestGlyph,
  GlobeIcon as GlobeGlyph,
  HandPalmIcon as HandPalmGlyph,
  HardDriveIcon as HardDriveGlyph,
  HouseIcon as HouseGlyph,
  InfoIcon as InfoGlyph,
  KanbanIcon as KanbanGlyph,
  KeyIcon as KeyGlyph,
  KeyboardIcon as KeyboardGlyph,
  LightningIcon as LightningGlyph,
  ListIcon as ListGlyph,
  ListChecksIcon as ListChecksGlyph,
  MagnifyingGlassIcon as MagnifyingGlassGlyph,
  MoonIcon as MoonGlyph,
  PackageIcon as PackageGlyph,
  PaperPlaneRightIcon as PaperPlaneRightGlyph,
  PaperclipIcon as PaperclipGlyph,
  PencilSimpleLineIcon as PencilSimpleLineGlyph,
  PlayIcon as PlayGlyph,
  PlugsIcon as PlugsGlyph,
  PlusIcon as PlusGlyph,
  ProhibitIcon as ProhibitGlyph,
  QuestionIcon as QuestionGlyph,
  RepeatIcon as RepeatGlyph,
  RobotIcon as RobotGlyph,
  RocketIcon as RocketGlyph,
  ShieldWarningIcon as ShieldWarningGlyph,
  SidebarSimpleIcon as SidebarSimpleGlyph,
  SlidersHorizontalIcon as SlidersHorizontalGlyph,
  SparkleIcon as SparkleGlyph,
  StackIcon as StackGlyph,
  StopIcon as StopGlyph,
  StopCircleIcon as StopCircleGlyph,
  SunIcon as SunGlyph,
  TerminalIcon as TerminalGlyph,
  TerminalWindowIcon as TerminalWindowGlyph,
  TimerIcon as TimerGlyph,
  TrashIcon as TrashGlyph,
  TrayIcon as TrayGlyph,
  TreeStructureIcon as TreeStructureGlyph,
  WarningIcon as WarningGlyph,
  WarningCircleIcon as WarningCircleGlyph,
  WifiSlashIcon as WifiSlashGlyph,
  WrenchIcon as WrenchGlyph,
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

export function HomeIcon(props: IconProps) {
  return createElement(Drawn, { glyph: HouseGlyph, ...props });
}

export function ProjectIcon(props: IconProps) {
  return createElement(Drawn, { glyph: FolderSimpleGlyph, ...props });
}

export function AddProjectIcon(props: IconProps) {
  return createElement(Drawn, { glyph: FolderPlusGlyph, ...props });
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

export function AgentIcon(props: IconProps) {
  return createElement(Drawn, { glyph: RobotGlyph, ...props });
}

export function PermissionIcon(props: IconProps) {
  return createElement(Drawn, { glyph: ShieldWarningGlyph, ...props });
}

export function QuestionIcon(props: IconProps) {
  return createElement(Drawn, { glyph: ChatCircleDotsGlyph, ...props });
}

export function AttentionIcon(props: IconProps) {
  return createElement(Drawn, { glyph: BellRingingGlyph, ...props });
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

export function CancelledIcon(props: IconProps) {
  return createElement(Drawn, { glyph: ProhibitGlyph, ...props });
}

export function PendingIcon(props: IconProps) {
  return createElement(Drawn, { glyph: CircleGlyph, ...props });
}

export function InterruptIcon(props: IconProps) {
  return createElement(Drawn, { glyph: StopGlyph, ...props });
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

export function AttachIcon(props: IconProps) {
  return createElement(Drawn, { glyph: PaperclipGlyph, ...props });
}

export function SendIcon(props: IconProps) {
  return createElement(Drawn, { glyph: PaperPlaneRightGlyph, ...props });
}

export function NewRequestIcon(props: IconProps) {
  return createElement(Drawn, { glyph: PlusGlyph, ...props });
}

export function RequestIcon(props: IconProps) {
  return createElement(Drawn, { glyph: TrayGlyph, ...props });
}

export function ConversationIcon(props: IconProps) {
  return createElement(Drawn, { glyph: ChatsCircleGlyph, ...props });
}

export function ThinkingIcon(props: IconProps) {
  return createElement(Drawn, { glyph: BrainGlyph, ...props });
}

export function ActionsIcon(props: IconProps) {
  return createElement(Drawn, { glyph: StackGlyph, ...props });
}

export function JumpToEndIcon(props: IconProps) {
  return createElement(Drawn, { glyph: ArrowDownGlyph, ...props });
}

export function CompactedIcon(props: IconProps) {
  return createElement(Drawn, { glyph: ArrowsInSimpleGlyph, ...props });
}

export function RateLimitIcon(props: IconProps) {
  return createElement(Drawn, { glyph: GaugeGlyph, ...props });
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

export function PanelIcon(props: IconProps) {
  return createElement(Drawn, { glyph: SidebarSimpleGlyph, ...props });
}

export function MenuIcon(props: IconProps) {
  return createElement(Drawn, { glyph: ListGlyph, ...props });
}

export function StepsIcon(props: IconProps) {
  return createElement(Drawn, { glyph: ListChecksGlyph, ...props });
}

export function ReviewIcon(props: IconProps) {
  return createElement(Drawn, { glyph: GitPullRequestGlyph, ...props });
}

export function WebIcon(props: IconProps) {
  return createElement(Drawn, { glyph: GlobeGlyph, ...props });
}

export function DeliverableIcon(props: IconProps) {
  return createElement(Drawn, { glyph: PackageGlyph, ...props });
}

export function DetailsIcon(props: IconProps) {
  return createElement(Drawn, { glyph: InfoGlyph, ...props });
}

export function NotFoundIcon(props: IconProps) {
  return createElement(Drawn, { glyph: MagnifyingGlassGlyph, ...props });
}

export function CommandIcon(props: IconProps) {
  return createElement(Drawn, { glyph: TerminalWindowGlyph, ...props });
}

export function FileIcon(props: IconProps) {
  return createElement(Drawn, { glyph: FileTextGlyph, ...props });
}

export function EditIcon(props: IconProps) {
  return createElement(Drawn, { glyph: PencilSimpleLineGlyph, ...props });
}

export function WriteIcon(props: IconProps) {
  return createElement(Drawn, { glyph: FilePlusGlyph, ...props });
}

export function SearchIcon(props: IconProps) {
  return createElement(Drawn, { glyph: MagnifyingGlassGlyph, ...props });
}

export function SkillIcon(props: IconProps) {
  return createElement(Drawn, { glyph: LightningGlyph, ...props });
}

export function ToolIcon(props: IconProps) {
  return createElement(Drawn, { glyph: WrenchGlyph, ...props });
}

export function HelpIcon(props: IconProps) {
  return createElement(Drawn, { glyph: QuestionGlyph, ...props });
}

export function ShortcutsIcon(props: IconProps) {
  return createElement(Drawn, { glyph: KeyboardGlyph, ...props });
}

export function FirstStepsIcon(props: IconProps) {
  return createElement(Drawn, { glyph: FootprintsGlyph, ...props });
}

export function ThemeLightIcon(props: IconProps) {
  return createElement(Drawn, { glyph: SunGlyph, ...props });
}

export function ThemeDarkIcon(props: IconProps) {
  return createElement(Drawn, { glyph: MoonGlyph, ...props });
}

export function BrandIcon(props: IconProps) {
  return createElement(Drawn, { glyph: BroadcastGlyph, ...props });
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

export function SettingsIcon(props: IconProps) {
  return createElement(Drawn, { glyph: GearSixGlyph, ...props });
}

export function AlertsOnIcon(props: IconProps) {
  return createElement(Drawn, { glyph: BellGlyph, ...props });
}

export function AlertsOffIcon(props: IconProps) {
  return createElement(Drawn, { glyph: BellSlashGlyph, ...props });
}

export function HistoryIcon(props: IconProps) {
  return createElement(Drawn, { glyph: ClockCounterClockwiseGlyph, ...props });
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

export function EngineIcon(props: IconProps) {
  return createElement(Drawn, { glyph: CpuGlyph, ...props });
}

export function BranchIcon(props: IconProps) {
  return createElement(Drawn, { glyph: GitBranchGlyph, ...props });
}

export function SubagentIcon(props: IconProps) {
  return createElement(Drawn, { glyph: TreeStructureGlyph, ...props });
}

export function TasksIcon(props: IconProps) {
  return createElement(Drawn, { glyph: KanbanGlyph, ...props });
}

export function LoopFinishedIcon(props: IconProps) {
  return createElement(Drawn, { glyph: RocketGlyph, ...props });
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

export function TerminalIcon(props: IconProps) {
  return createElement(Drawn, { glyph: TerminalGlyph, ...props });
}

export function WorktreeIcon(props: IconProps) {
  return createElement(Drawn, { glyph: GitForkGlyph, ...props });
}

export function MachineIcon(props: IconProps) {
  return createElement(Drawn, { glyph: DesktopTowerGlyph, ...props });
}

export function HeavyWorkIcon(props: IconProps) {
  return createElement(Drawn, { glyph: BarbellGlyph, ...props });
}

export function ResumeIcon(props: IconProps) {
  return createElement(Drawn, { glyph: PlayGlyph, ...props });
}

export function MoveIcon(props: IconProps) {
  return createElement(Drawn, { glyph: ArrowsLeftRightGlyph, ...props });
}

export function TimeIcon(props: IconProps) {
  return createElement(Drawn, { glyph: TimerGlyph, ...props });
}

export function PlanIcon(props: IconProps) {
  return createElement(Drawn, { glyph: CalendarDotsGlyph, ...props });
}

export function CopyIcon(props: IconProps) {
  return createElement(Drawn, { glyph: CopySimpleGlyph, ...props });
}

export function EarlierIcon(props: IconProps) {
  return createElement(Drawn, { glyph: CaretUpGlyph, ...props });
}

export function LaterIcon(props: IconProps) {
  return createElement(Drawn, { glyph: CaretDownGlyph, ...props });
}

export function DestinationIcon(props: IconProps) {
  return createElement(Drawn, { glyph: CompassGlyph, ...props });
}
