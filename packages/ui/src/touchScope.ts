import { createContext, createElement, type ReactNode, useContext } from 'react';
import type { TouchGrowth } from './controlSize.ts';

const TouchContext = createContext<TouchGrowth>('narrow-or-coarse');

export interface TouchScopeProps {
  growth: TouchGrowth;
  children: ReactNode;
}

export function TouchScope({ growth, children }: TouchScopeProps) {
  return createElement(TouchContext.Provider, { value: growth }, children);
}

export function useTouchGrowth(chosen: TouchGrowth | undefined): TouchGrowth {
  const scoped = useContext(TouchContext);
  return chosen ?? scoped;
}
