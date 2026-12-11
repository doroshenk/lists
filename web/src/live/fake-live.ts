import { vi } from 'vitest';
import type { LiveClient } from './live';

/** A live client for tests. `change` says that a list has changed. */
export function fakeLive() {
  const watches = new Set<{ listId: string; onChange: () => void }>();
  return {
    watchList: vi.fn<LiveClient['watchList']>((listId, onChange) => {
      const watch = { listId, onChange };
      watches.add(watch);
      return () => {
        watches.delete(watch);
      };
    }),
    change(listId: string) {
      for (const watch of watches) if (watch.listId === listId) watch.onChange();
    },
    /** How many lists are being watched. */
    count: () => watches.size,
  };
}
