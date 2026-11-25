import { CLAMPED_TEXT_ATTRIBUTE } from '@crowd-control/ui';
import { type RefObject, useLayoutEffect, useState } from 'react';

export type CutText = 'nothing' | 'descriptions' | 'question';

const ROUNDING_SLACK = 1;

interface QuestionPieces {
  question: RefObject<HTMLElement | null>;
  textBox: RefObject<HTMLElement | null>;
  text: RefObject<HTMLElement | null>;
}

function whatIsCut(root: HTMLElement, box: HTMLElement, text: HTMLElement): CutText {
  if (text.offsetHeight - box.clientHeight > ROUNDING_SLACK) return 'question';
  const clamped = [...root.querySelectorAll<HTMLElement>(`[${CLAMPED_TEXT_ATTRIBUTE}]`)];
  return clamped.some((element) => element.scrollHeight - element.clientHeight > ROUNDING_SLACK)
    ? 'descriptions'
    : 'nothing';
}

export function useCutText({ question, textBox, text }: QuestionPieces, whole: boolean): CutText {
  const [cut, setCut] = useState<CutText>('nothing');
  useLayoutEffect(() => {
    const root = question.current;
    const box = textBox.current;
    const words = text.current;
    if (root === null || box === null || words === null) return undefined;
    const observer = new ResizeObserver(() => {
      setCut(whatIsCut(root, box, words));
    });
    observer.observe(box);
    return () => {
      observer.disconnect();
    };
  }, [question, textBox, text, whole]);
  return cut;
}
