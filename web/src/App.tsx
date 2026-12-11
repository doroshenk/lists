import type { ReactNode } from 'react';
import { BrowserRouter, Link, Route, Routes } from 'react-router';
import { createAmplifyAuth } from './auth/amplify-client';
import { AuthGate } from './auth/AuthGate';
import type { AuthClient } from './auth/client';
import { amplifyProfile } from './first-run/amplify-profile';
import { FirstRunGate } from './first-run/FirstRunGate';
import { forgetProfile, type ProfileClient } from './first-run/profile';
import { SettingsScreen } from './settings/SettingsScreen';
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
.icon-link {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  margin-left: auto;
}
`;

function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header>
      <img src="/logo.svg" alt="Lists" width={44} height={44} />
      <h1>{title}</h1>
      {children}
    </header>
  );
}

function MyListsPage() {
  return (
    <main>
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

export function AppRoutes({ auth, profile }: { auth: AuthClient; profile: ProfileClient }) {
  return (
    <>
      <style data-theme>{themeCss() + baseCss}</style>
      <AuthGate auth={auth} onSignedOut={forgetProfile}>
        <FirstRunGate profile={profile}>
          <Routes>
            <Route path="/" element={<MyListsPage />} />
            <Route path="/settings" element={<SettingsScreen />} />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </FirstRunGate>
      </AuthGate>
    </>
  );
}

const auth = createAmplifyAuth();

export function App() {
  return (
    <BrowserRouter>
      <AppRoutes auth={auth} profile={amplifyProfile} />
    </BrowserRouter>
  );
}
