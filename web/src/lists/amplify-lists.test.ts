import { beforeEach, describe, expect, it, vi } from 'vitest';
import { amplifyLists } from './amplify-lists';
import { GROCERIES } from './fake-lists';

const graphql = vi.hoisted(() => vi.fn());
vi.mock('../api/graphql', () => ({ graphql }));

beforeEach(() => {
  vi.resetAllMocks();
});

describe('amplifyLists', () => {
  it('loads the lists', async () => {
    graphql.mockResolvedValue({ lists: [GROCERIES] });

    expect(await amplifyLists.load()).toEqual([GROCERIES]);
  });

  it('makes a list', async () => {
    graphql.mockResolvedValue({ createList: GROCERIES });
    const list = { id: GROCERIES.id, name: 'Groceries', icon: '🛒' };

    expect(await amplifyLists.create(list)).toEqual(GROCERIES);
    expect(graphql).toHaveBeenCalledWith(expect.stringContaining('createList'), list);
  });
});
