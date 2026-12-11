import { describe, expect, it } from 'vitest';
import { fakeItem } from '../items/fake-items';
import { photoOf, type Item, type ItemChanges } from '../items/items';
import type { Change } from '../store/store';
import { withPending } from './pending';

const ME = { id: 'u1', displayName: 'John' };
const EGGS = fakeItem('Eggs', { quantity: '6' });
const NOW = Date.now();

const after = (items: Item[], ...changes: Change[]) => withPending(items, changes, ME);
const edit = (changes: ItemChanges, at = NOW): Change => ({
  kind: 'edit',
  listId: 'l1',
  itemId: EGGS.id,
  changes,
  at,
});
const add: Change = { kind: 'add', listId: 'l1', itemId: 'milk', name: 'Milk', at: 5 };

describe('what is shown while changes wait to be sent', () => {
  it('is what the API said, when none are waiting', () => {
    expect(after([EGGS])).toEqual([EGGS]);
  });

  it('has an item added here, as not synced yet', () => {
    expect(after([EGGS], add)).toEqual([
      EGGS,
      {
        id: 'milk',
        created: { at: 5, by: 'u1' },
        name: { value: 'Milk', stamp: { at: 5, by: 'u1' } },
        quantity: null,
        note: null,
        starred: null,
        checked: null,
        photo: null,
        addedByName: 'John',
        checkedByName: null,
        unsynced: true,
      },
    ]);
  });

  it('has that item once if the API has heard of it after all', () => {
    const milk = { ...fakeItem('Milk'), id: 'milk' };

    expect(after([milk], add)).toEqual([milk]);
  });

  describe('when it is a photo', () => {
    const photo = new TextEncoder().encode('a photo').buffer;
    const put = (photo: ArrayBuffer | null, at = NOW): Change => ({
      kind: 'photo',
      listId: 'l1',
      itemId: EGGS.id,
      photo,
      at,
    });
    const old = { ...EGGS, photo: { value: 'p1', stamp: { at: NOW, by: 'u2' } } };

    it('has the photo, or that there is none now', async () => {
      const shown = photoOf(after([EGGS], put(photo))[0] ?? EGGS) as Blob;
      expect(await shown.text()).toBe('a photo');
      expect(shown.type).toBe('image/jpeg');
      expect(photoOf(after([old], put(null))[0] ?? old)).toBeNull();
      expect(photoOf(after([old], put(null), put(photo))[0] ?? old)).toEqual(shown);
    });

    it('has the one that was there, if that was put there later', () => {
      expect(photoOf(after([old], put(photo, NOW - 1))[0] ?? EGGS)).toBe('p1');
    });

    it('is on no other item', () => {
      const milk = fakeItem('Milk');
      expect(after([milk], put(photo))).toEqual([milk]);
    });
  });

  it('has the fields changed here, and the rest as they were', () => {
    const [eggs] = after([EGGS], edit({ name: 'Brown eggs', note: 'big', starred: true }));
    const stamp = { at: NOW, by: 'u1' };

    expect(eggs).toEqual({
      ...EGGS,
      name: { value: 'Brown eggs', stamp },
      note: { value: 'big', stamp },
      starred: { value: true, stamp },
    });
  });

  it('says who checked an item off here, and no longer does when it is unchecked', () => {
    const [checked] = after([EGGS], edit({ checked: true }));
    expect(checked?.checkedByName).toBe('John');
    const [unchecked] = after([EGGS], edit({ checked: true }), edit({ checked: false }));

    expect(unchecked?.checked?.value).toBe(false);
    expect(unchecked?.checkedByName).toBeNull();
  });

  it('keeps what someone else has changed since', () => {
    const [eggs] = after([EGGS], edit({ name: 'Old', quantity: '12' }, NOW - 60 * 60_000));
    expect(eggs).toEqual(EGGS);
    const checked = fakeItem('Eggs', { checked: 1 });

    expect(after([checked], edit({ checked: false }, NOW - 60 * 60_000))).toEqual([checked]);
  });

  it('has no item that was deleted, whatever is done to it', () => {
    const remove: Change = { kind: 'remove', listId: 'l1', itemId: EGGS.id };

    expect(after([EGGS], remove)).toEqual([]);
    expect(after([EGGS], remove, edit({ name: 'Back?' }))).toEqual([]);
  });

  it('has no cleared items, except those unchecked since', () => {
    const clear: Change = { kind: 'clear', listId: 'l1', itemIds: ['id-Eggs', 'id-Ham'] };
    const eggs = fakeItem('Eggs', { checked: 1 });

    expect(after([eggs, fakeItem('Ham'), fakeItem('Jam', { checked: 1 })], clear)).toEqual(
      [fakeItem('Ham'), fakeItem('Jam', { checked: 1 })].map(
        (item) => expect.objectContaining({ id: item.id }) as unknown,
      ),
    );
  });
});
