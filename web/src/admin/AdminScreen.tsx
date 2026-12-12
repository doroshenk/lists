import { useCallback, useEffect, useId, useState } from 'react';
import { dayText } from '../ui/day-text';
import { NotFoundPage } from '../ui/NotFoundPage';
import { TopBar } from '../ui/TopBar';
import { AdminRefused, type AdminClient, type AdminPerson } from './admin';
import { adminCss } from './admin-css';

export const ADMIN_PATH = '/admin';

type Loaded =
  { is: 'loading' } | { is: 'refused' } | { is: 'failed' } | { is: 'ready'; people: AdminPerson[] };

/**
 * The admin panel. Anyone who is not an admin sees the same page as for any unknown address, and
 * nothing that says there is anything here; while it asks, it shows nothing.
 */
export function AdminScreen({ admin }: { admin: AdminClient }) {
  const [loaded, setLoaded] = useState<Loaded>({ is: 'loading' });

  const load = useCallback(() => {
    setLoaded({ is: 'loading' });
    admin.people().then(
      (people) => {
        setLoaded({ is: 'ready', people });
      },
      (error: unknown) => {
        setLoaded({ is: error instanceof AdminRefused ? 'refused' : 'failed' });
      },
    );
  }, [admin]);

  useEffect(load, [load]);

  if (loaded.is === 'refused') return <NotFoundPage />;
  if (loaded.is === 'loading') return <main aria-busy="true" />;
  return (
    <div className="admin">
      <style>{adminCss}</style>
      <TopBar title="Admin" backTo="/" backLabel="Back to My Lists" />
      <main>
        {loaded.is === 'failed' ? (
          <>
            <p role="alert">Could not load. Check your connection.</p>
            <button type="button" onClick={load}>
              Try again
            </button>
          </>
        ) : (
          <>
            <p>
              {count(loaded.people.length, 'person', 'people')}
              {flagged(loaded.people) > 0 && ` · ${String(flagged(loaded.people))} flagged`}
            </p>
            <ul className="people">
              {loaded.people.map((person) => (
                <Person key={person.id} person={person} />
              ))}
            </ul>
          </>
        )}
      </main>
    </div>
  );
}

const SIGN_INS = { google: 'Google', code: 'Email code', both: 'Google and email code' };

function Person({ person }: { person: AdminPerson }) {
  const nameId = useId();
  const p = person;
  return (
    <li className="person" aria-labelledby={nameId}>
      <h2 id={nameId}>{p.displayName ?? 'No name yet'}</h2>
      {p.flags.length > 0 && (
        <ul className="flags" aria-label="Flags">
          {p.flags.map((flag) => (
            <li key={flag}>{flag}</li>
          ))}
        </ul>
      )}
      <p className="email">{p.email}</p>
      <p>
        Signed up {dayText(p.signedUpAt)} · {SIGN_INS[p.signIn]}
      </p>
      <p>{p.lastActiveAt === null ? 'Never active' : `Last active ${dayText(p.lastActiveAt)}`}</p>
      <p>
        {count(p.listsOwned, 'list')} owned · {p.listsJoined} joined ·{' '}
        {count(p.activeItems, 'item')} · {count(p.invitesSent, 'invite')}
      </p>
      <p>
        This hour: {count(p.photosThisHour, 'photo')}, {count(p.codesThisHour, 'code')} · Today:{' '}
        {count(p.errorReportsToday, 'error report')}
      </p>
    </li>
  );
}

const flagged = (people: AdminPerson[]): number =>
  people.filter(({ flags }) => flags.length > 0).length;

/** "1 item", "2 items". */
const count = (n: number, one: string, many = `${one}s`): string =>
  `${String(n)} ${n === 1 ? one : many}`;
