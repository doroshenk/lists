import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useProfile } from '../first-run/profile-context';
import { coalesced } from '../live/coalesced';
import type { LiveClient } from '../live/live';
import { PageHeader } from '../ui/PageHeader';
import { Avatars } from './Avatars';
import type { List, ListsClient } from './lists';
import { listsCss } from './lists-css';

interface MyListsScreenProps {
  lists: ListsClient;
  live: LiveClient;
}

/** Home: every list the person is on (design/3-my-lists.png). */
export function MyListsScreen({ lists: client, live }: MyListsScreenProps) {
  const { id: userId } = useProfile();
  const [lists, setLists] = useState<List[]>();
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(1);

  useEffect(() => {
    let gone = false;
    const load = async () => {
      try {
        const loaded = await client.load();
        if (!gone) setLists(loaded);
      } catch {
        if (!gone) setFailed(true);
      }
    };
    void load();
    return () => {
      gone = true;
    };
  }, [client, attempt]);

  const refresh = useMemo(
    () =>
      coalesced(async () => {
        try {
          setLists(await client.load());
          setFailed(false);
        } catch {
          // What is shown will do until the next change, or until there is a signal.
        }
      }),
    [client],
  );
  useEffect(() => live.watchMyLists(userId, refresh), [live, userId, refresh]);

  // Each list, for how many items are on it.
  const listIds = (lists ?? []).map(({ id }) => id).join(' ');
  useEffect(() => {
    const ids = listIds.split(' ').filter(Boolean);
    const stops = ids.map((id) => live.watchList(id, refresh));
    return () => {
      for (const stop of stops) stop();
    };
  }, [live, listIds, refresh]);

  return (
    <main className="my-lists" aria-busy={!lists && !failed}>
      <style>{listsCss}</style>
      <PageHeader title="My Lists">
        <Link to="/settings" aria-label="Settings" className="icon-link">
          <svg
            width="28"
            height="28"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <circle cx="12" cy="12" r="3.5" />
            <path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1" />
          </svg>
        </Link>
      </PageHeader>
      {failed && (
        <div className="message">
          <p role="alert">Your lists could not be loaded. Check your connection.</p>
          <button
            type="button"
            onClick={() => {
              setFailed(false);
              setAttempt(attempt + 1);
            }}
          >
            Try again
          </button>
        </div>
      )}
      {lists?.length === 0 && <p className="message">No lists yet. Make one to get started.</p>}
      {lists && lists.length > 0 && (
        <ul>
          {lists.map((list) => (
            <li key={list.id}>
              <Link to={`/lists/${list.id}`}>
                <span className="icon" aria-hidden="true">
                  {list.icon}
                </span>
                <div className="about">
                  <h2>{list.name}</h2>
                  <p>{countText(list)}</p>
                </div>
                <Avatars members={list.members} />
              </Link>
            </li>
          ))}
        </ul>
      )}
      <div className="bottom">
        <Link to="/new" className="primary">
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="3"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d="M12 4v16M4 12h16" />
          </svg>
          New list
        </Link>
      </div>
    </main>
  );
}

function countText({ activeCount, starredCount }: List): string {
  if (activeCount === 0) return 'No items';
  const items = `${String(activeCount)} ${activeCount === 1 ? 'item' : 'items'}`;
  return starredCount > 0 ? `${items} · ${String(starredCount)} starred` : items;
}
