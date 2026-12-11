// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiProblem } from '../api/graphql';
import { ProfileContext } from '../first-run/profile-context';
import { fakeLists, GROCERIES } from '../lists/fake-lists';
import type { ListsClient } from '../lists/lists';
import { fakeLive } from '../live/fake-live';
import { fakeItem, fakeItems } from './fake-items';
import type { Item, ItemsClient } from './items';
import { ListScreen } from './ListScreen';

beforeEach(() => {
  // In case jsdom cannot show dialogs.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
});
afterEach(cleanup);

let live: ReturnType<typeof fakeLive>;
const open = async (
  items: Item[],
  parts: Partial<ItemsClient> = {},
  listParts: Partial<ListsClient> = {},
) => {
  const client = fakeItems(items, parts);
  const lists = fakeLists(listParts);
  live = fakeLive();
  render(
    <MemoryRouter initialEntries={[`/lists/${GROCERIES.id}`]}>
      <ProfileContext value={{ id: 'u1', displayName: 'John', save: () => Promise.resolve() }}>
        <Routes>
          <Route path="/" element={<p>My Lists</p>} />
          <Route
            path="/lists/:listId"
            element={<ListScreen lists={lists} items={client} live={live} />}
          />
        </Routes>
      </ProfileContext>
    </MemoryRouter>,
  );
  await waitFor(() => {
    expect(screen.getByRole('main')).toHaveAttribute('aria-busy', 'false');
  });
  return client;
};

/** The items in a section, top to bottom. */
const inSection = (name: string) => {
  const section = screen.queryByRole('region', { name });
  return section
    ? within(section)
        .queryAllByRole('checkbox')
        .map((box) => box.getAttribute('aria-label'))
    : [];
};
const box = () => screen.getByLabelText('Add an item');
const add = (name: string) => userEvent.type(box(), `${name}{Enter}`);
const check = (name: string) => userEvent.click(screen.getByRole('checkbox', { name }));
const star = (name: string) =>
  userEvent.click(screen.getByRole('button', { name: `Star ${name}` }));
const showChecked = () => userEvent.click(screen.getByRole('button', { name: /^Checked/ }));
const never = () => new Promise<never>(() => undefined);
const fails = (code: string) => () => Promise.reject(new ApiProblem(code));

describe('a list', () => {
  it('has its name and the people on it', async () => {
    await open([]);

    expect(screen.getByRole('heading', { level: 1, name: 'Groceries' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Shared by John, Alex' })).toBeInTheDocument();
  });

  it('puts starred items above the rest', async () => {
    await open([fakeItem('Eggs'), fakeItem('Milk', { starred: 1 })]);

    expect(inSection('Starred')).toEqual(['Milk']);
    expect(inSection('Items')).toEqual(['Eggs']);
  });

  it('says what is known about an item', async () => {
    await open([fakeItem('Eggs', { ago: 180, quantity: '1 dozen', note: 'brown' })]);

    expect(screen.getByText('1 dozen · brown · Added by Alex · 3h')).toBeInTheDocument();
  });

  it('copes with an item whose adder has gone, with nothing filled in', async () => {
    await open([fakeItem('Eggs', { quantity: '', note: '', addedByName: null })]);

    expect(screen.getByText('Added by a former member · 5m')).toBeInTheDocument();
  });

  it('says so when there is nothing on it', async () => {
    await open([]);

    expect(screen.getByText(/Nothing on this list/)).toBeInTheDocument();
  });

  it('leads back to My Lists', async () => {
    await open([]);
    await userEvent.click(screen.getByRole('link', { name: 'Back to My Lists' }));

    expect(screen.getByText('My Lists')).toBeInTheDocument();
  });

  it('can be tried again when it does not load', async () => {
    const load = vi
      .fn<ItemsClient['load']>()
      .mockRejectedValueOnce(new ApiProblem('OFFLINE'))
      .mockResolvedValue([fakeItem('Eggs')]);
    await open([], { load });
    expect(screen.getByRole('alert')).toHaveTextContent('could not be loaded');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('Eggs')).toBeInTheDocument();
  });

  it.each([
    ['the API says so', { load: fails('LIST_NOT_FOUND') }, {}],
    ['it is not among their lists', {}, { load: () => Promise.resolve([]) }],
  ])('says it has gone when %s', async (_, parts, listParts) => {
    await open([], parts, listParts);

    expect(screen.getByText(/not on this list any more/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Add an item')).toBeNull();
  });
});

describe('adding', () => {
  it('shows the item at once, at the top, and empties the box', async () => {
    const client = await open([fakeItem('Milk')], { add: vi.fn(never) });
    await add(' Eggs ');

    expect(inSection('Items')).toEqual(['Eggs', 'Milk']);
    expect(screen.getByText('Added by John · just now')).toBeInTheDocument();
    expect(box()).toHaveValue('');
    expect(client.add).toHaveBeenCalledExactlyOnceWith(GROCERIES.id, {
      id: expect.stringMatching(/^[0-9a-f-]{36}$/) as unknown,
      name: 'Eggs',
      at: expect.any(Number) as unknown,
    });
  });

  it('does nothing with an empty box', async () => {
    const client = await open([]);
    await add(' ');

    expect(client.add).not.toHaveBeenCalled();
  });

  it('refuses a name that is too long', async () => {
    const client = await open([]);
    await userEvent.click(box());
    await userEvent.paste('a'.repeat(201));
    await userEvent.click(screen.getByRole('button', { name: 'Add' }));

    expect(screen.getByRole('alert')).toHaveTextContent('200 characters or fewer');
    expect(client.add).not.toHaveBeenCalled();
  });

  it('hints that a name is already there, but adds it all the same', async () => {
    const client = await open([fakeItem('Milk')]);
    await userEvent.type(box(), 'milk');
    expect(screen.getByText('Milk is already on the list')).toBeInTheDocument();
    await userEvent.keyboard('{Enter}');

    expect(client.add).toHaveBeenCalledOnce();
    expect(inSection('Items')).toEqual(['milk', 'Milk']);
  });

  it.each([
    ['OFFLINE', 'No connection'],
    ['TOO_MANY_ITEMS', '500 items'],
    ['SOMETHING_WENT_WRONG', 'Something went wrong'],
  ])('takes the item away and explains when it fails (%s)', async (code, text) => {
    await open([], { add: fails(code) });
    await add('Eggs');

    expect(await screen.findByRole('alert')).toHaveTextContent(text);
    expect(inSection('Items')).toEqual([]);
    expect(box()).toHaveValue('Eggs');
  });

  it('does not put a failed name over one being typed', async () => {
    let fail: (error: Error) => void = () => undefined;
    await open([], {
      add: () =>
        new Promise((_, reject) => {
          fail = reject;
        }),
    });
    await add('Eggs');
    await userEvent.type(box(), 'Mi');
    act(() => {
      fail(new ApiProblem('OFFLINE'));
    });

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(box()).toHaveValue('Mi');
  });

  it('sends a failed item again as the same one, in case it did arrive', async () => {
    const send = vi
      .fn<ItemsClient['add']>()
      .mockRejectedValueOnce(new ApiProblem('OFFLINE'))
      .mockImplementation(never);
    await open([], { add: send });
    await add('Eggs');
    await screen.findByRole('alert');
    await add('');

    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1]).toEqual(send.mock.calls[0]);
    expect(inSection('Items')).toEqual(['Eggs']);
  });
});

describe('checking off', () => {
  it('moves the item to a closed section at once', async () => {
    const client = await open([fakeItem('Eggs')], { edit: vi.fn(never) });
    await check('Eggs');

    expect(inSection('Items')).toEqual([]);
    expect(screen.getByRole('button', { name: 'Checked (1)' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    expect(client.edit).toHaveBeenCalledExactlyOnceWith(
      GROCERIES.id,
      'id-Eggs',
      { checked: true },
      expect.any(Number),
    );
    await showChecked();
    expect(screen.getByText('Checked by John')).toBeInTheDocument();
  });

  it('can be undone', async () => {
    await open([fakeItem('Eggs', { checked: 1 })]);
    await showChecked();
    expect(screen.getByRole('checkbox', { name: 'Eggs' })).toBeChecked();
    await check('Eggs');

    expect(inSection('Items')).toEqual(['Eggs']);
    expect(screen.queryByRole('button', { name: /^Checked/ })).toBeNull();
  });

  it('buzzes on phones that can', async () => {
    const vibrate = vi.fn();
    Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true });
    await open([fakeItem('Eggs')]);
    await check('Eggs');
    Reflect.deleteProperty(navigator, 'vibrate');

    expect(vibrate).toHaveBeenCalledOnce();
  });

  it('is put back when it fails', async () => {
    await open([fakeItem('Eggs')], { edit: fails('OFFLINE') });
    await check('Eggs');

    expect(await screen.findByRole('alert')).toHaveTextContent('No connection');
    expect(inSection('Items')).toEqual(['Eggs']);
  });

  it('takes away an item someone else has deleted', async () => {
    await open([fakeItem('Eggs')], { edit: fails('ITEM_DELETED') });
    await check('Eggs');

    expect(await screen.findByRole('alert')).toHaveTextContent('deleted');
    expect(screen.queryByRole('button', { name: /^Checked/ })).toBeNull();
  });

  it('closes a list they have been taken off', async () => {
    await open([fakeItem('Eggs')], { edit: fails('LIST_NOT_FOUND') });
    await check('Eggs');

    expect(await screen.findByText(/not on this list any more/)).toBeInTheDocument();
  });

  it('waits for the item to be added first', async () => {
    let added: (item: Item) => void = () => undefined;
    const client = await open([], {
      add: () =>
        new Promise((resolve) => {
          added = resolve;
        }),
    });
    await add('Eggs');
    await check('Eggs');
    expect(client.edit).not.toHaveBeenCalled();
    act(() => {
      added(fakeItem('Eggs'));
    });

    await waitFor(() => {
      expect(client.edit).toHaveBeenCalledOnce();
    });
  });
});

describe('starring', () => {
  it('pins the item, and unstarring lets it go', async () => {
    await open([fakeItem('Eggs')]);
    await star('Eggs');
    expect(inSection('Starred')).toEqual(['Eggs']);
    expect(screen.getByRole('button', { name: 'Star Eggs' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    await star('Eggs');
    expect(inSection('Items')).toEqual(['Eggs']);
  });

  it('is not undone by the late answer to an earlier tap', async () => {
    const answers: ((item: Item) => void)[] = [];
    await open([fakeItem('Eggs')], {
      edit: () =>
        new Promise((resolve) => {
          answers.push(resolve);
        }),
    });
    await star('Eggs');
    await star('Eggs');
    // What the API had made of the first tap.
    act(() => {
      answers[0]?.(fakeItem('Eggs', { starred: 1 }));
    });

    await waitFor(() => {
      expect(answers).toHaveLength(2);
    });
    expect(inSection('Items')).toEqual(['Eggs']);
  });

  it("shows someone else's later change to the same item", async () => {
    const later = { ...fakeItem('Brown eggs', { ago: 1 }), id: 'id-Eggs' };
    await open([fakeItem('Eggs')], { edit: () => Promise.resolve(later) });
    await star('Eggs');

    expect(await screen.findByText('Brown eggs')).toBeInTheDocument();
  });
});

describe('deleting', () => {
  it('takes the item away at once', async () => {
    const client = await open([fakeItem('Eggs')], { remove: vi.fn(never) });
    await userEvent.click(screen.getByRole('button', { name: 'Delete Eggs' }));

    expect(screen.queryByText('Eggs')).toBeNull();
    await waitFor(() => {
      expect(client.remove).toHaveBeenCalledExactlyOnceWith(GROCERIES.id, 'id-Eggs');
    });
  });

  it('puts it back when it fails', async () => {
    await open([fakeItem('Eggs')], { remove: fails('OFFLINE') });
    await userEvent.click(screen.getByRole('button', { name: 'Delete Eggs' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('No connection');
    expect(inSection('Items')).toEqual(['Eggs']);
  });
});

describe('clearing checked items', () => {
  const checked = () => [fakeItem('Eggs', { checked: 1 }), fakeItem('Milk', { checked: 2 })];
  const clear = () => userEvent.click(screen.getByRole('button', { name: 'Clear checked items' }));
  const confirm = () => userEvent.click(screen.getByRole('button', { name: 'Delete' }));

  it('asks first', async () => {
    const client = await open([...checked(), fakeItem('Bread')]);
    await clear();
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('Delete 2 checked items?');
    expect(dialog).toHaveTextContent("can't be undone");
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(client.clearChecked).not.toHaveBeenCalled();
  });

  it('deletes those it showed, and keeps any the API kept', async () => {
    const clearChecked = vi.fn(() => Promise.resolve(['id-Eggs']));
    const client = await open(checked(), { clearChecked });
    await clear();
    await confirm();

    expect(client.clearChecked).toHaveBeenCalledExactlyOnceWith(GROCERIES.id, [
      'id-Eggs',
      'id-Milk',
    ]);
    expect(await screen.findByRole('button', { name: 'Checked (1)' })).toBeInTheDocument();
  });

  it('explains when it fails', async () => {
    await open(checked(), { clearChecked: fails('OFFLINE') });
    await clear();
    await confirm();

    expect(await screen.findByRole('alert')).toHaveTextContent('No connection');
    expect(screen.getByRole('button', { name: 'Checked (2)' })).toBeInTheDocument();
  });

  it('sends as many at a time as the API takes, and takes away those that went', async () => {
    const many = Array.from({ length: 501 }, (_, i) =>
      fakeItem(`Item ${String(i)}`, { checked: 1 }),
    );
    const clearChecked = vi
      .fn<ItemsClient['clearChecked']>()
      .mockImplementationOnce((_, ids) => Promise.resolve(ids))
      .mockRejectedValueOnce(new ApiProblem('OFFLINE'));
    await open(many, { clearChecked });
    await clear();
    await confirm();

    expect(await screen.findByRole('alert')).toHaveTextContent('No connection');
    expect(clearChecked.mock.calls.map(([, ids]) => ids.length)).toEqual([500, 1]);
    expect(screen.getByRole('button', { name: 'Checked (1)' })).toBeInTheDocument();
  });

  it('is not offered with nothing checked', async () => {
    await open([fakeItem('Eggs')]);

    expect(screen.queryByRole('button', { name: 'Clear checked items' })).toBeNull();
  });
});

describe('live updates', () => {
  const change = () => {
    act(() => {
      live.change(GROCERIES.id);
    });
  };
  /** Gives back what the list has on it, which a test can change. */
  const openLive = async (items: Item[], parts: Partial<ItemsClient> = {}) => {
    const there = { items };
    const load = vi.fn(() => Promise.resolve(there.items));
    const client = await open(items, { load, ...parts });
    return { there, load, client };
  };

  it('shows what someone else has changed', async () => {
    const { there } = await openLive([fakeItem('Eggs'), fakeItem('Milk')]);
    there.items = [fakeItem('Milk', { starred: 1 }), fakeItem('Bread')];
    change();

    await waitFor(() => {
      expect(inSection('Starred')).toEqual(['Milk']);
    });
    expect(inSection('Items')).toEqual(['Bread']);
  });

  it('shows a new name for the list', async () => {
    const load = vi
      .fn<ListsClient['load']>()
      .mockResolvedValueOnce([GROCERIES])
      .mockResolvedValue([{ ...GROCERIES, name: 'Party' }]);
    await open([], {}, { load });
    change();

    expect(await screen.findByRole('heading', { name: 'Party' })).toBeInTheDocument();
  });

  it('keeps what is shown while it loads, and when it does not', async () => {
    const { load } = await openLive([fakeItem('Eggs')]);
    load.mockImplementationOnce(never);
    change();
    expect(inSection('Items')).toEqual(['Eggs']);

    cleanup();
    const again = await openLive([fakeItem('Eggs')]);
    again.load.mockImplementationOnce(fails('OFFLINE'));
    change();
    await waitFor(() => {
      expect(again.load).toHaveBeenCalledTimes(2);
    });
    expect(inSection('Items')).toEqual(['Eggs']);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('closes a list they have been taken off', async () => {
    const { load } = await openLive([fakeItem('Eggs')]);
    load.mockImplementation(fails('LIST_NOT_FOUND'));
    change();

    expect(await screen.findByText(/not on this list any more/)).toBeInTheDocument();
  });

  it('never loses a change that is still being sent', async () => {
    let finish: (item: Item) => void = () => undefined;
    const add = vi.fn(
      () =>
        new Promise<Item>((resolve) => {
          finish = resolve;
        }),
    );
    const { there, load } = await openLive([], { add });
    await userEvent.type(box(), 'Eggs{Enter}');
    change();
    await act(() => Promise.resolve());
    expect(load).toHaveBeenCalledOnce();
    expect(inSection('Items')).toEqual(['Eggs']);

    there.items = [fakeItem('Eggs')];
    finish(fakeItem('Eggs'));
    await waitFor(() => {
      expect(load).toHaveBeenCalledTimes(2);
    });
    expect(inSection('Items')).toEqual(['Eggs']);
  });

  it('asks again if something is changed while it is loading', async () => {
    const { there, load } = await openLive([fakeItem('Eggs')]);
    let answer: (items: Item[]) => void = () => undefined;
    load.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    change();
    await waitFor(() => {
      expect(load).toHaveBeenCalledTimes(2);
    });
    await star('Eggs');
    expect(inSection('Starred')).toEqual(['Eggs']);
    const before = there.items;
    there.items = [fakeItem('Eggs', { starred: 0 })];
    // As it was before the star.
    answer(before);

    await waitFor(() => {
      expect(load).toHaveBeenCalledTimes(3);
    });
    expect(inSection('Starred')).toEqual(['Eggs']);
  });

  it('catches up once however many changes come at once', async () => {
    const { load } = await openLive([]);
    change();
    change();
    change();
    await waitFor(() => {
      expect(load).toHaveBeenCalledTimes(3);
    });
    await act(() => Promise.resolve());

    expect(load).toHaveBeenCalledTimes(3);
  });

  it('stops when the list is closed', async () => {
    await open([]);
    expect(live.count()).toBe(1);
    await userEvent.click(screen.getByRole('link', { name: 'Back to My Lists' }));

    expect(live.count()).toBe(0);
  });
});
