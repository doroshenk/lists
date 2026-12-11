import { useState } from 'react';
import { Link } from 'react-router';
import { isInstalled, isPhone } from '../first-run/phone';

/** Remembers, until the app is closed, that the banner was put away. */
const HIDDEN_KEY = 'lists-install-hidden';

/** Suggests putting the app on the home screen, until it is. */
export function InstallBanner() {
  const [hidden, setHidden] = useState(() => sessionStorage.getItem(HIDDEN_KEY) !== null);
  if (hidden || !isPhone() || isInstalled()) return null;

  return (
    <aside className="install" aria-label="Install Lists">
      <p>Add Lists to your Home Screen, so your lists are always there with no signal.</p>
      <div>
        <Link to="/install">Show me how</Link>
        <button
          type="button"
          onClick={() => {
            sessionStorage.setItem(HIDDEN_KEY, 'yes');
            setHidden(true);
          }}
        >
          Not now
        </button>
      </div>
    </aside>
  );
}
