import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { cx } from '../cx.ts';
import { CLAMPED_TEXT_ATTRIBUTE } from '../focusRing.ts';
import { Banner } from './Banner.tsx';
import { Button } from './Button.tsx';
import { Card, CardTitle } from './Card.tsx';
import { Checkbox } from './Checkbox.tsx';
import { Coachmark } from './Coachmark.tsx';
import { Collapsible } from './Collapsible.tsx';
import { Dialog } from './Dialog.tsx';
import { EmptyState } from './EmptyState.tsx';
import { IconButton } from './IconButton.tsx';
import { Menu, MenuItem, MenuSeparator } from './Menu.tsx';
import { Popover } from './Popover.tsx';
import { PulseDot } from './PulseDot.tsx';
import { RadioGroup, RadioOption } from './RadioGroup.tsx';
import { ScrollArea } from './ScrollArea.tsx';
import { SegmentedRadio } from './SegmentedRadio.tsx';
import { Select } from './Select.tsx';
import { SkeletonRows } from './Skeleton.tsx';
import { Spinner } from './Spinner.tsx';
import { StateChip } from './StateChip.tsx';
import { Tab, TabList, TabPanel, Tabs } from './Tabs.tsx';
import { TextArea } from './TextArea.tsx';
import { TextField } from './TextField.tsx';
import { TextLink } from './TextLink.tsx';

describe('class name helper', () => {
  it('joins what is set and drops what is not', () => {
    expect(cx('a', false, null, undefined, 'b')).toBe('a b');
  });
});

describe('button', () => {
  it('does not submit the form it sits in unless asked to', async () => {
    const onSubmit = vi.fn<() => void>();
    render(
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit();
        }}
      >
        <Button>Plain</Button>
        <Button type="submit">Submit</Button>
      </form>,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Plain' }));
    expect(onSubmit).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Submit' }));
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('rendered as its child becomes that element instead of a button', () => {
    render(
      <Button asChild>
        <a href="/home">Home</a>
      </Button>,
    );
    expect(screen.getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/home');
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('icon button', () => {
  it('is named by its label', () => {
    render(
      <IconButton label="Close">
        <svg aria-hidden="true" />
      </IconButton>,
    );
    expect(screen.getByRole('button', { name: 'Close' })).toBeInTheDocument();
  });

  it('shows its label as a tooltip when it gets keyboard focus', async () => {
    render(
      <IconButton label="Attach">
        <svg aria-hidden="true" />
      </IconButton>,
    );
    await userEvent.setup().tab();
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Attach');
  });

  it('without tooltip shows none on focus', async () => {
    render(
      <IconButton label="Attach" tooltip={false}>
        <svg aria-hidden="true" />
      </IconButton>,
    );
    await userEvent.setup().tab();
    expect(screen.getByRole('button', { name: 'Attach' })).toHaveFocus();
    expect(screen.queryByRole('tooltip')).toBeNull();
  });
});

describe('state chip', () => {
  it('shows its label as text', () => {
    render(<StateChip tone="success" icon={<svg />} label="Done" />);
    expect(screen.getByText('Done')).toBeVisible();
  });

  it('in compact form keeps the label for who cannot see the icon', () => {
    render(<StateChip tone="success" icon={<svg />} label="Done" compact />);
    expect(screen.getByText('Done')).toBeInTheDocument();
  });
});

describe('card', () => {
  it('rendered as its child keeps the semantics of that element', () => {
    render(
      <Card asChild>
        <article aria-label="Request">
          <CardTitle asChild>
            <h2>Title</h2>
          </CardTitle>
        </article>
      </Card>,
    );
    expect(
      within(screen.getByRole('article', { name: 'Request' })).getByRole('heading', { level: 2 }),
    ).toHaveTextContent('Title');
  });

  it('by default titles with a level three heading', () => {
    render(
      <Card>
        <CardTitle>Title</CardTitle>
      </Card>,
    );
    expect(screen.getByRole('heading', { level: 3, name: 'Title' })).toBeInTheDocument();
  });
});

describe('dialog', () => {
  function renderDialog(extra: { description?: string; footer?: boolean; titleHidden?: boolean }) {
    const onOpenChange = vi.fn<(open: boolean) => void>();
    render(
      <Dialog
        open
        onOpenChange={onOpenChange}
        title="New request"
        closeLabel="Close"
        {...(extra.description === undefined ? {} : { description: extra.description })}
        {...(extra.footer === true ? { footer: <button type="button">Send</button> } : {})}
        {...(extra.titleHidden === true ? { titleHidden: true } : {})}
      >
        <input aria-label="Request text" />
      </Dialog>,
    );
    return { onOpenChange, user: userEvent.setup() };
  }

  it('is named by its title', () => {
    renderDialog({});
    expect(screen.getByRole('dialog', { name: 'New request' })).toBeInTheDocument();
  });

  it('is described by its description when it has one', () => {
    renderDialog({ description: 'Write it like in the terminal.' });
    expect(screen.getByRole('dialog')).toHaveAccessibleDescription(
      'Write it like in the terminal.',
    );
  });

  it('keeps the name when the title is visually hidden', () => {
    renderDialog({ titleHidden: true });
    expect(screen.getByRole('dialog', { name: 'New request' })).toBeInTheDocument();
  });

  it('puts the first focus in its content, not in the close button', () => {
    renderDialog({});
    expect(screen.getByRole('textbox', { name: 'Request text' })).toHaveFocus();
  });

  it('Escape asks to close', async () => {
    const { onOpenChange, user } = renderDialog({});
    await user.keyboard('{Escape}');
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('the close button asks to close', async () => {
    const { onOpenChange, user } = renderDialog({});
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it('shows the footer it was given', () => {
    renderDialog({ footer: true });
    expect(screen.getByRole('button', { name: 'Send' })).toBeInTheDocument();
  });

  it('closing gives the focus back to what had it before opening', async () => {
    function Opener() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button
            type="button"
            onClick={() => {
              setOpen(true);
            }}
          >
            Open
          </button>
          {open ? (
            <Dialog open onOpenChange={setOpen} title="New request" closeLabel="Close">
              <input aria-label="Request text" />
            </Dialog>
          ) : null}
        </>
      );
    }
    render(<Opener />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Open' }));
    expect(screen.getByRole('textbox', { name: 'Request text' })).toHaveFocus();
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Open' })).toHaveFocus();
    });
  });

  it('closed renders nothing', () => {
    render(
      <Dialog open={false} onOpenChange={vi.fn<(open: boolean) => void>()} title="T" closeLabel="C">
        <p>content</p>
      </Dialog>,
    );
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('select', () => {
  const options = [
    { value: 'shop', label: 'Shop' },
    { value: 'warehouse', label: 'Warehouse' },
    { value: 'archive', label: 'Archive', disabled: true },
  ];

  it('is named by its label and shows the chosen option', () => {
    render(<Select label="Project" value="warehouse" options={options} onValueChange={vi.fn()} />);
    expect(screen.getByRole('combobox', { name: 'Project' })).toHaveTextContent('Warehouse');
  });

  it('keeps the name when the label is visually hidden', () => {
    render(
      <Select label="Project" labelHidden value="shop" options={options} onValueChange={vi.fn()} />,
    );
    expect(screen.getByRole('combobox', { name: 'Project' })).toBeInTheDocument();
  });

  it('choosing an option reports its value', async () => {
    const onValueChange = vi.fn<(value: string) => void>();
    render(<Select label="Project" value="shop" options={options} onValueChange={onValueChange} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('combobox', { name: 'Project' }));
    await user.click(await screen.findByRole('option', { name: 'Warehouse' }));
    expect(onValueChange).toHaveBeenCalledWith('warehouse');
  });

  it('the keyboard alone can choose an option', async () => {
    const onValueChange = vi.fn<(value: string) => void>();
    render(<Select label="Project" value="shop" options={options} onValueChange={onValueChange} />);
    const user = userEvent.setup();
    await user.tab();
    await user.keyboard('{Enter}');
    await screen.findByRole('option', { name: 'Warehouse' });
    await user.keyboard('{ArrowDown}{Enter}');
    expect(onValueChange).toHaveBeenCalledWith('warehouse');
  });

  it('a disabled option is offered as disabled', async () => {
    render(<Select label="Project" value="shop" options={options} onValueChange={vi.fn()} />);
    await userEvent.setup().click(screen.getByRole('combobox', { name: 'Project' }));
    expect(await screen.findByRole('option', { name: 'Archive' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
  });

  it('without a value shows the placeholder', () => {
    render(
      <Select
        label="Mode"
        value=""
        placeholder="bypassPermissions"
        options={options}
        onValueChange={vi.fn()}
      />,
    );
    expect(screen.getByRole('combobox', { name: 'Mode' })).toHaveTextContent('bypassPermissions');
  });

  it('disabled does not open', async () => {
    render(
      <Select label="Project" value="shop" options={options} onValueChange={vi.fn()} disabled />,
    );
    await userEvent.setup().click(screen.getByRole('combobox', { name: 'Project' }));
    expect(screen.queryByRole('option')).toBeNull();
  });
});

describe('radio group', () => {
  function Destinations({ disabled = false }: { disabled?: boolean }) {
    const [value, setValue] = useState<string | null>(null);
    return (
      <RadioGroup label="Destination" value={value} onValueChange={setValue} disabled={disabled}>
        <RadioOption value="main" label="Project agent" description="The main conversation" />
        <RadioOption value="new" label="New session">
          <p>extra content of the option</p>
        </RadioOption>
      </RadioGroup>
    );
  }

  it('is named by its label and starts with nothing chosen', () => {
    render(<Destinations />);
    expect(screen.getByRole('radiogroup', { name: 'Destination' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Project agent' })).not.toBeChecked();
  });

  it('clicking the text of an option chooses it', async () => {
    render(<Destinations />);
    await userEvent.setup().click(screen.getByText('New session'));
    expect(screen.getByRole('radio', { name: 'New session' })).toBeChecked();
  });

  it('an option is described by its description', () => {
    render(<Destinations />);
    expect(screen.getByRole('radio', { name: 'Project agent' })).toHaveAccessibleDescription(
      'The main conversation',
    );
  });

  it('an option shows the content it was given', () => {
    render(<Destinations />);
    expect(screen.getByText('extra content of the option')).toBeInTheDocument();
  });

  it('disabled chooses nothing', async () => {
    render(<Destinations disabled />);
    await userEvent.setup().click(screen.getByText('New session'));
    expect(screen.getByRole('radio', { name: 'New session' })).not.toBeChecked();
  });

  it('clicking the description of an option chooses it', async () => {
    render(<Destinations />);
    await userEvent.setup().click(screen.getByText('The main conversation'));
    expect(screen.getByRole('radio', { name: 'Project agent' })).toBeChecked();
  });

  it('clicking the content given to an option does not choose it', async () => {
    render(<Destinations />);
    await userEvent.setup().click(screen.getByText('extra content of the option'));
    expect(screen.getByRole('radio', { name: 'New session' })).not.toBeChecked();
  });

  it('takes its name from another element when told which', () => {
    render(
      <>
        <p id="asked">Where does the request go?</p>
        <RadioGroup labelledBy="asked" value={null} onValueChange={() => undefined}>
          <RadioOption value="main" label="Project agent" />
        </RadioGroup>
      </>,
    );
    expect(
      screen.getByRole('radiogroup', { name: 'Where does the request go?' }),
    ).toBeInTheDocument();
  });

  it('a description that may be cut is marked for whoever measures it', () => {
    render(
      <RadioGroup label="Destination" value={null} onValueChange={() => undefined}>
        <RadioOption value="main" label="Project agent" description="Cut" descriptionClamped />
        <RadioOption value="new" label="New session" description="Whole" />
      </RadioGroup>,
    );
    expect(screen.getByText('Cut')).toHaveAttribute(CLAMPED_TEXT_ATTRIBUTE);
    expect(screen.getByText('Whole')).not.toHaveAttribute(CLAMPED_TEXT_ATTRIBUTE);
  });
});

describe('checkbox', () => {
  function Card({ disabled = false }: { disabled?: boolean }) {
    const [checked, setChecked] = useState(false);
    return (
      <Checkbox
        label="Story"
        description="The card of the story"
        checked={checked}
        onCheckedChange={setChecked}
        disabled={disabled}
      >
        <p>extra content of the checkbox</p>
      </Checkbox>
    );
  }

  it('clicking its description checks it', async () => {
    render(<Card />);
    await userEvent.setup().click(screen.getByText('The card of the story'));
    expect(screen.getByRole('checkbox', { name: 'Story' })).toBeChecked();
  });

  it('clicking its text checks and unchecks it', async () => {
    render(<Card />);
    const user = userEvent.setup();
    await user.click(screen.getByText('Story'));
    expect(screen.getByRole('checkbox', { name: 'Story' })).toBeChecked();
    await user.click(screen.getByText('Story'));
    expect(screen.getByRole('checkbox', { name: 'Story' })).not.toBeChecked();
  });

  it('is described by its description and shows its content', () => {
    render(<Card />);
    expect(screen.getByRole('checkbox', { name: 'Story' })).toHaveAccessibleDescription(
      'The card of the story',
    );
    expect(screen.getByText('extra content of the checkbox')).toBeInTheDocument();
  });

  it('disabled does not change', async () => {
    render(<Card disabled />);
    await userEvent.setup().click(screen.getByText('Story'));
    expect(screen.getByRole('checkbox', { name: 'Story' })).not.toBeChecked();
  });
});

describe('tabs', () => {
  function Panel() {
    const [tab, setTab] = useState('steps');
    return (
      <Tabs value={tab} onValueChange={setTab}>
        <TabList label="Session panel">
          <Tab value="steps">Steps</Tab>
          <Tab value="agents">Agents</Tab>
        </TabList>
        <TabPanel value="steps">the steps</TabPanel>
        <TabPanel value="agents">the agents</TabPanel>
      </Tabs>
    );
  }

  it('shows only the panel of the chosen tab', async () => {
    render(<Panel />);
    expect(screen.getByRole('tablist', { name: 'Session panel' })).toBeInTheDocument();
    expect(screen.getByRole('tabpanel')).toHaveTextContent('the steps');
    await userEvent.setup().click(screen.getByRole('tab', { name: 'Agents' }));
    expect(screen.getByRole('tabpanel')).toHaveTextContent('the agents');
  });

  it('the arrow keys move between tabs', async () => {
    render(<Panel />);
    const user = userEvent.setup();
    await user.tab();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'Agents' })).toHaveAttribute('aria-selected', 'true');
  });
});

describe('collapsible', () => {
  it('hides its content until it is opened and says whether it is open', async () => {
    render(<Collapsible summary="Thinking">the reasoning</Collapsible>);
    const trigger = screen.getByRole('button', { name: 'Thinking' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('the reasoning')).toBeNull();
    await userEvent.setup().click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('the reasoning')).toBeInTheDocument();
  });

  it('can start open', () => {
    render(
      <Collapsible summary="Thinking" defaultOpen>
        the reasoning
      </Collapsible>,
    );
    expect(screen.getByText('the reasoning')).toBeInTheDocument();
  });

  it('controlled from outside reports the change and waits for it', async () => {
    const onOpenChange = vi.fn<(open: boolean) => void>();
    render(
      <Collapsible summary="Thinking" open={false} onOpenChange={onOpenChange}>
        the reasoning
      </Collapsible>,
    );
    await userEvent.setup().click(screen.getByRole('button', { name: 'Thinking' }));
    expect(onOpenChange).toHaveBeenCalledWith(true);
    expect(screen.queryByText('the reasoning')).toBeNull();
  });
});

describe('text fields', () => {
  it('a text area is named by its label and described by its hint', () => {
    render(<TextArea label="Reason" hint="The agent reads it." />);
    const field = screen.getByRole('textbox', { name: 'Reason' });
    expect(field).toHaveAccessibleDescription('The agent reads it.');
  });

  it('a text area keeps its name when the label is visually hidden', () => {
    render(<TextArea label="Message" labelHidden />);
    expect(screen.getByRole('textbox', { name: 'Message' })).toBeInTheDocument();
  });

  it('a text field is named by its label and described by its hint', () => {
    render(<TextField label="Name" hint="Blank takes the folder name." />);
    expect(screen.getByRole('textbox', { name: 'Name' })).toHaveAccessibleDescription(
      'Blank takes the folder name.',
    );
  });

  it('a text field keeps its name when the label is visually hidden', () => {
    render(<TextField label="Your answer" labelHidden />);
    expect(screen.getByRole('textbox', { name: 'Your answer' })).toBeInTheDocument();
  });
});

describe('feedback pieces', () => {
  it('a banner with a role announces its content and shows its action', () => {
    render(
      <Banner
        tone="danger"
        role="alert"
        icon={<svg />}
        action={<button type="button">Retry</button>}
      >
        It failed.
      </Banner>,
    );
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('It failed.');
    expect(within(alert).getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });

  it('a banner without a role is plain content', () => {
    render(
      <Banner tone="neutral" icon={<svg />}>
        Context compacted.
      </Banner>,
    );
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.getByText('Context compacted.')).toBeInTheDocument();
  });

  it('an empty state shows title, description, icon and action', () => {
    render(
      <EmptyState
        icon={<svg data-testid="empty-icon" />}
        title="Nothing yet"
        description="It appears here."
        action={<button type="button">Add</button>}
      />,
    );
    expect(screen.getByText('Nothing yet')).toBeInTheDocument();
    expect(screen.getByText('It appears here.')).toBeInTheDocument();
    expect(screen.getByTestId('empty-icon')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add' })).toBeInTheDocument();
  });

  it('an empty state with only a title shows only the title', () => {
    render(<EmptyState title="Nothing yet" />);
    expect(screen.getByText('Nothing yet')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('a spinner with a label says what is happening', () => {
    render(<Spinner label="Running" />);
    expect(screen.getByText('Running')).toBeInTheDocument();
  });

  it('a scroll area is a named region reachable by keyboard', async () => {
    render(<ScrollArea label="Output">long text</ScrollArea>);
    await userEvent.setup().tab();
    expect(screen.getByRole('group', { name: 'Output' })).toHaveFocus();
  });

  it('a text link rendered as its child keeps the destination of the child', () => {
    render(
      <TextLink asChild>
        <a href="/sessions/s1">Open</a>
      </TextLink>,
    );
    expect(screen.getByRole('link', { name: 'Open' })).toHaveAttribute('href', '/sessions/s1');
  });

  it('a text link by itself is a link', () => {
    render(<TextLink href="https://example.test">Out</TextLink>);
    expect(screen.getByRole('link', { name: 'Out' })).toHaveAttribute(
      'href',
      'https://example.test',
    );
  });
});

describe('menu', () => {
  function renderMenu(onSelect = vi.fn<() => void>()) {
    render(
      <Menu heading="What do you want to do?" trigger={<button type="button">Help</button>}>
        <MenuItem title="Ask an agent" description="One sentence" onSelect={onSelect} />
        <MenuSeparator />
        <MenuItem
          title="Shortcuts"
          leading={<svg data-testid="leading" />}
          trailing={<span>Done</span>}
          onSelect={vi.fn<() => void>()}
        />
      </Menu>,
    );
    return { onSelect, user: userEvent.setup() };
  }

  it('opens from its trigger with the heading and the items', async () => {
    const { user } = renderMenu();
    expect(screen.queryByRole('menu')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Help' }));
    const menu = screen.getByRole('menu');
    expect(within(menu).getByText('What do you want to do?')).toBeInTheDocument();
    expect(within(menu).getByRole('menuitem', { name: /Ask an agent/ })).toHaveTextContent(
      'One sentence',
    );
    expect(within(menu).getByRole('separator')).toBeInTheDocument();
    expect(within(menu).getByRole('menuitem', { name: /Shortcuts/ })).toHaveTextContent('Done');
    expect(screen.getByTestId('leading')).toBeInTheDocument();
  });

  it('choosing an item calls it and closes the menu', async () => {
    const { onSelect, user } = renderMenu();
    await user.click(screen.getByRole('button', { name: 'Help' }));
    await user.click(screen.getByRole('menuitem', { name: /Ask an agent/ }));
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('the keyboard alone opens it and chooses an item', async () => {
    const { onSelect, user } = renderMenu();
    await user.tab();
    await user.keyboard('{Enter}');
    await screen.findByRole('menu');
    await user.keyboard('{Enter}');
    expect(onSelect).toHaveBeenCalledTimes(1);
  });
});

describe('coachmark', () => {
  const viewport = { width: 1280, height: 800 };

  function renderCoachmark(extra: Partial<Parameters<typeof Coachmark>[0]> = {}) {
    const onEscape = vi.fn<() => void>();
    const onTabOut = vi.fn<() => void>();
    render(
      <>
        <button type="button">Outside</button>
        <Coachmark
          target={{ top: 100, left: 200, width: 120, height: 40 }}
          viewport={viewport}
          sheet={false}
          title="Open the request"
          progress="Step 1 of 3"
          takeFocus={() => true}
          onEscape={onEscape}
          onTabOut={onTabOut}
          actions={
            <>
              <button type="button">Leave</button>
              <button type="button">Next</button>
            </>
          }
          {...extra}
        >
          <p>Click the button.</p>
        </Coachmark>
      </>,
    );
    return { onEscape, onTabOut, user: userEvent.setup({ pointerEventsCheck: 0 }) };
  }

  it('is a dialog named by the step, described by its text, with the progress', () => {
    renderCoachmark();
    const step = screen.getByRole('dialog', { name: 'Open the request' });
    expect(step).toHaveAccessibleDescription('Click the button.');
    expect(step).toHaveTextContent('Step 1 of 3');
  });

  it('takes the focus when the step opens, unless it is told not to', () => {
    renderCoachmark();
    expect(screen.getByRole('dialog')).toHaveFocus();
  });

  it('leaves the focus where it is when the target already holds it', () => {
    renderCoachmark({ takeFocus: () => false });
    expect(screen.getByRole('dialog')).not.toHaveFocus();
  });

  it('cuts a hole around the target, with a margin, and dims the four sides', () => {
    renderCoachmark();
    const cutout = document.querySelector<HTMLElement>('[data-guide-cutout]');
    expect(cutout?.style).toMatchObject({
      top: '94px',
      left: '194px',
      width: '132px',
      height: '52px',
    });
    expect(document.querySelectorAll('div[data-guide-layer].fixed')).toHaveLength(4);
  });

  it('without a target it dims everything and cuts no hole', () => {
    renderCoachmark({ target: null });
    expect(document.querySelector('[data-guide-cutout]')).toBeNull();
    expect(document.querySelectorAll('div[data-guide-layer].fixed')).toHaveLength(1);
  });

  it('Escape asks to leave', async () => {
    const { onEscape, user } = renderCoachmark();
    await user.keyboard('{Escape}');
    expect(onEscape).toHaveBeenCalledTimes(1);
  });

  it('Tab past the last button hands the focus to the target', async () => {
    const { onTabOut, user } = renderCoachmark();
    screen.getByRole('button', { name: 'Next' }).focus();
    await user.tab();
    expect(onTabOut).toHaveBeenCalledTimes(1);
  });

  it('Tab between its buttons stays inside', async () => {
    const { onTabOut, user } = renderCoachmark();
    screen.getByRole('button', { name: 'Leave' }).focus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Next' })).toHaveFocus();
    expect(onTabOut).not.toHaveBeenCalled();
  });

  it('with no target Tab wraps around its own buttons', async () => {
    const { user } = renderCoachmark({ target: null, onTabOut: null });
    screen.getByRole('button', { name: 'Next' }).focus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Leave' })).toHaveFocus();
    await user.tab({ shift: true });
    expect(screen.getByRole('button', { name: 'Next' })).toHaveFocus();
  });

  it('as a sheet it still shows the step', () => {
    renderCoachmark({ sheet: true });
    expect(screen.getByRole('dialog', { name: 'Open the request' })).toBeInTheDocument();
  });

  it('a dialog that opens with the guide neither hides it nor closes when it is clicked', async () => {
    const onOpenChange = vi.fn<(open: boolean) => void>();
    render(
      <>
        <Dialog open onOpenChange={onOpenChange} title="New request" closeLabel="Close">
          <input aria-label="Request text" />
        </Dialog>
        <Coachmark
          target={null}
          viewport={viewport}
          sheet={false}
          title="Write"
          progress="Step 2 of 3"
          takeFocus={() => false}
          onEscape={vi.fn<() => void>()}
          onTabOut={null}
          actions={<button type="button">Next</button>}
        >
          <p>Write it.</p>
        </Coachmark>
      </>,
    );
    await userEvent
      .setup({ pointerEventsCheck: 0 })
      .click(screen.getByRole('button', { name: 'Next' }));
    expect(onOpenChange).not.toHaveBeenCalled();
  });
});

describe('small pieces', () => {
  it('a plain state chip keeps the icon and the words, without a surface of its own', () => {
    render(<StateChip tone="accent" icon={<span data-testid="icon" />} label="Working" plain />);
    expect(screen.getByTestId('icon')).toBeInTheDocument();
    expect(screen.getByText('Working')).toHaveClass('text-accent-ink');
    expect(screen.getByText('Working')).not.toHaveClass('bg-accent-soft');
  });

  it('a pulse dot with a label says what is happening', () => {
    render(<PulseDot label="Working" />);
    expect(screen.getByText('Working')).toBeInTheDocument();
  });

  it('skeleton rows say that something is loading', () => {
    render(<SkeletonRows label="Loading the conversation" rows={3} />);
    expect(screen.getByRole('status')).toHaveTextContent('Loading the conversation');
  });

  it('a select can say what it chooses inside the control, and keeps the name of its label', () => {
    render(
      <Select
        label="Permission mode"
        labelHidden
        prefix="Mode"
        value="a"
        options={[{ value: 'a', label: 'Ask first' }]}
        onValueChange={vi.fn()}
      />,
    );
    const select = screen.getByRole('combobox', { name: 'Permission mode' });
    expect(select).toHaveTextContent('Mode · Ask first');
  });

  it('a tab can carry a target for the guides', () => {
    render(
      <Tabs value="steps" onValueChange={vi.fn()}>
        <TabList label="Panel">
          <Tab value="steps" tourTarget="tab-steps">
            Steps
          </Tab>
        </TabList>
        <TabPanel value="steps">content</TabPanel>
      </Tabs>,
    );
    expect(screen.getByRole('tab', { name: 'Steps' })).toHaveAttribute('data-tour', 'tab-steps');
  });
});

describe('popover', () => {
  function renderPopover(onOpenChange = vi.fn<(open: boolean) => void>()) {
    render(
      <Popover
        title="Settings"
        onOpenChange={onOpenChange}
        trigger={<Button>Open settings</Button>}
      >
        <Button>Inside</Button>
      </Popover>,
    );
    return { onOpenChange, user: userEvent.setup() };
  }

  it('opens from its trigger as a dialog named by its title, and tells who listens', async () => {
    const { onOpenChange, user } = renderPopover();
    expect(screen.queryByRole('dialog')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Open settings' }));
    const popover = screen.getByRole('dialog', { name: 'Settings' });
    expect(within(popover).getByRole('heading', { name: 'Settings' })).toBeInTheDocument();
    expect(within(popover).getByRole('button', { name: 'Inside' })).toBeInTheDocument();
    expect(onOpenChange).toHaveBeenLastCalledWith(true);
  });

  it('Escape closes it and gives the focus back to the trigger', async () => {
    const { onOpenChange, user } = renderPopover();
    await user.click(screen.getByRole('button', { name: 'Open settings' }));
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
    expect(screen.getByRole('button', { name: 'Open settings' })).toHaveFocus();
  });

  it('a controlled popover follows who controls it', () => {
    function Controlled({ open }: { open: boolean }) {
      return (
        <Popover title="Settings" open={open} trigger={<Button>Open settings</Button>}>
          content
        </Popover>
      );
    }
    const { rerender } = render(<Controlled open />);
    expect(screen.getByRole('dialog', { name: 'Settings' })).toBeInTheDocument();
    rerender(<Controlled open={false} />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a click on the guide layer does not close it', async () => {
    const { user } = renderPopover();
    render(<div data-guide-layer="">guide</div>);
    await user.click(screen.getByRole('button', { name: 'Open settings' }));
    await user.click(screen.getByText('guide'));
    expect(screen.getByRole('dialog', { name: 'Settings' })).toBeInTheDocument();
  });
});

describe('segmented radio', () => {
  function Picker({ disabled = false }: { disabled?: boolean }) {
    const [value, setValue] = useState<string | null>(null);
    return (
      <SegmentedRadio
        label="Kind of task"
        value={value}
        onValueChange={setValue}
        disabled={disabled}
        segments={[
          { value: 'complex', label: 'Complex', detail: 'opus · xhigh' },
          { value: 'simple', label: 'Simple' },
        ]}
      />
    );
  }

  it('is a group of radios named by its label, each described by its detail', () => {
    render(<Picker />);
    const group = screen.getByRole('radiogroup', { name: 'Kind of task' });
    expect(within(group).getByRole('radio', { name: 'Complex' })).toHaveAccessibleDescription(
      'opus · xhigh',
    );
    expect(within(group).getByRole('radio', { name: 'Simple' })).toHaveAccessibleDescription('');
  });

  it('starts with nothing chosen when there is no value, and one click chooses', async () => {
    render(<Picker />);
    expect(screen.getByRole('radio', { name: 'Complex' })).not.toBeChecked();
    await userEvent.setup().click(screen.getByRole('radio', { name: 'Simple' }));
    expect(screen.getByRole('radio', { name: 'Simple' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Complex' })).not.toBeChecked();
  });

  it('the arrow keys move the choice', async () => {
    render(<Picker />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('radio', { name: 'Complex' }));
    await user.keyboard('{ArrowRight>}');
    await waitFor(() => {
      expect(screen.getByRole('radio', { name: 'Simple' })).toBeChecked();
    });
    await user.keyboard('{/ArrowRight}');
  });

  it('disabled, it cannot be changed', async () => {
    render(<Picker disabled />);
    await userEvent.setup().click(screen.getByRole('radio', { name: 'Simple' }));
    expect(screen.getByRole('radio', { name: 'Simple' })).not.toBeChecked();
  });

  it('a hidden label still names the group', () => {
    render(
      <SegmentedRadio
        label="Kind of task"
        labelHidden
        value="a"
        onValueChange={() => undefined}
        segments={[{ value: 'a', label: 'A' }]}
      />,
    );
    expect(screen.getByRole('radiogroup', { name: 'Kind of task' })).toBeInTheDocument();
  });
});

describe('small additions to existing components', () => {
  it('an icon button can say something else than its name in the tooltip', async () => {
    render(
      <IconButton label="Alerts" tooltip="Alerts are on">
        x
      </IconButton>,
    );
    await userEvent.setup().hover(screen.getByRole('button', { name: 'Alerts' }));
    expect(await screen.findByRole('tooltip', { name: 'Alerts are on' })).toBeInTheDocument();
  });

  it('a dialog without content is described by its description alone', () => {
    render(
      <Dialog
        open
        onOpenChange={() => undefined}
        title="Remove"
        description="The project leaves the panel."
        closeLabel="Close"
        footer={<Button>Confirm</Button>}
      >
        {null}
      </Dialog>,
    );
    const dialog = screen.getByRole('dialog', { name: 'Remove' });
    expect(dialog).toHaveAccessibleDescription('The project leaves the panel.');
    expect(within(dialog).getByRole('button', { name: 'Confirm' })).toBeInTheDocument();
  });

  it('a text field asked to search is a search box, and a plain one is a text box', () => {
    render(
      <>
        <TextField label="Find" search />
        <TextField label="Name" />
      </>,
    );
    expect(screen.getByRole('searchbox', { name: 'Find' })).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Name' })).toBeInTheDocument();
  });

  it('a radio option and a checkbox can carry a tag beside the label', () => {
    render(
      <>
        <RadioGroup label="Hours" value={null} onValueChange={() => undefined}>
          <RadioOption value="two" label="2 hours" tag="Recommended" />
          <RadioOption value="one" label="1 hour" />
        </RadioGroup>
        <Checkbox
          label="Story"
          tag="Recommended"
          checked={false}
          onCheckedChange={() => undefined}
        />
      </>,
    );
    expect(screen.getByRole('radio', { name: '2 hours Recommended' })).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: '1 hour' })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Story Recommended' })).toBeInTheDocument();
  });
});
