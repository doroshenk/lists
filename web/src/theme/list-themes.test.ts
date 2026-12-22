import { LIST_THEMES } from '@lists/shared';
import { describe, expect, it } from 'vitest';
import { LIST_THEME_COLORS, listThemeCss, themeAttribute } from './list-themes';
import { dark, light } from './tokens';

/** WCAG 2 relative luminance of a #RRGGBB color. */
function luminance(hex: string): number {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((at) => {
    const c = parseInt(hex.slice(at, at + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const contrast = (a: string, b: string) => {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (high + 0.05) / (low + 0.05);
};

const modes = [
  ['light', light],
  ['dark', dark],
] as const;

describe('list theme colors', () => {
  it('has a name and shades for every theme the API allows', () => {
    expect(Object.keys(LIST_THEME_COLORS)).toEqual([...LIST_THEMES]);
    expect(LIST_THEME_COLORS.teal.label).toBe('Teal');
  });

  describe.each(modes)('in %s mode', (mode, tokens) => {
    it.each(LIST_THEMES)('makes %s text readable on every background (WCAG AA)', (theme) => {
      const { ink } = LIST_THEME_COLORS[theme][mode];
      for (const background of [tokens.surface, tokens.background, tokens.surfaceMuted])
        expect(contrast(ink, background)).toBeGreaterThanOrEqual(4.5);
    });

    it('keeps every color easy to tell apart from the app accent', () => {
      for (const theme of LIST_THEMES)
        expect(LIST_THEME_COLORS[theme][mode].ink).not.toBe(tokens.accent);
    });
  });
});

describe('listThemeCss', () => {
  it('sets the shades for each theme, and the dark ones in dark mode', () => {
    const css = listThemeCss();

    expect(css).toContain(
      `[data-list-theme='teal'] {\n  --color-list-ink: ${LIST_THEME_COLORS.teal.light.ink};`,
    );
    expect(css).toMatch(
      new RegExp(
        `@media \\(prefers-color-scheme: dark\\) \\{[^@]*\\[data-list-theme='teal'\\] \\{\\s*--color-list-ink: ${LIST_THEME_COLORS.teal.dark.ink};`,
      ),
    );
    expect(css).toContain(`--color-list-wash: ${LIST_THEME_COLORS.red.light.wash};`);
  });
});

describe('themeAttribute', () => {
  it('marks a themed list, and nothing else', () => {
    expect(themeAttribute('teal')).toEqual({ 'data-list-theme': 'teal' });
    expect(themeAttribute(null)).toEqual({});
    expect(themeAttribute(undefined)).toEqual({});
  });
});
