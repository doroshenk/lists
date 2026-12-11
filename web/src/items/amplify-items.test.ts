import { beforeEach, describe, expect, it, vi } from 'vitest';
import { amplifyItems } from './amplify-items';
import { fakeItem } from './fake-items';

const graphql = vi.hoisted(() => vi.fn());
vi.mock('../api/graphql', () => ({ graphql }));

beforeEach(() => {
  vi.resetAllMocks();
});

const eggs = fakeItem('Eggs');

describe('amplifyItems', () => {
  it('loads what is on a list', async () => {
    graphql.mockResolvedValue({ items: [eggs] });

    expect(await amplifyItems.load('l1')).toEqual([eggs]);
    expect(graphql).toHaveBeenCalledWith(expect.stringContaining('items('), { listId: 'l1' });
  });

  it('adds an item', async () => {
    graphql.mockResolvedValue({ addItem: eggs });

    expect(await amplifyItems.add('l1', { id: 'i1', name: 'Eggs', at: 5 })).toEqual(eggs);
    expect(graphql).toHaveBeenCalledWith(expect.stringContaining('addItem('), {
      listId: 'l1',
      id: 'i1',
      name: 'Eggs',
      at: 5,
    });
  });

  it('changes an item', async () => {
    graphql.mockResolvedValue({ editItem: eggs });

    expect(await amplifyItems.edit('l1', 'i1', { starred: true }, 5)).toEqual(eggs);
    expect(graphql).toHaveBeenCalledWith(expect.stringContaining('editItem('), {
      listId: 'l1',
      itemId: 'i1',
      changes: { starred: true },
      at: 5,
    });
  });

  it('deletes an item', async () => {
    graphql.mockResolvedValue({ deleteItem: 'i1' });
    await amplifyItems.remove('l1', 'i1');

    expect(graphql).toHaveBeenCalledWith(expect.stringContaining('deleteItem('), {
      listId: 'l1',
      itemId: 'i1',
    });
  });

  it('clears checked items, as many at a time as the API takes', async () => {
    const ids = Array.from({ length: 501 }, (_, i) => `i${String(i)}`);
    graphql.mockImplementation((_, { itemIds }: { itemIds: string[] }) =>
      Promise.resolve({ clearChecked: itemIds }),
    );

    expect(await amplifyItems.clearChecked('l1', ids)).toEqual(ids);
    expect(graphql).toHaveBeenCalledTimes(2);
  });
});
