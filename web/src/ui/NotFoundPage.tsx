import { Link } from 'react-router';
import { PageHeader } from './PageHeader';

/** What any address the app does not know shows. */
export function NotFoundPage() {
  return (
    <main>
      <PageHeader title="Page not found" />
      <Link to="/">Back to My Lists</Link>
    </main>
  );
}
