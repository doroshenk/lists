import { DISPLAY_NAME_MAX_LENGTH, initials, validateDisplayName } from '@lists/shared';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { AuthProblem } from '../auth/client';
import { useSession } from '../auth/session-context';
import { isInstalled } from '../first-run/phone';
import { useProfile } from '../first-run/profile-context';
import { usePush } from '../push/push-context';
import { PushSetting } from '../push/PushSetting';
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
        <SignOut />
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

function SignOut() {
  const { signOut } = useSession();
  const push = usePush();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();

  const leave = async () => {
    setBusy(true);
    setProblem(undefined);
    // Whoever signs in here next should not get this person's. The API can be
    // told only while they are signed in; if it cannot be, it finds out when it
    // next sends one.
    await push.forget().catch(() => undefined);
    try {
      await signOut();
      // Only now, as a failed sign-out leaves the same person here, and
      // turning them back on would need a connection. Unsubscribing needs none.
      await push.turnOff().catch(() => undefined);
      // Whoever signs in next starts at their lists.
      await navigate('/', { replace: true });
    } catch (error) {
      const offline = error instanceof AuthProblem && error.kind === 'offline';
      setProblem(
        offline
          ? 'No connection. You need a signal to sign out.'
          : 'Something went wrong. Try again.',
      );
      setBusy(false);
    }
  };

  return (
    <div className="actions">
      {problem && (
        <p role="alert" className="note problem">
          {problem}
        </p>
      )}
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          void leave();
        }}
      >
        Sign out
      </button>
    </div>
  );
}
