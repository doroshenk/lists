// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiProblem } from '../api/graphql';
import { fakeLists, GROCERIES } from '../lists/fake-lists';
import { fakeLive } from '../live/fake-live';
import { fakePhotos } from '../photos/fake-photos';
import type { PhotosClient } from '../photos/photos';
import { emptyPhone, WithSync } from '../sync/with-sync';
import { fakeItem, fakeItems } from './fake-items';
import type { Item } from './items';
import { LIST_PATH, ListScreen } from './ListScreen';

beforeEach(() => {
  // jsdom has neither.
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  let made = 0;
  URL.createObjectURL = () => `blob:${String((made += 1))}`;
  URL.revokeObjectURL = vi.fn();
});
afterEach(async () => {
  cleanup();
  vi.useRealTimers();
  await emptyPhone();
});

const LIST = `/lists/${GROCERIES.id}`;
const stamp = { at: 5, by: 'u2' };
const MILK: Item = { ...fakeItem('Milk'), photo: { value: 'p1', stamp } };
const EGGS = fakeItem('Eggs');
const LINK = 'https://photos.example.com/p1';
const FILE = new File(['a picture'], 'milk.png', { type: 'image/png' });
const urls = () => Promise.resolve(new Map([['p1', LINK]]));

const open = async (items: Item[], parts: Partial<PhotosClient> = {}, path = LIST) => {
  const photos = fakePhotos({ urls: vi.fn(urls), ...parts });
  const client = fakeItems(items);
  const lists = fakeLists();
  const live = fakeLive();
  render(
    <MemoryRouter initialEntries={[path]}>
      <WithSync lists={lists} items={client} photos={photos}>
        <Routes>
          <Route path={LIST_PATH} element={<ListScreen live={live} />} />
        </Routes>
      </WithSync>
    </MemoryRouter>,
  );
  await waitFor(() => {
    expect(screen.getByRole('main')).toHaveAttribute('aria-busy', 'false');
  });
  return { photos, client };
};
const openItem = (item: Item, parts: Partial<PhotosClient> = {}) =>
  open([item], parts, `${LIST}/items/${item.id}`);
const press = (name: string) => userEvent.click(screen.getByRole('button', { name }));
const button = (name: string) => screen.queryByRole('button', { name });
/** The address of the picture on a button. */
const pictureOn = (name: string) => button(name)?.querySelector('img')?.getAttribute('src') ?? null;
const choose = (label: string) => userEvent.upload(screen.getByLabelText(label), FILE);

describe('a photo on the list', () => {
  it('is a small picture beside its item', async () => {
    await open([MILK, EGGS]);

    await waitFor(() => {
      expect(pictureOn('View photo of Milk')).toBe(LINK);
    });
    expect(button('View photo of Eggs')).toBeNull();
  });

  it('fills the screen when tapped, until it is closed', async () => {
    await open([MILK]);
    await waitFor(() => {
      expect(pictureOn('View photo of Milk')).toBe(LINK);
    });
    await press('View photo of Milk');

    const viewer = screen.getByRole('dialog', { name: 'Photo of Milk' });
    expect(viewer.querySelector('img')).toHaveAttribute('src', LINK);
    await press('Close');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('is left as a space if there is no signal', async () => {
    const offline = () => Promise.reject(new ApiProblem('OFFLINE'));
    await open([MILK], { urls: offline });

    expect(button('View photo of Milk')).toBeInTheDocument();
    expect(pictureOn('View photo of Milk')).toBeNull();
  });

  it('asks for no links on a list with no photos', async () => {
    const { photos } = await open([EGGS]);

    expect(photos.urls).not.toHaveBeenCalled();
  });

  it('gets a new link once the old one has stopped working', async () => {
    const { photos } = await open([MILK]);
    await waitFor(() => {
      expect(pictureOn('View photo of Milk')).toBe(LINK);
    });
    const picture = () => button('View photo of Milk')?.querySelector('img') as HTMLElement;

    // A picture that will not load straight away never will.
    fireEvent.error(picture());
    expect(photos.urls).toHaveBeenCalledTimes(1);

    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 16 * 60_000 });
    vi.mocked(photos.urls).mockResolvedValue(new Map([['p1', `${LINK}?again`]]));
    await act(async () => {
      fireEvent.error(picture());
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(pictureOn('View photo of Milk')).toBe(`${LINK}?again`);
    });
  });
});

describe("an item's photo", () => {
  it('is put on it when they are done, however it was taken', async () => {
    const { photos } = await openItem(EGGS);
    expect(screen.getByLabelText('Take photo')).toHaveAttribute('capture', 'environment');
    expect(screen.getByLabelText('Choose photo')).not.toHaveAttribute('capture');
    await choose('Choose photo');

    await waitFor(() => {
      expect(pictureOn('View photo of Eggs')).toMatch(/^blob:/);
    });
    expect(photos.prepare).toHaveBeenCalledWith(FILE);
    expect(photos.upload).not.toHaveBeenCalled();
    await press('Done');
    await waitFor(() => {
      expect(photos.set).toHaveBeenCalledWith(
        GROCERIES.id,
        EGGS.id,
        'p1',
        expect.closeTo(Date.now(), -4),
      );
    });
  });

  it('shows on the list at once', async () => {
    await openItem(EGGS, { upload: () => new Promise(() => undefined) });
    await choose('Take photo');
    await waitFor(() => {
      expect(button('View photo of Eggs')).toBeInTheDocument();
    });
    await press('Done');

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1, name: 'Groceries' })).toBeInTheDocument();
      expect(pictureOn('View photo of Eggs')).toMatch(/^blob:/);
    });
  });

  it('is not put on it if they cancel', async () => {
    const { photos } = await openItem(EGGS);
    await choose('Choose photo');
    await press('Cancel');

    expect(photos.upload).not.toHaveBeenCalled();
  });

  it('can be looked at, replaced and removed', async () => {
    const { photos } = await openItem(MILK);
    await waitFor(() => {
      expect(pictureOn('View photo of Milk')).toBe(LINK);
    });
    await press('View photo of Milk');
    expect(screen.getByRole('dialog', { name: 'Photo of Milk' })).toBeInTheDocument();
    await press('Close');

    await press('Replace photo');
    await choose('Choose photo');
    await waitFor(() => {
      expect(pictureOn('View photo of Milk')).toMatch(/^blob:/);
    });
    await press('Remove photo');
    expect(button('View photo of Milk')).toBeNull();
    expect(screen.getByLabelText('Take photo')).toBeInTheDocument();
    await press('Done');

    await waitFor(() => {
      expect(photos.set).toHaveBeenCalledWith(GROCERIES.id, MILK.id, null, expect.anything());
    });
    expect(photos.upload).not.toHaveBeenCalled();
  });

  it('that was chosen and removed again changes nothing', async () => {
    const { photos } = await openItem(EGGS);
    await choose('Choose photo');
    await waitFor(() => {
      expect(button('Remove photo')).toBeInTheDocument();
    });
    await press('Remove photo');
    await press('Done');

    expect(photos.set).not.toHaveBeenCalled();
  });

  it('is prepared before they can be done', async () => {
    let ready: (photo: Blob) => void = () => undefined;
    await openItem(EGGS, { prepare: () => new Promise((resolve) => (ready = resolve)) });
    await choose('Choose photo');

    expect(button('Done')).toBeDisabled();
    expect(screen.getByText('Preparing photo…')).toBeInTheDocument();
    await act(async () => {
      ready(FILE);
      await Promise.resolve();
    });
    expect(button('Done')).toBeEnabled();
  });

  it('says so if it cannot be used', async () => {
    await openItem(EGGS, {
      prepare: () => Promise.reject(new Error("This photo format isn't supported")),
    });
    await choose('Choose photo');

    expect(await screen.findByRole('alert')).toHaveTextContent("This photo format isn't supported");
    expect(button('View photo of Eggs')).toBeNull();
    expect(button('Done')).toBeEnabled();
  });

  it.each([
    ['TOO_MANY_UPLOADS', /too many photos/i],
    ['PHOTO_NOT_FOUND', /photo of Eggs could not be saved/],
    ['ITEM_DELETED', /Someone has deleted Eggs/],
  ])('says so if the API refuses it (%s)', async (code, text) => {
    await openItem(EGGS, { upload: () => Promise.reject(new ApiProblem(code)) });
    await choose('Choose photo');
    await waitFor(() => {
      expect(button('View photo of Eggs')).toBeInTheDocument();
    });
    await press('Done');

    expect(await screen.findByText(text)).toBeInTheDocument();
  });
});
