import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import { useProfile, type ProfileInApp } from '../first-run/profile-context';
import { InstallBanner } from '../install/InstallBanner';
import { arrange } from '../items/arrange';
import type { LiveClient } from '../live/live';
import { PushBanner } from '../push/PushBanner';
import type { OpenList } from '../store/store';
import { withPending } from '../sync/pending';
import { StatusPill } from '../sync/StatusPill';
import { useSync } from '../sync/sync-context';
import { themeAttribute } from '../theme/list-themes';
import { PageHeader } from '../ui/PageHeader';
import { Avatars } from './Avatars';
import { listsCss } from './lists-css';

interface MyListsScreenProps {
  live: LiveClient;
}

/** Home: every list the person is on (design/3-my-lists.png). */
export function MyListsScreen({ live }: MyListsScreenProps) {
  const me = useProfile();
  const { store, sync } = useSync();
  const [kept, setKept] = useState<OpenList[]>();
  const [refreshed, setRefreshed] = useState<'not yet' | 'yes' | 'failed'>('not yet');
  const [attempt, setAttempt] = useState(1);

  useEffect(() => {
    let left = false;
    const refresh = async (listId?: string) => {
      const worked = await sync.refresh(listId);
      const all = await store.all().catch(() => undefined);
      if (left || !all) return;
      setKept(all);
      // Once they have loaded, what is shown will do until they can be loaded again.
      setRefreshed((before) => (worked ? 'yes' : before === 'yes' ? 'yes' : 'failed'));
    };
    const stops = [store.watch(store.all, setKept), live.watchMyLists(me.id, () => void refresh())];
    void refresh();
    return () => {
      left = true;
      for (const stop of stops) stop();
    };
  }, [store, sync, live, me.id, attempt]);

  // Each list, for how many items are on it.
  const listIds = (kept ?? []).map(({ list }) => list.id).join(' ');
  useEffect(() => {
    const ids = listIds.split(' ').filter(Boolean);
    const stops = ids.map((id) => live.watchList(id, () => void sync.refresh(id)));
    return () => {
      for (const stop of stops) stop();
    };
  }, [live, listIds, sync]);

  const lists = kept && (kept.length > 0 || refreshed === 'yes') ? kept : undefined;
  const failed = !lists && refreshed === 'failed';

  return (
    <main className="my-lists" aria-busy={!lists && !failed}>
      <style>{listsCss}</style>
      <StatusPill />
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
      <InstallBanner otherwise={<PushBanner />} />
      {failed && (
        <div className="message">
          <p role="alert">Your lists could not be loaded. Check your connection.</p>
          <button
            type="button"
            onClick={() => {
              setRefreshed('not yet');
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
          {lists.map(({ list, ...on }) => (
            <li key={list.id}>
              <Link to={`/lists/${list.id}`} {...themeAttribute(list.theme)}>
                <span className="icon" aria-hidden="true">
                  {list.icon}
                </span>
                <div className="about">
                  <h2>{list.name}</h2>
                  <p>{countText(countsOf({ list, ...on }, me))}</p>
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

interface Counts {
  activeCount: number;
  starredCount: number;
}

/** Counted from what is on it, if the phone has that, so changes made here count too. */
function countsOf({ list, items, changes }: OpenList, me: ProfileInApp): Counts {
  if (!items) return list;
  const { starred, others } = arrange(withPending(items, changes, me));
  return { activeCount: starred.length + others.length, starredCount: starred.length };
}

function countText({ activeCount, starredCount }: Counts): string {
  if (activeCount === 0) return 'No items';
  const items = `${String(activeCount)} ${activeCount === 1 ? 'item' : 'items'}`;
  return starredCount > 0 ? `${items} · ${String(starredCount)} starred` : items;
}
