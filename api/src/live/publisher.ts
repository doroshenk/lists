import type { DynamoDBRecord, DynamoDBStreamEvent } from 'aws-lambda';

const LIST_CHANGED = 'mutation Publish($id: ID!) { publishListChange(listId: $id) { listId } }';
const MY_LISTS_CHANGED =
  'mutation Publish($id: ID!) { publishMyListsChange(userId: $id) { userId } }';

/**
 * Tells whoever has a list open that it has changed, and people who join or leave one that their
 * lists have, whatever changed them. It says only that: the app then asks for what it is showing,
 * which checks that the person may still see it.
 */
export const makePublisher =
  (post: (body: string) => Promise<Response>) =>
  async ({ Records }: DynamoDBStreamEvent): Promise<void> => {
    const publish = async (query: string, id: string) => {
      const response = await post(JSON.stringify({ query, variables: { id } }));
      if (!response.ok) throw new Error(`AppSync answered ${String(response.status)}`);
      const { errors } = (await response.json()) as { errors?: unknown[] };
      if (errors) throw new Error(`AppSync refused: ${JSON.stringify(errors)}`);
    };
    const lists = new Set(Records.flatMap((record) => listOf(record) ?? []));
    const people = new Set(Records.flatMap((record) => memberOf(record) ?? []));
    await Promise.all([
      ...[...lists].map((id) => publish(LIST_CHANGED, id)),
      ...[...people].map((id) => publish(MY_LISTS_CHANGED, id)),
    ]);
  };

// docs/data-model.md has the keys.

/** The list a row belongs to, if it does. */
function listOf({ dynamodb }: DynamoDBRecord): string | undefined {
  const row = dynamodb?.NewImage ?? dynamodb?.OldImage;
  return after('LIST#', dynamodb?.Keys?.pk?.S) ?? after('LIST#', row?.gsi1pk?.S);
}

/** Whose place on a list a row is, if it is one. */
const memberOf = ({ dynamodb }: DynamoDBRecord): string | undefined =>
  after('MEMBER#', dynamodb?.Keys?.sk?.S);

const after = (prefix: string, key: string | undefined): string | undefined =>
  key?.startsWith(prefix) ? key.slice(prefix.length) : undefined;
