import { BrowserRouter, Link, Route, Routes } from 'react-router';
import { themeCss } from './theme/tokens';

const baseCss = `
body {
  margin: 0;
  background: var(--color-background);
  color: var(--color-text);
  font-family: var(--font-family);
  font-size: var(--font-size-body);
}
main {
  max-width: 480px;
  margin: 0 auto;
  padding: 24px 16px;
}
h1 {
  font-size: var(--font-size-title);
  margin: 0;
}
header {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 16px;
}
a {
  color: var(--color-accent);
}
`;

function PageHeader({ title }: { title: string }) {
  return (
    <header>
      <img src="/logo.svg" alt="Lists" width={44} height={44} />
      <h1>{title}</h1>
    </header>
  );
}

function MyListsPage() {
  return (
    <main>
      <PageHeader title="My Lists" />
    </main>
  );
}

function NotFoundPage() {
  return (
    <main>
      <PageHeader title="Page not found" />
      <Link to="/">Back to My Lists</Link>
    </main>
  );
}

export function AppRoutes() {
  return (
    <>
      <style data-theme>{themeCss() + baseCss}</style>
      <Routes>
        <Route path="/" element={<MyListsPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}
