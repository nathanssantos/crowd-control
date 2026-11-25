import { addAProject } from './addAProject.ts';
import { answerAnAgent } from './answerAnAgent.ts';
import { askAnAgent } from './askAnAgent.ts';
import { automaticMode } from './automaticMode.ts';
import { changePermissionMode } from './changePermissionMode.ts';
import { changeTheme } from './changeTheme.ts';
import { entryGuide } from './entryGuide.ts';
import { firstSteps } from './firstSteps.ts';
import { followALoop } from './followALoop.ts';
import { followTheWork } from './followTheWork.ts';
import { interruptAndContinue } from './interruptAndContinue.ts';
import { myTasks } from './myTasks.ts';
import { resumeConversation } from './resumeConversation.ts';
import { sessionFlowGuide } from './sessionFlowGuide.ts';
import { severalAccounts } from './severalAccounts.ts';
import { whatWaits } from './whatWaits.ts';
import type { Guide } from './types.ts';

export const GUIDES: Guide[] = [
  firstSteps,
  entryGuide,
  askAnAgent,
  answerAnAgent,
  followTheWork,
  sessionFlowGuide,
  followALoop,
  whatWaits,
  myTasks,
  severalAccounts,
  interruptAndContinue,
  resumeConversation,
  automaticMode,
  addAProject,
  changePermissionMode,
  changeTheme,
];

export function guideOf(guideId: string): Guide | null {
  return GUIDES.find((guide) => guide.id === guideId) ?? null;
}
