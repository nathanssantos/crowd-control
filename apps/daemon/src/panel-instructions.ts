import type { Timing, Timings, WorkToRelaunch } from '@crowd-control/core';
import { type EngineProfiles, ESTIMATE_TOOL, HAND_OVER_TOOL } from '@crowd-control/protocol';
import { agentLevelInstructions } from './agent-levels.ts';

const FOLLOWABLE_STEPS = [
  '# Crowd Control: steps the person can follow',
  'The person follows this work on a panel that draws your task list as steps. When a request takes three steps or more, write the steps with the task tools before you start (TaskCreate, with the dependencies where they exist) and keep each one up to date as you go (TaskUpdate).',
  'When the plan changes, change the list at once: add what is new, rename what changed, delete what was dropped. The list always shows the current plan, never the first one.',
  'A request of one or two steps needs no list. A skill that keeps its own list or ledger stays the source of its steps: do not duplicate it.',
].join('\n');

const SKILLS_FIRST = [
  '# Crowd Control: the skills of the project come first',
  'When a request is work the project has a skill for (a card or an epic to build, a review, a delivery, hours, a release), run that skill instead of doing its steps by hand, and use the scripts the skill ships.',
  'Choose between skills by their descriptions and by the rules of the project. When two skills fit, take the one the rules of the project name for that kind of task.',
].join('\n');

const HAND_OVER = [
  '# Crowd Control: hand over what you produce',
  `When a request produces something for the person to open (a report, a spreadsheet, an image, an exported file, a page or a document you created), hand it over with the ${HAND_OVER_TOOL} tool as soon as it is ready: once per thing, with a short title. The panel shows it as a card in the conversation, with a link.`,
  'A page you publish with the Artifact tool and a review you open with gh or glab are picked up by the panel on their own: do not hand those over again. Source files you edited are not deliverables.',
].join('\n');

const SAY_HOW_LONG = [
  '# Crowd Control: say how long it will take',
  `When a request will take more than about five minutes, call the ${ESTIMATE_TOOL} tool as soon as the plan is clear, with the minutes until it is done, and again only when that changes by a quarter or more. The panel shows the person the time you expect to finish. Waiting for an answer of the person does not count.`,
].join('\n');

export function panelInstructions(profiles: EngineProfiles): string {
  return [
    agentLevelInstructions(profiles),
    SKILLS_FIRST,
    FOLLOWABLE_STEPS,
    HAND_OVER,
    SAY_HOW_LONG,
  ].join('\n\n');
}

const TIMINGS_LISTED = 20;
const RUNS_THAT_MAKE_A_COMMAND_KNOWN = 2;
const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;

function spoken(durationMs: number): string {
  if (durationMs < MINUTE_MS) return `${String(Math.round(durationMs / SECOND_MS))} s`;
  const minutes = Math.round(durationMs / MINUTE_MS);
  if (minutes < 60) return `${String(minutes)} min`;
  const rest = minutes % 60;
  const hours = `${String(Math.floor(minutes / 60))} h`;
  return rest === 0 ? hours : `${hours} ${String(rest).padStart(2, '0')} min`;
}

function measuredLine(timing: Timing): string {
  const what = timing.kind === 'agent' ? `agent ${timing.label}` : `\`${timing.label}\``;
  const range =
    timing.runs > 1 && timing.longestMs - timing.shortestMs >= MINUTE_MS
      ? `, from ${spoken(timing.shortestMs)} to ${spoken(timing.longestMs)}`
      : '';
  const runs = timing.runs === 1 ? '1 run' : `${String(timing.runs)} runs`;
  return `- ${what}: ${spoken(timing.typicalMs)} (${runs}${range})`;
}

export function measuredTimesInstructions(timings: Timings): string | null {
  const latest = Object.values(timings)
    .filter((timing) => timing.kind === 'agent' || timing.runs >= RUNS_THAT_MAKE_A_COMMAND_KNOWN)
    .sort((a, b) => b.lastAt.localeCompare(a.lastAt))
    .slice(0, TIMINGS_LISTED);
  if (latest.length === 0) return null;
  return [
    '# Crowd Control: how long things take on this machine',
    'The panel measured these in this project, on this machine. Each number is the typical time of the last runs:',
    ...latest.map(measuredLine),
    'When you start something long (a gate, a build, a deploy, an agent in the background), say how long it takes and the time you expect it to end. Where the project keeps its own measured time for that thing, that one wins. Otherwise use these. For anything with no measured time, say there is none yet.',
  ].join('\n');
}

export function reopenedInstructions(stopped: WorkToRelaunch[]): string {
  const known = stopped.map((work) =>
    work.command ? `- ${work.description}: \`${work.command}\`` : `- ${work.description}`,
  );
  return [
    '# Crowd Control: this conversation was reopened in a new process',
    'Everything this conversation had left running in the background stopped with the old process: watchers, monitors, scheduled ticks and background commands. None of them is running now.',
    'Before you continue the work, relaunch what is still needed, the way the skill that started it says. Do not relaunch what already did its job.',
    ...(known.length > 0
      ? ['The panel knows these were running when the process ended:', ...known]
      : ['The panel has no list of what was running: check the conversation.']),
  ].join('\n');
}
