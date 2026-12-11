import { useEffect, useRef, useState, type ReactNode } from 'react';
import { entryCss } from '../entry-css';
import { HomeScreenStep } from './HomeScreenStep';
import { NameStep } from './NameStep';
import { isInstalled } from './phone';
import {
  forgetProfile,
  rememberProfile,
  recallProfile,
  type NamedProfile,
  type ProfileClient,
} from './profile';
import { ProfileContext } from './profile-context';

type State =
  | { step: 'loading' | 'failed' }
  | { step: 'name'; suggestion: string }
  | { step: 'home-screen' | 'ready'; named: NamedProfile };

/** Asks someone new for their name and shows how to install the app, then opens it. */
export function FirstRunGate({
  profile,
  children,
}: {
  profile: ProfileClient;
  children: ReactNode;
}) {
  const [state, setState] = useState<State>({ step: 'loading' });
  const [attempt, setAttempt] = useState(1);
  const installed = isInstalled();
  const changed = useRef(false);

  const save = async (displayName: string): Promise<NamedProfile> => {
    const saved = await profile.save(displayName);
    changed.current = true;
    rememberProfile(saved);
    return saved;
  };

  useEffect(() => {
    let gone = false;
    const show = (next: State) => {
      if (!gone) setState(next);
    };
    const check = async () => {
      const remembered = recallProfile(await profile.userId());
      if (remembered) show({ step: 'ready', named: remembered });
      // Check even so: the name may have been changed on another phone.
      try {
        const loaded = await profile.load();
        // A name saved while this was on its way is newer.
        if (gone || changed.current) return;
        const { id, displayName } = loaded;
        if (displayName !== null) {
          const named = { id, displayName };
          rememberProfile(named);
          show({ step: 'ready', named });
          return;
        }
        forgetProfile();
        show({ step: 'name', suggestion: await profile.suggestedName() });
      } catch {
        if (!remembered) show({ step: 'failed' });
      }
    };
    void check();
    return () => {
      gone = true;
    };
  }, [profile, attempt]);

  switch (state.step) {
    case 'ready':
      return (
        <ProfileContext
          value={{
            id: state.named.id,
            displayName: state.named.displayName,
            save: async (name) => {
              setState({ step: 'ready', named: await save(name) });
            },
            deleteAccount: profile.deleteAccount,
          }}
        >
          {children}
        </ProfileContext>
      );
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
            const named = await save(name);
            setState({ step: installed ? 'ready' : 'home-screen', named });
          }}
        />
      );
    case 'home-screen':
      return (
        <HomeScreenStep
          stepLabel="Step 2 of 2"
          onDone={() => {
            setState({ step: 'ready', named: state.named });
          }}
        />
      );
  }
}
