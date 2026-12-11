import { useEffect, useState } from 'react';
import { ApiProblem } from '../api/graphql';
import type { List, ListsClient } from '../lists/lists';
import { coalesced } from '../live/coalesced';
import type { LiveClient } from '../live/live';
import { CLEAR_MAX, type Item, type ItemChanges, type ItemsClient, type NewItem } from './items';
import { Outgoing } from './outgoing';

/** Stands for the signed-in person until the API answers with their id. */
const ME = 'me';

const FIELDS = ['name', 'quantity', 'note', 'starred', 'checked'] as const;

interface Options {
  listId: string;
  lists: ListsClient;
  items: ItemsClient;
  live: LiveClient;
  displayName: string;
}

type Loaded = { is: 'loading' | 'failed' | 'gone' } | { is: 'ready'; list: List };

/**
 * One list and what is on it. Every change shows at once, then is sent, and is put back if the
 * API refuses it.
 */
export function useItems({ listId, lists, items: client, live, displayName }: Options) {
  const [loaded, setLoaded] = useState<Loaded>({ is: 'loading' });
  const [items, setItems] = useState<Item[]>([]);
  const [problem, setProblem] = useState<string>();
  const [attempt, setAttempt] = useState(1);
  // Changes to one item are sent one at a time, so the API hears of them in order.
  const [queues] = useState(() => new Map<string, Promise<void>>());
  const [outgoing] = useState(() => new Outgoing());

  useEffect(() => {
    let left = false;
    const load = async () => {
      try {
        const [mine, found] = await Promise.all([lists.load(), client.load(listId)]);
        if (left) return;
        const list = mine.find(({ id }) => id === listId);
        setItems(found);
        setLoaded(list ? { is: 'ready', list } : { is: 'gone' });
      } catch (error) {
        if (!left) setLoaded({ is: codeOf(error) === 'LIST_NOT_FOUND' ? 'gone' : 'failed' });
      }
    };
    void load();
    return () => {
      left = true;
    };
  }, [client, lists, listId, attempt]);

  // Someone else has changed something.
  useEffect(() => {
    let left = false;
    const refresh = async (): Promise<void> => {
      await outgoing.idle();
      const before = outgoing.count;
      try {
        const [mine, found] = await Promise.all([lists.load(), client.load(listId)]);
        if (left) return;
        // What was loaded may be from before a change made here meanwhile.
        if (outgoing.count !== before) {
          await refresh();
          return;
        }
        const list = mine.find(({ id }) => id === listId);
        setItems(found);
        setLoaded(list ? { is: 'ready', list } : { is: 'gone' });
      } catch (error) {
        // Otherwise what is shown will do until the next change, or until there is a signal.
        if (!left && codeOf(error) === 'LIST_NOT_FOUND') setLoaded({ is: 'gone' });
      }
    };
    const stop = live.watchList(listId, coalesced(refresh));
    return () => {
      left = true;
      stop();
    };
  }, [client, lists, live, listId, outgoing]);

  const queue = (itemId: string, send: () => Promise<void>): Promise<void> => {
    const sent = (queues.get(itemId) ?? Promise.resolve()).then(send);
    queues.set(itemId, sent);
    return outgoing.track(sent);
  };
  const fail = (error: unknown) => {
    if (codeOf(error) === 'LIST_NOT_FOUND') setLoaded({ is: 'gone' });
    else setProblem(problemText(error));
  };
  const without = (id: string) => (all: Item[]) => all.filter((item) => item.id !== id);
  const update = (id: string, change: (item: Item) => Item) => {
    setItems((all) => all.map((item) => (item.id === id ? change(item) : item)));
  };

  return {
    loaded,
    items,
    problem,
    explain: setProblem,

    retry() {
      setLoaded({ is: 'loading' });
      setAttempt(attempt + 1);
    },

    /** Gives back whether the item was added. */
    async add(item: NewItem): Promise<boolean> {
      const stamp = { at: item.at, by: ME };
      const added: Item = {
        id: item.id,
        created: stamp,
        name: { value: item.name, stamp },
        quantity: null,
        note: null,
        starred: null,
        checked: null,
        addedByName: displayName,
        checkedByName: null,
      };
      setProblem(undefined);
      setItems((all) => [...without(item.id)(all), added]);
      let ok = true;
      await queue(item.id, async () => {
        try {
          const saved = await client.add(listId, item);
          update(item.id, (shown) => merge(shown, saved));
        } catch (error) {
          ok = false;
          setItems(without(item.id));
          fail(error);
        }
      });
      return ok;
    },

    /** Gives back whether the change was saved. */
    async change(before: Item, changes: ItemChanges): Promise<boolean> {
      const { id } = before;
      const at = Date.now();
      setProblem(undefined);
      update(id, (item) => edited(item, changes, at, displayName));
      let ok = true;
      await queue(id, async () => {
        try {
          const saved = await client.edit(listId, id, changes, at);
          update(id, (item) => merge(item, saved));
        } catch (error) {
          ok = false;
          if (codeOf(error) === 'ITEM_DELETED') setItems(without(id));
          else update(id, (item) => putBack(item, before, at));
          fail(error);
        }
      });
      return ok;
    },

    remove(item: Item) {
      setProblem(undefined);
      setItems(without(item.id));
      void queue(item.id, async () => {
        try {
          await client.remove(listId, item.id);
        } catch (error) {
          setItems((all) => [...without(item.id)(all), item]);
          fail(error);
        }
      });
    },

    async clearChecked(ids: string[]) {
      setProblem(undefined);
      // The API clears only what it has heard is checked off.
      await Promise.all(ids.map((id) => queues.get(id) ?? Promise.resolve()));
      try {
        for (let start = 0; start < ids.length; start += CLEAR_MAX) {
          const some = ids.slice(start, start + CLEAR_MAX);
          const gone = new Set(await outgoing.track(client.clearChecked(listId, some)));
          setItems((all) => all.filter(({ id }) => !gone.has(id)));
        }
      } catch (error) {
        fail(error);
      }
    },
  };
}

function edited(item: Item, changes: ItemChanges, at: number, displayName: string): Item {
  const stamp = { at, by: ME };
  const after = { ...item };
  for (const name of ['name', 'quantity', 'note'] as const) {
    const value = changes[name];
    if (value !== undefined) after[name] = { value, stamp };
  }
  if (changes.starred !== undefined) after.starred = { value: changes.starred, stamp };
  if (changes.checked !== undefined) {
    after.checked = { value: changes.checked, stamp };
    after.checkedByName = changes.checked ? displayName : null;
  }
  return after;
}

/** What is shown, brought up to date with the API, except for anything changed since on this phone. */
function merge(shown: Item, saved: Item): Item {
  const mine = FIELDS.filter((name) => (shown[name]?.stamp.at ?? 0) > (saved[name]?.stamp.at ?? 0));
  return {
    ...saved,
    ...Object.fromEntries(mine.map((name) => [name, shown[name]])),
    checkedByName: mine.includes('checked') ? shown.checkedByName : saved.checkedByName,
  };
}

/** Undoes the change made at this time, unless it has been changed again since. */
function putBack(item: Item, before: Item, at: number): Item {
  const mine = FIELDS.filter((name) => {
    const stamp = item[name]?.stamp;
    return stamp?.at === at && stamp.by === ME;
  });
  return {
    ...item,
    ...Object.fromEntries(mine.map((name) => [name, before[name]])),
    checkedByName: mine.includes('checked') ? before.checkedByName : item.checkedByName,
  };
}

const codeOf = (error: unknown): string => (error instanceof ApiProblem ? error.code : 'UNKNOWN');

function problemText(error: unknown): string {
  switch (codeOf(error)) {
    case 'OFFLINE':
      return 'No connection. Try again when you have a signal.';
    case 'TOO_MANY_ITEMS':
      return 'This list has 500 items to get, which is the most it can have.';
    case 'ITEM_DELETED':
      return 'Someone has deleted that item.';
    default:
      return 'Something went wrong. Try again.';
  }
}
