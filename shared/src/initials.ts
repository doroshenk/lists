/** The one or two characters shown in someone's avatar: the first of their first and last names. */
export function initials(name: string): string {
  const words = name.split(/\s+/).filter((word) => word !== '');
  const shown = words.length > 1 ? [words[0], words[words.length - 1]] : words;
  // Array.from keeps an emoji in one piece.
  return shown
    .flatMap((word) => Array.from(word ?? '').slice(0, 1))
    .join('')
    .toUpperCase();
}
