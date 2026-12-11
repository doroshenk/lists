import { describe, expect, it } from 'vitest';
import { isListIcon } from './index';

describe('isListIcon', () => {
  it.each(['🛒', '🔨', '❤️', '👨‍👩‍👧', '👍🏽', '🇺🇸', '1️⃣'])('accepts one emoji (%s)', (icon) => {
    expect(isListIcon(icon)).toBe(true);
  });

  it.each(['', ' ', 'a', '1', '🛒🛒', '🛒 ', 'a🛒', '<b>', '🇺', '\u200d'])(
    'refuses anything else (%j)',
    (icon) => {
      expect(isListIcon(icon)).toBe(false);
    },
  );
});
