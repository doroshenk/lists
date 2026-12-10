import { describe, expect, it } from 'vitest';
import { type ItemState, applyEdit, mergeItem, mergeItems, sanitizeItem } from './merge';

const stamp = (at: number, by = 'alex') => ({ at, by });

const base: ItemState = {
  id: 'item-1',
  created: stamp(100, 'john'),
  deleted: false,
  fields: {
    name: { value: 'Milk', stamp: stamp(100, 'john') },
    starred: { value: false, stamp: stamp(100, 'john') },
    checked: { value: false, stamp: stamp(100, 'john') },
  },
};

describe('mergeItem: the conflict table in docs/plan.md', () => {
  it('two people edit the same field: the later edit wins, by device time', () => {
    const john = applyEdit(base, { name: 'Oat milk' }, stamp(200, 'john'));
    const alex = applyEdit(base, { name: 'Whole milk' }, stamp(300, 'alex'));

    expect(mergeItem(john, alex).fields.name?.value).toBe('Whole milk');
    expect(mergeItem(alex, john).fields.name?.value).toBe('Whole milk');
  });

  it('two people edit different fields: both are kept', () => {
    const john = applyEdit(base, { quantity: '2 gallons' }, stamp(200, 'john'));
    const alex = applyEdit(base, { note: 'the organic one' }, stamp(150, 'alex'));
    const merged = mergeItem(john, alex);

    expect(merged.fields.quantity?.value).toBe('2 gallons');
    expect(merged.fields.note?.value).toBe('the organic one');
  });

  it('one checks it off while the other edits: it stays checked and the edit is kept', () => {
    const shopper = applyEdit(base, { checked: true }, stamp(200, 'john'));
    const editor = applyEdit(base, { quantity: '2' }, stamp(300, 'alex'));
    const merged = mergeItem(shopper, editor);

    expect(merged.fields.checked).toEqual({ value: true, stamp: stamp(200, 'john') });
    expect(merged.fields.quantity?.value).toBe('2');
  });

  it('one deletes while the other edits: the delete wins, even if the edit came later', () => {
    const deleter = { ...base, deleted: true };
    const editor = applyEdit(base, { name: 'Soy milk' }, stamp(900, 'alex'));

    expect(mergeItem(deleter, editor).deleted).toBe(true);
    expect(mergeItem(editor, deleter).deleted).toBe(true);
  });

  it('keeps nothing but the tombstone once deleted', () => {
    expect(mergeItem({ ...base, deleted: true }, base).fields).toEqual({});
  });

  it('star against unstar: the last change wins', () => {
    const starrer = applyEdit(base, { starred: true }, stamp(200, 'john'));
    const unstarrer = applyEdit(starrer, { starred: false }, stamp(250, 'alex'));

    expect(mergeItem(starrer, unstarrer).fields.starred?.value).toBe(false);
  });

  it('breaks a tie in time by who made the edit, so every device agrees', () => {
    const a = applyEdit(base, { name: 'A' }, stamp(200, 'alex'));
    const b = applyEdit(base, { name: 'B' }, stamp(200, 'john'));

    expect(mergeItem(a, b).fields.name?.value).toBe('B');
    expect(mergeItem(b, a).fields.name?.value).toBe('B');
  });

  it('still agrees if two edits share a time and an author but differ', () => {
    const a = applyEdit(base, { note: 'x' }, stamp(200));
    const b = applyEdit(base, { note: 'y' }, stamp(200));

    expect(mergeItem(a, b)).toEqual(mergeItem(b, a));
  });

  it('keeps the earliest creation record', () => {
    const later = { ...base, created: stamp(500, 'alex') };

    expect(mergeItem(later, base).created).toEqual(stamp(100, 'john'));
    expect(mergeItem(base, later).created).toEqual(stamp(100, 'john'));
  });

  it('refuses to merge a malformed item', () => {
    expect(() => mergeItem(base, null as unknown as ItemState)).toThrow(/malformed/);
  });

  it('refuses to merge two different items', () => {
    expect(() => mergeItem(base, { ...base, id: 'item-2' })).toThrow(/different items/);
  });
});

describe('mergeItem: any order gives the same result', () => {
  const edits = [
    applyEdit(base, { name: 'Oat milk', starred: true }, stamp(200, 'john')),
    applyEdit(base, { checked: true }, stamp(250, 'alex')),
    applyEdit(base, { name: 'Soy milk', note: 'unsweetened' }, stamp(300, 'alex')),
    applyEdit(base, { starred: false, quantity: '1' }, stamp(275, 'john')),
    { ...base, deleted: true, fields: {} },
  ];

  it('is commutative', () => {
    for (const a of edits) for (const b of edits) expect(mergeItem(a, b)).toEqual(mergeItem(b, a));
  });

  it('is associative', () => {
    for (const a of edits)
      for (const b of edits)
        for (const c of edits)
          expect(mergeItem(mergeItem(a, b), c)).toEqual(mergeItem(a, mergeItem(b, c)));
  });

  it('is idempotent', () => {
    for (const a of edits) expect(mergeItem(a, a)).toEqual(a);
  });
});

describe('mergeItem: data from other devices is untrusted', () => {
  const incoming = (fields: Record<string, unknown>) =>
    JSON.parse(JSON.stringify({ ...base, fields })) as ItemState;

  it('ignores a __proto__ field instead of changing the merged object', () => {
    const hostile = JSON.parse(
      '{"id":"item-1","created":{"at":100,"by":"john"},"deleted":false,"fields":{"__proto__":{"value":{"polluted":true},"stamp":{"at":999,"by":"x"}}}}',
    ) as ItemState;
    const merged = mergeItem(base, hostile);

    expect(Object.getPrototypeOf(merged.fields)).toBe(Object.prototype);
    expect(merged.fields).toEqual(base.fields);
  });

  it('ignores fields that are not item fields', () => {
    const merged = mergeItem(base, incoming({ price: { value: 3, stamp: stamp(999) } }));

    expect(merged.fields).not.toHaveProperty('price');
  });

  it.each([
    ['name', 42],
    ['quantity', null],
    ['note', false],
    ['photo', 7],
    ['starred', 'yes'],
    ['checked', 1],
  ])('ignores a %s with the wrong type (%j)', (name, value) => {
    const merged = mergeItem(base, incoming({ [name]: { value, stamp: stamp(999) } }));

    expect(merged.fields).toEqual(base.fields);
  });

  it.each([{ at: 'soon', by: 'alex' }, { at: Infinity, by: 'alex' }, { at: 999, by: 7 }, null])(
    'ignores a field with a malformed stamp (%j)',
    (badStamp) => {
      const merged = mergeItem(base, incoming({ name: { value: 'Cheese', stamp: badStamp } }));

      expect(merged.fields.name?.value).toBe('Milk');
    },
  );

  it('accepts a photo being removed', () => {
    const merged = mergeItem(base, incoming({ photo: { value: null, stamp: stamp(999) } }));

    expect(merged.fields.photo?.value).toBeNull();
  });
});

describe('applyEdit', () => {
  it('stamps each changed field and leaves the others alone', () => {
    const edited = applyEdit(base, { quantity: '2' }, stamp(200));

    expect(edited.fields.quantity).toEqual({ value: '2', stamp: stamp(200) });
    expect(edited.fields.name).toEqual(base.fields.name);
  });

  it('does not let an older edit overwrite a newer value', () => {
    const newer = applyEdit(base, { name: 'Oat milk' }, stamp(300));

    expect(applyEdit(newer, { name: 'Soy milk' }, stamp(200)).fields.name?.value).toBe('Oat milk');
  });

  it('cannot bring a deleted item back', () => {
    expect(applyEdit({ ...base, deleted: true }, { name: 'x' }, stamp(999)).deleted).toBe(true);
  });

  it('ignores fields an edit leaves undefined', () => {
    expect(applyEdit(base, { note: undefined }, stamp(200)).fields).not.toHaveProperty('note');
  });
});

describe('sanitizeItem', () => {
  it('keeps a well-formed item as it is', () => {
    expect(sanitizeItem(base)).toEqual(base);
  });

  it('drops fields that are not item fields', () => {
    const dirty = { ...base, fields: { ...base.fields, price: { value: 3, stamp: stamp(1) } } };

    expect(sanitizeItem(dirty)).toEqual(base);
  });

  it('keeps a tombstone and drops its fields', () => {
    expect(sanitizeItem({ ...base, deleted: true })).toEqual({
      ...base,
      deleted: true,
      fields: {},
    });
  });

  it.each([
    null,
    'item',
    { ...base, id: 42 },
    { ...base, created: { at: Number.NaN, by: 'john' } },
    { ...base, created: { at: 1, by: 3 } },
    { ...base, fields: null },
    { ...base, deleted: 'yes' },
    { ...base, deleted: 'true' },
    { ...base, deleted: 1 },
    { ...base, deleted: null },
    { id: base.id, created: base.created, fields: base.fields },
  ])('rejects an item it cannot trust (%j)', (bad) => {
    expect(sanitizeItem(bad)).toBeNull();
  });
});

describe('mergeItems', () => {
  it('keeps both when two people add an item with the same name', () => {
    const mine = { ...base, id: 'mine' };
    const theirs = { ...base, id: 'theirs' };

    expect(mergeItems([mine], [theirs]).items.map((i) => i.id)).toEqual(['mine', 'theirs']);
  });

  it('merges items that appear on both sides', () => {
    const local = applyEdit(base, { note: 'local' }, stamp(200));
    const remote = applyEdit(base, { quantity: 'remote' }, stamp(200));
    const [merged] = mergeItems([local], [remote]).items;

    expect(merged?.fields.note?.value).toBe('local');
    expect(merged?.fields.quantity?.value).toBe('remote');
  });

  it('gives the same items in the same order whichever side is local', () => {
    const local = [
      { ...base, id: 'b' },
      applyEdit({ ...base, id: 'c' }, { note: 'x' }, stamp(200)),
    ];
    const remote = [
      { ...base, id: 'a' },
      applyEdit({ ...base, id: 'c' }, { note: 'y' }, stamp(300)),
    ];

    expect(mergeItems(local, remote)).toEqual(mergeItems(remote, local));
    expect(mergeItems(local, remote).items.map((i) => i.id)).toEqual(['a', 'b', 'c']);
  });

  it('cleans items it can, and reports the ones it cannot trust instead of dropping them silently', () => {
    const dirty = {
      ...base,
      id: 'dirty',
      fields: { ...base.fields, extra: { value: 1, stamp: stamp(1) } },
    };
    const broken = { ...base, id: 'broken', created: null };
    const result = mergeItems([broken] as unknown as ItemState[], [dirty]);

    expect(result.items).toEqual([{ ...base, id: 'dirty' }]);
    expect(result.rejected).toEqual([broken]);
  });

  it('gives the same result as merging with an empty list', () => {
    const items = [applyEdit(base, { note: 'x' }, stamp(200))];

    expect(mergeItems(items, [])).toEqual(mergeItems([], items));
  });
});
