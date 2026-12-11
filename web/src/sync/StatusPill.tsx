import { useEffect, useState, useSyncExternalStore } from 'react';
import { useSync } from './sync-context';

/** How long it may sync before that is worth showing, so the pill does not flicker. */
const MOMENT = 500;

const ICONS = {
  synced: 'M5 12.5l4.5 4.5L19 7.5',
  syncing: 'M20 12a8 8 0 1 1-2.3-5.6M20 3v4.5h-4.5',
  // A cloud, crossed out.
  offline:
    'M4 4l16 16M9 6.5a5.5 5.5 0 0 1 9 3.7 4 4 0 0 1 2.4 6.6M16.5 18.5H8A4.7 4.7 0 0 1 6.6 9.3',
};

/** Says whether this phone is in step with the API (design/4-list-view.png). */
export function StatusPill() {
  const { sync, store } = useSync();
  const status = useSyncExternalStore(sync.onStatus, sync.status);
  const [shown, setShown] = useState(status);
  const [waiting, setWaiting] = useState(0);

  useEffect(() => {
    const timer = setTimeout(
      () => {
        setShown(status);
      },
      status === 'syncing' ? MOMENT : 0,
    );
    return () => {
      clearTimeout(timer);
    };
  }, [status]);

  useEffect(() => store.watch(async () => (await store.changes()).length, setWaiting), [store]);

  return (
    <p className="status-pill">
      <svg
        width="14"
        height="14"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d={ICONS[shown]} />
      </svg>
      <span>{TEXTS[shown](waiting)}</span>
    </p>
  );
}

const TEXTS = {
  synced: () => 'Synced',
  syncing: () => 'Syncing',
  offline: (waiting: number) =>
    waiting === 0
      ? 'Offline'
      : `Offline · ${String(waiting)} ${waiting === 1 ? 'change' : 'changes'} waiting`,
};
