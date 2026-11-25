import { useState } from 'react';
import { useBreakpoint } from '../../lib/useBreakpoint.ts';
import {
  readWorkPresentation,
  rememberWorkPresentation,
  type WorkPresentation,
} from './workViews.ts';

export interface WorkPresentationChoice {
  presentation: WorkPresentation;
  choose: (presentation: WorkPresentation) => void;
}

export function useWorkPresentation(): WorkPresentationChoice {
  const roomForTheBoard = useBreakpoint('lg');
  const [chosen, setChosen] = useState<WorkPresentation | null>(readWorkPresentation);
  return {
    presentation: chosen ?? (roomForTheBoard ? 'board' : 'list'),
    choose: (presentation) => {
      setChosen(presentation);
      rememberWorkPresentation(presentation);
    },
  };
}
