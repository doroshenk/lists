import { useEffect, useState, type ReactNode } from 'react';
import { entryCss } from '../entry-css';
import { HomeScreenStep } from './HomeScreenStep';
import { NameStep } from './NameStep';
import { isInstalled } from './phone';
import {
  forgetProfile,
  hasRememberedProfile,
  rememberProfile,
  type ProfileClient,
} from './profile';

type State =
  { step: 'loading' | 'failed' | 'home-screen' | 'ready' } | { step: 'name'; suggestion: string };

/** Asks someone new for their name and shows how to install the app, then opens it. */
export function FirstRunGate({
  profile,
  children,
}: {
  profile: ProfileClient;
  children: ReactNode;
}) {
  const [state, setState] = useState<State>(() => ({
    step: hasRememberedProfile() ? 'ready' : 'loading',
  }));
  const [attempt, setAttempt] = useState(1);
  const installed = isInstalled();

  // Checks even when the profile is remembered, in case someone else has signed in since.
  useEffect(() => {
    let gone = false;
    const show = (next: State) => {
      if (!gone) setState(next);
    };
    const check = async () => {
      try {
        const loaded = await profile.load();
        if (gone) return;
        if (loaded.displayName !== null) {
          rememberProfile(loaded);
          show({ step: 'ready' });
          return;
        }
        forgetProfile();
        show({ step: 'name', suggestion: await profile.suggestedName() });
      } catch {
        if (!hasRememberedProfile()) show({ step: 'failed' });
      }
    };
    void check();
    return () => {
      gone = true;
    };
  }, [profile, attempt]);

  switch (state.step) {
    case 'ready':
      return children;
    case 'loading':
      return null;
    case 'failed':
      return (
        <div className="entry">
          <style>{entryCss}</style>
          <main>
            <p role="alert" className="problem">
              Your account could not be loaded. Check your connection.
            </p>
            <button
              type="button"
              className="primary"
              onClick={() => {
                setState({ step: 'loading' });
                setAttempt(attempt + 1);
              }}
            >
              Try again
            </button>
          </main>
        </div>
      );
    case 'name':
      return (
        <NameStep
          suggestion={state.suggestion}
          stepLabel={installed ? undefined : 'Step 1 of 2'}
          onSave={async (name) => {
            rememberProfile(await profile.save(name));
            setState({ step: installed ? 'ready' : 'home-screen' });
          }}
        />
      );
    case 'home-screen':
      return (
        <HomeScreenStep
          onDone={() => {
            setState({ step: 'ready' });
          }}
        />
      );
  }
}
