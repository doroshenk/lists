// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiProblem } from '../api/graphql';
import { fakeLists, GROCERIES } from '../lists/fake-lists';
import type { ListsClient } from '../lists/lists';
import { fakeLive } from '../live/fake-live';
import { emptyPhone, WithSync } from '../sync/with-sync';
import { fakeItem, fakeItems } from './fake-items';
import type { Item, ItemsClient } from './items';
import { ListScreen } from './ListScreen';

beforeEach(() => {
  // In case jsdom cannot show dialogs.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
});
afterEach(async () => {
  cleanup();
  await emptyPhone();
});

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
      <WithSync lists={lists} items={client}>
        <Routes>
          <Route path="/" element={<p>My Lists</p>} />
          <Route path="/lists/:listId" element={<ListScreen live={live} />} />
        </Routes>
      </WithSync>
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
/** Waits until these, and only these, are in a section. */
const sectionHas = (name: string, items: string[]) =>
  waitFor(() => {
    expect(inSection(name)).toEqual(items);
  });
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
    expect(await screen.findByText('Synced')).toBeInTheDocument();
  });

  it('has its theme, for the colors of its name, headings and stars', async () => {
    await open([], {}, { load: () => Promise.resolve([{ ...GROCERIES, theme: 'teal' }]) });

    expect(screen.getByRole('main').closest('.list-view')).toHaveAttribute(
      'data-list-theme',
      'teal',
    );
  });

  it('has no theme when it has none', async () => {
    await open([]);

    expect(screen.getByRole('main').closest('.list-view')).not.toHaveAttribute('data-list-theme');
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

    await sectionHas('Items', ['Eggs', 'Milk']);
    expect(screen.getByText('Added by you · not synced yet')).toBeInTheDocument();
    expect(box()).toHaveValue('');
    expect(client.add).toHaveBeenCalledExactlyOnceWith(GROCERIES.id, {
      id: expect.stringMatching(/^[0-9a-f-]{36}$/) as unknown,
      name: 'Eggs',
      at: expect.any(Number) as unknown,
    });
  });

  it('says who added it once the API knows', async () => {
    await open([]);
    await add('Eggs');

    expect(await screen.findByText('Added by John · just now')).toBeInTheDocument();
  });

  it('works with no signal, and waits for one', async () => {
    await open([], { add: fails('OFFLINE') });
    await add('Eggs');
    await add('Milk');

    await waitFor(() => {
      expect(screen.getAllByText('Added by you · not synced yet')).toHaveLength(2);
    });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(box()).toHaveValue('');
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

    await sectionHas('Items', ['milk', 'Milk']);
    expect(client.add).toHaveBeenCalledOnce();
  });

  it.each([
    ['TOO_MANY_ITEMS', 'Eggs was not added: the list already has 500 items to get'],
    ['NOT_ALLOWED', 'Eggs could not be saved'],
  ])('takes the item away and explains when the API refuses (%s)', async (code, text) => {
    await open([], { add: fails(code) });
    await add('Eggs');

    expect(await screen.findByRole('alert')).toHaveTextContent(text);
    await sectionHas('Items', []);
  });
});

describe('checking off', () => {
  it('moves the item to a closed section at once', async () => {
    const client = await open([fakeItem('Eggs')], { edit: vi.fn(never) });
    await check('Eggs');

    await sectionHas('Items', []);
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

    await sectionHas('Items', ['Eggs']);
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

  it('is put back when the API refuses', async () => {
    await open([fakeItem('Eggs')], { edit: fails('TIME_INVALID') });
    await check('Eggs');

    expect(await screen.findByRole('alert')).toHaveTextContent('Eggs could not be saved');
    await sectionHas('Items', ['Eggs']);
  });

  it('works with no signal', async () => {
    await open([fakeItem('Eggs')], { edit: fails('OFFLINE') });
    await check('Eggs');

    await sectionHas('Items', []);
    expect(screen.getByRole('button', { name: 'Checked (1)' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('takes away an item someone else has deleted', async () => {
    await open([fakeItem('Eggs')], { edit: fails('ITEM_DELETED') });
    await check('Eggs');

    expect(await screen.findByRole('alert')).toHaveTextContent('Someone has deleted Eggs');
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /^Checked/ })).toBeNull();
    });
  });

  it('closes a list they have been taken off', async () => {
    await open([fakeItem('Eggs')], { edit: fails('LIST_NOT_FOUND') });
    await check('Eggs');

    expect(await screen.findByText(/not on this list any more/)).toBeInTheDocument();
  });

  it('waits for the item to be added first', async () => {
    let added: (item: Item) => void = () => undefined;
    const client = await open([], {
      add: vi.fn(
        () =>
          new Promise<Item>((resolve) => {
            added = resolve;
          }),
      ),
    });
    await add('Eggs');
    await sectionHas('Items', ['Eggs']);
    await check('Eggs');
    await sectionHas('Items', []);
    expect(client.edit).not.toHaveBeenCalled();
    act(() => {
      added({ ...fakeItem('Eggs'), id: vi.mocked(client.add).mock.calls[0]?.[1].id ?? '' });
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
    await sectionHas('Starred', ['Eggs']);
    expect(screen.getByRole('button', { name: 'Star Eggs' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    await star('Eggs');
    await sectionHas('Items', ['Eggs']);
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
    await sectionHas('Starred', ['Eggs']);
    await star('Eggs');
    await sectionHas('Items', ['Eggs']);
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

    await waitFor(() => {
      expect(screen.queryByText('Eggs')).toBeNull();
      expect(client.remove).toHaveBeenCalledExactlyOnceWith(GROCERIES.id, 'id-Eggs');
    });
  });

  it('puts it back when the API refuses', async () => {
    await open([fakeItem('Eggs')], { remove: fails('NOT_ALLOWED') });
    await userEvent.click(screen.getByRole('button', { name: 'Delete Eggs' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Eggs could not be deleted');
    await sectionHas('Items', ['Eggs']);
  });

  it('says nothing when someone else deleted it first', async () => {
    let there = [fakeItem('Eggs')];
    const remove = vi.fn(() => {
      there = [];
      return fails('ITEM_DELETED')();
    });
    await open(there, { remove, load: () => Promise.resolve(there) });
    await userEvent.click(screen.getByRole('button', { name: 'Delete Eggs' }));

    await waitFor(() => {
      expect(remove).toHaveBeenCalled();
      expect(screen.queryByText('Eggs')).toBeNull();
    });
    expect(screen.queryByRole('alert')).toBeNull();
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

    await waitFor(() => {
      expect(client.clearChecked).toHaveBeenCalledExactlyOnceWith(GROCERIES.id, [
        'id-Eggs',
        'id-Milk',
      ]);
    });
    expect(await screen.findByRole('button', { name: 'Checked (1)' })).toBeInTheDocument();
  });

  it('explains when it fails', async () => {
    await open(checked(), { clearChecked: fails('NOT_ALLOWED') });
    await clear();
    await confirm();

    expect(await screen.findByRole('alert')).toHaveTextContent('could not be deleted');
    expect(await screen.findByRole('button', { name: 'Checked (2)' })).toBeInTheDocument();
  });

  it('sends as many at a time as the API takes, and takes away those that went', async () => {
    const many = Array.from({ length: 501 }, (_, i) =>
      fakeItem(`Item ${String(i)}`, { checked: 1 }),
    );
    const clearChecked = vi
      .fn<ItemsClient['clearChecked']>()
      .mockImplementationOnce((_, ids) => Promise.resolve(ids))
      .mockRejectedValueOnce(new ApiProblem('NOT_ALLOWED'));
    await open(many, { clearChecked });
    await clear();
    await confirm();

    expect(await screen.findByRole('alert')).toHaveTextContent('could not be deleted');
    expect(clearChecked.mock.calls.map(([, ids]) => ids.length)).toEqual([500, 1]);
    expect(await screen.findByRole('button', { name: 'Checked (1)' })).toBeInTheDocument();
  });

  it('is not offered with nothing checked', async () => {
    await open([fakeItem('Eggs')]);

    expect(screen.queryByRole('button', { name: 'Clear checked items' })).toBeNull();
  });
});

describe('a list kept on the phone', () => {
  /** Opens it with a signal, then again without. */
  const reopen = async (parts: Partial<ItemsClient> = {}) => {
    await open([fakeItem('Eggs')]);
    cleanup();
    await open([], { load: fails('OFFLINE'), ...parts }, { load: fails('OFFLINE') });
  };

  it('opens with no signal', async () => {
    await reopen();

    expect(screen.getByRole('heading', { level: 1, name: 'Groceries' })).toBeInTheDocument();
    expect(inSection('Items')).toEqual(['Eggs']);
  });

  it('opens at once when the API is slow', async () => {
    await open([fakeItem('Eggs')]);
    cleanup();
    await open([], { load: never }, { load: never });

    expect(inSection('Items')).toEqual(['Eggs']);
  });

  it('still has what was done to it with no signal', async () => {
    await reopen({ add: fails('OFFLINE') });
    await add('Milk');
    await sectionHas('Items', ['Milk', 'Eggs']);
    cleanup();
    await open([], { load: fails('OFFLINE'), add: fails('OFFLINE') }, { load: fails('OFFLINE') });

    expect(inSection('Items')).toEqual(['Milk', 'Eggs']);
  });

  it('is sent what was done to it when the app opens again', async () => {
    await open([], { add: fails('OFFLINE') });
    await add('Milk');
    await sectionHas('Items', ['Milk']);
    cleanup();
    const client = await open([]);

    await waitFor(() => {
      expect(client.add).toHaveBeenCalledOnce();
    });
    expect(await screen.findByText(/^Added by John/)).toBeInTheDocument();
  });

  it.each([
    ['there is a signal again', () => window.dispatchEvent(new Event('online'))],
    ['the app is looked at again', () => document.dispatchEvent(new Event('visibilitychange'))],
  ])('is sent what was done to it when %s', async (_, happens) => {
    const send = vi.fn<ItemsClient['add']>().mockRejectedValueOnce(new ApiProblem('OFFLINE'));
    send.mockResolvedValue(fakeItem('Milk'));
    await open([], { add: send });
    await add('Milk');
    await waitFor(() => {
      expect(send).toHaveBeenCalledOnce();
    });
    await sectionHas('Items', ['Milk']);
    act(() => {
      happens();
    });

    await waitFor(() => {
      expect(send).toHaveBeenCalledTimes(2);
    });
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
    await emptyPhone();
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
    const add = vi.fn<ItemsClient['add']>(
      () =>
        new Promise<Item>((resolve) => {
          finish = resolve;
        }),
    );
    const { there, load } = await openLive([], { add });
    await userEvent.type(box(), 'Eggs{Enter}');
    await waitFor(() => {
      expect(add).toHaveBeenCalled();
    });
    change();
    await sectionHas('Items', ['Eggs']);
    expect(load).toHaveBeenCalledOnce();

    const eggs = { ...fakeItem('Eggs'), id: add.mock.calls[0]?.[1].id ?? '' };
    there.items = [eggs];
    finish(eggs);
    await waitFor(() => {
      expect(load).toHaveBeenCalledTimes(2);
    });
    expect(inSection('Items')).toEqual(['Eggs']);
  });

  it('catches up once however many changes come at once', async () => {
    const { load } = await openLive([]);
    change();
    change();
    change();
    await waitFor(() => {
      expect(load).toHaveBeenCalledTimes(3);
    });
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(load).toHaveBeenCalledTimes(3);
  });

  it('stops when the list is closed', async () => {
    await open([]);
    expect(live.count()).toBe(1);
    await userEvent.click(screen.getByRole('link', { name: 'Back to My Lists' }));

    expect(live.count()).toBe(0);
  });
});
