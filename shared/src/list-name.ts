import { validateName, type NameResult } from './limited-name';

export const LIST_NAME_MAX_LENGTH = 50;

export type ListNameResult = NameResult;

export const validateListName = (input: string): ListNameResult =>
  validateName(input, LIST_NAME_MAX_LENGTH);
