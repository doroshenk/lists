import type { AttributeValue, DynamoDBRecord, DynamoDBStreamEvent } from 'aws-lambda';
import { photoName, type Photos } from '../graphql/photos';

/**
 * Deletes each photo that its item no longer has, whatever became of it: another photo took its
 * place, or the item was deleted, cleared or expired, or the whole list was deleted.
 */
export const makeCleaner =
  (photos: Pick<Photos, 'delete'>) =>
  async ({ Records }: DynamoDBStreamEvent): Promise<void> => {
    await photos.delete(Records.flatMap((record) => lostBy(record) ?? []));
  };

/** What the photo an item lost is called in the bucket, if it lost one. */
function lostBy({ dynamodb }: DynamoDBRecord): string | undefined {
  // docs/data-model.md has the keys.
  const list = after('LIST#', dynamodb?.Keys?.pk);
  const item = after('ITEM#', dynamodb?.Keys?.sk);
  const photo = photoOf(dynamodb?.OldImage);
  if (!list || !item || !photo || photo === photoOf(dynamodb?.NewImage)) return undefined;
  return photoName(list, item, photo);
}

const photoOf = (row: Record<string, AttributeValue> | undefined): string | undefined =>
  row?.fields?.M?.photo?.M?.value?.S;

const after = (prefix: string, key: AttributeValue | undefined): string | undefined =>
  key?.S?.startsWith(prefix) ? key.S.slice(prefix.length) : undefined;
