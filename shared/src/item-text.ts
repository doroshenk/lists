import { validateName, type NameResult } from './limited-name';

/** Far longer than anyone needs: these only stop the app being used to store something else. */
export const ITEM_NAME_MAX_LENGTH = 200;
export const ITEM_QUANTITY_MAX_LENGTH = 100;
export const ITEM_NOTE_MAX_LENGTH = 2000;

export const validateItemName = (input: string): NameResult =>
  validateName(input, ITEM_NAME_MAX_LENGTH);

const optional = (input: string, maxLength: number): NameResult =>
  input.trim() === '' ? { ok: true, name: '' } : validateName(input, maxLength);

export const validateItemQuantity = (input: string): NameResult =>
  optional(input, ITEM_QUANTITY_MAX_LENGTH);

export const validateItemNote = (input: string): NameResult =>
  optional(input, ITEM_NOTE_MAX_LENGTH);
