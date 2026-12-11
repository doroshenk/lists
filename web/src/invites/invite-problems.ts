import { ApiProblem } from '../api/graphql';
import { saveFailedText } from '../first-run/name-problems';

const TEXT: Partial<Record<string, string>> = {
  TOO_MANY_MEMBERS: 'This list is full. A list can have 20 people on it.',
  TOO_MANY_LISTS: 'You are on 50 lists, which is the most you can be. Leave one, then try again.',
};

export const codeOf = (error: unknown): string | undefined =>
  error instanceof ApiProblem ? error.code : undefined;

export const inviteProblemText = (error: unknown): string =>
  TEXT[codeOf(error) ?? ''] ?? saveFailedText(error);
