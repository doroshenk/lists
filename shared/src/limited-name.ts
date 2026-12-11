export type NameResult = { ok: true; name: string } | { ok: false; error: 'required' | 'too-long' };

export function validateName(input: string, maxLength: number): NameResult {
  const name = input.trim();
  if (name === '') return { ok: false, error: 'required' };
  // Counts code points: a simple emoji is one character, a joined one (such as a family) is several.
  if (Array.from(name).length > maxLength) return { ok: false, error: 'too-long' };
  return { ok: true, name };
}
