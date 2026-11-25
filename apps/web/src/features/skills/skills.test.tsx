import type { SkillEntry } from '@crowd-control/protocol';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { ApiClient } from '../../api/client.ts';
import { createPanelStore } from '../../store/panelStore.ts';
import { fakeClient } from '../../testing/fakeClient.ts';
import { envelopes, shopStarted } from '../../testing/fixtures.ts';
import { renderWithPanel } from '../../testing/renderWithPanel.tsx';
import { Composer } from '../requests/Composer.tsx';
import { RequestDialog } from '../requests/RequestDialog.tsx';
import { skillCommand, skillsMatching, typedSkillPrefix } from './skillMenu.ts';

function skill(name: string, overrides: Partial<SkillEntry> = {}): SkillEntry {
  return {
    name,
    description: `What ${name} does.`,
    userInvocable: true,
    source: 'project',
    alsoInProject: false,
    ...overrides,
  };
}

const SKILLS: SkillEntry[] = [
  skill('review'),
  skill('deliver', { description: 'Takes a finished branch to an open review.' }),
  skill('log-time', { source: 'personal' }),
  skill('lessons-reviewer', { userInvocable: false }),
];

function shopStore() {
  const store = createPanelStore();
  for (const event of envelopes(shopStarted)) store.getState().applyEvent(event);
  return store;
}

function renderDialog(skills: ApiClient['skills'] = () => Promise.resolve(SKILLS)) {
  const createRequest = vi
    .fn<ApiClient['createRequest']>()
    .mockResolvedValue({ requestId: 'r9', sessionId: 's9' });
  const onClose = vi.fn<() => void>();
  renderWithPanel(<RequestDialog onClose={onClose} onAddProject={() => undefined} />, {
    client: fakeClient({ createRequest, skills }),
    store: shopStore(),
  });
  return {
    createRequest,
    onClose,
    field: screen.getByRole('textbox', { name: 'Pedido' }),
    user: userEvent.setup(),
  };
}

function renderComposer() {
  const createRequest = vi
    .fn<ApiClient['createRequest']>()
    .mockResolvedValue({ requestId: 'r1', sessionId: 's1' });
  renderWithPanel(<Composer sessionId="s1" projectId="p1" working={false} />, {
    client: fakeClient({ createRequest, skills: () => Promise.resolve(SKILLS) }),
  });
  return {
    createRequest,
    field: screen.getByRole('textbox', { name: 'Mensagem para o agente' }),
    user: userEvent.setup(),
  };
}

function findMenu() {
  return screen.findByRole('listbox', { name: 'Skills do projeto' });
}

function optionNames(menu: HTMLElement) {
  return within(menu)
    .getAllByRole('option')
    .map((option) => option.textContent.replace(/(?:do projeto|pessoal).*$/, ''));
}

describe('what counts as typing a skill', () => {
  it('a slash at the start, with no space yet', () => {
    expect(typedSkillPrefix('/')).toBe('');
    expect(typedSkillPrefix('/del')).toBe('del');
    expect(typedSkillPrefix('/deliver now')).toBeNull();
    expect(typedSkillPrefix('/deliver ')).toBeNull();
    expect(typedSkillPrefix('see /deliver')).toBeNull();
    expect(typedSkillPrefix('')).toBeNull();
  });

  it('only what the person can call, starting as typed, in alphabetical order', () => {
    expect(skillsMatching(SKILLS, '').map((entry) => entry.name)).toEqual([
      'deliver',
      'log-time',
      'review',
    ]);
    expect(skillsMatching(SKILLS, 'L').map((entry) => entry.name)).toEqual(['log-time']);
    expect(skillsMatching(SKILLS, 'x')).toEqual([]);
  });

  it('a picked skill becomes the command, ready for its arguments', () => {
    expect(skillCommand({ name: 'deliver' })).toBe('/deliver ');
  });
});

describe('skills menu in the request dialog', () => {
  it('a slash opens the skills of the chosen project, each with its description and origin', async () => {
    const skills = vi.fn<ApiClient['skills']>().mockResolvedValue(SKILLS);
    const { field, user } = renderDialog(skills);
    await user.type(field, '/');
    const menu = await findMenu();
    expect(skills).toHaveBeenCalledWith('p1');
    expect(optionNames(menu)).toEqual(['/deliver', '/log-time', '/review']);
    const deliver = within(menu).getByRole('option', { name: /\/deliver/ });
    expect(deliver).toHaveTextContent('Takes a finished branch to an open review.');
    expect(deliver).toHaveTextContent('do projeto');
    expect(within(menu).getByRole('option', { name: /\/log-time/ })).toHaveTextContent('pessoal');
  });

  it('the field points at the list and at the option in turn', async () => {
    const { field, user } = renderDialog();
    expect(field).not.toHaveAttribute('aria-controls');
    await user.type(field, '/');
    const menu = await findMenu();
    const [first, second] = within(menu).getAllByRole('option');
    expect(field).toHaveAttribute('aria-controls', menu.id);
    expect(field).toHaveAttribute('aria-activedescendant', first?.id);
    expect(first).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{ArrowDown}');
    expect(field).toHaveAttribute('aria-activedescendant', second?.id);
    expect(second).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{ArrowUp}{ArrowUp}');
    expect(field).toHaveAttribute(
      'aria-activedescendant',
      within(menu).getAllByRole('option').at(-1)?.id,
    );
  });

  it('what is typed after the slash narrows the list', async () => {
    const { field, user } = renderDialog();
    await user.type(field, '/re');
    expect(optionNames(await findMenu())).toEqual(['/review']);
  });

  it('Enter puts the skill in the field, closes the list and does not send', async () => {
    const { createRequest, field, user } = renderDialog();
    await user.type(field, '/del');
    await findMenu();
    await user.keyboard('{Enter}');
    expect(field).toHaveValue('/deliver ');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(createRequest).not.toHaveBeenCalled();
    expect(field).toHaveFocus();
  });

  it('Cmd+Enter with the list open picks the skill instead of sending', async () => {
    const { createRequest, field, user } = renderDialog();
    await user.type(field, '/del');
    await findMenu();
    await user.keyboard('{Meta>}{Enter}{/Meta}');
    expect(field).toHaveValue('/deliver ');
    expect(createRequest).not.toHaveBeenCalled();
  });

  it('Tab picks the option in turn and keeps the focus in the field', async () => {
    const { field, user } = renderDialog();
    await user.type(field, '/');
    await findMenu();
    await user.keyboard('{ArrowDown}{Tab}');
    expect(field).toHaveValue('/log-time ');
    expect(field).toHaveFocus();
  });

  it('a click picks the option too', async () => {
    const { field, user } = renderDialog();
    await user.type(field, '/');
    await user.click(within(await findMenu()).getByRole('option', { name: /\/review/ }));
    expect(field).toHaveValue('/review ');
    expect(field).toHaveFocus();
  });

  it('Escape closes the list, keeps the text and leaves the dialog open', async () => {
    const { field, onClose, user } = renderDialog();
    await user.type(field, '/re');
    await findMenu();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(field).toHaveValue('/re');
    expect(onClose).not.toHaveBeenCalled();
    await user.type(field, 'v');
    expect(optionNames(await findMenu())).toEqual(['/review']);
  });

  it('once the command has a space the list is gone and the request can be sent', async () => {
    const { createRequest, field, user } = renderDialog();
    await user.type(field, '/del');
    await findMenu();
    await user.keyboard('{Enter}');
    await user.type(field, 'the branch');
    expect(screen.queryByRole('listbox')).toBeNull();
    await user.keyboard('{Meta>}{Enter}{/Meta}');
    expect(createRequest).toHaveBeenCalledWith(
      expect.objectContaining({ text: '/deliver the branch' }),
    );
  });

  it('text that does not start with a slash never asks for the skills', async () => {
    const skills = vi.fn<ApiClient['skills']>().mockResolvedValue(SKILLS);
    const { field, user } = renderDialog(skills);
    await user.type(field, 'see /deliver');
    expect(skills).not.toHaveBeenCalled();
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('a slash that matches nothing shows no list', async () => {
    const skills = vi.fn<ApiClient['skills']>().mockResolvedValue(SKILLS);
    const { field, user } = renderDialog(skills);
    await user.type(field, '/zz');
    await vi.waitFor(() => {
      expect(skills).toHaveBeenCalled();
    });
    expect(screen.queryByRole('listbox')).toBeNull();
  });
});

describe('skills menu in the composer', () => {
  it('Enter with the list open picks the skill and sends nothing', async () => {
    const { createRequest, field, user } = renderComposer();
    await user.type(field, '/rev');
    await findMenu();
    await user.keyboard('{Enter}');
    expect(field).toHaveValue('/review ');
    expect(createRequest).not.toHaveBeenCalled();
  });

  it('after the pick, Enter sends the command with its arguments', async () => {
    const { createRequest, field, user } = renderComposer();
    await user.type(field, '/rev');
    await findMenu();
    await user.keyboard('{Enter}');
    await user.type(field, 'the diff{Enter}');
    expect(createRequest).toHaveBeenCalledWith(
      expect.objectContaining({ text: '/review the diff' }),
    );
  });
});
