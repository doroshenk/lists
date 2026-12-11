import { describe, expect, it } from 'vitest';
import { initials } from './index';

describe('initials', () => {
  it.each([
    ['John', 'J'],
    ['alex smith', 'AS'],
    ['  Mary  Jane   Watson ', 'MW'],
    ['🛒 Shopper', '🛒S'],
    ['élan', 'É'],
    ['', ''],
    ['   ', ''],
  ])('of %j are %j', (name, expected) => {
    expect(initials(name)).toBe(expected);
  });
});
