import { expect, it } from 'vitest';

it('fails on purpose to prove a failing PR cannot merge', () => {
  expect(1).toBe(2);
});
