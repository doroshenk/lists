export const LIST_NAME_MAX_LENGTH = 50;

export type ListNameResult =
  { ok: true; name: string } | { ok: false; error: 'required' | 'too-long' };

export function validateListName(input: string): ListNameResult {
  const name = input.trim();
  if (name === '') return { ok: false, error: 'required' };
  // Counts code points: a simple emoji is one character, a joined one (such as a family) is several.
  if (Array.from(name).length > LIST_NAME_MAX_LENGTH) return { ok: false, error: 'too-long' };
  return { ok: true, name };
}
