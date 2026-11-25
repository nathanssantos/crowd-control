import { useState } from 'react';
import { useBreakpoint } from '../../lib/useBreakpoint.ts';
import {
  type FlowPresentation,
  readFlowPresentation,
  rememberFlowPresentation,
} from './presentation.ts';

export interface FlowPresentationChoice {
  presentation: FlowPresentation;
  canChoose: boolean;
  choose: (presentation: FlowPresentation) => void;
}

export function useFlowPresentation(): FlowPresentationChoice {
  const roomForTheGraph = useBreakpoint('md');
  const [chosen, setChosen] = useState<FlowPresentation>(readFlowPresentation);
  return {
    presentation: roomForTheGraph ? chosen : 'list',
    canChoose: roomForTheGraph,
    choose: (presentation) => {
      setChosen(presentation);
      rememberFlowPresentation(presentation);
    },
  };
}
