import { createContext, use } from 'react';
import type { ListsClient } from '../lists/lists';
import type { Store } from '../store/store';
import type { Sync } from './sync';

/** What the signed-in person's phone keeps, and what keeps it in step with the API. */
export interface SyncInApp {
  store: Store;
  sync: Sync;
  /** For the screens that need a signal. What it answers is kept on the phone too. */
  lists: ListsClient;
}

export const SyncContext = createContext<SyncInApp | null>(null);

export function useSync(): SyncInApp {
  const sync = use(SyncContext);
  if (!sync) throw new Error('useSync needs a SyncGate around it');
  return sync;
}
