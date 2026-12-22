import type { ListTheme } from '@lists/shared';

interface Shades {
  /** For text and filled stars: readable on every background, by WCAG AA. */
  ink: string;
  /** A pale tint, behind the icon on My Lists. */
  wash: string;
}

/** Each theme's name and its shades for light and dark mode. The API stores only the key. */
export const LIST_THEME_COLORS: Record<ListTheme, { label: string; light: Shades; dark: Shades }> =
  {
    red: {
      label: 'Red',
      light: { ink: '#B91C1C', wash: '#FEE2E2' },
      dark: { ink: '#FCA5A5', wash: '#4A2026' },
    },
    orange: {
      label: 'Orange',
      light: { ink: '#B23C0A', wash: '#FFEDD5' },
      dark: { ink: '#FDBA74', wash: '#4A2C1A' },
    },
    amber: {
      label: 'Amber',
      light: { ink: '#856404', wash: '#FEF3C7' },
      dark: { ink: '#FCD34D', wash: '#45391A' },
    },
    green: {
      label: 'Green',
      light: { ink: '#166534', wash: '#DCFCE7' },
      dark: { ink: '#86EFAC', wash: '#173D2C' },
    },
    teal: {
      label: 'Teal',
      light: { ink: '#0F6B64', wash: '#CCFBF1' },
      dark: { ink: '#5EEAD4', wash: '#133D3E' },
    },
    blue: {
      label: 'Blue',
      light: { ink: '#1D4ED8', wash: '#DBEAFE' },
      dark: { ink: '#93C5FD', wash: '#1B3360' },
    },
    indigo: {
      label: 'Indigo',
      light: { ink: '#4338CA', wash: '#E0E7FF' },
      dark: { ink: '#A5B4FC', wash: '#2A2D63' },
    },
    purple: {
      label: 'Purple',
      light: { ink: '#7E22CE', wash: '#F3E8FF' },
      dark: { ink: '#D8B4FE', wash: '#3A2560' },
    },
    pink: {
      label: 'Pink',
      light: { ink: '#BE185D', wash: '#FCE7F3' },
      dark: { ink: '#F9A8D4', wash: '#4A1E3D' },
    },
    brown: {
      label: 'Brown',
      light: { ink: '#6D4C41', wash: '#EFE7E3' },
      dark: { ink: '#C8AFA4', wash: '#3A2E2A' },
    },
  };

const block = (mode: 'light' | 'dark', indent: string) =>
  Object.entries(LIST_THEME_COLORS)
    .map(
      ([theme, colors]) =>
        `${indent}[data-list-theme='${theme}'] {\n` +
        `${indent}  --color-list-ink: ${colors[mode].ink};\n` +
        `${indent}  --color-list-wash: ${colors[mode].wash};\n` +
        `${indent}}`,
    )
    .join('\n');

/** CSS custom properties for whatever has a list's theme on it; the phone's dark mode picks a set. */
export function listThemeCss(): string {
  return `${block('light', '')}
@media (prefers-color-scheme: dark) {
${block('dark', '  ')}
}
`;
}

/** Marks an element as having a list's theme, which styles use only where it is set. */
export const themeAttribute = (
  theme: ListTheme | null | undefined,
): { 'data-list-theme'?: ListTheme } => (theme ? { 'data-list-theme': theme } : {});
