import { useEffect, useState, type ReactNode } from 'react';
import type { AuthClient, StartResult } from './client';
import { SessionContext } from './session-context';
import { SignInScreen } from './SignInScreen';
import { entryCss } from '../entry-css';

interface AuthGateProps {
  auth: AuthClient;
  /** Called when the app opens and nobody is signed in. */
  onSignedOut: () => void;
  /**
   * Called when someone signs out. Gives back a way to undo what it did, for when that fails.
   */
  onSigningOut: () => () => void;
  /** Called with where they were when they left for Google, if they did. */
  onReturn: (path: string) => void;
  children: ReactNode;
}

/** Shows the app to someone signed in, and the sign-in screen to everyone else. */
export function AuthGate({ auth, onSignedOut, onSigningOut, onReturn, children }: AuthGateProps) {
  const [state, setState] = useState<StartResult | 'starting' | 'failed'>('starting');

  useEffect(() => {
    if (state !== 'starting') return;
    let gone = false;
    const show = (next: StartResult | 'failed') => {
      if (gone) return;
      if (next === 'signed-out' || next === 'google-failed') onSignedOut();
      if (next !== 'redirecting' && next !== 'failed') {
        const path = auth.takeReturnPath();
        if (path !== undefined) onReturn(path);
      }
      setState(next);
    };
    auth.start().then(show, () => {
      show('failed');
    });
    return () => {
      gone = true;
    };
  }, [auth, onSignedOut, onReturn, state]);

  switch (state) {
    case 'signed-in':
      return (
        <SessionContext
          value={{
            signedInWith: auth.signedInWith(),
            signOut: async () => {
              await auth.signOut(onSigningOut);
              setState('signed-out');
            },
          }}
        >
          {children}
        </SessionContext>
      );
    case 'starting':
    case 'redirecting':
      return null;
    case 'failed':
      return (
        <div className="entry">
          <style>{entryCss}</style>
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
