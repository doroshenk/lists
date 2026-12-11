import { randomBytes } from 'node:crypto';

/**
 * People sign in with Google or an emailed code, never a password, but Cognito keeps one on every
 * account. This makes a long random one that is never stored or shown, so nobody can use it.
 * The suffix meets any password policy's character rules.
 */
export const randomPassword = (): string => `${randomBytes(32).toString('base64url')}Aa1!`;
