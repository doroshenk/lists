import { ApiProblem } from '../api/graphql';

/**
 * What is said about an error the app did not expect: what kind it was, on which screen, and
 * where in the app's own code. Never its message, which can hold the names of lists and items, and
 * never ids, tokens or anyone's details. api/src/graphql/client-errors.ts takes it.
 */
export interface ErrorReport {
  name: string;
  where: string;
  stack: string;
}

/** Error kinds are words like TypeError or AbortError; anything else could be someone's text. */
const KIND = /^[A-Z][A-Za-z]{0,60}(Error|Exception|Problem)$/;
/** Path parts made of lowercase words are the app's own; anything else is an id or a token. */
const WORD = /^[a-z-]{1,20}$/;
/** A function name from the app's code, minified or not. */
const FUNCTION = /^[\w$.<>]{0,100}$/;
/** Chrome's "at name (url:1:2)" and "at url:1:2", and Safari's and Firefox's "name@url:1:2". */
const FRAME = /^\s*(?:at\s+(?:(\S+)\s+\()?(.+?):(\d+):(\d+)\)?|(\S*)@(.+?):(\d+):(\d+))\s*$/;
const MAX_FRAMES = 10;
const MAX_STACK = 2000;

const screenOf = (path: string): string =>
  path
    .split('/')
    .map((part) => (part === '' || WORD.test(part) ? part : ':id'))
    .join('/');

const stackOf = (stack: string, origin: string): string =>
  stack
    .split('\n')
    .flatMap((line) => {
      const match = FRAME.exec(line);
      if (!match) return [];
      const [, chromeName, chromeUrl, chromeLine, chromeColumn, ...rest] = match;
      const [otherName, otherUrl, otherLine, otherColumn] = rest;
      const url = chromeUrl ?? otherUrl ?? '';
      if (!url.startsWith(`${origin}/`)) return [];
      const name = chromeName ?? otherName ?? '';
      const position = `${chromeLine ?? otherLine ?? ''}:${chromeColumn ?? otherColumn ?? ''}`;
      return [`${FUNCTION.test(name) ? name : ''}@${url.slice(origin.length)}:${position}`];
    })
    .slice(0, MAX_FRAMES)
    .join('\n')
    .slice(0, MAX_STACK);

export const describeError = (error: unknown, path: string, origin: string): ErrorReport => {
  if (!(error instanceof Error)) return { name: 'NotAnError', where: screenOf(path), stack: '' };
  return {
    name: KIND.test(error.name) ? error.name : 'Error',
    where: screenOf(path),
    stack: stackOf(error.stack ?? '', origin),
  };
};

/** Enough to see that something keeps failing, without one broken screen sending hundreds. */
const MAX_REPORTS = 5;

/**
 * Sends each error nothing caught, once, up to a few a session. Having no signal is not an error.
 * Returns a function that stops it.
 */
export const startErrorReports = (send: (report: ErrorReport) => Promise<void>): (() => void) => {
  const sent = new Set<string>();
  const report = (error: unknown) => {
    if (error instanceof ApiProblem && error.code === 'OFFLINE') return;
    const described = describeError(error, location.pathname, location.origin);
    const key = JSON.stringify(described);
    if (sent.has(key) || sent.size >= MAX_REPORTS) return;
    sent.add(key);
    send(described).catch(() => undefined);
  };
  const onError = (event: ErrorEvent) => {
    report(event.error);
  };
  const onRejection = (event: PromiseRejectionEvent) => {
    report(event.reason);
  };
  window.addEventListener('error', onError);
  window.addEventListener('unhandledrejection', onRejection);
  return () => {
    window.removeEventListener('error', onError);
    window.removeEventListener('unhandledrejection', onRejection);
  };
};
