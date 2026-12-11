import { BrowserRouter, Link, Route, Routes } from 'react-router';
import { createAmplifyAuth } from './auth/amplify-client';
import { AuthGate } from './auth/AuthGate';
import type { AuthClient } from './auth/client';
import { amplifyProfile } from './first-run/amplify-profile';
import { FirstRunGate } from './first-run/FirstRunGate';
import { forgetProfile, type ProfileClient } from './first-run/profile';
import { amplifyLists } from './lists/amplify-lists';
import type { ListsClient } from './lists/lists';
import { MyListsScreen } from './lists/MyListsScreen';
import { NewListScreen } from './lists/NewListScreen';
import { SettingsScreen } from './settings/SettingsScreen';
import { themeCss } from './theme/tokens';
import { PageHeader } from './ui/PageHeader';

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
.page-header {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 16px;
}
a {
  color: var(--color-accent);
}
.top-bar {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: calc(10px + env(safe-area-inset-top)) max(16px, calc(50% - 224px)) 10px;
  border-bottom: 1px solid var(--color-border);
  background: var(--color-surface);
}
.top-bar a {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  margin-left: -12px;
}
.top-bar h1 {
  flex: 1;
  font-size: 20px;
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

function NotFoundPage() {
  return (
    <main>
      <PageHeader title="Page not found" />
      <Link to="/">Back to My Lists</Link>
    </main>
  );
}

export function AppRoutes({
  auth,
  profile,
  lists,
}: {
  auth: AuthClient;
  profile: ProfileClient;
  lists: ListsClient;
}) {
  return (
    <>
      <style data-theme>{themeCss() + baseCss}</style>
      <AuthGate auth={auth} onSignedOut={forgetProfile}>
        <FirstRunGate profile={profile}>
          <Routes>
            <Route path="/" element={<MyListsScreen lists={lists} />} />
            <Route path="/new" element={<NewListScreen lists={lists} />} />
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
      <AppRoutes auth={auth} profile={amplifyProfile} lists={amplifyLists} />
    </BrowserRouter>
  );
}
