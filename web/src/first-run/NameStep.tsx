import { DISPLAY_NAME_MAX_LENGTH, initials, validateDisplayName } from '@lists/shared';
import { useState } from 'react';
import { ApiProblem } from '../api/graphql';
import { entryCss } from '../entry-css';

interface NameStepProps {
  suggestion: string;
  stepLabel: string | undefined;
  onSave: (name: string) => Promise<void>;
}

export function NameStep({ suggestion, stepLabel, onSave }: NameStepProps) {
  const [name, setName] = useState(suggestion);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<{ text: string; badName: boolean }>();

  const save = async () => {
    const result = validateDisplayName(name);
    if (!result.ok) {
      const text =
        result.error === 'required'
          ? 'Enter a name.'
          : `Use ${String(DISPLAY_NAME_MAX_LENGTH)} characters or fewer.`;
      setProblem({ text, badName: true });
      return;
    }
    setProblem(undefined);
    setBusy(true);
    try {
      await onSave(result.name);
    } catch (error) {
      const offline = error instanceof ApiProblem && error.code === 'OFFLINE';
      const text = offline
        ? 'No connection. Try again when you have a signal.'
        : 'Something went wrong. Try again.';
      setProblem({ text, badName: false });
      setBusy(false);
    }
  };

  return (
    <div className="entry">
      <style>{entryCss}</style>
      <main className="step">
        {stepLabel && <p className="step-label">{stepLabel}</p>}
        <h1>What should we call you?</h1>
        <p className="intro">
          People you share lists with see this name. They never see your email.
        </p>
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <div className="avatar-card">
            <div className="avatar">{initials(name)}</div>
            <p>Your initials become your avatar on shared lists.</p>
          </div>
          <label htmlFor="display-name">Display name</label>
          <input
            id="display-name"
            autoComplete="name"
            value={name}
            aria-invalid={problem?.badName ?? false}
            aria-describedby="display-name-hint display-name-problem"
            onChange={(event) => {
              setName(event.target.value);
            }}
          />
          <p id="display-name-hint" className="hint">
            Up to {DISPLAY_NAME_MAX_LENGTH} characters. You can change it later in Settings.
          </p>
          {problem && (
            <p id="display-name-problem" role="alert" className="problem">
              {problem.text}
            </p>
          )}
          <button type="submit" className="primary last" disabled={busy}>
            Continue
          </button>
        </form>
      </main>
    </div>
  );
}
