import type { EngineChoice, EngineProfiles } from '@crowd-control/protocol';

const MODELS_THE_AGENT_TOOL_ACCEPTS: ReadonlySet<string> = new Set([
  'sonnet',
  'opus',
  'haiku',
  'fable',
]);

export function agentLevelInstructions(profiles: EngineProfiles): string {
  return [
    '# Crowd Control: levels for the agents you launch',
    'The person set two levels for the subagents you start with the Agent tool. You choose the level of each subagent by the task you hand it, and you pass it in the Agent tool call.',
    `- Complex work (implementing, reviewing, investigating, anything that needs judgment): ${levelOf(profiles.complex)}.`,
    `- Simple work (lookups, running a known command, mechanical edits, status checks): ${levelOf(profiles.simple)}.`,
    'When the definition of an agent type already sets its model or effort, keep the definition and do not pass that field. When in doubt, use the complex level.',
  ].join('\n');
}

function levelOf(choice: EngineChoice): string {
  const model =
    choice.model && MODELS_THE_AGENT_TOOL_ACCEPTS.has(choice.model)
      ? `model "${choice.model}"`
      : 'the model of this session (omit the model field)';
  const effort = choice.effort
    ? `effort "${choice.effort}"`
    : 'the default effort (omit the effort field)';
  return `${model}, ${effort}`;
}
