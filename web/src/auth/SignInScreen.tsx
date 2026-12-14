import { useState, type ReactNode, type SyntheticEvent } from 'react';
import { AuthProblem, type AuthClient, type CodeSent, type ProblemKind } from './client';
import { entryCss } from '../entry-css';

const PROBLEM_TEXT: Record<ProblemKind, string> = {
  'wrong-code': 'That code is not right. Check the email and try again.',
  expired: 'That code no longer works. Send a new one.',
  'too-many': 'Too many tries. Wait a while, then try again.',
  offline: 'No connection. Try again when you have a signal.',
  // Not shown: the screen opens the app instead.
  'signed-in': '',
  unknown: 'Something went wrong. Try again.',
};

const LOOKS_LIKE_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Runs one request at a time, keeping what to say if it fails. Opens the app instead if someone
 * turns out to be signed in already.
 */
function useRequest(onSignedIn: () => void, firstProblem?: string) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(firstProblem);

  const run = async (request: () => Promise<void>) => {
    setBusy(true);
    setProblem(undefined);
    try {
      await request();
    } catch (error) {
      const kind = error instanceof AuthProblem ? error.kind : 'unknown';
      if (kind === 'signed-in') {
        onSignedIn();
        return;
      }
      setProblem(PROBLEM_TEXT[kind]);
    } finally {
      setBusy(false);
    }
  };
  return { busy, problem, setProblem, run };
}

/** Stops the browser loading a new page when a form is sent. */
const handled = (action: () => void) => (event: SyntheticEvent) => {
  event.preventDefault();
  action();
};

interface SignInScreenProps {
  auth: AuthClient;
  googleFailed: boolean;
  onSignedIn: () => void;
}

export function SignInScreen({ auth, googleFailed, onSignedIn }: SignInScreenProps) {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState<CodeSent>();

  return (
    <div className="entry">
      <style>{entryCss}</style>
      {sent ? (
        <CodeStep
          auth={auth}
          firstSent={sent}
          onSignedIn={onSignedIn}
          onBack={() => {
            setSent(undefined);
          }}
        />
      ) : (
        <EmailStep
          auth={auth}
          googleFailed={googleFailed}
          onSignedIn={onSignedIn}
          email={email}
          onEmail={setEmail}
          onSent={setSent}
        />
      )}
    </div>
  );
}

function Welcome({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="welcome">
      <img src="/logo.svg" alt="" width={72} height={72} />
      <h1>{title}</h1>
      <p>{children}</p>
    </div>
  );
}

function Problem({ id, children }: { id: string; children: string | undefined }) {
  if (!children) return null;
  return (
    <p id={id} role="alert" className="problem">
      {children}
    </p>
  );
}

interface EmailStepProps {
  auth: AuthClient;
  googleFailed: boolean;
  onSignedIn: () => void;
  email: string;
  onEmail: (email: string) => void;
  onSent: (sent: CodeSent) => void;
}

function EmailStep({ auth, googleFailed, onSignedIn, email, onEmail, onSent }: EmailStepProps) {
  const { busy, problem, setProblem, run } = useRequest(
    onSignedIn,
    googleFailed ? 'Google sign-in did not work. Try again, or use your email.' : undefined,
  );
  const [badEmail, setBadEmail] = useState(false);

  const sendCode = () => {
    const looksRight = LOOKS_LIKE_EMAIL.test(email.trim());
    setBadEmail(!looksRight);
    if (!looksRight) {
      setProblem('Enter your email address, like you@example.com.');
      return;
    }
    void run(async () => {
      onSent(await auth.sendCode(email));
    });
  };

  return (
    <main>
      <Welcome title="Lists">
        Shared shopping lists that keep working in the store, even with no signal.
      </Welcome>
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          void run(() => auth.signInWithGoogle());
        }}
      >
        Continue with Google
      </button>
      <div className="or">or</div>
      <form noValidate onSubmit={handled(sendCode)}>
        <label htmlFor="email">Email</label>
        <input
          id="email"
          type="email"
          autoComplete="email"
          placeholder="you@example.com"
          value={email}
          aria-invalid={badEmail}
          aria-describedby={badEmail ? 'email-problem' : undefined}
          onChange={(event) => {
            onEmail(event.target.value);
          }}
        />
        <Problem id="email-problem">{problem}</Problem>
        <button type="submit" className="primary" disabled={busy}>
          Email me a code
        </button>
      </form>
      <p className="hint">We&apos;ll email you a code. No password needed.</p>
    </main>
  );
}

interface CodeStepProps {
  auth: AuthClient;
  firstSent: CodeSent;
  onSignedIn: () => void;
  onBack: () => void;
}

function CodeStep({ auth, firstSent, onSignedIn, onBack }: CodeStepProps) {
  const [sent, setSent] = useState(firstSent);
  const [code, setCode] = useState('');
  const [note, setNote] = useState('');
  const { busy, problem, setProblem, run } = useRequest(onSignedIn);

  const signIn = () => {
    const digits = code.replace(/\D/g, '');
    if (!digits) {
      setProblem('Enter the code from the email.');
      return;
    }
    setNote('');
    void run(async () => {
      const result = await auth.confirmCode(sent, digits);
      if (result === 'signed-in') {
        onSignedIn();
        return;
      }
      setSent(result);
      setCode('');
      setNote('Your email is confirmed. We sent one more code to sign you in.');
    });
  };

  const sendAgain = () => {
    setNote('');
    void run(async () => {
      setSent(await auth.sendCode(sent.email));
      setCode('');
      setNote('We sent a new code.');
    });
  };

  return (
    <main>
      <Welcome title="Check your email">We sent a code to {sent.email}.</Welcome>
      <p className="hint" role="status">
        {note}
      </p>
      <form noValidate onSubmit={handled(signIn)}>
        <label htmlFor="code">Code</label>
        <input
          id="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          autoFocus
          value={code}
          aria-describedby="code-problem"
          onChange={(event) => {
            setCode(event.target.value);
          }}
        />
        <Problem id="code-problem">{problem}</Problem>
        <button type="submit" className="primary" disabled={busy}>
          Sign in
        </button>
      </form>
      <button type="button" className="link" disabled={busy} onClick={sendAgain}>
        Send a new code
      </button>
      <button type="button" className="link" disabled={busy} onClick={onBack}>
        Use a different email
      </button>
    </main>
  );
}
