import { listThemeCss } from './list-themes';

/** Colors from the mockups in design/. Both themes define the same names. */
export const light = {
  background: '#EEF2F6',
  surface: '#FFFFFF',
  surfaceMuted: '#F6F8FA',
  iconBackground: '#DCE5F0',
  text: '#1E293B',
  textSecondary: '#475569',
  textMuted: '#556377',
  accent: '#1E3A5F',
  accentHover: '#14273F',
  avatarSecond: '#475569',
  avatarThird: '#64748B',
  onAccent: '#FFFFFF',
  border: '#E3E8EE',
  control: '#8794A6',
  danger: '#B42318',
  onDanger: '#FFFFFF',
} as const;

export const dark: Record<keyof typeof light, string> = {
  background: '#0B1424',
  surface: '#15223A',
  surfaceMuted: '#2A3A57',
  iconBackground: '#2A3A57',
  text: '#E2E8F0',
  textSecondary: '#C3CEDD',
  textMuted: '#9AA8BC',
  accent: '#8DB2EC',
  accentHover: '#B3CCF3',
  avatarSecond: '#C3CEDD',
  avatarThird: '#9AA8BC',
  onAccent: '#0B1424',
  border: '#24334D',
  control: '#6B7C95',
  // The mockups have no dark danger color; this is a lighter red that reads on the dark surface.
  danger: '#F97066',
  onDanger: '#0B1424',
};

const shared = {
  'font-family': '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif',
  'font-size-title': '34px',
  'font-size-large': '22px',
  'font-size-body': '17px',
  'font-size-callout': '15px',
  'font-size-footnote': '13px',
  'font-size-caption': '12px',
  'radius-small': '8px',
  'radius-medium': '12px',
  'radius-large': '16px',
  'radius-pill': '999px',
};

const kebab = (name: string) => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

const colors = (theme: Record<string, string>, indent: string) =>
  Object.entries(theme)
    .map(([name, value]) => `${indent}--color-${kebab(name)}: ${value};`)
    .join('\n');

/** CSS custom properties for both themes; the phone's dark mode setting picks one. */
export function themeCss(): string {
  const sharedVars = Object.entries(shared)
    .map(([name, value]) => `  --${name}: ${value};`)
    .join('\n');
  return `:root {
  color-scheme: light dark;
${sharedVars}
${colors(light, '  ')}
}
@media (prefers-color-scheme: dark) {
  :root {
${colors(dark, '    ')}
  }
}
${listThemeCss()}`;
}
