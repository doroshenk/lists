import { useState, type ReactNode } from 'react';
import { entryCss } from '../entry-css';
import { phoneType, type PhoneType } from './phone';

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

const ADD_ICON = (
  <Icon>
    <rect x="3" y="3" width="18" height="18" rx="3" />
    <path d="M12 8v8M8 12h8" />
  </Icon>
);

interface Guide {
  name: string;
  steps: { text: string; icon?: ReactNode }[];
}

const GUIDES: Record<PhoneType, Guide> = {
  iphone: {
    name: 'iPhone',
    steps: [
      {
        text: 'In Safari, tap the Share button at the bottom of the screen',
        icon: (
          <Icon>
            <path d="M12 15V3M8 7l4-4 4 4M4 12v9h16v-9" />
          </Icon>
        ),
      },
      { text: 'Scroll down and choose Add to Home Screen', icon: ADD_ICON },
      { text: 'Tap Add, then open Lists from your Home Screen' },
    ],
  },
  android: {
    name: 'Android',
    steps: [
      {
        text: 'In Chrome, tap the three dots at the top of the screen',
        icon: (
          <Icon>
            <path d="M12 5v.01M12 12v.01M12 19v.01" strokeWidth="3" />
          </Icon>
        ),
      },
      { text: 'Choose Add to Home screen, then Install', icon: ADD_ICON },
      { text: 'Open Lists from your Home Screen' },
    ],
  },
};

/** How to put the app on the home screen. Encouraged, never required. */
export function HomeScreenStep({
  stepLabel,
  onDone,
}: {
  /** Such as "Step 2 of 2". */
  stepLabel?: string;
  onDone: () => void;
}) {
  const [phone, setPhone] = useState(() => phoneType());

  return (
    <div className="entry">
      <style>{entryCss}</style>
      <main className="step">
        {stepLabel && <p className="step-label">{stepLabel}</p>}
        <h1>Add Lists to your Home Screen</h1>
        <p className="intro">
          This turns on notifications and keeps your lists on your phone when you have no signal.
        </p>
        <div className="choice">
          {(['iphone', 'android'] as const).map((type) => (
            <button
              key={type}
              type="button"
              aria-pressed={phone === type}
              onClick={() => {
                setPhone(type);
              }}
            >
              {GUIDES[type].name}
            </button>
          ))}
        </div>
        <ol>
          {GUIDES[phone].steps.map(({ text, icon }, index) => (
            <li key={text}>
              <span className="number" aria-hidden="true">
                {index + 1}
              </span>
              <span className="what">{text}</span>
              {icon}
            </li>
          ))}
        </ol>
        <button type="button" className="primary last" onClick={onDone}>
          I&apos;ve added it
        </button>
        <button type="button" className="link" onClick={onDone}>
          Skip for now
        </button>
      </main>
    </div>
  );
}
