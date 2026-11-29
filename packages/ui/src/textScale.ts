import { createContext, createElement, type ReactNode, useContext } from 'react';
import type { ControlSize } from './controlSize.ts';

export type TextScale = 'regular' | 'dense';

const TextScaleContext = createContext<TextScale>('regular');

export interface TextScaleScopeProps {
  scale: TextScale;
  children: ReactNode;
}

export function TextScaleScope({ scale, children }: TextScaleScopeProps) {
  return createElement(TextScaleContext.Provider, { value: scale }, children);
}

const BODY_TEXT: Record<TextScale, string> = {
  regular: 'text-sm',
  dense: 'text-dense',
};

export function useBodyText(): string {
  return BODY_TEXT[useContext(TextScaleContext)];
}

export function useBodyTextFor(size: ControlSize): string | false {
  const bodyText = useBodyText();
  return size === 'md' && bodyText;
}

export function useTextScale(): TextScale {
  return useContext(TextScaleContext);
}
