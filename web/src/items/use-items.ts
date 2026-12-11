import { useEffect, useMemo, useState } from 'react';
import { useProfile } from '../first-run/profile-context';
import type { List } from '../lists/lists';
import { coalesced } from '../live/coalesced';
import type { LiveClient } from '../live/live';
import type { OpenList } from '../store/store';
import { withPending } from '../sync/pending';
import type { Refused } from '../sync/sync';
import { useSync } from '../sync/sync-context';
import { CLEAR_MAX, type Item, type ItemChanges, type NewItem } from './items';

type Loaded = { is: 'loading' | 'failed' | 'gone' } | { is: 'ready'; list: List };

/**
 * One list and what is on it: what this phone keeps, with the changes made here that the API has
 * not heard of yet. So every change shows at once, with or without a signal.
 */
export function useItems(listId: string, live: LiveClient) {
  const { id, displayName } = useProfile();
  const { store, sync } = useSync();
  const [open, setOpen] = useState<OpenList>();
  /** Whether it has been ready since it was opened. */
  const [wasReady, setWasReady] = useState(false);
  const [refreshed, setRefreshed] = useState<'not yet' | 'yes' | 'failed'>('not yet');
  const [attempt, setAttempt] = useState(1);
  const [problem, setProblem] = useState<string>();

  useEffect(() => {
    let left = false;
    const show = (found: OpenList | undefined) => {
      if (left) return;
      setOpen(found);
      if (found?.items) setWasReady(true);
    };
    const refresh = async () => {
      const worked = await sync.refresh(listId);
      if (left) return;
      // So that how it went is never shown before what is here.
      show(await store.open(listId).catch(() => undefined));
      setRefreshed(worked ? 'yes' : 'failed');
    };
    const stops = [
      store.watch(() => store.open(listId), show),
      live.watchList(listId, coalesced(refresh)),
    ];
    void refresh();
    return () => {
      left = true;
      for (const stop of stops) stop();
    };
  }, [store, sync, live, listId, attempt]);

  useEffect(
    () =>
      sync.onRefused(({ change, code }) => {
        if (change.listId !== listId) return;
        const text = refusedText({ change, code }, open?.items ?? []);
        if (text !== undefined) setProblem(text);
      }),
    [sync, listId, open],
  );

  const items = useMemo(
    () => withPending(open?.items ?? [], open?.changes ?? [], { id, displayName }),
    [open, id, displayName],
  );

  const queue = (change: Parameters<typeof sync.change>[0]) => {
    setProblem(undefined);
    void sync.change(change);
  };

  return {
    loaded: loadedAs(open, wasReady, refreshed),
    items,
    problem,
    explain: setProblem,

    retry() {
      setRefreshed('not yet');
      setAttempt(attempt + 1);
    },

    add({ id: itemId, name, at }: NewItem) {
      queue({ kind: 'add', listId, itemId, name, at });
    },

    change({ id: itemId }: Item, changes: ItemChanges) {
      queue({ kind: 'edit', listId, itemId, changes, at: Date.now() });
    },

    async setPhoto({ id: itemId }: Item, photo: Blob | null) {
      const at = Date.now();
      queue({ kind: 'photo', listId, itemId, photo: photo && (await photo.arrayBuffer()), at });
    },

    remove({ id: itemId }: Item) {
      queue({ kind: 'remove', listId, itemId });
    },

    clearChecked(ids: string[]) {
      for (let start = 0; start < ids.length; start += CLEAR_MAX)
        queue({ kind: 'clear', listId, itemIds: ids.slice(start, start + CLEAR_MAX) });
    },
  };
}

function loadedAs(
  open: OpenList | undefined,
  wasReady: boolean,
  refreshed: 'not yet' | 'yes' | 'failed',
): Loaded {
  if (open?.items) return { is: 'ready', list: open.list };
  if (wasReady || refreshed === 'yes') return { is: 'gone' };
  return { is: refreshed === 'failed' ? 'failed' : 'loading' };
}

/** What to say about a change the API refused, or undefined if it makes no difference. */
function refusedText({ change, code }: Refused, items: Item[]): string | undefined {
  if (change.kind === 'clear') return 'Some checked items could not be deleted. Try again.';
  const name =
    change.kind === 'add'
      ? change.name
      : (items.find(({ id }) => id === change.itemId)?.name?.value ?? 'An item');
  if (change.kind === 'remove')
    return code === 'ITEM_DELETED' ? undefined : `${name} could not be deleted. Try again.`;
  switch (code) {
    case 'TOO_MANY_UPLOADS':
      return `You have added too many photos in the last hour. Add the one of ${name} again later.`;
    case 'TOO_MANY_ITEMS':
      return `${name} was not added: the list already has 500 items to get.`;
    case 'ITEM_DELETED':
      return `Someone has deleted ${name}.`;
    default:
      if (change.kind === 'photo') return `The photo of ${name} could not be saved. Try again.`;
      return `${name} could not be saved. Try again.`;
  }
}
