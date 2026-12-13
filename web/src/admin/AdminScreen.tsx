import { useCallback, useEffect, useId, useState } from 'react';
import { ConfirmDialog } from '../ui/ConfirmDialog';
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
type Act = 'block' | 'unblock' | 'remove';

export function AdminScreen({ admin }: { admin: AdminClient }) {
  const [loaded, setLoaded] = useState<Loaded>({ is: 'loading' });
  const [acting, setActing] = useState<{ act: Act; person: AdminPerson } | undefined>();
  const [actionFailed, setActionFailed] = useState(false);

  const fetchAll = useCallback(
    () =>
      Promise.all([admin.people(), admin.log()]).then(
        ([people, log]) => {
          setLoaded({ is: 'ready', people, log });
        },
        (error: unknown) => {
          setLoaded({ is: error instanceof AdminRefused ? 'refused' : 'failed' });
        },
      ),
    [admin],
  );
  const load = useCallback(() => {
    setLoaded({ is: 'loading' });
    void fetchAll();
  }, [fetchAll]);

  useEffect(load, [load]);

  const act = async (what: Act, person: AdminPerson, email: string) => {
    setActing(undefined);
    setActionFailed(false);
    try {
      if (what === 'block') await admin.block(person.id);
      else if (what === 'unblock') await admin.unblock(person.id);
      else await admin.remove(person.id, email);
    } catch {
      setActionFailed(true);
      return;
    }
    await fetchAll();
  };

  if (loaded.is === 'refused') return <NotFoundPage />;
  if (loaded.is === 'loading') return <main aria-busy="true" />;
  return (
    <div className="admin">
      <style>{adminCss}</style>
      <TopBar title="Admin" backTo="/" backLabel="Back to My Lists" />
      <main>
        {actionFailed && <p role="alert">Could not do that. Check your connection.</p>}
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
                <Person
                  key={person.id}
                  person={person}
                  onAct={(what) => {
                    setActing({ act: what, person });
                  }}
                />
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
      {acting && (
        <ActDialog
          {...acting}
          onConfirm={(email) => void act(acting.act, acting.person, email)}
          onCancel={() => {
            setActing(undefined);
          }}
        />
      )}
    </div>
  );
}

const nameOf = (person: AdminPerson): string => person.displayName ?? person.email;

/** Asks before blocking, unblocking or deleting; deleting needs their email typed. */
function ActDialog({
  act,
  person,
  onConfirm,
  onCancel,
}: {
  act: Act;
  person: AdminPerson;
  onConfirm: (email: string) => void;
  onCancel: () => void;
}) {
  const [email, setEmail] = useState('');
  const name = nameOf(person);
  if (act === 'block')
    return (
      <ConfirmDialog
        question={`Block ${name}?`}
        detail="They are signed out at once and cannot sign in until you unblock them. Their lists stay."
        confirmLabel="Block"
        onConfirm={() => {
          onConfirm('');
        }}
        onCancel={onCancel}
      />
    );
  if (act === 'unblock')
    return (
      <ConfirmDialog
        question={`Unblock ${name}?`}
        detail="They can sign in and use Lists again."
        confirmLabel="Unblock"
        onConfirm={() => {
          onConfirm('');
        }}
        onCancel={onCancel}
      />
    );
  return (
    <ConfirmDialog
      question={`Delete ${name}?`}
      detail={`Their account goes for good, as if they deleted it themselves. This cannot be undone. Type ${person.email} to confirm.`}
      confirmLabel="Delete"
      confirmDisabled={email.trim().toLowerCase() !== person.email.toLowerCase()}
      onConfirm={() => {
        onConfirm(email);
      }}
      onCancel={onCancel}
    >
      <label className="confirm-email">
        Type their email to confirm
        <input
          type="email"
          value={email}
          autoComplete="off"
          onChange={(event) => {
            setEmail(event.target.value);
          }}
        />
      </label>
    </ConfirmDialog>
  );
}

const SIGN_INS = { google: 'Google', code: 'Email code', both: 'Google and email code' };

function Person({ person, onAct }: { person: AdminPerson; onAct: (what: Act) => void }) {
  const nameId = useId();
  const p = person;
  return (
    <li className="person" aria-labelledby={nameId}>
      <h2 id={nameId}>
        {p.displayName ?? 'No name yet'}
        {p.you && ' (you)'}
      </h2>
      {p.blocked && <p className="blocked">Blocked</p>}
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
      {!p.you && (
        <div className="actions">
          <button
            type="button"
            onClick={() => {
              onAct(p.blocked ? 'unblock' : 'block');
            }}
          >
            {p.blocked ? 'Unblock' : 'Block'}
          </button>
          <button
            type="button"
            className="danger"
            onClick={() => {
              onAct('remove');
            }}
          >
            Delete account
          </button>
        </div>
      )}
    </li>
  );
}

const flagged = (people: AdminPerson[]): number =>
  people.filter(({ flags }) => flags.length > 0).length;

/** "1 item", "2 items". */
const count = (n: number, one: string, many = `${one}s`): string =>
  `${String(n)} ${n === 1 ? one : many}`;
