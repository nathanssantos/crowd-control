import { ConnectorIcon, StepsIcon, Tab, TabList, TabPanel, Tabs } from '@crowd-control/ui';
import type { ReactNode } from 'react';
import { messages } from '../../messages.ts';

const words = messages.setup;

export type SetupTab = 'steps' | 'connections';

export interface SetupTabsProps {
  tab: SetupTab;
  onTabChange: (tab: SetupTab) => void;
  header: ReactNode;
  steps: ReactNode;
  connections: ReactNode;
}

const TABS: readonly SetupTab[] = ['steps', 'connections'];
const COLUMN = 'mx-auto flex w-full max-w-3xl flex-col gap-5';

export function SetupTabs({ tab, onTabChange, header, steps, connections }: SetupTabsProps) {
  return (
    <Tabs
      className="h-full"
      value={tab}
      onValueChange={(value) => {
        const chosen = TABS.find((candidate) => candidate === value);
        if (chosen) onTabChange(chosen);
      }}
    >
      <div className="shrink-0 px-4 pt-6">
        <div className={COLUMN}>
          {header}
          <TabList label={words.tabs}>
            <Tab value="steps">
              <StepsIcon />
              {words.stepsTab}
            </Tab>
            <Tab value="connections">
              <ConnectorIcon />
              {words.connectionsTab}
            </Tab>
          </TabList>
        </div>
      </div>
      <TabPanel value="steps">
        <div className={COLUMN}>{steps}</div>
      </TabPanel>
      <TabPanel value="connections">
        <div className={COLUMN}>{connections}</div>
      </TabPanel>
    </Tabs>
  );
}

export function SetupColumn({ header, steps }: { header: ReactNode; steps: ReactNode }) {
  return (
    <div className="h-full overflow-y-auto px-4 py-6">
      <div className={COLUMN}>
        {header}
        {steps}
      </div>
    </div>
  );
}
