/** Whether this is exactly one emoji, which is all a list's icon may be. */
export const isListIcon = (icon: string): boolean =>
  // Built when used: an older browser without the `v` flag would not load a file with it written out.
  new RegExp('^\\p{RGI_Emoji}$', 'v').test(icon);
