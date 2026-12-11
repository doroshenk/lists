import { describe, expect, it } from 'vitest';
import { DISPLAY_NAME_MAX_LENGTH, validateDisplayName } from './index';

describe('validateDisplayName', () => {
  it('accepts a name and trims surrounding spaces', () => {
    expect(validateDisplayName('  Alex  ')).toEqual({ ok: true, name: 'Alex' });
  });

  it.each(['', '   '])('requires a name (%j)', (input) => {
    expect(validateDisplayName(input)).toEqual({ ok: false, error: 'required' });
  });

  it('accepts up to 30 characters, and no more', () => {
    expect(DISPLAY_NAME_MAX_LENGTH).toBe(30);
    expect(validateDisplayName('a'.repeat(30))).toEqual({ ok: true, name: 'a'.repeat(30) });
    expect(validateDisplayName('a'.repeat(31))).toEqual({ ok: false, error: 'too-long' });
  });

  it('counts an emoji as one character', () => {
    expect(validateDisplayName('🛒'.repeat(30))).toMatchObject({ ok: true });
  });
});
