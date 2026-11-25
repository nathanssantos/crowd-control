import {
  CommandIcon,
  ConnectorIcon,
  PulseDot,
  StepsIcon,
  Tab,
  TabList,
  TabPanel,
  Tabs,
} from '@crowd-control/ui';
import type { ReactNode } from 'react';
import { messages } from '../../messages.ts';
import { TerminalPanel } from './terminal/TerminalPanel.tsx';
import type { TerminalDesk } from './terminal/useTerminalDesk.ts';

const words = messages.setup;

export type SetupTab = 'steps' | 'connections' | 'terminal';

export interface SetupTabsProps {
  tab: SetupTab;
  onTabChange: (tab: SetupTab) => void;
  header: ReactNode;
  steps: ReactNode;
  connections?: ReactNode;
  desk: TerminalDesk;
}

const TABS: readonly SetupTab[] = ['steps', 'connections', 'terminal'];
const COLUMN = 'mx-auto flex w-full max-w-3xl flex-col gap-5';

export function SetupTabs({ tab, onTabChange, header, steps, connections, desk }: SetupTabsProps) {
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
            {connections === undefined ? null : (
              <Tab value="connections">
                <ConnectorIcon />
                {words.connectionsTab}
              </Tab>
            )}
            <Tab value="terminal">
              <CommandIcon />
              {words.terminalTab}
              {desk.busy ? <PulseDot className="text-accent-ink" /> : null}
            </Tab>
          </TabList>
        </div>
      </div>
      <TabPanel value="steps">
        <div className={COLUMN}>{steps}</div>
      </TabPanel>
      {connections === undefined ? null : (
        <TabPanel value="connections">
          <div className={COLUMN}>{connections}</div>
        </TabPanel>
      )}
      <TabPanel value="terminal" keepMounted>
        <div className={COLUMN}>
          <TerminalPanel desk={desk} />
        </div>
      </TabPanel>
    </Tabs>
  );
}
