import { DISPLAY_NAME_MAX_LENGTH, initials, validateDisplayName } from '@lists/shared';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { AuthProblem } from '../auth/client';
import { useSession } from '../auth/session-context';
import { saveFailedText } from '../first-run/name-problems';
import { isInstalled } from '../first-run/phone';
import { useProfile } from '../first-run/profile-context';
import { usePush } from '../push/push-context';
import { PushSetting } from '../push/PushSetting';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { TopBar } from '../ui/TopBar';
import { useSavedField } from '../ui/use-saved-field';
import { settingsCss } from './settings-css';

const SIGNED_IN_WITH = {
  google: 'Signed in with Google',
  code: 'Signed in with an emailed code',
};

export function SettingsScreen() {
  const { signedInWith } = useSession();

  return (
    <div className="settings">
      <style>{settingsCss}</style>
      <TopBar title="Settings" backTo="/" backLabel="Back to My Lists" />
      <main>
        <h2>Profile</h2>
        <DisplayName />
        {signedInWith && <p className="note">{SIGNED_IN_WITH[signedInWith]}</p>}
        <h2>This phone</h2>
        <dl className="card">
          <PushSetting />
          <div>
            <dt>Home Screen app</dt>
            <dd>{isInstalled() ? 'Installed' : 'Not installed'}</dd>
          </div>
        </dl>
        <p className="note">Mute a single list from its List settings.</p>
        <Leaving />
      </main>
    </div>
  );
}

function DisplayName() {
  const { displayName, save } = useProfile();
  const name = useSavedField({
    value: displayName,
    validate: validateDisplayName,
    maxLength: DISPLAY_NAME_MAX_LENGTH,
    save,
  });

  return (
    <>
      <form
        className="card profile"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void name.saveIfChanged();
        }}
      >
        <div className="avatar">{initials(name.text)}</div>
        <div className="field">
          <label htmlFor="display-name">Display name</label>
          <input
            id="display-name"
            autoComplete="name"
            enterKeyHint="done"
            aria-describedby="display-name-problem"
            {...name.inputProps}
          />
        </div>
      </form>
      {name.problem && (
        <p id="display-name-problem" role="alert" className="note problem">
          {name.problem}
        </p>
      )}
      <p role="status" className="note">
        {name.saved ? 'Saved' : ''}
      </p>
    </>
  );
}

/** Signing out, and deleting the account. */
function Leaving() {
  const { signOut } = useSession();
  const { deleteAccount } = useProfile();
  const push = usePush();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [problem, setProblem] = useState<string>();
  // If signing out fails after that, they should know it is gone, and only signing out is left.
  const [deleted, setDeleted] = useState(false);

  const leave = async () => {
    // Whoever signs in here next should not get this person's. The API can be
    // told only while they are signed in; if it cannot be, it finds out when it
    // next sends one.
    await push.forget().catch(() => undefined);
    await signOut();
    // Only now, as a failed sign-out leaves the same person here, and turning
    // them back on would need a connection. Unsubscribing needs none.
    await push.turnOff().catch(() => undefined);
    // Whoever signs in next starts at their lists.
    await navigate('/', { replace: true });
  };

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setProblem(undefined);
    try {
      await work();
    } catch (error) {
      setProblem(problemText(error));
      setBusy(false);
    }
  };

  return (
    <div className="actions">
      {problem && (
        <p role="alert" className="note problem">
          {deleted && 'Your account is deleted. '}
          {problem}
        </p>
      )}
      <button type="button" disabled={busy} onClick={() => void run(leave)}>
        Sign out
      </button>
      <button
        type="button"
        className="danger"
        disabled={busy}
        onClick={() => {
          setAsking(true);
        }}
      >
        Delete account
      </button>
      <p className="note">
        Deletes your account right away. Lists you own pass to their longest-standing member. Items
        you added stay, shown as Former member.
      </p>
      {asking && (
        <ConfirmDialog
          question="Delete your account?"
          detail="Lists that only you are on will be deleted with everything on them. This can't be undone."
          confirmLabel="Delete"
          onConfirm={() => {
            setAsking(false);
            void run(async () => {
              await deleteAccount();
              setDeleted(true);
              await leave();
            });
          }}
          onCancel={() => {
            setAsking(false);
          }}
        />
      )}
    </div>
  );
}

const problemText = (error: unknown): string =>
  error instanceof AuthProblem && error.kind === 'offline'
    ? 'No connection. You need a signal to sign out.'
    : saveFailedText(error);
