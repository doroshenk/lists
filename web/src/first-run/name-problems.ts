import { DISPLAY_NAME_MAX_LENGTH, type NameResult } from '@lists/shared';
import { ApiProblem } from '../api/graphql';

export const invalidNameText = (error: Extract<NameResult, { ok: false }>['error']): string =>
  error === 'required'
    ? 'Enter a name.'
    : `Use ${String(DISPLAY_NAME_MAX_LENGTH)} characters or fewer.`;

export const saveFailedText = (error: unknown): string =>
  error instanceof ApiProblem && error.code === 'OFFLINE'
    ? 'No connection. Try again when you have a signal.'
    : 'Something went wrong. Try again.';
