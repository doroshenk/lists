import { describe, expect, it } from 'vitest';
import {
  ITEM_NAME_MAX_LENGTH,
  ITEM_NOTE_MAX_LENGTH,
  ITEM_QUANTITY_MAX_LENGTH,
  validateItemName,
  validateItemNote,
  validateItemQuantity,
} from './index';

describe('validateItemName', () => {
  it('requires a name, and trims it', () => {
    expect(validateItemName(' Milk ')).toEqual({ ok: true, name: 'Milk' });
    expect(validateItemName('  ')).toEqual({ ok: false, error: 'required' });
  });
});

describe.each([
  ['validateItemQuantity', validateItemQuantity],
  ['validateItemNote', validateItemNote],
])('%s', (_, validate) => {
  it('trims, and may be empty', () => {
    expect(validate(' 2 lbs ')).toEqual({ ok: true, name: '2 lbs' });
    expect(validate('  ')).toEqual({ ok: true, name: '' });
  });
});

it.each([
  ['name', validateItemName, ITEM_NAME_MAX_LENGTH],
  ['quantity', validateItemQuantity, ITEM_QUANTITY_MAX_LENGTH],
  ['note', validateItemNote, ITEM_NOTE_MAX_LENGTH],
] as const)('limits the length of a %s', (_, validate, max) => {
  expect(validate('🛒'.repeat(max))).toMatchObject({ ok: true });
  expect(validate('a'.repeat(max + 1))).toEqual({ ok: false, error: 'too-long' });
});
