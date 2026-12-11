import { DISPLAY_NAME_MAX_LENGTH, initials, validateDisplayName } from '@lists/shared';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { AuthProblem } from '../auth/client';
import { useSession } from '../auth/session-context';
import { invalidNameText, saveFailedText } from '../first-run/name-problems';
import { isInstalled } from '../first-run/phone';
import { useProfile } from '../first-run/profile-context';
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
      <header className="bar">
        <Link to="/" aria-label="Back to My Lists">
          <svg
            width="24"
            height="24"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M15 5l-7 7 7 7" />
          </svg>
        </Link>
        <h1>Settings</h1>
        <img src="/logo.svg" alt="Lists" width={32} height={32} />
      </header>
      <main>
        <h2>Profile</h2>
        <DisplayName />
        {signedInWith && <p className="note">{SIGNED_IN_WITH[signedInWith]}</p>}
        <h2>This phone</h2>
        <dl className="card">
          <dt>Home Screen app</dt>
          <dd>{isInstalled() ? 'Installed' : 'Not installed'}</dd>
        </dl>
        <SignOut />
      </main>
    </div>
  );
}

/** Saves when the person presses Enter or leaves the field. */
function DisplayName() {
  const { displayName, save } = useProfile();
  // Set once they type. Until then the field follows the profile, which may still be loading a
  // name changed on another phone.
  const [typed, setTyped] = useState<string>();
  const name = typed ?? displayName;
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [problem, setProblem] = useState<{ text: string; badName: boolean }>();

  const saveIfChanged = async () => {
    if (busy || saved || typed === undefined) return;
    const result = validateDisplayName(name);
    if (!result.ok) {
      setProblem({ text: invalidNameText(result.error), badName: true });
      return;
    }
    setProblem(undefined);
    setTyped(result.name);
    if (result.name === displayName) return;
    setBusy(true);
    try {
      await save(result.name);
      setSaved(true);
    } catch (error) {
      setProblem({ text: saveFailedText(error), badName: false });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <form
        className="card profile"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void saveIfChanged();
        }}
      >
        <div className="avatar">{initials(name)}</div>
        <div className="field">
          <label htmlFor="display-name">Display name</label>
          <input
            id="display-name"
            autoComplete="name"
            enterKeyHint="done"
            value={name}
            readOnly={busy}
            aria-invalid={problem?.badName ?? false}
            aria-describedby="display-name-problem"
            title={`Up to ${String(DISPLAY_NAME_MAX_LENGTH)} characters`}
            onChange={(event) => {
              setTyped(event.target.value);
              setSaved(false);
            }}
            onBlur={() => {
              void saveIfChanged();
            }}
          />
        </div>
      </form>
      {problem && (
        <p id="display-name-problem" role="alert" className="note problem">
          {problem.text}
        </p>
      )}
      <p role="status" className="note">
        {saved ? 'Saved' : ''}
      </p>
    </>
  );
}

function SignOut() {
  const { signOut } = useSession();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();

  const leave = async () => {
    setBusy(true);
    setProblem(undefined);
    try {
      await signOut();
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
