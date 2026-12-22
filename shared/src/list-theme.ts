/**
 * The colors a list may have, by name. A list with none has no theme. The app picks the shades,
 * so the stored name stays the same when they change.
 */
export const LIST_THEMES = [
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
] as const;

export type ListTheme = (typeof LIST_THEMES)[number];

export const isListTheme = (theme: string): theme is ListTheme =>
  (LIST_THEMES as readonly string[]).includes(theme);
