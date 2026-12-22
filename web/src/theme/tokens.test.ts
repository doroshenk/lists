import { describe, expect, it } from 'vitest';
import { dark, light, themeCss } from './tokens';

describe('theme tokens', () => {
  it('use the mockup colors for the light theme', () => {
    expect(light).toMatchObject({
      background: '#EEF2F6',
      surface: '#FFFFFF',
      text: '#1E293B',
      textMuted: '#556377',
      accent: '#1E3A5F',
      onAccent: '#FFFFFF',
      border: '#E3E8EE',
      danger: '#B42318',
    });
  });

  it('use the dark mockup colors for the dark theme', () => {
    expect(dark).toMatchObject({
      background: '#0B1424',
      surface: '#15223A',
      text: '#E2E8F0',
      textMuted: '#9AA8BC',
      accent: '#8DB2EC',
      onAccent: '#0B1424',
      border: '#24334D',
    });
  });

  it('define the same tokens in both themes', () => {
    expect(Object.keys(dark).sort()).toEqual(Object.keys(light).sort());
  });

  it('switch to dark when the phone is set to dark mode', () => {
    const css = themeCss();

    expect(css).toContain(':root {');
    expect(css).toContain('--color-background: #EEF2F6;');
    expect(css).toMatch(
      /@media \(prefers-color-scheme: dark\) \{\s*:root \{[^}]*--color-background: #0B1424;/,
    );
  });

  it("include each list theme's colors", () => {
    expect(themeCss()).toContain("[data-list-theme='teal']");
  });

  it('let the browser draw its own controls in the matching scheme', () => {
    expect(themeCss()).toContain('color-scheme: light dark;');
  });

  it('use the system font, as the mockups do', () => {
    expect(themeCss()).toContain(
      '--font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif;',
    );
  });
});
