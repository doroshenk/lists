// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiProblem } from '../api/graphql';
import { fakeItem, fakeItems } from '../items/fake-items';
import type { Item, ItemsClient } from '../items/items';
import { fakeLive } from '../live/fake-live';
import { openStore } from '../store/store';
import { emptyPhone, WithSync } from '../sync/with-sync';
import { fakeLists, GROCERIES } from './fake-lists';
import type { List, ListsClient } from './lists';
import { MyListsScreen } from './MyListsScreen';

afterEach(async () => {
  cleanup();
  await emptyPhone();
});

let live: ReturnType<typeof fakeLive>;
/** What is on the lists loads only if it is given. */
const open = (
  parts: Partial<ListsClient> = {},
  loadItems: ItemsClient['load'] = () => Promise.reject(new ApiProblem('OFFLINE')),
) => {
  const lists = fakeLists(parts);
  live = fakeLive();
  render(
    <MemoryRouter>
      <WithSync lists={lists} items={fakeItems([], { load: loadItems })}>
        <MyListsScreen live={live} />
      </WithSync>
    </MemoryRouter>,
  );
  return lists;
};
const withList = (parts: Partial<List>) =>
  open({ load: () => Promise.resolve([{ ...GROCERIES, ...parts }]) });
const people = (...names: (string | null)[]): List['members'] =>
  names.map((displayName, i) => ({
    id: `u${String(i)}`,
    displayName,
    role: 'member',
    joinedAt: 1,
  }));

describe('my lists', () => {
  it('shows each list, in the order they come', async () => {
    open({
      load: () =>
        Promise.resolve([GROCERIES, { ...GROCERIES, id: 'other', name: 'Costco', icon: '📦' }]),
    });

    const rows = await screen.findAllByRole('listitem');
    expect(rows.map((row) => within(row).getByRole('heading').textContent)).toEqual([
      'Groceries',
      'Costco',
    ]);
    expect(rows[1]).toHaveTextContent('📦');
    expect(screen.getByText(/^(Syncing|Synced|Offline)$/)).toBeInTheDocument();
  });

  it("shows each list in its theme's color", async () => {
    open({
      load: () =>
        Promise.resolve([GROCERIES, { ...GROCERIES, id: 'other', name: 'Costco', theme: 'green' }]),
    });

    const links = (await screen.findAllByRole('listitem')).map((row) =>
      within(row).getByRole('link'),
    );
    expect(links[0]).not.toHaveAttribute('data-list-theme');
    expect(links[1]).toHaveAttribute('data-list-theme', 'green');
  });

  it.each([
    [6, 2, '6 items · 2 starred'],
    [12, 0, '12 items'],
    [1, 1, '1 item · 1 starred'],
    [0, 0, 'No items'],
  ])('counts %i items, %i starred', async (activeCount, starredCount, text) => {
    withList({ activeCount, starredCount });

    expect(await screen.findByText(text)).toBeInTheDocument();
  });

  it("shows members' initials, and says who they are", async () => {
    withList({ members: people('John Smith', 'Alex') });

    const members = await screen.findByRole('img', { name: 'Shared by John Smith, Alex' });
    expect(members).toHaveTextContent('JSA');
  });

  it('has room for three people, or two and how many more', async () => {
    withList({ members: people('Jo', 'Al', 'Mo', 'Sam') });

    expect(await screen.findByRole('img', { name: 'Shared by Jo, Al, Mo, Sam' })).toHaveTextContent(
      'JA+2',
    );
  });

  it('copes with someone who has no name yet', async () => {
    withList({ members: people('Jo', null) });

    expect(await screen.findByRole('img', { name: 'Shared by Jo, someone new' })).toHaveTextContent(
      'J?',
    );
  });

  it('says only whose a list is when it is not shared', async () => {
    withList({ members: people('Jo') });

    expect(await screen.findByRole('img', { name: 'Only Jo' })).toHaveTextContent('J');
  });

  it('says so when there are none', async () => {
    open({ load: () => Promise.resolve([]) });

    expect(await screen.findByText(/No lists yet/)).toBeInTheDocument();
  });

  it('does not say there are none before it knows', async () => {
    open({ load: () => new Promise(() => undefined) });

    expect(await screen.findByRole('main')).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByText(/No lists yet/)).toBeNull();
  });

  it('can be tried again when they do not load', async () => {
    const load = vi.fn<ListsClient['load']>().mockRejectedValue(new Error('failed'));
    open({ load });
    expect(await screen.findByRole('alert')).toHaveTextContent('could not be loaded');
    load.mockResolvedValue([GROCERIES]);
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('Groceries')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('leads to a new list', async () => {
    open();

    expect(await screen.findByRole('link', { name: 'New list' })).toHaveAttribute('href', '/new');
  });
});

describe('with no signal', () => {
  const offline = () => Promise.reject(new ApiProblem('OFFLINE'));
  const keep = async (items?: Item[]) => {
    const store = openStore('u1');
    await store.saveLists([GROCERIES]);
    if (items) await store.saveItems(GROCERIES.id, items);
    return store;
  };

  it('shows the lists the phone has', async () => {
    (await keep()).close();
    open({ load: offline });

    expect(await screen.findByText('Groceries')).toBeInTheDocument();
    expect(screen.getByText('6 items · 2 starred')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('counts what has been done on this phone', async () => {
    const store = await keep([fakeItem('Eggs', { starred: 1 }), fakeItem('Milk')]);
    const listId = GROCERIES.id;
    await store.queue({ kind: 'add', listId, itemId: 'ham', name: 'Ham', at: 1 });
    await store.queue({ kind: 'remove', listId, itemId: 'id-Milk' });
    const check = { checked: true };
    await store.queue({ kind: 'edit', listId, itemId: 'ham', changes: check, at: Date.now() });
    store.close();
    open({ load: offline });

    expect(await screen.findByText('1 item · 1 starred')).toBeInTheDocument();
  });
});

it('gets every list ready for when there is no signal', async () => {
  open({}, () => Promise.resolve([fakeItem('Eggs')]));

  expect(await screen.findByText('1 item')).toBeInTheDocument();
});

describe('live updates', () => {
  const COSTCO = { ...GROCERIES, id: 'costco', name: 'Costco' };
  /** Gives back the lists they are on, which a test can change. */
  const openLive = async () => {
    const mine = { lists: [GROCERIES] };
    const { load } = open({ load: vi.fn(() => Promise.resolve(mine.lists)) });
    await screen.findByText('Groceries');
    return { mine, load: vi.mocked(load) };
  };
  const joinOrLeave = () => {
    act(() => {
      live.changeMine('u1');
    });
  };

  it('shows a list they have just joined', async () => {
    const { mine } = await openLive();
    mine.lists = [GROCERIES, COSTCO];
    joinOrLeave();

    expect(await screen.findByText('Costco')).toBeInTheDocument();
  });

  it('drops a list they have been taken off', async () => {
    const { mine } = await openLive();
    mine.lists = [];
    joinOrLeave();

    expect(await screen.findByText(/No lists yet/)).toBeInTheDocument();
  });

  it('keeps count of what is on each list, including ones just joined', async () => {
    const { mine } = await openLive();
    mine.lists = [GROCERIES, COSTCO];
    joinOrLeave();
    await waitFor(() => {
      expect(live.count()).toBe(3);
    });
    mine.lists = [GROCERIES, { ...COSTCO, activeCount: 40, starredCount: 0 }];
    act(() => {
      live.change('costco');
    });

    expect(await screen.findByText('40 items')).toBeInTheDocument();
  });

  it('keeps what is shown when it cannot be loaded again', async () => {
    const { load } = await openLive();
    load.mockRejectedValue(new Error('no signal'));
    const before = load.mock.calls.length;
    joinOrLeave();
    await waitFor(() => {
      expect(load.mock.calls.length).toBeGreaterThan(before);
    });

    expect(screen.getByText('Groceries')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('recovers when there is a signal again', async () => {
    const load = vi.fn<ListsClient['load']>().mockRejectedValue(new Error('no signal'));
    open({ load });
    await screen.findByRole('alert');
    load.mockResolvedValue([GROCERIES]);
    joinOrLeave();

    expect(await screen.findByText('Groceries')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('stops when the screen is closed', async () => {
    await openLive();
    await waitFor(() => {
      expect(live.count()).toBe(2);
    });
    cleanup();

    expect(live.count()).toBe(0);
  });
});
