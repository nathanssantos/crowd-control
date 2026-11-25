import {
  CommandIcon,
  ConnectorIcon,
  EditIcon,
  FileIcon,
  QuestionIcon,
  SearchIcon,
  SkillIcon,
  StepsIcon,
  SubagentIcon,
  ToolIcon,
  WebIcon,
  WriteIcon,
} from '@crowd-control/ui';
import { describe, expect, it } from 'vitest';
import { toolIconOf } from './toolIcon.ts';

describe('the icon of a tool row', () => {
  it.each([
    ['Bash', CommandIcon],
    ['Read', FileIcon],
    ['Edit', EditIcon],
    ['Write', WriteIcon],
    ['Grep', SearchIcon],
    ['Glob', SearchIcon],
    ['WebFetch', WebIcon],
    ['WebSearch', WebIcon],
    ['Agent', SubagentIcon],
    ['Skill', SkillIcon],
    ['TaskCreate', StepsIcon],
    ['TaskUpdate', StepsIcon],
    ['TaskList', StepsIcon],
    ['AskUserQuestion', QuestionIcon],
  ])('%s has the icon of what it does', (toolName, icon) => {
    expect(toolIconOf(toolName)).toBe(icon);
  });

  it('a tool of an MCP server has the connector icon, whatever the server', () => {
    expect(toolIconOf('mcp__clickup__get_task')).toBe(ConnectorIcon);
    expect(toolIconOf('mcp__playwright__browser_click')).toBe(ConnectorIcon);
  });

  it('a tool the panel does not know has the neutral tool icon', () => {
    expect(toolIconOf('SomethingNew')).toBe(ToolIcon);
    expect(toolIconOf('')).toBe(ToolIcon);
  });
});
