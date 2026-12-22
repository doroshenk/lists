import { describe, expect, it } from 'vitest';
import { LIST_THEMES, isListTheme } from './index';

describe('LIST_THEMES', () => {
  it('has ten colors', () => {
    expect(LIST_THEMES).toEqual([
      'red',
      'orange',
      'amber',
      'green',
      'teal',
      'blue',
      'indigo',
      'purple',
      'pink',
      'brown',
    ]);
  });
});

describe('isListTheme', () => {
  it.each(LIST_THEMES)('accepts %s', (theme) => {
    expect(isListTheme(theme)).toBe(true);
  });

  it.each(['', 'Red', 'RED', ' red', 'grey', '#ff0000', 'toString', 'constructor'])(
    'refuses anything else (%j)',
    (theme) => {
      expect(isListTheme(theme)).toBe(false);
    },
  );
});
