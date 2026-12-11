import { useEffect, useState, type ReactNode } from 'react';
import type { AuthClient, StartResult } from './client';
import { SignInScreen } from './SignInScreen';
import { signInCss } from './sign-in-css';

/** Shows the app to someone signed in, and the sign-in screen to everyone else. */
export function AuthGate({ auth, children }: { auth: AuthClient; children: ReactNode }) {
  const [state, setState] = useState<StartResult | 'starting' | 'failed'>('starting');

  useEffect(() => {
    if (state !== 'starting') return;
    let gone = false;
    const show = (next: StartResult | 'failed') => {
      if (!gone) setState(next);
    };
    auth.start().then(show, () => {
      show('failed');
    });
    return () => {
      gone = true;
    };
  }, [auth, state]);

  switch (state) {
    case 'signed-in':
      return children;
    case 'starting':
    case 'redirecting':
      return null;
    case 'failed':
      return (
        <div className="sign-in">
          <style>{signInCss}</style>
          <main>
            <p role="alert" className="problem">
              Lists could not start. Check your connection.
            </p>
            <button
              type="button"
              className="primary"
              onClick={() => {
                setState('starting');
              }}
            >
              Try again
            </button>
          </main>
        </div>
      );
    default:
      return (
        <SignInScreen
          auth={auth}
          googleFailed={state === 'google-failed'}
          onSignedIn={() => {
            setState('signed-in');
          }}
        />
      );
  }
}
