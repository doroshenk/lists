import { randomUUID } from 'node:crypto';
import { UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { applyEdit } from '@lists/shared';
import { allow, isUuid } from './access';
import { conditionFailed, type Db } from './db';
import { UserError } from './errors';
import { changeItem, forApp, only, readItems, stampFor, type Item } from './items';
import { uploadsKey } from './keys';
import { photoName, uploadName, type Photos, type UploadForm } from './photos';

export const UPLOADS_PER_HOUR = 30;
const HOUR_SECONDS = 60 * 60;

/** How to upload a photo, and the id to put it on an item with. */
export interface PhotoUpload extends UploadForm {
  id: string;
}

export async function startPhotoUpload(
  db: Db,
  photos: Photos,
  userId: string,
  listId: string,
): Promise<PhotoUpload> {
  await allow(db, userId, listId, { type: 'editItem' });
  await countUpload(db, userId);
  const id = randomUUID();
  return { id, ...(await photos.startUpload(uploadName(userId, id))) };
}

async function countUpload(db: Db, userId: string): Promise<void> {
  const hour = Math.floor(Date.now() / 1000 / HOUR_SECONDS);
  try {
    await db.client.send(
      new UpdateCommand({
        TableName: db.tableName,
        Key: uploadsKey(userId, hour),
        UpdateExpression: 'ADD #count :one SET expiresAt = :end',
        ConditionExpression: 'attribute_not_exists(#count) OR #count < :max',
        ExpressionAttributeNames: { '#count': 'count' },
        ExpressionAttributeValues: {
          ':one': 1,
          ':max': UPLOADS_PER_HOUR,
          ':end': (hour + 1) * HOUR_SECONDS,
        },
      }),
    );
  } catch (error) {
    throw conditionFailed(error) ? new UserError('TOO_MANY_UPLOADS') : error;
  }
}

export interface PhotoUrl {
  itemId: string;
  photoId: string;
  url: string;
}

/** Links to every photo on a list, which work for a short while. */
export async function photoUrls(
  db: Db,
  photos: Photos,
  userId: string,
  listId: string,
): Promise<PhotoUrl[]> {
  await allow(db, userId, listId);
  const items = await readItems(db, listId);
  return Promise.all(
    items.flatMap(({ id: itemId, fields }) => {
      const photoId = fields.photo?.value;
      if (!photoId) return [];
      return photos
        .viewUrl(photoName(listId, itemId, photoId))
        .then((url) => ({ itemId, photoId, url }));
    }),
  );
}

export interface PhotoEdit {
  listId: string;
  itemId: string;
  /** A photo this person has uploaded. None takes the item's photo off. */
  photoId?: string | null;
  /** When it was done, by the phone's clock. */
  at: number;
}

/**
 * Puts a photo on an item, or takes it off, and deletes the one that was there. The upload is
 * copied to where it is kept before the item says it has it, so no one ever sees a missing photo.
 */
export async function setItemPhoto(
  db: Db,
  photos: Photos,
  userId: string,
  { listId, itemId, photoId = null, at }: PhotoEdit,
): Promise<Item> {
  const stamp = stampFor(userId, at);
  await allow(db, userId, listId, { type: 'editItem' });
  if (!isUuid(itemId)) throw new UserError('ITEM_DELETED');
  if (photoId !== null && !isUuid(photoId)) throw new UserError('PHOTO_NOT_FOUND');

  const upload = photoId === null ? null : uploadName(userId, photoId);
  const nameOf = (id: string) => photoName(listId, itemId, id);
  const copied =
    upload !== null && photoId !== null && (await photos.copy(upload, nameOf(photoId)));
  /** Photos that the item may have no use for, once this is done. */
  const unsure = new Set<string>(copied ? [photoId] : []);
  const tidyUp = async (inUse?: string | null) => {
    const unused = [...unsure].filter((id) => id !== inUse).map(nameOf);
    try {
      await photos.delete(copied ? [...unused, upload] : unused);
    } catch (error) {
      // The change itself has been made, so it is not worth sending again.
      console.error('Could not delete photos', error);
    }
  };

  try {
    const item = await changeItem(db, listId, itemId, (before) => {
      if (!before || before.deleted) throw new UserError('ITEM_DELETED');
      const current = before.fields.photo?.value ?? null;
      const after = applyEdit(before, { photo: photoId }, stamp);
      // With no upload, this may be a request that already worked, arriving a second time. That is
      // fine if the photo has changed since, as this one would lose to that change anyway.
      const lost = after.fields.photo?.value === current;
      if (photoId !== null && !copied && photoId !== current && !lost)
        throw new UserError('PHOTO_NOT_FOUND');
      // Only once the edit is sure to be made may the photo it replaces be deleted.
      if (current !== null) unsure.add(current);
      return after;
    });
    await tidyUp(item.fields.photo?.value);
    return only(await forApp(db, [item]));
  } catch (error) {
    // Nothing will come of the upload now. After any other failure, it may be tried again.
    if (error instanceof UserError) await tidyUp();
    throw error;
  }
}
