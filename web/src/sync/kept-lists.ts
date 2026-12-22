import { ApiProblem } from '../api/graphql';
import type { List, ListsClient } from '../lists/lists';
import type { SyncInApp } from './sync-context';

interface KeptListsOptions extends Pick<SyncInApp, 'store' | 'sync'> {
  lists: ListsClient;
}

/** The person's lists, kept on the phone as they are loaded and changed. */
export function keptLists({ store, sync, lists }: KeptListsOptions): ListsClient {
  const keep = async (changing: Promise<List>): Promise<List> => {
    const list = await changing;
    await store.saveList(list);
    return list;
  };

  return {
    ...lists,

    async load() {
      const worked = await sync.refresh();
      const kept = await store.lists();
      if (!worked && kept.length === 0) throw new ApiProblem('OFFLINE');
      return kept;
    },

    create: (list) => keep(lists.create(list)),
    rename: (listId, name) => keep(lists.rename(listId, name)),
    setIcon: (listId, icon) => keep(lists.setIcon(listId, icon)),
    setTheme: (listId, theme) => keep(lists.setTheme(listId, theme)),
    setMuted: (listId, muted) => keep(lists.setMuted(listId, muted)),
    transfer: (listId, memberId) => keep(lists.transfer(listId, memberId)),

    async leave(listId) {
      await lists.leave(listId);
      await store.forgetList(listId);
    },

    async remove(listId) {
      await lists.remove(listId);
      await store.forgetList(listId);
    },
  };
}
