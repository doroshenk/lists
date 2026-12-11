import { useEffect, useState, type ReactNode } from 'react';
import { useProfile } from '../first-run/profile-context';
import type { ItemsClient } from '../items/items';
import type { ListsClient } from '../lists/lists';
import { eraseMarked } from '../store/erase';
import { keepStorage } from '../store/keep-storage';
import { openStore } from '../store/store';
import { keptLists } from './kept-lists';
import { createSync } from './sync';
import { SyncContext, type SyncInApp } from './sync-context';

interface SyncGateProps {
  lists: ListsClient;
  items: ItemsClient;
  children: ReactNode;
}

/** Keeps the signed-in person's phone in step with the API while the app is open. */
export function SyncGate({ lists, items, children }: SyncGateProps) {
  const { id } = useProfile();
  const [open, setOpen] = useState<SyncInApp>();

  useEffect(() => {
    const store = openStore(id);
    const sync = createSync({ store, lists, items });
    const onVisible = () => {
      if (document.visibilityState === 'visible') sync.wake();
    };
    window.addEventListener('online', sync.wake);
    window.addEventListener('offline', sync.lostSignal);
    document.addEventListener('visibilitychange', onVisible);
    // There may be changes from the last time the app was open.
    sync.wake();
    void keepStorage();
    setOpen({ store, sync, lists: keptLists({ store, sync, lists }) });
    return () => {
      window.removeEventListener('online', sync.wake);
      window.removeEventListener('offline', sync.lostSignal);
      document.removeEventListener('visibilitychange', onVisible);
      sync.stop();
      store.close();
      // They may be signing out.
      void eraseMarked();
    };
  }, [id, lists, items]);

  return open && <SyncContext value={open}>{children}</SyncContext>;
}
