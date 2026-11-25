import { usePanelStore } from '../panelContext.ts';

export function useGuidedMode(): boolean {
  return usePanelStore((state) => state.workspace.settings.interfaceMode === 'guided');
}
