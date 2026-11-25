import {
  CheckIcon,
  Dialog,
  FirstStepsIcon,
  HelpIcon,
  IconButton,
  Kbd,
  Menu,
  MenuItem,
  MenuSeparator,
  ShortcutsIcon,
} from '@crowd-control/ui';
import { useRef, useState } from 'react';
import { messages } from '../messages.ts';
import { GUIDES } from './catalog.ts';
import { FIRST_STEPS_GUIDE_ID } from './guideIds.ts';

export interface HelpMenuProps {
  completed: string[];
  onStart: (guideId: string) => void;
}

export function HelpMenu({ completed, onStart }: HelpMenuProps) {
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const leavesFocusToTheGuide = useRef(false);

  const startGuide = (guideId: string) => {
    leavesFocusToTheGuide.current = true;
    onStart(guideId);
  };

  return (
    <>
      <Menu
        heading={messages.help.heading}
        onCloseAutoFocus={(event) => {
          if (leavesFocusToTheGuide.current) event.preventDefault();
          leavesFocusToTheGuide.current = false;
        }}
        trigger={
          <IconButton label={messages.help.button} data-tour="help">
            <HelpIcon size="header" />
          </IconButton>
        }
      >
        {GUIDES.map((guide) => (
          <MenuItem
            key={guide.id}
            title={guide.title}
            description={guide.description}
            {...(completed.includes(guide.id)
              ? {
                  trailing: (
                    <>
                      <CheckIcon className="text-success-ink" />
                      <span className="sr-only">{messages.help.completed}</span>
                    </>
                  ),
                }
              : {})}
            onSelect={() => {
              startGuide(guide.id);
            }}
          />
        ))}
        <MenuSeparator />
        <MenuItem
          title={messages.help.shortcuts}
          leading={<ShortcutsIcon />}
          onSelect={() => {
            setShortcutsOpen(true);
          }}
        />
        <MenuItem
          title={messages.help.reviewFirstSteps}
          leading={<FirstStepsIcon />}
          onSelect={() => {
            startGuide(FIRST_STEPS_GUIDE_ID);
          }}
        />
      </Menu>
      {shortcutsOpen ? (
        <Dialog
          open
          onOpenChange={setShortcutsOpen}
          title={messages.help.shortcuts}
          description={messages.help.shortcutsDescription}
          closeLabel={messages.close}
          size="sm"
        >
          <dl className="flex flex-col divide-y divide-line">
            {messages.help.shortcutList.map((shortcut) => (
              <div key={shortcut.action} className="flex items-center justify-between gap-4 py-2.5">
                <dt className="text-sm">{shortcut.action}</dt>
                <dd className="flex shrink-0 items-center gap-1">
                  {shortcut.keys.map((key) => (
                    <Kbd key={key}>{key}</Kbd>
                  ))}
                </dd>
              </div>
            ))}
          </dl>
        </Dialog>
      ) : null}
    </>
  );
}
