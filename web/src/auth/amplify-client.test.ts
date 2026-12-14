// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAmplifyAuth } from './amplify-client';
import { AuthProblem } from './client';

const amplify = vi.hoisted(() => ({
  configure: vi.fn(),
  getCurrentUser: vi.fn(),
  signUp: vi.fn(),
  confirmSignUp: vi.fn(),
  resendSignUpCode: vi.fn(),
  autoSignIn: vi.fn(),
  signIn: vi.fn(),
  confirmSignIn: vi.fn(),
  signInWithRedirect: vi.fn(),
  signOut: vi.fn(),
  listen: vi.fn(),
}));
vi.mock('aws-amplify', () => ({ Amplify: { configure: amplify.configure } }));
vi.mock('aws-amplify/utils', () => ({ Hub: { listen: amplify.listen } }));
vi.mock('aws-amplify/auth', () => amplify);
vi.mock('aws-amplify/auth/enable-oauth-listener', () => ({}));

const named = (name: string, message = name) => Object.assign(new Error(message), { name });
const config = {
  userPoolId: 'pool',
  userPoolClientId: 'client',
  authDomain: 'auth.example.com',
  graphqlUrl: 'https://api.example.com/graphql',
};
const create = () => createAmplifyAuth(() => Promise.resolve(config));

const codeSent = { isSignedIn: false, nextStep: { signInStep: 'CONFIRM_SIGN_IN_WITH_EMAIL_CODE' } };
const done = { isSignedIn: true, nextStep: { signInStep: 'DONE' } };

/** Makes the redirect back from Google fail while the app starts. */
const googleFails = (message: string) => {
  amplify.configure.mockImplementation(() => {
    const listener = amplify.listen.mock.calls[0]?.[1] as (event: unknown) => void;
    listener({
      payload: {
        event: 'signInWithRedirect_failure',
        data: { error: named('OAuthSignInException', message) },
      },
    });
  });
};

beforeEach(() => {
  vi.resetAllMocks();
  sessionStorage.clear();
  localStorage.clear();
  amplify.getCurrentUser.mockRejectedValue(named('UserUnAuthenticatedException'));
  amplify.signUp.mockResolvedValue({ nextStep: { signUpStep: 'CONFIRM_SIGN_UP' } });
  amplify.signIn.mockResolvedValue(codeSent);
});

describe('coming back from Google', () => {
  afterEach(() => {
    history.replaceState(null, '', '/');
  });

  it('remembers where they were, once', async () => {
    history.replaceState(null, '', '/i/the-token');
    await create().signInWithGoogle();
    history.replaceState(null, '', '/');
    const auth = create();

    expect(auth.takeReturnPath()).toBe('/i/the-token');
    expect(auth.takeReturnPath()).toBeUndefined();
  });

  it('forgets it when they could not leave', async () => {
    history.replaceState(null, '', '/i/the-token');
    amplify.signInWithRedirect.mockRejectedValue(named('NetworkError'));
    const auth = create();
    await expect(auth.signInWithGoogle()).rejects.toThrow();

    expect(auth.takeReturnPath()).toBeUndefined();
  });
});

describe('start', () => {
  it('sets Amplify up for this pool, coming back from Google to the app', async () => {
    await create().start();

    expect(amplify.configure).toHaveBeenCalledExactlyOnceWith({
      Auth: {
        Cognito: {
          userPoolId: 'pool',
          userPoolClientId: 'client',
          loginWith: {
            oauth: {
              domain: 'auth.example.com',
              scopes: ['openid', 'email', 'profile'],
              redirectSignIn: [`${location.origin}/`],
              redirectSignOut: [`${location.origin}/`],
              responseType: 'code',
            },
          },
        },
      },
      API: {
        GraphQL: { endpoint: 'https://api.example.com/graphql', defaultAuthMode: 'userPool' },
      },
    });
  });

  it('starts only once, however often it is asked', async () => {
    const auth = create();
    await Promise.all([auth.start(), auth.start()]);

    expect(amplify.configure).toHaveBeenCalledOnce();
  });

  it('can be tried again after failing', async () => {
    const load = vi.fn().mockRejectedValueOnce(new TypeError('offline')).mockResolvedValue(config);
    const auth = createAmplifyAuth(load);

    await expect(auth.start()).rejects.toThrow('offline');
    expect(await auth.start()).toBe('signed-out');
  });

  it('finds nobody signed in', async () => {
    expect(await create().start()).toBe('signed-out');
  });

  it('finds someone signed in', async () => {
    amplify.getCurrentUser.mockResolvedValue({ userId: 'u' });

    expect(await create().start()).toBe('signed-in');
  });

  it('keeps someone signed in when there is no signal to renew their session', async () => {
    amplify.getCurrentUser.mockRejectedValue(named('NetworkError'));

    expect(await create().start()).toBe('signed-in');
  });

  it('says when Google sign-in failed', async () => {
    googleFails('Sign in with a Google account that has a verified email');

    expect(await create().start()).toBe('google-failed');
  });

  it.each(['access_denied', 'User cancelled OAuth flow.'])(
    'treats backing out of Google (%s) as no problem',
    async (message) => {
      googleFails(message);

      expect(await create().start()).toBe('signed-out');
    },
  );

  it('goes to Google again after a first Google sign-in was linked, but only once', async () => {
    googleFails('PreSignUp failed with error LINKED_RETRY.');

    expect(await create().start()).toBe('redirecting');
    expect(amplify.signInWithRedirect).toHaveBeenCalledExactlyOnceWith({ provider: 'Google' });

    amplify.listen.mockClear();
    expect(await create().start()).toBe('google-failed');
    expect(amplify.signInWithRedirect).toHaveBeenCalledOnce();
  });
});

describe('sendCode', () => {
  it('signs up someone new, with a tidy address and no password', async () => {
    expect(await create().sendCode('  Alex@Example.com ')).toEqual({
      email: 'alex@example.com',
      confirms: 'sign-up',
    });
    expect(amplify.signUp).toHaveBeenCalledWith({
      username: 'alex@example.com',
      options: {
        userAttributes: { email: 'alex@example.com' },
        autoSignIn: { authFlowType: 'USER_AUTH', preferredChallenge: 'EMAIL_OTP' },
      },
    });
    expect(amplify.signIn).not.toHaveBeenCalled();
  });

  it('signs in someone who has an account', async () => {
    amplify.signUp.mockRejectedValue(named('UsernameExistsException'));

    expect(await create().sendCode('alex@example.com')).toEqual({
      email: 'alex@example.com',
      confirms: 'sign-in',
    });
    expect(amplify.signIn).toHaveBeenCalledWith({
      username: 'alex@example.com',
      options: { authFlowType: 'USER_AUTH', preferredChallenge: 'EMAIL_OTP' },
    });
    // The sign-up trigger has already deleted any unfinished sign-up with this address, so the
    // account is a finished one. Cognito would email a sign-up code even to that if asked to
    // resend one, and that code can never confirm it.
    expect(amplify.signUp).toHaveBeenCalledTimes(1);
    expect(amplify.resendSignUpCode).not.toHaveBeenCalled();
  });

  it('sends nothing to someone already signed in, as on a sign-in screen left open elsewhere', async () => {
    amplify.getCurrentUser.mockResolvedValue({ userId: 'u1' });

    await expect(create().sendCode('other@example.com')).rejects.toMatchObject({
      kind: 'signed-in',
    });
    // Not even a sign-up, which would make a second account for another address.
    expect(amplify.signUp).not.toHaveBeenCalled();
    expect(amplify.signIn).not.toHaveBeenCalled();
  });

  it('does not offer a code step Cognito did not ask for', async () => {
    amplify.signUp.mockRejectedValue(named('UsernameExistsException'));
    amplify.signIn.mockResolvedValue({ nextStep: { signInStep: 'CONFIRM_SIGN_IN_WITH_PASSWORD' } });

    await expect(create().sendCode('alex@example.com')).rejects.toMatchObject({ kind: 'unknown' });
  });
});

describe('confirmCode', () => {
  const signIn = { email: 'alex@example.com', confirms: 'sign-in' } as const;
  const signUp = { email: 'alex@example.com', confirms: 'sign-up' } as const;

  it('signs in', async () => {
    amplify.confirmSignIn.mockResolvedValue(done);

    expect(await create().confirmCode(signIn, '123456')).toBe('signed-in');
    expect(amplify.confirmSignIn).toHaveBeenCalledWith({ challengeResponse: '123456' });
  });

  it('is not signed in until Cognito says so', async () => {
    amplify.confirmSignIn.mockResolvedValue(codeSent);

    await expect(create().confirmCode(signIn, '1')).rejects.toMatchObject({ kind: 'wrong-code' });
  });

  it('confirms a new account and signs straight in', async () => {
    amplify.confirmSignUp.mockResolvedValue({ nextStep: { signUpStep: 'COMPLETE_AUTO_SIGN_IN' } });
    amplify.autoSignIn.mockResolvedValue(done);

    expect(await create().confirmCode(signUp, '123456')).toBe('signed-in');
    expect(amplify.confirmSignUp).toHaveBeenCalledWith({
      username: 'alex@example.com',
      confirmationCode: '123456',
    });
  });

  it('emails a second code when it cannot sign straight in', async () => {
    amplify.confirmSignUp.mockResolvedValue({ nextStep: { signUpStep: 'DONE' } });

    expect(await create().confirmCode(signUp, '123456')).toEqual(signIn);
    expect(amplify.signIn).toHaveBeenCalledOnce();
  });

  it('emails a second code when signing straight in fails, as the first code is used up', async () => {
    amplify.confirmSignUp.mockResolvedValue({ nextStep: { signUpStep: 'COMPLETE_AUTO_SIGN_IN' } });
    amplify.autoSignIn.mockRejectedValue(named('AutoSignInException'));

    expect(await create().confirmCode(signUp, '123456')).toEqual(signIn);
  });
});

describe('signedInWith', () => {
  const sent = { email: 'alex@example.com', confirms: 'sign-in' } as const;

  it('does not know at first', () => {
    expect(create().signedInWith()).toBeUndefined();
  });

  it('remembers a code', async () => {
    amplify.confirmSignIn.mockResolvedValue(done);
    await create().confirmCode(sent, '123456');

    expect(create().signedInWith()).toBe('code');
  });

  it('does not count a code that was not accepted', async () => {
    amplify.confirmSignIn.mockRejectedValue(named('CodeMismatchException'));
    await create()
      .confirmCode(sent, '1')
      .catch(() => undefined);

    expect(create().signedInWith()).toBeUndefined();
  });

  it('remembers Google', async () => {
    amplify.configure.mockImplementation(() => {
      const listener = amplify.listen.mock.calls[0]?.[1] as (event: unknown) => void;
      listener({ payload: { event: 'signInWithRedirect' } });
    });
    await create().start();

    expect(create().signedInWith()).toBe('google');
  });
});

describe('signOut', () => {
  it('signs out of this phone only', async () => {
    amplify.confirmSignIn.mockResolvedValue(done);
    const auth = create();
    await auth.confirmCode({ email: 'alex@example.com', confirms: 'sign-in' }, '123456');
    await auth.signOut(() => vi.fn());

    expect(amplify.signOut).toHaveBeenCalledExactlyOnceWith();
    expect(auth.signedInWith()).toBeUndefined();
  });

  it('forgets them before leaving, as the page may not be there afterwards', async () => {
    localStorage.setItem('lists-signed-in-with', 'google');
    const order: string[] = [];
    amplify.signOut.mockImplementation(() => {
      order.push(`left, remembering ${localStorage.getItem('lists-signed-in-with') ?? 'nothing'}`);
      return Promise.resolve();
    });
    await create().signOut(() => {
      order.push('told');
      return vi.fn();
    });

    expect(order).toEqual(['told', 'left, remembering nothing']);
  });

  it('puts everything back if signing out fails', async () => {
    localStorage.setItem('lists-signed-in-with', 'google');
    amplify.signOut.mockRejectedValue(named('OAuthSignOutException'));
    const putBack = vi.fn();
    const auth = create();

    await expect(auth.signOut(() => putBack)).rejects.toMatchObject({ kind: 'unknown' });
    expect(putBack).toHaveBeenCalledOnce();
    expect(auth.signedInWith()).toBe('google');
  });

  it('needs a signal, as signing out of Google is done on its own page', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);

    const onLeaving = vi.fn();
    await expect(create().signOut(onLeaving)).rejects.toMatchObject({ kind: 'offline' });
    expect(onLeaving).not.toHaveBeenCalled();
    expect(amplify.signOut).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });
});

describe('problems', () => {
  it.each([
    ['CodeMismatchException', 'wrong-code'],
    ['ExpiredCodeException', 'expired'],
    ['NotAuthorizedException', 'unknown'],
    ['SignInException', 'expired'],
    ['LimitExceededException', 'too-many'],
    ['TooManyRequestsException', 'too-many'],
    ['TooManyFailedAttemptsException', 'too-many'],
    ['NetworkError', 'offline'],
    ['UserAlreadyAuthenticatedException', 'signed-in'],
    ['SomethingElse', 'unknown'],
  ])('reports %s as %s', async (name, kind) => {
    amplify.confirmSignIn.mockRejectedValue(named(name));

    const problem = await create()
      .confirmCode({ email: 'a@example.com', confirms: 'sign-in' }, '1')
      .catch((e: unknown) => e);
    expect(problem).toBeInstanceOf(AuthProblem);
    expect(problem).toMatchObject({ kind });
  });

  it('tells an expired session from other refusals with the same name', async () => {
    amplify.confirmSignIn.mockRejectedValue(
      named('NotAuthorizedException', 'Invalid session for the user, session is expired.'),
    );

    await expect(
      create().confirmCode({ email: 'a@example.com', confirms: 'sign-in' }, '1'),
    ).rejects.toMatchObject({ kind: 'expired' });
  });

  it('reports asking for too many codes, which the pre-authentication trigger refuses', async () => {
    amplify.signUp.mockRejectedValue(named('UsernameExistsException'));
    amplify.signIn.mockRejectedValue(
      named('UserLambdaValidationException', 'PreAuthentication failed with error TOO_MANY_CODES.'),
    );

    await expect(create().sendCode('a@example.com')).rejects.toMatchObject({ kind: 'too-many' });
  });

  it('reports a failed start of Google sign-in', async () => {
    amplify.signInWithRedirect.mockRejectedValue(named('NetworkError'));

    await expect(create().signInWithGoogle()).rejects.toMatchObject({ kind: 'offline' });
  });

  it('reports that someone is already signed in when they try Google', async () => {
    amplify.signInWithRedirect.mockRejectedValue(named('UserAlreadyAuthenticatedException'));

    await expect(create().signInWithGoogle()).rejects.toMatchObject({ kind: 'signed-in' });
  });

  it('reports a sign-up that Cognito turns down', async () => {
    amplify.signUp.mockRejectedValue(named('LimitExceededException'));

    await expect(create().sendCode('a@example.com')).rejects.toMatchObject({ kind: 'too-many' });
  });
});
