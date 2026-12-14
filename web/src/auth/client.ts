/** A code has been emailed, and entering it either finishes a sign-up or signs in. */
export interface CodeSent {
  email: string;
  confirms: 'sign-up' | 'sign-in';
}

export type StartResult =
  | 'signed-in'
  | 'signed-out'
  /** Back from Google without a session. */
  | 'google-failed'
  /** On the way to Google; this page is about to go away. */
  | 'redirecting';

export type SignInMethod = 'google' | 'code';

/** What the app needs from sign-in. The screens use this, so their tests need no AWS. */
export interface AuthClient {
  start: () => Promise<StartResult>;
  /** Leaves the app for Google, so it only comes back if that fails. */
  signInWithGoogle: () => Promise<void>;
  sendCode: (email: string) => Promise<CodeSent>;
  /** Gives back a `CodeSent` when a second code is needed. */
  confirmCode: (sent: CodeSent, code: string) => Promise<'signed-in' | CodeSent>;
  /** Where in the app they were when they left for Google, the first time this is asked. */
  takeReturnPath: () => string | undefined;
  /** How whoever is signed in did so, if it is known. */
  signedInWith: () => SignInMethod | undefined;
  /**
   * Signs out on this phone only. This may leave the page, so `onLeaving` is called just before,
   * to forget the person. It gives back a way to undo that, for when signing out fails.
   */
  signOut: (onLeaving: () => () => void) => Promise<void>;
}

export type ProblemKind =
  | 'wrong-code'
  | 'expired'
  | 'too-many'
  | 'offline'
  /** Someone is signed in already, such as from another tab; the app should just open. */
  | 'signed-in'
  | 'unknown';

/** The one error auth clients throw once started; the screens have words for each kind. */
export class AuthProblem extends Error {
  constructor(
    readonly kind: ProblemKind,
    options?: ErrorOptions,
  ) {
    super(`Sign-in problem: ${kind}`, options);
    this.name = 'AuthProblem';
  }
}
