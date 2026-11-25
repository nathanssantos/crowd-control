import {
  MAX_WORK_ACTIONS,
  PROJECT_CONFIG_FILE,
  type ProjectConfigProblem,
} from '@crowd-control/protocol';
import { Banner, WarningIcon } from '@crowd-control/ui';
import { messages } from '../../messages.ts';

const words = messages.board.actionsProblem;

function problemText({ code, position, detail }: ProjectConfigProblem): string {
  switch (code) {
    case 'not_readable':
      return words.not_readable(detail);
    case 'invalid_action':
      return words.invalid_action(position ?? 0, detail);
    case 'unknown_icon':
      return words.unknown_icon(position ?? 0, detail);
    case 'too_many_actions':
      return words.too_many_actions(MAX_WORK_ACTIONS, detail);
  }
}

export function ActionsProblem({ problems }: { problems: ProjectConfigProblem[] }) {
  if (problems.length === 0) return null;
  return (
    <Banner tone="neutral" icon={<WarningIcon active />}>
      <p className="font-medium">{words.title(PROJECT_CONFIG_FILE)}</p>
      <ul className="text-xs">
        {problems.map((problem) => (
          <li key={`${problem.code}:${String(problem.position)}`} className="whitespace-pre-line">
            {problemText(problem)}
          </li>
        ))}
      </ul>
    </Banner>
  );
}
