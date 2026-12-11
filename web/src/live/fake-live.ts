import { vi } from 'vitest';
import type { LiveClient } from './live';

/** A live client for tests, which can say that something has changed. */
export function fakeLive() {
  const watches = new Set<{ what: string; onChange: () => void }>();
  const watch = (what: string, onChange: () => void) => {
    const mine = { what, onChange };
    watches.add(mine);
    return () => {
      watches.delete(mine);
    };
  };
  const change = (what: string) => {
    for (const watched of [...watches]) if (watched.what === what) watched.onChange();
  };
  return {
    watchList: vi.fn<LiveClient['watchList']>((id, onChange) => watch(`list ${id}`, onChange)),
    watchMyLists: vi.fn<LiveClient['watchMyLists']>((id, onChange) =>
      watch(`user ${id}`, onChange),
    ),
    change: (listId: string) => {
      change(`list ${listId}`);
    },
    changeMine: (userId: string) => {
      change(`user ${userId}`);
    },
    /** How many things are being watched. */
    count: () => watches.size,
  };
}
