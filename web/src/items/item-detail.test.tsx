// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { ApiProblem } from '../api/graphql';
import { fakeLists, GROCERIES } from '../lists/fake-lists';
import type { ListsClient } from '../lists/lists';
import { fakeLive } from '../live/fake-live';
import { emptyPhone, WithSync } from '../sync/with-sync';
import { fakeItem, fakeItems } from './fake-items';
import type { Item, ItemsClient } from './items';
import { LIST_PATH, ListScreen } from './ListScreen';

afterEach(async () => {
  cleanup();
  await emptyPhone();
});

const LIST = `/lists/${GROCERIES.id}`;
const MILK = fakeItem('Milk', { quantity: '2', note: 'oat' });

const openAt = async (
  path: string,
  items: Item[],
  parts: Partial<ItemsClient> = {},
  listParts: Partial<ListsClient> = {},
) => {
  const client = fakeItems(items, parts);
  const lists = fakeLists(listParts);
  const live = fakeLive();
  render(
    <MemoryRouter initialEntries={[path]}>
      <WithSync lists={lists} items={client}>
        <Routes>
          <Route path={LIST_PATH} element={<ListScreen live={live} />} />
        </Routes>
      </WithSync>
    </MemoryRouter>,
  );
  await waitFor(() => {
    expect(screen.getByRole('main')).toHaveAttribute('aria-busy', 'false');
  });
  return client;
};

/** Opens an item from its list. */
const open = async (item: Item = MILK, parts: Partial<ItemsClient> = {}) => {
  const client = await openAt(LIST, [item], parts);
  await userEvent.click(screen.getByRole('link', { name: new RegExp(item.name?.value ?? '') }));
  return client;
};
const type = async (label: string, text: string) => {
  await userEvent.clear(screen.getByLabelText(label));
  if (text !== '') await userEvent.type(screen.getByLabelText(label), text);
};
const press = (name: string) => userEvent.click(screen.getByRole('button', { name }));
const listShows = () => screen.findByRole('heading', { level: 1, name: 'Groceries' });

describe('an item', () => {
  it('shows what is known about it', async () => {
    await open();

    expect(screen.getByRole('heading', { level: 1, name: 'Item' })).toBeInTheDocument();
    expect(screen.getByLabelText('Name')).toHaveValue('Milk');
    expect(screen.getByLabelText('Quantity')).toHaveValue('2');
    expect(screen.getByLabelText('Note')).toHaveValue('oat');
    expect(screen.getByText(/^Added by Alex · /)).toBeInTheDocument();
    expect(screen.getByText('Not checked off yet')).toBeInTheDocument();
  });

  it("has its list's theme, for the color of its star", async () => {
    const themed = () => Promise.resolve([{ ...GROCERIES, theme: 'pink' as const }]);
    await openAt(`${LIST}/items/${MILK.id}`, [MILK], {}, { load: themed });

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: 'Item' }).closest('form'),
      ).toHaveAttribute('data-list-theme', 'pink');
    });
  });

  it('says who checked it off', async () => {
    const eggs = fakeItem('Eggs', { checked: 1 });
    await openAt(`${LIST}/items/${eggs.id}`, [eggs]);

    expect(screen.getByText(/^Checked by Alex · /)).toBeInTheDocument();
  });

  it('copes with people who have gone', async () => {
    const eggs = { ...fakeItem('Eggs', { checked: 1, addedByName: null }), checkedByName: null };
    await openAt(`${LIST}/items/${eggs.id}`, [eggs]);

    expect(screen.getByText(/^Added by a former member/)).toBeInTheDocument();
    expect(screen.getByText(/^Checked by a former member/)).toBeInTheDocument();
  });

  it('says so when it is not there', async () => {
    await openAt(`${LIST}/items/gone`, [MILK]);

    expect(screen.getByText(/has been deleted/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('link', { name: 'Back to the list' }));
    expect(await listShows()).toBeInTheDocument();
  });
});

describe('changing an item', () => {
  it('saves only what changed, so it cannot undo what someone else is changing', async () => {
    const client = await open();
    await type('Quantity', ' 3 ');
    await press('Done');

    expect(await listShows()).toBeInTheDocument();
    await waitFor(() => {
      expect(client.edit).toHaveBeenCalledExactlyOnceWith(
        GROCERIES.id,
        'id-Milk',
        { quantity: '3' },
        expect.any(Number),
      );
    });
  });

  it('can change everything at once', async () => {
    const client = await open();
    await type('Name', 'Cheese');
    await type('Quantity', '');
    await type('Note', 'the sharp kind');
    await press('Star');
    await press('Done');

    expect(await listShows()).toBeInTheDocument();
    await waitFor(() => {
      expect(client.edit).toHaveBeenCalledExactlyOnceWith(
        GROCERIES.id,
        'id-Milk',
        { name: 'Cheese', quantity: '', note: 'the sharp kind', starred: true },
        expect.any(Number),
      );
    });
  });

  it('sends nothing when nothing changed', async () => {
    const client = await open();
    await press('Star');
    await press('Star');
    await press('Done');

    expect(await listShows()).toBeInTheDocument();
    expect(client.edit).not.toHaveBeenCalled();
  });

  it('is forgotten on Cancel', async () => {
    const client = await open();
    await type('Name', 'Cheese');
    await press('Cancel');

    expect(await listShows()).toBeInTheDocument();
    expect(screen.getByText('Milk')).toBeInTheDocument();
    expect(client.edit).not.toHaveBeenCalled();
  });

  it('can be cancelled after going straight to the item', async () => {
    await openAt(`${LIST}/items/${MILK.id}`, [MILK]);
    await press('Cancel');

    expect(await listShows()).toBeInTheDocument();
  });

  it.each([
    ['Name', ' ', 'Enter a name'],
    ['Name', 'a'.repeat(201), '200 characters or fewer'],
    ['Quantity', 'a'.repeat(101), '100 characters or fewer'],
    ['Note', 'a'.repeat(2001), '2000 characters or fewer'],
  ])('refuses a bad %s', async (label, text, message) => {
    const client = await open();
    await userEvent.clear(screen.getByLabelText(label));
    await userEvent.click(screen.getByLabelText(label));
    await userEvent.paste(text);
    await press('Done');

    expect(screen.getByRole('alert')).toHaveTextContent(message);
    expect(screen.getByLabelText(label)).toBeInvalid();
    expect(client.edit).not.toHaveBeenCalled();
  });

  it('works with no signal', async () => {
    await open(MILK, { edit: () => Promise.reject(new ApiProblem('OFFLINE')) });
    await type('Note', 'a long note');
    await press('Done');

    expect(await listShows()).toBeInTheDocument();
    expect(await screen.findByText(/a long note/)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says so when someone else has deleted it', async () => {
    await open(MILK, { edit: () => Promise.reject(new ApiProblem('ITEM_DELETED')) });
    await type('Note', 'x');
    await press('Done');

    expect(await screen.findByRole('alert')).toHaveTextContent('Someone has deleted Milk');
    await waitFor(() => {
      expect(screen.queryByText('Milk')).toBeNull();
    });
  });
});

describe('deleting an item', () => {
  it('goes back to the list without it', async () => {
    const client = await open();
    await press('Delete item');

    expect(await listShows()).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByText('Milk')).toBeNull();
      expect(client.remove).toHaveBeenCalledExactlyOnceWith(GROCERIES.id, 'id-Milk');
    });
  });
});
