import { describe, expect, it } from 'vitest';
import { age, arrange, findActive, whenText } from './arrange';
import { fakeItem } from './fake-items';

const names = (items: { name: { value: string } | null }[]) => items.map(({ name }) => name?.value);

describe('arrange', () => {
  it('puts starred items first, newest starred first', () => {
    const { starred, others } = arrange([
      fakeItem('Eggs', { ago: 1, starred: 20 }),
      fakeItem('Milk', { ago: 2 }),
      fakeItem('Bread', { ago: 60, starred: 10 }),
    ]);

    expect(names(starred)).toEqual(['Bread', 'Eggs']);
    expect(names(others)).toEqual(['Milk']);
  });

  it('puts the rest newest first', () => {
    const { others } = arrange([
      fakeItem('Old', { ago: 9 }),
      fakeItem('New', { ago: 1 }),
      fakeItem('Middle', { ago: 5 }),
    ]);

    expect(names(others)).toEqual(['New', 'Middle', 'Old']);
  });

  it('puts checked items apart, starred or not, latest checked first', () => {
    const { starred, others, checked } = arrange([
      fakeItem('Eggs', { checked: 9, starred: 1 }),
      fakeItem('Milk', { checked: 3 }),
    ]);

    expect(names(checked)).toEqual(['Milk', 'Eggs']);
    expect([...starred, ...others]).toEqual([]);
  });

  it('treats an item unstarred or unchecked as if it never was', () => {
    const off = { value: false, stamp: { at: 1, by: 'u' } };
    const { others } = arrange([{ ...fakeItem('Eggs'), starred: off, checked: off }]);

    expect(names(others)).toEqual(['Eggs']);
  });

  it('gives the same order whatever order things come in', () => {
    const created = { at: 1, by: 'u' };
    const two = [fakeItem('A'), fakeItem('B')].map((item) => ({ ...item, created }));

    expect(arrange(two)).toEqual(arrange([...two].reverse()));
  });
});

describe('findActive', () => {
  const items = [fakeItem('Oat Milk'), fakeItem('Eggs', { checked: 1 })];

  it.each(['oat milk', '  OAT MILK '])('finds an item with the name %j', (name) => {
    expect(findActive(items, name)?.name?.value).toBe('Oat Milk');
  });

  it.each(['milk', '', 'eggs'])('does not find one for %j', (name) => {
    expect(findActive(items, name)).toBeUndefined();
  });
});

describe('age', () => {
  const MINUTE = 60_000;

  it.each([
    [-5 * MINUTE, 'just now'],
    [0.9 * MINUTE, 'just now'],
    [5 * MINUTE, '5m'],
    [59.9 * MINUTE, '59m'],
    [60 * MINUTE, '1h'],
    [23.9 * 60 * MINUTE, '23h'],
    [50 * 60 * MINUTE, '2d'],
  ])('of %d ms is %s', (ms, text) => {
    expect(age(1_000_000_000, 1_000_000_000 + ms)).toBe(text);
  });
});

describe('whenText', () => {
  const now = new Date(2026, 11, 11, 15, 0);

  it.each([
    [new Date(2026, 11, 11, 9, 41), 'Today, 9:41 AM'],
    [new Date(2026, 11, 10, 23, 5), 'Yesterday, 11:05 PM'],
    [new Date(2026, 11, 9, 9, 0), 'Dec 9, 9:00 AM'],
    [new Date(2025, 11, 11, 9, 0), 'Dec 11, 2025, 9:00 AM'],
  ])('says when %s was', (then, text) => {
    expect(whenText(then.getTime(), now).replace(/\u202f/g, ' ')).toBe(text);
  });
});
