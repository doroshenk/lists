import { describe, expect, it } from 'vitest';
import { adminPhotos, type Account, type Directory } from './admin';
import { adminLog } from './admin-log';
import { FakeDb } from './fake-db';
import { FakePhotos } from './fake-photos';

const NOW = Date.UTC(2030, 0, 10, 12);
const later = Math.floor(NOW / 1000) + 3600;
const gone = Math.floor(NOW / 1000) - 1;

const sam: Account = {
  username: 'name-sam',
  id: 'sam',
  email: 'sam@example.com',
  createdAt: 0,
  google: false,
  enabled: true,
};
const directory: Directory = {
  accounts: () => Promise.resolve([sam]),
  signIns: () => Promise.resolve([]),
  forgetSignIns: () => Promise.resolve(),
  block: () => Promise.resolve(),
  unblock: () => Promise.resolve(),
};

const withPhoto = (list: string, id: string, photo: string, by: string, more: object = {}) => ({
  pk: `LIST#${list}`,
  sk: `ITEM#${id}`,
  created: { at: 1, by: 'someone' },
  deleted: false,
  fields: { photo: { value: photo, stamp: { at: 2, by } } },
  ...more,
});

describe('adminPhotos', () => {
  it('links to every photo the person put on an item, and nothing else about it', async () => {
    const db = new FakeDb();
    db.put(
      withPhoto('l1', 'i1', 'p1', 'sam'),
      withPhoto('l2', 'i2', 'p2', 'sam'),
      withPhoto('l1', 'i3', 'p3', 'alex'),
      withPhoto('l1', 'i4', 'p4', 'sam', { deleted: true }),
      withPhoto('l1', 'i5', 'p5', 'sam', { expiresAt: gone }),
      withPhoto('l1', 'i6', 'p6', 'sam', { expiresAt: later }),
      {
        pk: 'LIST#l1',
        sk: 'ITEM#i7',
        created: { at: 1, by: 'sam' },
        deleted: false,
        fields: { photo: { value: null, stamp: { at: 2, by: 'sam' } } },
      },
    );

    const found = await adminPhotos(db, new FakePhotos(), directory, 'sam', NOW);

    expect(found.email).toBe('sam@example.com');
    expect(found.photos.sort((a, b) => a.photoId.localeCompare(b.photoId))).toEqual([
      { photoId: 'p1', url: 'https://bucket.test/photos/l1/i1/p1' },
      { photoId: 'p2', url: 'https://bucket.test/photos/l2/i2/p2' },
      { photoId: 'p6', url: 'https://bucket.test/photos/l1/i6/p6' },
    ]);
  });

  it('notes in the admin log whose photos were looked at, and when', async () => {
    const db = new FakeDb();

    await adminPhotos(db, new FakePhotos(), directory, 'sam', NOW);

    expect(await adminLog(db, NOW)).toEqual([
      { at: NOW, action: 'Viewed photos', email: 'sam@example.com' },
    ]);
  });

  it('refuses someone who has no account, and notes nothing', async () => {
    const db = new FakeDb();

    await expect(adminPhotos(db, new FakePhotos(), directory, 'nobody', NOW)).rejects.toThrow(
      'PERSON_NOT_FOUND',
    );
    expect(await adminLog(db, NOW)).toEqual([]);
  });
});
