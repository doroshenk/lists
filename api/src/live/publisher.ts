import type { DynamoDBRecord, DynamoDBStreamEvent } from 'aws-lambda';

const LIST_CHANGED =
  'mutation Publish($listId: ID!) { publishListChange(listId: $listId) { listId } }';
const MY_LISTS_CHANGED =
  'mutation Publish($userId: ID!) { publishMyListsChange(userId: $userId) { userId } }';
const REMOVED =
  'mutation Publish($listId: ID!, $userId: ID!) { publishRemoval(listId: $listId, userId: $userId) { listId userId } }';

/**
 * Tells whoever has a list open that it has changed, and people who join or leave one that their
 * lists have, whatever changed them. It says only that: the app then asks for what it is showing,
 * which checks that the person may still see it. Then it stops telling anyone who has been taken
 * off a list about that list.
 */
export const makePublisher =
  (post: (body: string) => Promise<Response>) =>
  async ({ Records }: DynamoDBStreamEvent): Promise<void> => {
    const publish = async (query: string, variables: Record<string, string>) => {
      const response = await post(JSON.stringify({ query, variables }));
      if (!response.ok) throw new Error(`AppSync answered ${String(response.status)}`);
      const { data, errors } = (await response.json()) as {
        data?: Record<string, unknown> | null;
        errors?: unknown[];
      };
      if (errors) throw new Error(`AppSync refused: ${JSON.stringify(errors)}`);
      // Subscribers are told only about a mutation that gives something back.
      if (!data || Object.values(data).includes(null)) throw new Error('AppSync published nothing');
    };
    const lists = new Set(Records.flatMap((record) => listOf(record) ?? []));
    const people = new Set(Records.flatMap((record) => memberOf(record) ?? []));
    await Promise.all([
      ...[...lists].map((listId) => publish(LIST_CHANGED, { listId })),
      ...[...people].map((userId) => publish(MY_LISTS_CHANGED, { userId })),
    ]);

    const removals = Records.filter(({ eventName }) => eventName === 'REMOVE').flatMap((record) => {
      const [listId, userId] = [listOf(record), memberOf(record)];
      return listId !== undefined && userId !== undefined ? [{ listId, userId }] : [];
    });
    await Promise.all(removals.map((removal) => publish(REMOVED, removal)));
  };

// docs/data-model.md has the keys.

/** Rows kept under a list that nobody looking at it would see change. */
const UNSEEN = new Set(['ADDS']);

/** The list a row belongs to, if it does and someone could see it change. */
function listOf({ dynamodb }: DynamoDBRecord): string | undefined {
  if (UNSEEN.has(dynamodb?.Keys?.sk?.S ?? '')) return undefined;
  const row = dynamodb?.NewImage ?? dynamodb?.OldImage;
  return after('LIST#', dynamodb?.Keys?.pk?.S) ?? after('LIST#', row?.gsi1pk?.S);
}

/** Whose place on a list a row is, if it is one. */
const memberOf = ({ dynamodb }: DynamoDBRecord): string | undefined =>
  after('MEMBER#', dynamodb?.Keys?.sk?.S);

const after = (prefix: string, key: string | undefined): string | undefined =>
  key?.startsWith(prefix) ? key.slice(prefix.length) : undefined;
