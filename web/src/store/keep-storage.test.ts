import { expect, it, vi } from 'vitest';
import { keepStorage } from './keep-storage';

it('asks the browser not to clear what is kept on the phone', async () => {
  const persist = vi.fn(() => Promise.resolve(true));
  await keepStorage({ persisted: () => Promise.resolve(false), persist });

  expect(persist).toHaveBeenCalledOnce();
});

it('does not ask again once it has agreed', async () => {
  const persist = vi.fn(() => Promise.resolve(true));
  await keepStorage({ persisted: () => Promise.resolve(true), persist });

  expect(persist).not.toHaveBeenCalled();
});

it.each([
  ['cannot be asked', undefined],
  [
    'fails',
    { persisted: () => Promise.reject(new Error('failed')), persist: () => Promise.resolve(true) },
  ],
])('carries on when the browser %s', async (_, storage) => {
  await expect(keepStorage(storage)).resolves.toBeUndefined();
});
