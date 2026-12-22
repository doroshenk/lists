// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiProblem } from '../api/graphql';
import { ProfileContext } from '../first-run/profile-context';
import { fakeInvites, PENDING } from '../invites/fake-invites';
import type { InvitesClient } from '../invites/invites';
import { fakeLists, GROCERIES } from './fake-lists';
import type { List, ListsClient } from './lists';
import { ListSettingsScreen } from './ListSettingsScreen';

beforeEach(() => {
  // In case jsdom cannot show dialogs.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
});
afterEach(cleanup);

const open = async (
  parts: Partial<ListsClient> = {},
  inviteParts: Partial<InvitesClient> = {},
  me = 'u1',
) => {
  const lists = fakeLists(parts);
  const invites = fakeInvites(inviteParts);
  const list = `/lists/${GROCERIES.id}`;
  render(
    <ProfileContext
      value={{
        id: me,
        displayName: 'John',
        save: () => Promise.resolve(),
        deleteAccount: () => Promise.resolve(),
      }}
    >
      <MemoryRouter initialEntries={[`${list}/settings`]}>
        <Routes>
          <Route path="/" element={<p>My Lists</p>} />
          <Route path={list} element={<p>The list</p>} />
          <Route
            path="/lists/:listId/settings"
            element={<ListSettingsScreen lists={lists} invites={invites} />}
          />
        </Routes>
      </MemoryRouter>
    </ProfileContext>,
  );
  await waitFor(() => {
    expect(screen.getByRole('main')).toHaveAttribute('aria-busy', 'false');
  });
  return { ...lists, ...invites };
};
const withList = (parts: Partial<List>, client: Partial<ListsClient> = {}) =>
  open({ load: () => Promise.resolve([{ ...GROCERIES, ...parts }]), ...client });
const people = (...names: (string | null)[]): List['members'] =>
  names.map((displayName, i) => ({
    id: `u${String(i + 1)}`,
    displayName,
    role: i === 0 ? 'owner' : 'member',
    joinedAt: i,
  }));
const fails = (code: string) => () => Promise.reject(new ApiProblem(code));
const press = (name: string) => userEvent.click(screen.getByRole('button', { name }));
const rename = async (name: string) => {
  await userEvent.clear(screen.getByLabelText('List name'));
  await userEvent.type(screen.getByLabelText('List name'), `${name}{Enter}`);
};

describe('opening list settings', () => {
  it('leads back to the list', async () => {
    await open();
    await userEvent.click(screen.getByRole('link', { name: 'Back to the list' }));

    expect(screen.getByText('The list')).toBeInTheDocument();
  });

  it('can be tried again when it does not load', async () => {
    const load = vi
      .fn<ListsClient['load']>()
      .mockRejectedValueOnce(new ApiProblem('OFFLINE'))
      .mockResolvedValue([GROCERIES]);
    await open({ load });
    expect(screen.getByRole('alert')).toHaveTextContent('could not be loaded');
    await press('Try again');

    expect(await screen.findByLabelText('List name')).toHaveValue('Groceries');
  });

  it('says so when they are not on the list', async () => {
    await open({ load: () => Promise.resolve([]) });

    expect(screen.getByText(/not on this list any more/)).toBeInTheDocument();
  });
});

describe('renaming', () => {
  it('saves the new name', async () => {
    const lists = await open();
    await rename(' Shopping ');

    expect(lists.rename).toHaveBeenCalledExactlyOnceWith(GROCERIES.id, 'Shopping');
    expect(await screen.findByText('Saved')).toBeInTheDocument();
  });

  it.each([
    [' ', 'Enter a name'],
    ['a'.repeat(51), '50 characters or fewer'],
  ])('refuses %j', async (name, message) => {
    const lists = await open();
    await rename(name);

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(screen.getByLabelText('List name')).toBeInvalid();
    expect(lists.rename).not.toHaveBeenCalled();
  });

  it('explains when it fails', async () => {
    await open({ rename: fails('OFFLINE') });
    await rename('Shopping');

    expect(await screen.findByRole('alert')).toHaveTextContent('No connection');
  });

  it('says so when they have been taken off the list', async () => {
    await open({ rename: fails('LIST_NOT_FOUND') });
    await rename('Shopping');

    expect(await screen.findByText(/not on this list any more/)).toBeInTheDocument();
  });
});

describe('changing the icon', () => {
  const icon = () => screen.getByRole('button', { name: 'Change icon' });

  it('saves the new one', async () => {
    const lists = await open();
    expect(icon()).toHaveTextContent('🛒');
    expect(screen.queryByRole('radio', { name: 'Box' })).toBeNull();
    await userEvent.click(icon());
    await userEvent.click(screen.getByRole('radio', { name: 'Box' }));

    expect(lists.setIcon).toHaveBeenCalledExactlyOnceWith(GROCERIES.id, '📦');
    expect(icon()).toHaveTextContent('📦');
  });

  it('puts the old one back when it fails', async () => {
    await open({ setIcon: fails('OFFLINE') });
    await userEvent.click(icon());
    await userEvent.click(screen.getByRole('radio', { name: 'Box' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('No connection');
    expect(icon()).toHaveTextContent('🛒');
  });

  it('says so when they have been taken off the list', async () => {
    await open({ setIcon: fails('LIST_NOT_FOUND') });
    await userEvent.click(icon());
    await userEvent.click(screen.getByRole('radio', { name: 'Box' }));

    expect(await screen.findByText(/not on this list any more/)).toBeInTheDocument();
  });
});

describe('changing the theme', () => {
  const radio = (name: string) => screen.getByRole('radio', { name });

  it('shows the one it has, and saves a new one', async () => {
    const lists = await withList({ theme: 'teal' });
    expect(radio('Teal')).toBeChecked();
    expect(screen.getByRole('group', { name: 'Theme' })).toBeInTheDocument();
    await userEvent.click(radio('Green'));

    expect(lists.setTheme).toHaveBeenCalledExactlyOnceWith(GROCERIES.id, 'green');
    expect(radio('Green')).toBeChecked();
  });

  it('takes it off with No theme', async () => {
    const lists = await withList({ theme: 'teal' });
    await userEvent.click(radio('No theme'));

    expect(lists.setTheme).toHaveBeenCalledExactlyOnceWith(GROCERIES.id, null);
  });

  it('has none for a list kept on the phone from before themes', async () => {
    const before: List = { ...GROCERIES };
    delete before.theme;
    await open({ load: () => Promise.resolve([before]) });

    expect(radio('No theme')).toBeChecked();
  });

  it('puts the old one back when it fails', async () => {
    await withList({ theme: 'teal' }, { setTheme: fails('OFFLINE') });
    await userEvent.click(radio('Red'));

    expect(await screen.findByRole('alert')).toHaveTextContent('No connection');
    expect(radio('Teal')).toBeChecked();
  });

  it('says so when they have been taken off the list', async () => {
    await open({ setTheme: fails('LIST_NOT_FOUND') });
    await userEvent.click(radio('Red'));

    expect(await screen.findByText(/not on this list any more/)).toBeInTheDocument();
  });
});

describe('deleting the list', () => {
  const confirm = () =>
    userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));

  it.each([
    [people('John', 'Alex'), 'for you and Alex'],
    [people('John', 'Alex', 'Mo'), 'for you, Alex, and Mo'],
    [people('John', null), 'for you and someone new'],
  ])('asks first, naming who it affects', async (members, text) => {
    const lists = await withList({ members });
    await press('Delete list');
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('Delete Groceries?');
    expect(dialog).toHaveTextContent(`Everything on it will be deleted ${text}.`);
    expect(dialog).toHaveTextContent("can't be undone");
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(lists.remove).not.toHaveBeenCalled();
  });

  it('names nobody when it is not shared', async () => {
    await withList({ members: people('John') });
    await press('Delete list');

    expect(screen.getByRole('dialog')).toHaveTextContent('Everything on it will be deleted.');
  });

  it('goes to My Lists', async () => {
    const lists = await open();
    await press('Delete list');
    await confirm();

    expect(await screen.findByText('My Lists')).toBeInTheDocument();
    expect(lists.remove).toHaveBeenCalledExactlyOnceWith(GROCERIES.id);
  });

  it('is fine if it has gone already', async () => {
    await open({ remove: fails('LIST_NOT_FOUND') });
    await press('Delete list');
    await confirm();

    expect(await screen.findByText('My Lists')).toBeInTheDocument();
  });

  it('explains when it fails', async () => {
    await open({ remove: fails('OFFLINE') });
    await press('Delete list');
    await confirm();

    expect(await screen.findByRole('alert')).toHaveTextContent('No connection');
    expect(screen.getByRole('button', { name: 'Delete list' })).toBeEnabled();
  });

  it('asks about the list by its new name', async () => {
    await open();
    await rename('Party');
    await screen.findByText('Saved');
    await press('Delete list');

    expect(screen.getByRole('dialog')).toHaveTextContent('Delete Party?');
  });

  it('is not for members who do not own it', async () => {
    await withList({ role: 'member' });

    expect(screen.queryByRole('button', { name: 'Delete list' })).toBeNull();
  });
});

/** As Alex, who is on the list but does not own it. */
const asMember = (parts: Partial<ListsClient> = {}, invites: Partial<InvitesClient> = {}) =>
  open(
    { load: () => Promise.resolve([{ ...GROCERIES, role: 'member' as const }]), ...parts },
    invites,
    'u2',
  );
const confirm = (name: string) =>
  userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name }));
const rows = () =>
  within(screen.getByRole('list', { name: 'Members' }))
    .getAllByRole('listitem')
    .map((row) => row.textContent);

describe('the people on the list', () => {
  it('shows who they are, and since when', async () => {
    const joinedAt = new Date(new Date().getFullYear(), 10, 2).getTime();
    const [john, alex] = people('John', 'Alex');
    if (!john || !alex) throw new Error('not two people');
    await withList({ members: [john, { ...alex, joinedAt }] });

    expect(rows()).toEqual([
      expect.stringContaining('John (you)Owner'),
      expect.stringContaining('AlexMember since Nov 2'),
    ]);
  });

  it('gives the year when it was not this one, and copes with no name', async () => {
    await withList({ members: [...people('John'), ...people('John', null).slice(1)] });

    expect(rows()[1]).toMatch(/Someone newMember since \w+ \d+, \d{4}/);
  });

  it('shows the owner to a member, who can remove nobody', async () => {
    await asMember();

    expect(rows()).toEqual([
      expect.stringContaining('JohnOwner'),
      expect.stringContaining('Alex (you)'),
    ]);
    expect(screen.queryByRole('button', { name: /^Remove/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Transfer ownership' })).toBeNull();
  });
});

describe('removing someone', () => {
  it('asks first', async () => {
    const { removeMember } = await open();
    await press('Remove Alex');
    expect(screen.getByRole('dialog')).toHaveTextContent('Remove Alex?');
    await confirm('Cancel');

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(removeMember).not.toHaveBeenCalled();
  });

  it('takes them off the list, and their invites', async () => {
    const pending = vi
      .fn<InvitesClient['pending']>()
      .mockResolvedValueOnce([{ ...PENDING, sentByName: 'Alex', sentByMe: false }])
      .mockResolvedValue([]);
    const { removeMember } = await open({}, { pending });
    await screen.findByText('Pending invite link');
    await press('Remove Alex');
    await confirm('Remove');

    expect(removeMember).toHaveBeenCalledExactlyOnceWith(GROCERIES.id, 'u2');
    await waitFor(() => {
      expect(rows()).toEqual([expect.stringContaining('John (you)')]);
    });
    expect(screen.queryByRole('button', { name: 'Transfer ownership' })).toBeNull();
  });

  it('explains when it fails', async () => {
    await open({ removeMember: fails('OFFLINE') });
    await press('Remove Alex');
    await confirm('Remove');

    expect(await screen.findByRole('alert')).toHaveTextContent('No connection');
    expect(rows()).toHaveLength(2);
  });

  it('shows how the list is now if they no longer own it', async () => {
    const load = vi
      .fn<ListsClient['load']>()
      .mockResolvedValueOnce([GROCERIES])
      .mockResolvedValue([{ ...GROCERIES, role: 'member' }]);
    await open({ load, removeMember: fails('NOT_ALLOWED') });
    await press('Remove Alex');
    await confirm('Remove');

    expect(await screen.findByRole('button', { name: 'Leave list' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('This list has changed');
  });

  it('says so when the list has gone', async () => {
    await open({ removeMember: fails('LIST_NOT_FOUND') });
    await press('Remove Alex');
    await confirm('Remove');

    expect(await screen.findByText(/not on this list any more/)).toBeInTheDocument();
  });
});

describe('pending invites', () => {
  const pending = () => Promise.resolve([PENDING]);

  it('shows who sent them and when they expire', async () => {
    await open({}, { pending });

    expect(await screen.findByText('Pending invite link')).toBeInTheDocument();
    expect(rows()[2]).toContain('Sent by John · expires Dec 5');
  });

  it('names nobody for one sent by someone who has gone', async () => {
    await open({}, { pending: () => Promise.resolve([{ ...PENDING, sentByName: null }]) });

    expect(await screen.findByText('Expires Dec 5')).toBeInTheDocument();
  });

  it('can be revoked', async () => {
    const { revoke } = await open({}, { pending });
    await userEvent.click(await screen.findByRole('button', { name: 'Revoke' }));

    expect(revoke).toHaveBeenCalledExactlyOnceWith(GROCERIES.id, 'invite-1');
    await waitFor(() => {
      expect(rows()).toHaveLength(2);
    });
  });

  it('stay when revoking fails', async () => {
    await open({}, { pending, revoke: fails('OFFLINE') });
    await userEvent.click(await screen.findByRole('button', { name: 'Revoke' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('No connection');
    expect(rows()).toHaveLength(3);
  });

  it('can be revoked by a member only if they sent them', async () => {
    const theirs = { ...PENDING, sentByMe: false };
    const mine = { ...PENDING, id: 'invite-9', sentByName: 'Alex' };
    const { revoke } = await asMember({}, { pending: () => Promise.resolve([theirs, mine]) });
    await userEvent.click(await screen.findByRole('button', { name: 'Revoke' }));

    expect(revoke).toHaveBeenCalledExactlyOnceWith(GROCERIES.id, 'invite-9');
  });

  it('include one just made', async () => {
    const all = vi
      .fn<InvitesClient['pending']>()
      .mockResolvedValueOnce([])
      .mockResolvedValue([PENDING]);
    await open({}, { pending: all });
    await press('Invite someone');

    expect(await screen.findByText('Pending invite link')).toBeInTheDocument();
  });

  it('can be loaded again when they do not load', async () => {
    const all = vi
      .fn<InvitesClient['pending']>()
      .mockRejectedValueOnce(new ApiProblem('OFFLINE'))
      .mockResolvedValue([PENDING]);
    await open({}, { pending: all });
    expect(await screen.findByText(/Pending invites could not be loaded/)).toBeInTheDocument();
    await press('Try again');

    expect(await screen.findByText('Pending invite link')).toBeInTheDocument();
    expect(screen.queryByText(/could not be loaded/)).toBeNull();
  });
});

describe('leaving the list', () => {
  it('goes to My Lists', async () => {
    const { leave } = await asMember();
    await press('Leave list');
    expect(screen.getByRole('dialog')).toHaveTextContent('Leave Groceries?');
    await confirm('Leave');

    expect(await screen.findByText('My Lists')).toBeInTheDocument();
    expect(leave).toHaveBeenCalledExactlyOnceWith(GROCERIES.id);
  });

  it('is fine if they have been taken off it already', async () => {
    await asMember({ leave: fails('LIST_NOT_FOUND') });
    await press('Leave list');
    await confirm('Leave');

    expect(await screen.findByText('My Lists')).toBeInTheDocument();
  });

  it('explains when it fails', async () => {
    await asMember({ leave: fails('OFFLINE') });
    await press('Leave list');
    await confirm('Leave');

    expect(await screen.findByRole('alert')).toHaveTextContent('No connection');
  });

  it('shows how the list is now if it has been given to them', async () => {
    const load = vi
      .fn<ListsClient['load']>()
      .mockResolvedValueOnce([{ ...GROCERIES, role: 'member' }])
      .mockResolvedValue([GROCERIES]);
    await asMember({ load, leave: fails('NOT_ALLOWED') });
    await press('Leave list');
    await confirm('Leave');

    expect(await screen.findByRole('button', { name: 'Delete list' })).toBeInTheDocument();
  });

  it('is not for the owner', async () => {
    await open();

    expect(screen.queryByRole('button', { name: 'Leave list' })).toBeNull();
  });
});

describe('giving the list away', () => {
  it('makes someone else the owner', async () => {
    const { transfer } = await open();
    await press('Transfer ownership');
    await press('Make Alex the owner');
    expect(screen.getByRole('dialog')).toHaveTextContent('Make Alex the owner?');
    await confirm('Transfer');

    expect(transfer).toHaveBeenCalledExactlyOnceWith(GROCERIES.id, 'u2');
    expect(await screen.findByRole('button', { name: 'Leave list' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete list' })).toBeNull();
  });

  it.each([
    ['OFFLINE', 'No connection'],
    ['MEMBER_NOT_FOUND', 'This list has changed'],
  ])('explains when it fails (%s)', async (code, message) => {
    await open({ transfer: fails(code) });
    await press('Transfer ownership');
    await press('Make Alex the owner');
    await confirm('Transfer');

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
  });

  it('needs someone to give it to', async () => {
    await withList({ members: people('John') });

    expect(screen.queryByRole('button', { name: 'Transfer ownership' })).toBeNull();
  });
});

describe('notifications', () => {
  const toggle = () => screen.getByRole('switch', { name: 'Notify me when items are added' });

  it.each([
    [false, true],
    [true, false],
  ])('are on unless the list is muted (%s)', async (muted, on) => {
    await withList({ muted });

    expect((toggle() as HTMLInputElement).checked).toBe(on);
  });

  it('can be turned off and on', async () => {
    const { setMuted } = await open();
    await userEvent.click(toggle());
    expect(toggle()).not.toBeChecked();
    expect(setMuted).toHaveBeenLastCalledWith(GROCERIES.id, true);
    await userEvent.click(toggle());

    expect(toggle()).toBeChecked();
    expect(setMuted).toHaveBeenLastCalledWith(GROCERIES.id, false);
  });

  it('go back to how they were if that fails', async () => {
    await open({ setMuted: fails('OFFLINE') });
    await userEvent.click(toggle());

    expect(await screen.findByRole('alert')).toHaveTextContent('No connection');
    expect(toggle()).toBeChecked();
  });

  it('show that the list has gone', async () => {
    await open({ setMuted: fails('LIST_NOT_FOUND') });
    await userEvent.click(toggle());

    expect(await screen.findByText(/not on this list any more/)).toBeInTheDocument();
  });
});
