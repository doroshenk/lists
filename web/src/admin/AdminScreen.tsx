import { useCallback, useEffect, useState } from 'react';
import { NotFoundPage } from '../ui/NotFoundPage';
import { TopBar } from '../ui/TopBar';
import { AdminRefused, type AdminClient, type AdminPerson } from './admin';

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
    <>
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
          <p>
            {loaded.people.length} {loaded.people.length === 1 ? 'person' : 'people'}
          </p>
        )}
      </main>
    </>
  );
}
