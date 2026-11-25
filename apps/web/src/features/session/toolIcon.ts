import {
  CommandIcon,
  ConnectorIcon,
  EditIcon,
  FileIcon,
  type IconProps,
  QuestionIcon,
  SearchIcon,
  SkillIcon,
  StepsIcon,
  SubagentIcon,
  ToolIcon,
  WebIcon,
  WriteIcon,
} from '@crowd-control/ui';
import type { ReactNode } from 'react';

type ConceptIcon = (props: IconProps) => ReactNode;

const MCP_TOOL_PREFIX = 'mcp__';
const TASK_TOOL_PREFIX = 'Task';

const TOOL_ICONS: Partial<Record<string, ConceptIcon>> = {
  Bash: CommandIcon,
  BashOutput: CommandIcon,
  KillShell: CommandIcon,
  Read: FileIcon,
  NotebookRead: FileIcon,
  Edit: EditIcon,
  MultiEdit: EditIcon,
  NotebookEdit: EditIcon,
  Write: WriteIcon,
  Grep: SearchIcon,
  Glob: SearchIcon,
  WebFetch: WebIcon,
  WebSearch: WebIcon,
  Artifact: WebIcon,
  Agent: SubagentIcon,
  Skill: SkillIcon,
  TodoWrite: StepsIcon,
  AskUserQuestion: QuestionIcon,
};

export function toolIconOf(toolName: string): ConceptIcon {
  const known = TOOL_ICONS[toolName];
  if (known) return known;
  if (toolName.startsWith(MCP_TOOL_PREFIX)) return ConnectorIcon;
  if (toolName.startsWith(TASK_TOOL_PREFIX)) return StepsIcon;
  return ToolIcon;
}
