// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiProblem } from '../api/graphql';
import { describeError, startErrorReports, type ErrorReport } from './report';

const ORIGIN = 'https://lists.example.com';

describe('what is said about an error', () => {
  it('is its kind, the screen, and where in the code, and nothing it was about', () => {
    const error = new TypeError("Cannot read properties of undefined (reading 'Milk')");
    error.stack = [
      "TypeError: Cannot read properties of undefined (reading 'Milk')",
      `    at Xe (${ORIGIN}/assets/index-B1x2.js:12:3456)`,
      `    at ${ORIGIN}/assets/index-B1x2.js:9:10`,
      '    at chrome-extension://abc/script.js:1:1',
    ].join('\n');

    expect(
      describeError(error, `/lists/0b7e4c1a-2d3f-4a5b-8c9d-0e1f2a3b4c5d/settings`, ORIGIN),
    ).toEqual({
      name: 'TypeError',
      where: '/lists/:id/settings',
      stack: 'Xe@/assets/index-B1x2.js:12:3456\n@/assets/index-B1x2.js:9:10',
    });
  });

  it('reads Safari and Firefox stacks too', () => {
    const error = new Error('x');
    error.stack = `Xe@${ORIGIN}/assets/index-B1x2.js:12:3456\n@${ORIGIN}/assets/index-B1x2.js:9:10`;

    expect(describeError(error, '/', ORIGIN).stack).toBe(
      'Xe@/assets/index-B1x2.js:12:3456\n@/assets/index-B1x2.js:9:10',
    );
  });

  it.each([
    ['/i/aGVsbG8gd29ybGQ', '/i/:id'],
    ['/install', '/install'],
    ['/', '/'],
  ])('hides ids and tokens in %s', (path, where) => {
    expect(describeError(new Error('x'), path, ORIGIN).where).toBe(where);
  });

  it('gives no name of its own making away', () => {
    expect(describeError('Milk is gone', '/', ORIGIN).name).toBe('NotAnError');
    const odd = new Error('x');
    odd.name = 'Milk for Sam';
    expect(describeError(odd, '/', ORIGIN).name).toBe('Error');
  });
});

describe('reporting errors', () => {
  const send = vi.fn<(report: ErrorReport) => Promise<void>>();
  let stop: () => void;
  beforeEach(() => {
    send.mockReset().mockResolvedValue();
    stop = startErrorReports(send);
  });
  afterEach(() => {
    stop();
  });
  const fail = (error: unknown) => {
    window.dispatchEvent(new ErrorEvent('error', { error }));
  };
  const reject = (reason: unknown) => {
    const event = new Event('unhandledrejection') as Event & { reason: unknown };
    event.reason = reason;
    window.dispatchEvent(event);
  };

  it('sends what was not caught', () => {
    fail(new TypeError('a'));
    reject(new RangeError('b'));

    expect(send.mock.calls.map(([{ name }]) => name)).toEqual(['TypeError', 'RangeError']);
  });

  it('sends the same one once, and a few at most', () => {
    const at = (name: string) => {
      const error = new Error('a');
      error.stack = `${name}@${location.origin}/assets/a.js:1:1`;
      return error;
    };
    fail(at('f'));
    fail(at('f'));
    for (let i = 0; i < 10; i += 1) fail(at(`g${String(i)}`));

    expect(send).toHaveBeenCalledTimes(5);
  });

  it('leaves out having no signal', () => {
    reject(new ApiProblem('OFFLINE'));

    expect(send).not.toHaveBeenCalled();
  });

  it('does not mind if it cannot be sent', () => {
    send.mockRejectedValue(new Error('signed out'));

    expect(() => {
      fail(new Error('a'));
    }).not.toThrow();
  });

  it('stops', () => {
    stop();
    // Vitest itself fails a test on an error event nobody listens to.
    reject(new Error('a'));

    expect(send).not.toHaveBeenCalled();
  });
});
