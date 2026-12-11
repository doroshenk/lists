// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ApiProblem } from '../api/graphql';
import { fakeItems } from '../items/fake-items';
import { fakeLists, GROCERIES } from '../lists/fake-lists';
import type { ListsClient } from '../lists/lists';
import { openStore } from '../store/store';
import { StatusPill } from './StatusPill';
import { emptyPhone, WithSync } from './with-sync';

afterEach(async () => {
  cleanup();
  await emptyPhone();
});

const offline = () => Promise.reject(new ApiProblem('OFFLINE'));
const open = (load: ListsClient['load']) => {
  render(
    <WithSync lists={fakeLists({ load })} items={fakeItems([], { add: offline })}>
      <StatusPill />
    </WithSync>,
  );
};
/** Leaves some items to be sent the next time it opens. */
const queue = async (...names: string[]) => {
  const store = openStore('u1');
  for (const name of names)
    await store.queue({ kind: 'add', listId: GROCERIES.id, itemId: name, name, at: 1 });
  store.close();
};

it('says when everything is synced', async () => {
  open(() => Promise.resolve([GROCERIES]));

  expect(await screen.findByText('Synced')).toBeInTheDocument();
});

it('says when it is syncing', async () => {
  open(() => new Promise(() => undefined));

  expect(await screen.findByText('Syncing')).toBeInTheDocument();
});

it('says when there is no signal', async () => {
  open(offline);

  expect(await screen.findByText('Offline')).toBeInTheDocument();
});

it.each([
  [['Eggs'], 'Offline · 1 change waiting'],
  [['Eggs', 'Milk'], 'Offline · 2 changes waiting'],
])('says how many changes wait for a signal', async (names, text) => {
  await queue(...names);
  open(offline);

  expect(await screen.findByText(text)).toBeInTheDocument();
});

it('notices that the signal has gone', async () => {
  open(() => Promise.resolve([GROCERIES]));
  await screen.findByText('Synced');
  act(() => {
    window.dispatchEvent(new Event('offline'));
  });

  expect(await screen.findByText('Offline')).toBeInTheDocument();
});

it('does not flicker when it syncs for only a moment', async () => {
  const load = vi.fn<ListsClient['load']>(() => Promise.resolve([GROCERIES]));
  open(load);
  await screen.findByText('Synced');
  const seen: string[] = [];
  const observer = new MutationObserver(() => seen.push(document.body.textContent));
  observer.observe(document.body, { childList: true, characterData: true, subtree: true });
  act(() => {
    window.dispatchEvent(new Event('online'));
  });
  await vi.waitFor(() => {
    expect(load).toHaveBeenCalledTimes(2);
  });
  await new Promise((resolve) => setTimeout(resolve, 100));
  observer.disconnect();

  expect(seen).toEqual([]);
});
