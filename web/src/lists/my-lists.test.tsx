// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProfileContext } from '../first-run/profile-context';
import { fakeLive } from '../live/fake-live';
import { fakeLists, GROCERIES } from './fake-lists';
import type { List, ListsClient } from './lists';
import { MyListsScreen } from './MyListsScreen';

afterEach(cleanup);

let live: ReturnType<typeof fakeLive>;
const open = (parts: Partial<ListsClient> = {}) => {
  const lists = fakeLists(parts);
  live = fakeLive();
  render(
    <MemoryRouter>
      <ProfileContext value={{ id: 'u1', displayName: 'John', save: () => Promise.resolve() }}>
        <MyListsScreen lists={lists} live={live} />
      </ProfileContext>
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

  it('does not say there are none before it knows', () => {
    open({ load: () => new Promise(() => undefined) });

    expect(screen.queryByText(/No lists yet/)).toBeNull();
    expect(screen.getByRole('main')).toHaveAttribute('aria-busy', 'true');
  });

  it('can be tried again when they do not load', async () => {
    const load = vi
      .fn<ListsClient['load']>()
      .mockRejectedValueOnce(new Error('failed'))
      .mockResolvedValue([GROCERIES]);
    open({ load });
    expect(await screen.findByRole('alert')).toHaveTextContent('could not be loaded');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('Groceries')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('leads to a new list', async () => {
    open();

    expect(await screen.findByRole('link', { name: 'New list' })).toHaveAttribute('href', '/new');
  });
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
    load.mockRejectedValueOnce(new Error('no signal'));
    joinOrLeave();
    await waitFor(() => {
      expect(load).toHaveBeenCalledTimes(2);
    });

    expect(screen.getByText('Groceries')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('recovers when there is a signal again', async () => {
    const load = vi
      .fn<ListsClient['load']>()
      .mockRejectedValueOnce(new Error('no signal'))
      .mockResolvedValue([GROCERIES]);
    open({ load });
    await screen.findByRole('alert');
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
