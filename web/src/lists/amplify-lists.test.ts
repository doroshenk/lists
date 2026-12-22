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
    const list = { id: GROCERIES.id, name: 'Groceries', icon: '🛒', theme: 'teal' as const };

    expect(await amplifyLists.create(list)).toEqual(GROCERIES);
    expect(graphql).toHaveBeenCalledWith(expect.stringContaining('createList'), list);
  });

  it('renames a list', async () => {
    graphql.mockResolvedValue({ renameList: GROCERIES });

    expect(await amplifyLists.rename('l1', 'Groceries')).toEqual(GROCERIES);
    expect(graphql).toHaveBeenCalledWith(expect.stringContaining('renameList('), {
      listId: 'l1',
      name: 'Groceries',
    });
  });

  it("changes a list's icon", async () => {
    graphql.mockResolvedValue({ setListIcon: GROCERIES });

    expect(await amplifyLists.setIcon('l1', '🛒')).toEqual(GROCERIES);
    expect(graphql).toHaveBeenCalledWith(expect.stringContaining('setListIcon('), {
      listId: 'l1',
      icon: '🛒',
    });
  });

  it("changes a list's theme, or takes it off", async () => {
    graphql.mockResolvedValue({ setListTheme: GROCERIES });

    expect(await amplifyLists.setTheme('l1', 'teal')).toEqual(GROCERIES);
    expect(graphql).toHaveBeenCalledWith(expect.stringContaining('setListTheme('), {
      listId: 'l1',
      theme: 'teal',
    });
    await amplifyLists.setTheme('l1', null);
    expect(graphql).toHaveBeenLastCalledWith(expect.any(String), { listId: 'l1', theme: null });
  });

  it('asks for every list with its theme', async () => {
    graphql.mockResolvedValue({ lists: [] });
    await amplifyLists.load();

    expect(graphql).toHaveBeenCalledWith(expect.stringMatching(/\btheme\b/));
  });

  it('mutes a list', async () => {
    graphql.mockResolvedValue({ setListMuted: GROCERIES });

    expect(await amplifyLists.setMuted('l1', true)).toEqual(GROCERIES);
    expect(graphql).toHaveBeenCalledWith(expect.stringContaining('setListMuted('), {
      listId: 'l1',
      muted: true,
    });
  });

  it('removes someone', async () => {
    graphql.mockResolvedValue({ removeMember: 'u2' });
    await amplifyLists.removeMember('l1', 'u2');

    expect(graphql).toHaveBeenCalledWith(expect.stringContaining('removeMember('), {
      listId: 'l1',
      memberId: 'u2',
    });
  });

  it('leaves a list', async () => {
    graphql.mockResolvedValue({ leaveList: 'l1' });
    await amplifyLists.leave('l1');

    expect(graphql).toHaveBeenCalledWith(expect.stringContaining('leaveList('), { listId: 'l1' });
  });

  it('gives a list away', async () => {
    graphql.mockResolvedValue({ transferOwnership: GROCERIES });

    expect(await amplifyLists.transfer('l1', 'u2')).toEqual(GROCERIES);
    expect(graphql).toHaveBeenCalledWith(expect.stringContaining('transferOwnership('), {
      listId: 'l1',
      memberId: 'u2',
    });
  });

  it('deletes a list', async () => {
    graphql.mockResolvedValue({ deleteList: 'l1' });
    await amplifyLists.remove('l1');

    expect(graphql).toHaveBeenCalledWith(expect.stringContaining('deleteList('), { listId: 'l1' });
  });
});
