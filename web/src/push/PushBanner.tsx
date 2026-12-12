import { useState } from 'react';
import { usePushSwitch } from './use-push-switch';

/** Remembers that the banner was put away. Settings can still turn them on. */
const HIDDEN_KEY = 'lists-push-hidden';

/** Suggests turning push notifications on, where they can be. */
export function PushBanner() {
  const { status, busy, problem, turnOn } = usePushSwitch();
  const [hidden, setHidden] = useState(() => localStorage.getItem(HIDDEN_KEY) !== null);
  if (hidden || status !== 'off') return null;

  return (
    <aside className="suggestion" aria-label="Notifications">
      <p>Get a notification when someone joins one of your lists or adds to it.</p>
      {problem && <p role="alert">{problem}</p>}
      <div>
        <button type="button" disabled={busy} onClick={turnOn}>
          Turn on
        </button>
        <button
          type="button"
          onClick={() => {
            localStorage.setItem(HIDDEN_KEY, 'yes');
            setHidden(true);
          }}
        >
          Not now
        </button>
      </div>
    </aside>
  );
}
