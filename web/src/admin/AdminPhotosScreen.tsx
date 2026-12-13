import { useEffect, useState } from 'react';
import { useParams } from 'react-router';
import { NotFoundPage } from '../ui/NotFoundPage';
import { TopBar } from '../ui/TopBar';
import { AdminRefused, type AdminClient, type AdminPhotos } from './admin';
import { adminCss } from './admin-css';

type Loaded =
  { is: 'loading' } | { is: 'refused' } | { is: 'failed' } | { is: 'ready'; found: AdminPhotos };

/**
 * One person's photos, for checking someone who seems to misuse the app. Opening it is noted in
 * the admin log. Anyone who is not an admin sees the page for an unknown address.
 */
export function AdminPhotosScreen({ admin }: { admin: AdminClient }) {
  const { userId = '' } = useParams();
  const [loaded, setLoaded] = useState<Loaded>({ is: 'loading' });

  useEffect(() => {
    let current = true;
    admin.photos(userId).then(
      (found) => {
        if (current) setLoaded({ is: 'ready', found });
      },
      (error: unknown) => {
        if (current) setLoaded({ is: error instanceof AdminRefused ? 'refused' : 'failed' });
      },
    );
    return () => {
      current = false;
    };
  }, [admin, userId]);

  if (loaded.is === 'refused') return <NotFoundPage />;
  if (loaded.is === 'loading') return <main aria-busy="true" />;
  return (
    <div className="admin">
      <style>{adminCss}</style>
      <TopBar title="Photos" backTo="/admin" backLabel="Back to Admin">
        {loaded.is === 'ready' && <span>{loaded.found.email}</span>}
      </TopBar>
      <main>
        {loaded.is === 'failed' ? (
          <p role="alert">Could not load. Check your connection.</p>
        ) : loaded.found.photos.length === 0 ? (
          <p>No photos.</p>
        ) : (
          <ul className="photos">
            {loaded.found.photos.map(({ photoId, url }, i) => (
              <li key={photoId}>
                <img src={url} alt={`Photo ${String(i + 1)}`} />
              </li>
            ))}
          </ul>
        )}
      </main>
    </div>
  );
}
