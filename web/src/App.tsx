import { useCallback, useEffect } from 'react';
import { BrowserRouter, Route, Routes, useNavigate } from 'react-router';
import type { AdminClient } from './admin/admin';
import { AdminPhotosScreen } from './admin/AdminPhotosScreen';
import { ADMIN_PATH, ADMIN_PHOTOS_PATH, AdminScreen } from './admin/AdminScreen';
import { amplifyAdmin } from './admin/amplify-admin';
import { createAmplifyAuth } from './auth/amplify-client';
import { AuthGate } from './auth/AuthGate';
import type { AuthClient } from './auth/client';
import { amplifyProfile } from './first-run/amplify-profile';
import { FirstRunGate } from './first-run/FirstRunGate';
import { forgetProfile, recallProfile, type ProfileClient } from './first-run/profile';
import { InstallScreen } from './install/InstallScreen';
import { amplifyInvites } from './invites/amplify-invites';
import { INVITE_PATH, type InvitesClient } from './invites/invites';
import { InviteScreen } from './invites/InviteScreen';
import { amplifyItems } from './items/amplify-items';
import type { ItemsClient } from './items/items';
import { LIST_PATH, ListScreen } from './items/ListScreen';
import { createAmplifyLive } from './live/amplify-live';
import type { LiveClient } from './live/live';
import { amplifyLists } from './lists/amplify-lists';
import type { ListsClient } from './lists/lists';
import { ListSettingsScreen } from './lists/ListSettingsScreen';
import { MyListsScreen } from './lists/MyListsScreen';
import { NewListScreen } from './lists/NewListScreen';
import { amplifyPhotos } from './photos/amplify-photos';
import type { PhotosClient } from './photos/photos';
import { amplifyPush } from './push/browser-push';
import type { PushClient } from './push/push';
import { PushGate } from './push/PushGate';
import { SettingsScreen } from './settings/SettingsScreen';
import { eraseMarked, markForErasing } from './store/erase';
import { useSync } from './sync/sync-context';
import { SyncGate } from './sync/SyncGate';
import { themeCss } from './theme/tokens';
import { NotFoundPage } from './ui/NotFoundPage';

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
.top-bar .title {
  flex: 1;
  min-width: 0;
}
.top-bar h1 {
  font-size: 20px;
  overflow-wrap: anywhere;
}
.avatars {
  flex: none;
  display: flex;
}
.avatars span {
  width: 26px;
  line-height: 26px;
  border: 2px solid var(--color-surface);
  border-radius: 50%;
  background: var(--color-accent);
  color: var(--color-on-accent);
  text-align: center;
  font-size: 11px;
  font-weight: 600;
}
.avatars span + span {
  margin-left: -8px;
}
.avatars span:nth-child(2) {
  background: var(--color-avatar-second);
}
.avatars span:nth-child(3) {
  background: var(--color-avatar-third);
}
.status-pill {
  align-self: flex-start;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin: 0;
  padding: 2px 10px;
  border-radius: var(--radius-pill);
  background: var(--color-surface);
  color: var(--color-text-secondary);
  font-size: var(--font-size-footnote);
}
.status-pill svg {
  flex: none;
}
.top-bar .under {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 10px;
  margin-top: 2px;
}
.my-lists .status-pill {
  margin-bottom: 8px;
}
.top-bar .status-pill {
  align-self: center;
  background: var(--color-surface-muted);
}
.confirm {
  box-sizing: border-box;
  width: calc(100% - 48px);
  max-width: 360px;
  padding: 20px;
  border: 0;
  border-radius: var(--radius-large);
  background: var(--color-surface);
  color: var(--color-text);
  text-align: center;
}
.confirm::backdrop {
  background: rgb(0 0 0 / 50%);
}
.confirm h2 {
  margin: 0;
  font-size: var(--font-size-body);
  overflow-wrap: anywhere;
}
.confirm p {
  margin: 8px 0 20px;
  color: var(--color-text-secondary);
}
.confirm .choices {
  display: flex;
  gap: 12px;
}
.confirm button {
  flex: 1;
  min-height: 48px;
  border: 1px solid var(--color-control);
  border-radius: var(--radius-medium);
  background: var(--color-surface);
  color: var(--color-text);
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}
.confirm .danger {
  border-color: var(--color-danger);
  background: var(--color-danger);
  color: var(--color-on-danger);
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

/** Forgets whoever is signing out. Gives back a way to undo that. */
function forgetPerson(): () => void {
  const id = recallProfile(undefined)?.id;
  const keep = id === undefined ? undefined : markForErasing(id);
  const remember = forgetProfile();
  return () => {
    keep?.();
    remember();
  };
}

export function AppRoutes({
  auth,
  profile,
  lists,
  items,
  photos,
  invites,
  live,
  push,
  admin,
}: {
  auth: AuthClient;
  profile: ProfileClient;
  lists: ListsClient;
  items: ItemsClient;
  photos: PhotosClient;
  invites: InvitesClient;
  live: LiveClient;
  push: PushClient;
  admin: AdminClient;
}) {
  const navigate = useNavigate();
  const goTo = useCallback(
    (path: string) => {
      void navigate(path, { replace: true });
    },
    [navigate],
  );

  // Whatever there was no time for when they signed out.
  useEffect(() => {
    void eraseMarked();
  }, []);

  return (
    <>
      <style data-theme>{themeCss() + baseCss}</style>
      <AuthGate auth={auth} onSignedOut={forgetProfile} onSigningOut={forgetPerson} onReturn={goTo}>
        <FirstRunGate profile={profile}>
          <SyncGate lists={lists} items={items} photos={photos}>
            <PushGate push={push}>
              <Screens invites={invites} live={live} admin={admin} />
            </PushGate>
          </SyncGate>
        </FirstRunGate>
      </AuthGate>
    </>
  );
}

function Screens({
  invites,
  live,
  admin,
}: {
  invites: InvitesClient;
  live: LiveClient;
  admin: AdminClient;
}) {
  const { lists } = useSync();
  return (
    <Routes>
      <Route path="/" element={<MyListsScreen live={live} />} />
      <Route path="/new" element={<NewListScreen lists={lists} />} />
      <Route path={LIST_PATH} element={<ListScreen live={live} />} />
      <Route
        path="/lists/:listId/settings"
        element={<ListSettingsScreen lists={lists} invites={invites} />}
      />
      <Route path={INVITE_PATH} element={<InviteScreen invites={invites} lists={lists} />} />
      <Route path="/settings" element={<SettingsScreen />} />
      <Route path="/install" element={<InstallScreen />} />
      <Route path={ADMIN_PATH} element={<AdminScreen admin={admin} />} />
      <Route path={ADMIN_PHOTOS_PATH} element={<AdminPhotosScreen admin={admin} />} />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}

const auth = createAmplifyAuth();
const live = createAmplifyLive();

export function App() {
  return (
    <BrowserRouter>
      <AppRoutes
        auth={auth}
        profile={amplifyProfile}
        lists={amplifyLists}
        items={amplifyItems}
        photos={amplifyPhotos}
        invites={amplifyInvites}
        live={live}
        push={amplifyPush}
        admin={amplifyAdmin}
      />
    </BrowserRouter>
  );
}
