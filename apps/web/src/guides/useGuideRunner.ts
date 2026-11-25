import type { WorkspaceState } from '@crowd-control/core';
import {
  type CoachmarkRect,
  type CoachmarkViewport,
  MODAL_DIALOG_ATTRIBUTE,
} from '@crowd-control/ui';
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { usePanelStoreApi } from '../panelContext.ts';
import { guideOf } from './catalog.ts';
import { currentStep, guideReducer, type GuideState, initialGuideState } from './guideReducer.ts';
import { readCompletedGuides, rememberCompletedGuides } from './progress.ts';
import { onGuideSignal, prepareForGuide } from './signals.ts';
import type { GuideFacts, GuideStep } from './types.ts';

const TARGET_TIMEOUT_MS = 3000;
const HELP_BUTTON = '[data-tour="help"]';
const FOCUSABLE = 'a[href], button:not(:disabled), input, textarea, [tabindex="0"]';
const SESSION_PATH = '/sessions/';
const BUSY_STATES: readonly string[] = ['working', 'waiting'];
const OPEN_DIALOGS = `[${MODAL_DIALOG_ATTRIBUTE}][data-state="open"]`;

export interface GuideGeometry {
  target: CoachmarkRect | null;
  viewport: CoachmarkViewport;
  dialogsOpenedDuringStep: number;
}

export interface GuideRunner {
  state: GuideState;
  step: GuideStep | null;
  geometry: GuideGeometry;
  start: (guideId: string) => void;
  next: () => void;
  back: () => void;
  skip: () => void;
  exit: () => void;
  focusTarget: () => void;
  targetHoldsFocus: () => boolean;
}

function factsOf(workspace: WorkspaceState): GuideFacts {
  const hasProject = Object.keys(workspace.projects).length > 0;
  const hasSession = Object.keys(workspace.sessions).length > 0;
  const hasAttention = Object.keys(workspace.attention).length > 0;
  return {
    'has-project': hasProject,
    'no-project': !hasProject,
    'has-session': hasSession,
    'no-session': !hasSession,
    'has-attention': hasAttention,
    'no-attention': !hasAttention,
  };
}

function sessionToShow(workspace: WorkspaceState): string | null {
  const sessions = Object.values(workspace.sessions).sort((a, b) =>
    b.lastActivityAt.localeCompare(a.lastActivityAt),
  );
  return (
    (sessions.find((session) => BUSY_STATES.includes(session.state)) ?? sessions[0])?.id ?? null
  );
}

function shownMatch(selector: string): Element | null {
  const matches = [...document.querySelectorAll(selector)];
  return matches.find((element) => element.getClientRects().length > 0) ?? matches[0] ?? null;
}

function openDialogCount(): number {
  return document.querySelectorAll(OPEN_DIALOGS).length;
}

function geometryOf(element: Element | null, dialogsAtStepStart: number): GuideGeometry {
  const box = element?.getBoundingClientRect();
  return {
    target: box ? { top: box.top, left: box.left, width: box.width, height: box.height } : null,
    viewport: { width: window.innerWidth, height: window.innerHeight },
    dialogsOpenedDuringStep: Math.max(0, openDialogCount() - dialogsAtStepStart),
  };
}

function sameGeometry(a: GuideGeometry, b: GuideGeometry): boolean {
  return (
    a.viewport.width === b.viewport.width &&
    a.viewport.height === b.viewport.height &&
    a.dialogsOpenedDuringStep === b.dialogsOpenedDuringStep &&
    a.target?.top === b.target?.top &&
    a.target?.left === b.target?.left &&
    a.target?.width === b.target?.width &&
    a.target?.height === b.target?.height
  );
}

export function useGuideRunner(): GuideRunner {
  const store = usePanelStoreApi();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [state, dispatch] = useReducer(guideReducer, undefined, () =>
    initialGuideState(readCompletedGuides()),
  );
  const [geometry, setGeometry] = useState<GuideGeometry>(() => geometryOf(null, 0));
  const targetElement = useRef<Element | null>(null);
  const navigation = useRef({ navigate, pathname });
  const wasActive = useRef(false);
  const step = currentStep(state);
  const isActive = state.active !== null;

  useEffect(() => {
    navigation.current = { navigate, pathname };
  });

  useEffect(() => {
    rememberCompletedGuides(state.completed);
  }, [state.completed]);

  useEffect(
    () =>
      onGuideSignal((signal) => {
        dispatch({ type: 'signal', signal });
      }),
    [],
  );

  useEffect(() => {
    if (wasActive.current && !isActive) {
      const dialogOnTop = [...document.querySelectorAll<HTMLElement>(OPEN_DIALOGS)].at(-1);
      (dialogOnTop ?? document.querySelector<HTMLElement>(HELP_BUTTON))?.focus();
    }
    wasActive.current = isActive;
  }, [isActive]);

  useEffect(() => {
    if (!step) return undefined;
    const { navigate: go, pathname: shown } = navigation.current;
    if (step.route === 'home' && shown !== '/') void go('/');
    if (step.route === 'session' && !shown.startsWith(SESSION_PATH)) {
      const sessionId = sessionToShow(store.getState().workspace);
      if (sessionId !== null) void go(`${SESSION_PATH}${encodeURIComponent(sessionId)}`);
    }
    const dialogsAtStepStart = openDialogCount();
    if (step.prepare !== undefined) prepareForGuide(step.prepare);
    const selector = step.target === null ? null : `[data-tour="${step.target}"]`;
    let found = false;
    let frame = 0;
    const locate = () => {
      const element = selector === null ? null : shownMatch(selector);
      targetElement.current = element;
      if (element === null) {
        if (!found && step.prepare !== undefined) prepareForGuide(step.prepare);
        return;
      }
      if (found) return;
      found = true;
      element.scrollIntoView({ block: 'center', inline: 'nearest' });
      dispatch({ type: 'target-found' });
    };
    const measure = () => {
      if (targetElement.current?.isConnected === false) locate();
      const measured = geometryOf(targetElement.current, dialogsAtStepStart);
      setGeometry((previous) => (sameGeometry(previous, measured) ? previous : measured));
      frame = requestAnimationFrame(measure);
    };
    const advanceOnClick = (event: MouseEvent) => {
      const clicked = event.target instanceof Node && targetElement.current?.contains(event.target);
      if (clicked === true) dispatch({ type: 'target-clicked' });
    };
    const observer = new MutationObserver(locate);
    observer.observe(document.body, { childList: true, subtree: true });
    locate();
    frame = requestAnimationFrame(measure);
    document.addEventListener('click', advanceOnClick, true);
    const timeout = setTimeout(() => {
      if (!found && selector !== null) dispatch({ type: 'target-missing' });
    }, TARGET_TIMEOUT_MS);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      clearTimeout(timeout);
      document.removeEventListener('click', advanceOnClick, true);
      targetElement.current = null;
    };
  }, [step, store]);

  const start = useCallback(
    (guideId: string) => {
      const guide = guideOf(guideId);
      if (guide === null) return;
      dispatch({ type: 'started', guide, facts: factsOf(store.getState().workspace) });
    },
    [store],
  );

  const focusTarget = useCallback(() => {
    const target = targetElement.current;
    const focusable =
      target?.matches(FOCUSABLE) === true ? target : target?.querySelector(FOCUSABLE);
    if (focusable instanceof HTMLElement) focusable.focus();
  }, []);

  const targetHoldsFocus = useCallback(
    () => targetElement.current?.contains(document.activeElement) === true,
    [],
  );

  return {
    state,
    step,
    geometry,
    start,
    next: useCallback(() => {
      dispatch({ type: 'next' });
    }, []),
    back: useCallback(() => {
      dispatch({ type: 'back' });
    }, []),
    skip: useCallback(() => {
      dispatch({ type: 'skipped' });
    }, []),
    exit: useCallback(() => {
      dispatch({ type: 'exited' });
    }, []),
    focusTarget,
    targetHoldsFocus,
  };
}
