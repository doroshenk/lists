import { validateName, type NameResult } from './limited-name';

export const DISPLAY_NAME_MAX_LENGTH = 30;

export const validateDisplayName = (input: string): NameResult =>
  validateName(input, DISPLAY_NAME_MAX_LENGTH);
