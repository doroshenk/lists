import type { DynamoDBRecord, DynamoDBStreamEvent } from 'aws-lambda';

const MUTATION = `mutation Publish($listId: ID!) { publishListChange(listId: $listId) { listId } }`;

/**
 * Tells whoever has a list open that it has changed, whatever changed it. It says only that: the
 * app then asks for the list, which checks that the person is still on it.
 */
export const makePublisher =
  (post: (body: string) => Promise<Response>) =>
  async ({ Records }: DynamoDBStreamEvent): Promise<void> => {
    const lists = new Set(Records.flatMap((record) => listOf(record) ?? []));
    await Promise.all(
      [...lists].map(async (listId) => {
        const response = await post(JSON.stringify({ query: MUTATION, variables: { listId } }));
        if (!response.ok) throw new Error(`AppSync answered ${String(response.status)}`);
        const { errors } = (await response.json()) as { errors?: unknown[] };
        if (errors) throw new Error(`AppSync refused: ${JSON.stringify(errors)}`);
      }),
    );
  };

/** The list a row belongs to, if it does. docs/data-model.md has the keys. */
function listOf({ dynamodb }: DynamoDBRecord): string | undefined {
  const row = dynamodb?.NewImage ?? dynamodb?.OldImage;
  for (const key of [dynamodb?.Keys?.pk?.S, row?.gsi1pk?.S])
    if (key?.startsWith('LIST#')) return key.slice('LIST#'.length);
  return undefined;
}
