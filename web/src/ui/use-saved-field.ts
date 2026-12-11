import type { NameResult } from '@lists/shared';
import { useState, type ChangeEvent } from 'react';
import { invalidNameText, saveFailedText } from '../first-run/name-problems';

interface SavedFieldOptions {
  /** What it is now, as far as this phone knows. */
  value: string;
  validate: (input: string) => NameResult;
  maxLength: number;
  save: (value: string) => Promise<void>;
}

/** A text box that saves when the person presses Enter or leaves it. */
export function useSavedField({ value, validate, maxLength, save }: SavedFieldOptions) {
  // Set once they type. Until then the field follows the value, which may still be loading one
  // changed on another phone.
  const [typed, setTyped] = useState<string>();
  const text = typed ?? value;
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [problem, setProblem] = useState<{ text: string; bad: boolean }>();

  const saveIfChanged = async () => {
    if (busy || saved || typed === undefined) return;
    const result = validate(text);
    if (!result.ok) {
      setProblem({ text: invalidNameText(result.error, maxLength), bad: true });
      return;
    }
    setProblem(undefined);
    setTyped(result.name);
    if (result.name === value) return;
    setBusy(true);
    try {
      await save(result.name);
      setSaved(true);
    } catch (error) {
      setProblem({ text: saveFailedText(error), bad: false });
    } finally {
      setBusy(false);
    }
  };

  return {
    text,
    saved,
    problem: problem?.text,
    saveIfChanged,
    inputProps: {
      value: text,
      readOnly: busy,
      'aria-invalid': problem?.bad ?? false,
      title: `Up to ${String(maxLength)} characters`,
      onChange: (event: ChangeEvent<HTMLInputElement>) => {
        setTyped(event.target.value);
        setSaved(false);
      },
      onBlur: () => {
        void saveIfChanged();
      },
    },
  };
}
