// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiProblem } from '../api/graphql';
import { fakeInvites } from '../invites/fake-invites';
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

const open = async (parts: Partial<ListsClient> = {}) => {
  const lists = fakeLists(parts);
  const list = `/lists/${GROCERIES.id}`;
  render(
    <MemoryRouter initialEntries={[`${list}/settings`]}>
      <Routes>
        <Route path="/" element={<p>My Lists</p>} />
        <Route path={list} element={<p>The list</p>} />
        <Route
          path="/lists/:listId/settings"
          element={<ListSettingsScreen lists={lists} invites={fakeInvites()} />}
        />
      </Routes>
    </MemoryRouter>,
  );
  await waitFor(() => {
    expect(screen.getByRole('main')).toHaveAttribute('aria-busy', 'false');
  });
  return lists;
};
const withList = (parts: Partial<List>, client: Partial<ListsClient> = {}) =>
  open({ load: () => Promise.resolve([{ ...GROCERIES, ...parts }]), ...client });
const people = (...names: (string | null)[]): List['members'] =>
  names.map((displayName, i) => ({
    id: `u${String(i)}`,
    displayName,
    role: i === 0 ? 'owner' : 'member',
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
    expect(screen.queryByRole('radio')).toBeNull();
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
