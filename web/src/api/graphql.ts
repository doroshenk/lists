import { generateClient } from 'aws-amplify/api';

/**
 * What went wrong with a request: OFFLINE, UNKNOWN, or a code from the API (api/schema.graphql
 * lists them).
 */
export class ApiProblem extends Error {
  constructor(
    readonly code: string,
    options?: ErrorOptions,
  ) {
    super(`API problem: ${code}`, options);
    this.name = 'ApiProblem';
  }
}

const client = generateClient();

/** Sends a query or mutation as the signed-in person. */
export async function graphql<T>(query: string, variables?: Record<string, unknown>): Promise<T> {
  try {
    const result = await client.graphql({ query, variables });
    return (result as { data: T }).data;
  } catch (error) {
    throw new ApiProblem(codeOf(error), { cause: error });
  }
}

function codeOf(error: unknown): string {
  // Amplify throws the API's whole answer, or a plain error if it could not renew the session.
  const { errors, name } = error as {
    errors?: { message: string; originalError?: { name?: string } }[];
    name?: string;
  };
  const first = errors?.[0];
  if (name === 'NetworkError' || first?.originalError?.name === 'NetworkError') return 'OFFLINE';
  return first?.message ?? 'UNKNOWN';
}
