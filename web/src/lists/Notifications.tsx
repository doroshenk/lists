import { useState } from 'react';
import type { List, ListsClient } from './lists';
import { useListAction } from './use-list-action';

interface NotificationsProps {
  lists: ListsClient;
  list: List;
  onGone: () => void;
}

/** Whether the signed-in person hears about new items on a list. */
export function Notifications({ lists, list, onGone }: NotificationsProps) {
  const [muted, setMuted] = useState(list.muted);
  const { busy, problem, run } = useListAction({ onGone, onStale: onGone });

  const change = (next: boolean) =>
    run(async () => {
      setMuted(next);
      try {
        await lists.setMuted(list.id, next);
      } catch (error) {
        setMuted(!next);
        throw error;
      }
    });

  return (
    <>
      <h2>Notifications</h2>
      <label className="card toggle">
        Notify me when items are added
        <input
          type="checkbox"
          role="switch"
          checked={!muted}
          disabled={busy}
          onChange={({ target }) => {
            void change(!target.checked);
          }}
        />
      </label>
      {problem && (
        <p role="alert" className="note problem">
          {problem}
        </p>
      )}
    </>
  );
}
