import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeDb } from './fake-db';
import { FakePhotos } from './fake-photos';
import { photoUrls, setItemPhoto, startPhotoUpload } from './item-photo';
import { addItem, deleteItem, listItems } from './items';
import { byUser, itemKey, memberKey, uploadsKey } from './keys';
import { createList } from './lists';

const LIST = '00000000-0000-4000-8000-000000000001';
const MILK = '00000000-0000-4000-9000-000000000001';
const P1 = '00000000-0000-4000-a000-000000000001';
const P2 = '00000000-0000-4000-a000-000000000002';
const HOUR = 60 * 60 * 1000;
const NOW = 500_000 * HOUR;

let db: FakeDb;
let photos: FakePhotos;
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW });
  db = new FakeDb();
  photos = new FakePhotos();
  await createList(db, 'ann', { id: LIST, name: 'Costco', icon: '🛒' });
  db.put({ ...memberKey(LIST, 'bob'), ...byUser('bob', LIST), role: 'member', joinedAt: 5 });
  await addItem(db, 'ann', { listId: LIST, id: MILK, name: 'Milk', at: NOW - 1000 });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const start = (user = 'ann', listId = LIST) => startPhotoUpload(db, photos, user, listId);
const set = (photoId: string | null, at = NOW, user = 'ann', rest = {}) =>
  setItemPhoto(db, photos, user, { listId: LIST, itemId: MILK, photoId, at, ...rest });
const uploaded = (photoId: string, user = 'ann') => photos.names.add(`uploads/${user}/${photoId}`);
const kept = (photoId: string) => `photos/${LIST}/${MILK}/${photoId}`;
const inBucket = () => [...photos.names].sort();
const photo = async () => (await listItems(db, 'bob', LIST))[0]?.photo?.value;

describe('startPhotoUpload', () => {
  it('makes an id for the photo, and says how to upload it', async () => {
    const { id, url, fields } = await start('bob');

    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    expect(url).toBe('https://bucket.test/');
    expect(fields).toEqual([{ name: 'key', value: `uploads/bob/${id}` }]);
  });

  it('is only for someone on the list', async () => {
    await expect(start('eve')).rejects.toThrow('LIST_NOT_FOUND');
    expect(db.get(uploadsKey('eve', NOW / HOUR))).toBeUndefined();
  });

  it('lets someone upload 30 photos an hour', async () => {
    for (let n = 0; n < 30; n++) await start();

    await expect(start()).rejects.toThrow('TOO_MANY_UPLOADS');
    await start('bob');
    vi.setSystemTime(NOW + HOUR);
    await start();
  });

  it('forgets how many, once the hour is over', async () => {
    await start();

    expect(db.get(uploadsKey('ann', NOW / HOUR))).toMatchObject({
      count: 1,
      expiresAt: (NOW + HOUR) / 1000,
    });
  });

  it('fails if the count cannot be kept', async () => {
    db.fail = (command) => command.constructor.name === 'UpdateCommand';

    await expect(start()).rejects.toThrow('DynamoDB is down');
  });
});

describe('photoUrls', () => {
  const EGGS = '00000000-0000-4000-9000-000000000002';
  const urls = (user = 'ann') => photoUrls(db, photos, user, LIST);
  const view = (photoId: string) => ({
    itemId: MILK,
    photoId,
    url: `https://bucket.test/${kept(photoId)}`,
  });

  it('are links to the photos on a list, for anyone on it', async () => {
    await addItem(db, 'ann', { listId: LIST, id: EGGS, name: 'Eggs', at: NOW });
    uploaded(P1);
    await set(P1);

    expect(await urls()).toEqual([view(P1)]);
    expect(await urls('bob')).toEqual([view(P1)]);
  });

  it('are for nobody else', async () => {
    uploaded(P1);
    await set(P1);

    await expect(urls('eve')).rejects.toThrow('LIST_NOT_FOUND');
  });

  it('leave out photos that were taken off, and items that have gone', async () => {
    uploaded(P1);
    await set(P1);
    await set(null, NOW + 1);
    expect(await urls()).toEqual([]);

    uploaded(P2);
    await set(P2, NOW + 2);
    await deleteItem(db, 'ann', { listId: LIST, itemId: MILK });
    expect(await urls()).toEqual([]);
  });
});

describe('setItemPhoto', () => {
  it('puts an uploaded photo on an item', async () => {
    uploaded(P1, 'bob');

    expect(await set(P1, NOW, 'bob')).toMatchObject({
      id: MILK,
      photo: { value: P1, stamp: { at: NOW, by: 'bob' } },
      name: { value: 'Milk' },
    });
    expect(await photo()).toBe(P1);
    expect(inBucket()).toEqual([kept(P1)]);
  });

  it('deletes the photo that was there before', async () => {
    uploaded(P1);
    await set(P1);
    uploaded(P2);
    await set(P2, NOW + 1);

    expect(await photo()).toBe(P2);
    expect(inBucket()).toEqual([kept(P2)]);
  });

  it('takes the photo off', async () => {
    uploaded(P1);
    await set(P1);

    expect(await set(null, NOW + 1)).toMatchObject({ photo: { value: null } });
    expect(inBucket()).toEqual([]);
  });

  it('can be sent twice, by a phone that did not hear the first one arrive', async () => {
    uploaded(P1);
    await set(P1);

    expect(await set(P1)).toMatchObject({ photo: { value: P1 } });
    expect(inBucket()).toEqual([kept(P1)]);
  });

  it.each([
    ['replaced', P2],
    ['taken off', null],
  ])('can be sent twice even if the photo has since been %s', async (_, later) => {
    uploaded(P1);
    await set(P1);
    vi.setSystemTime(NOW + 10);
    if (later !== null) uploaded(later, 'bob');
    await set(later, NOW + 5, 'bob');

    expect(await set(P1)).toMatchObject({ photo: { value: later } });
    expect(inBucket()).toEqual(later === null ? [] : [kept(later)]);
  });

  it('still refuses a photo that never arrived, when it would have been the newest', async () => {
    vi.setSystemTime(NOW + 20);
    uploaded(P2, 'bob');
    await set(P2, NOW + 5, 'bob');

    await expect(set(P1, NOW + 10)).rejects.toThrow('PHOTO_NOT_FOUND');
  });

  it('keeps the photo that is there when it refuses one that never arrived', async () => {
    uploaded(P1);
    await set(P1);

    await expect(set(P2, NOW + 1)).rejects.toThrow('PHOTO_NOT_FOUND');
    expect(await photo()).toBe(P1);
    expect(inBucket()).toEqual([kept(P1)]);
  });

  it('leaves a photo that someone else put there later, and deletes this one', async () => {
    vi.setSystemTime(NOW + 10);
    uploaded(P2, 'bob');
    await set(P2, NOW + 5, 'bob');
    uploaded(P1);

    expect(await set(P1, NOW)).toMatchObject({ photo: { value: P2 } });
    expect(inBucket()).toEqual([kept(P2)]);
  });

  it('does not take off a photo that was put there later', async () => {
    uploaded(P1);
    await set(P1);

    await set(null, NOW - 1);
    expect(await photo()).toBe(P1);
    expect(inBucket()).toEqual([kept(P1)]);
  });

  it.each([
    ['was never uploaded', P1],
    ['cannot be an id', '../x'],
  ])('refuses a photo that %s', async (_, id) => {
    await expect(set(id)).rejects.toThrow('PHOTO_NOT_FOUND');
    expect(await photo()).toBeUndefined();
  });

  it("refuses someone else's upload", async () => {
    uploaded(P1, 'bob');

    await expect(set(P1)).rejects.toThrow('PHOTO_NOT_FOUND');
    expect(inBucket()).toEqual([`uploads/bob/${P1}`]);
  });

  it('is only for someone on the list', async () => {
    uploaded(P1, 'eve');

    await expect(set(P1, NOW, 'eve')).rejects.toThrow('LIST_NOT_FOUND');
    expect(inBucket()).toEqual([`uploads/eve/${P1}`]);
  });

  it('refuses a time that is not one', async () => {
    await expect(set(null, Number.NaN)).rejects.toThrow('TIME_INVALID');
  });

  it('keeps no photo for an item that has gone', async () => {
    uploaded(P1);
    await deleteItem(db, 'ann', { listId: LIST, itemId: MILK });

    await expect(set(P1)).rejects.toThrow('ITEM_DELETED');
    expect(inBucket()).toEqual([]);
    await expect(set(null, NOW, 'ann', { itemId: 'a#b' })).rejects.toThrow('ITEM_DELETED');
  });

  it('keeps the upload for another try if something goes wrong', async () => {
    uploaded(P1);
    db.fail = (command) => command.constructor.name === 'PutCommand';

    await expect(set(P1)).rejects.toThrow('DynamoDB is down');
    expect(inBucket()).toContain(`uploads/ann/${P1}`);
  });

  it('is done even if the old photo could not be deleted', async () => {
    const log = vi.spyOn(console, 'error').mockReturnValue();
    uploaded(P1);
    await set(P1);
    photos.down = true;

    expect(await set(null, NOW + 1)).toMatchObject({ photo: { value: null } });
    expect(log).toHaveBeenCalled();
  });

  it('leaves the rest of the item alone', async () => {
    uploaded(P1);
    await set(P1);

    expect(db.get(itemKey(LIST, MILK))).toMatchObject({ fields: { name: { value: 'Milk' } } });
  });
});
