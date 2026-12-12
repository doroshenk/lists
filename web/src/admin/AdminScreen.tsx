import { useCallback, useEffect, useId, useState } from 'react';
import { dayText } from '../ui/day-text';
import { NotFoundPage } from '../ui/NotFoundPage';
import { TopBar } from '../ui/TopBar';
import { Link } from 'react-router';
import { AdminRefused, type AdminClient, type AdminLogEntry, type AdminPerson } from './admin';
import { adminCss } from './admin-css';

export const ADMIN_PATH = '/admin';
export const ADMIN_PHOTOS_PATH = '/admin/people/:userId/photos';
const adminPhotosPath = (userId: string) => `/admin/people/${encodeURIComponent(userId)}/photos`;

type Loaded =
  | { is: 'loading' }
  | { is: 'refused' }
  | { is: 'failed' }
  | { is: 'ready'; people: AdminPerson[]; log: AdminLogEntry[] };

/**
 * The admin panel. Anyone who is not an admin sees the same page as for any unknown address, and
 * nothing that says there is anything here; while it asks, it shows nothing.
 */
export function AdminScreen({ admin }: { admin: AdminClient }) {
  const [loaded, setLoaded] = useState<Loaded>({ is: 'loading' });

  const load = useCallback(() => {
    setLoaded({ is: 'loading' });
    Promise.all([admin.people(), admin.log()]).then(
      ([people, log]) => {
        setLoaded({ is: 'ready', people, log });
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
            <h2 id="admin-log">Admin log</h2>
            {loaded.log.length === 0 ? (
              <p>Nothing yet.</p>
            ) : (
              <ul className="log" aria-labelledby="admin-log">
                {loaded.log.map((entry) => (
                  <li key={`${String(entry.at)} ${entry.action} ${entry.email}`}>
                    {dayText(entry.at)} · {entry.action} · {entry.email}
                  </li>
                ))}
              </ul>
            )}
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
      <Link to={adminPhotosPath(p.id)}>View photos</Link>
    </li>
  );
}

const flagged = (people: AdminPerson[]): number =>
  people.filter(({ flags }) => flags.length > 0).length;

/** "1 item", "2 items". */
const count = (n: number, one: string, many = `${one}s`): string =>
  `${String(n)} ${n === 1 ? one : many}`;
