import { Amplify } from 'aws-amplify';
import {
  autoSignIn,
  confirmSignIn,
  confirmSignUp,
  getCurrentUser,
  signIn,
  signInWithRedirect,
  signOut,
  signUp,
} from 'aws-amplify/auth';
import 'aws-amplify/auth/enable-oauth-listener';
import { Hub } from 'aws-amplify/utils';
import {
  AuthProblem,
  type AuthClient,
  type CodeSent,
  type ProblemKind,
  type SignInMethod,
  type StartResult,
} from './client';
import { loadConfig, type AuthConfig } from './config';

const WITH_CODE = { authFlowType: 'USER_AUTH', preferredChallenge: 'EMAIL_OTP' } as const;

/** What api/src/auth/pre-signup.ts fails with after linking a first Google sign-in. */
const LINKED_RETRY = 'LINKED_RETRY';
const GOOGLE_RETRIED_KEY = 'lists-google-retried';
const RETURN_PATH_KEY = 'lists-return-path';
const METHOD_KEY = 'lists-signed-in-with';

const rememberMethod = (method: SignInMethod) => {
  localStorage.setItem(METHOD_KEY, method);
};

const PROBLEMS: Partial<Record<string, ProblemKind>> = {
  CodeMismatchException: 'wrong-code',
  ExpiredCodeException: 'expired',
  // Amplify has lost track of the sign-in the code was for.
  SignInException: 'expired',
  LimitExceededException: 'too-many',
  TooManyRequestsException: 'too-many',
  TooManyFailedAttemptsException: 'too-many',
  NetworkError: 'offline',
  // Amplify refuses to start a sign-in while there is a session.
  UserAlreadyAuthenticatedException: 'signed-in',
};

// Cognito uses this name for many refusals, such as a disabled account; only the message says
// whether it was the session, which a new code would fix.
const sessionExpired = (error: unknown): boolean =>
  nameOf(error) === 'NotAuthorizedException' && /session|expired/i.test((error as Error).message);

// The pre-authentication trigger (api/src/auth/pre-authentication.ts) refuses a sixth code in an
// hour, and Cognito passes on what it said.
const tooManyCodes = (error: unknown): boolean =>
  error instanceof Error && error.message.includes('TOO_MANY_CODES');

const nameOf = (error: unknown): string => (error instanceof Error ? error.name : '');

/** Runs an Amplify call, turning whatever it throws into an AuthProblem. */
async function explained<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (error) {
    if (error instanceof AuthProblem) throw error;
    const kind = sessionExpired(error)
      ? 'expired'
      : tooManyCodes(error)
        ? 'too-many'
        : (PROBLEMS[nameOf(error)] ?? 'unknown');
    throw new AuthProblem(kind, { cause: error });
  }
}

/** Sign-in through Cognito. Tokens are kept and renewed by Amplify. */
export function createAmplifyAuth(load: () => Promise<AuthConfig> = loadConfig): AuthClient {
  let starting: Promise<StartResult> | undefined;

  return {
    start() {
      starting ??= start(load).catch((error: unknown) => {
        starting = undefined;
        throw error;
      });
      return starting;
    },

    async signInWithGoogle() {
      // Google sends everyone back to the same address.
      sessionStorage.setItem(RETURN_PATH_KEY, window.location.pathname);
      try {
        await explained(() => signInWithRedirect({ provider: 'Google' }));
      } catch (error) {
        sessionStorage.removeItem(RETURN_PATH_KEY);
        throw error;
      }
    },

    takeReturnPath() {
      const path = sessionStorage.getItem(RETURN_PATH_KEY) ?? undefined;
      sessionStorage.removeItem(RETURN_PATH_KEY);
      return path;
    },

    sendCode: (address) =>
      explained(async () => {
        // Accounts are kept under the lower-case address.
        const email = address.trim().toLowerCase();
        // A sign-in screen left open in another tab, after signing in there. Checked before
        // signing up, which would otherwise make a second account for a different address.
        if (await hasSession()) throw new AuthProblem('signed-in');
        // Cognito pretends to email a code to an address it does not know, so that nobody can use
        // it to look people up. The only way to tell is to try signing up first.
        if (await startSignUp(email)) return { email, confirms: 'sign-up' };
        return sendSignInCode(email);
      }),

    confirmCode: (sent, code) =>
      explained(async () => {
        if (sent.confirms === 'sign-up') {
          const result = await confirmNewAccount(sent.email, code);
          if (result === 'signed-in') rememberMethod('code');
          return result;
        }
        const { isSignedIn } = await confirmSignIn({ challengeResponse: code });
        if (!isSignedIn) throw new AuthProblem('wrong-code');
        rememberMethod('code');
        return 'signed-in';
      }),

    signedInWith() {
      const method = localStorage.getItem(METHOD_KEY);
      return method === 'google' || method === 'code' ? method : undefined;
    },

    signOut: (onLeaving) =>
      explained(async () => {
        // Signing out of Google goes by way of Cognito's own page, which needs a signal.
        if (!navigator.onLine) throw new AuthProblem('offline');
        const method = localStorage.getItem(METHOD_KEY);
        localStorage.removeItem(METHOD_KEY);
        const undo = onLeaving();
        try {
          await signOut();
        } catch (error) {
          if (method !== null) localStorage.setItem(METHOD_KEY, method);
          undo();
          throw error;
        }
      }),
  };
}

async function start(load: () => Promise<AuthConfig>): Promise<StartResult> {
  const config = await load();
  const appUrl = `${window.location.origin}/`;

  // Configuring Amplify finishes a sign-in that is on its way back from Google, so listen first.
  let googleError: string | undefined;
  Hub.listen('auth', ({ payload }) => {
    if (payload.event === 'signInWithRedirect') rememberMethod('google');
    if (payload.event === 'signInWithRedirect_failure')
      googleError = payload.data.error?.message ?? 'unknown';
  });
  Amplify.configure({
    Auth: {
      Cognito: {
        userPoolId: config.userPoolId,
        userPoolClientId: config.userPoolClientId,
        loginWith: {
          oauth: {
            domain: config.authDomain,
            scopes: ['openid', 'email', 'profile'],
            redirectSignIn: [appUrl],
            redirectSignOut: [appUrl],
            responseType: 'code',
          },
        },
      },
    },
    API: { GraphQL: { endpoint: config.graphqlUrl, defaultAuthMode: 'userPool' } },
  });

  if (await hasSession()) {
    sessionStorage.removeItem(GOOGLE_RETRIED_KEY);
    return 'signed-in';
  }
  if (googleError === undefined || /access_denied|cancelled/i.test(googleError))
    return 'signed-out';
  if (googleError.includes(LINKED_RETRY) && !sessionStorage.getItem(GOOGLE_RETRIED_KEY)) {
    sessionStorage.setItem(GOOGLE_RETRIED_KEY, 'yes');
    await signInWithRedirect({ provider: 'Google' });
    return 'redirecting';
  }
  return 'google-failed';
}

/** Waits for a sign-in coming back from Google, if there is one. */
async function hasSession(): Promise<boolean> {
  try {
    await getCurrentUser();
    return true;
  } catch (error) {
    // There is a session, but no signal to renew it with. The app works offline, so let them in.
    return nameOf(error) === 'NetworkError';
  }
}

/**
 * Signs someone new up, or says the address already has a finished account, to sign in to with a
 * code. The sign-up trigger (api/src/auth/pre-signup.ts) runs before Cognito looks for the address,
 * and deletes an unfinished sign-up with it, which a stranger may have started with a password of
 * their own; this sign-up then takes its place.
 */
async function startSignUp(email: string): Promise<boolean> {
  try {
    await signUp({
      username: email,
      options: { userAttributes: { email }, autoSignIn: WITH_CODE },
    });
    return true;
  } catch (error) {
    if (nameOf(error) === 'UsernameExistsException') return false;
    throw error;
  }
}

async function sendSignInCode(email: string): Promise<CodeSent> {
  const { nextStep } = await signIn({ username: email, options: WITH_CODE });
  if (nextStep.signInStep !== 'CONFIRM_SIGN_IN_WITH_EMAIL_CODE')
    throw new Error(`Unexpected sign-in step: ${nextStep.signInStep}`);
  return { email, confirms: 'sign-in' };
}

async function confirmNewAccount(email: string, code: string): Promise<'signed-in' | CodeSent> {
  const { nextStep } = await confirmSignUp({ username: email, confirmationCode: code });
  if (nextStep.signUpStep === 'COMPLETE_AUTO_SIGN_IN') {
    // Their code is used up by now, so if this fails a second one is the way in.
    const signedIn = await autoSignIn().then(
      (result) => result.isSignedIn,
      () => false,
    );
    if (signedIn) return 'signed-in';
  }
  return sendSignInCode(email);
}
