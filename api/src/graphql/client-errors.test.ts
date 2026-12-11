import { afterEach, describe, expect, it, vi } from 'vitest';
import { reportError } from './client-errors';

afterEach(() => {
  vi.restoreAllMocks();
});

const report = { name: 'TypeError', where: '/lists/:id', stack: 'a@/assets/index-x.js:1:2' };

describe('reportError', () => {
  it('logs it where an alarm counts it', () => {
    const log = vi.spyOn(console, 'log').mockReturnValue();

    expect(reportError(report)).toBe(true);
    expect(log).toHaveBeenCalledWith(`CLIENT_ERROR ${JSON.stringify(report)}`);
  });

  it.each([
    { name: 'a'.repeat(101) },
    { where: 'w'.repeat(201) },
    { stack: 's'.repeat(2001) },
    { name: 'Error\nCLIENT_ERROR {}' },
  ])('refuses one that cannot be from the app (%#)', (change) => {
    const log = vi.spyOn(console, 'log').mockReturnValue();

    expect(() => reportError({ ...report, ...change })).toThrow('REPORT_INVALID');
    expect(log).not.toHaveBeenCalled();
  });
});
