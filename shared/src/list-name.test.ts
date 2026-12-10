import { describe, expect, it } from 'vitest';
import { LIST_NAME_MAX_LENGTH, validateListName } from './index';

describe('validateListName', () => {
  it('accepts a name and trims surrounding spaces', () => {
    expect(validateListName('  Costco  ')).toEqual({ ok: true, name: 'Costco' });
  });

  it.each(['', '   '])('requires a name (%j)', (input) => {
    expect(validateListName(input)).toEqual({ ok: false, error: 'required' });
  });

  it('accepts a name of exactly the maximum length', () => {
    const name = 'a'.repeat(LIST_NAME_MAX_LENGTH);

    expect(LIST_NAME_MAX_LENGTH).toBe(50);
    expect(validateListName(name)).toEqual({ ok: true, name });
  });

  it('rejects a name over the maximum length', () => {
    expect(validateListName('a'.repeat(51))).toEqual({ ok: false, error: 'too-long' });
  });

  it('counts an emoji as one character', () => {
    const name = '🛒'.repeat(50);

    expect(validateListName(name)).toEqual({ ok: true, name });
  });
});
