import { useState } from 'react';

export interface OpenedSteps {
  opened: Readonly<Record<string, boolean>>;
  onToggle: (stepId: string, open: boolean) => void;
}

export function useOpenedSteps(): OpenedSteps {
  const [opened, setOpened] = useState<Readonly<Record<string, boolean>>>({});
  return {
    opened,
    onToggle: (stepId, open) => {
      setOpened((before) => ({ ...before, [stepId]: open }));
    },
  };
}
