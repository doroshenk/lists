import { beforeEach, describe, expect, it, vi } from 'vitest';
import { amplifyPhotos } from './amplify-photos';

const graphql = vi.hoisted(() => vi.fn());
vi.mock('../api/graphql', async (original) => ({ ...(await original<object>()), graphql }));
vi.mock('aws-amplify/api', () => ({ generateClient: vi.fn() }));
const fetched = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('fetch', fetched);
});

const PHOTO = new Blob(['a photo'], { type: 'image/jpeg' });

describe('uploading a photo', () => {
  beforeEach(() => {
    graphql.mockResolvedValue({
      startPhotoUpload: {
        id: 'p1',
        url: 'https://photos.example.com/',
        fields: [{ name: 'key', value: 'uploads/me/p1' }],
      },
    });
  });

  it('sends it as a form, with the photo last', async () => {
    fetched.mockResolvedValue(new Response(null, { status: 204 }));

    expect(await amplifyPhotos.upload('l1', PHOTO)).toBe('p1');
    expect(graphql).toHaveBeenCalledWith(expect.stringContaining('startPhotoUpload('), {
      listId: 'l1',
    });
    const [url, init] = fetched.mock.calls[0] ?? [];
    expect(url).toBe('https://photos.example.com/');
    expect(init?.method).toBe('POST');
    // S3 pays no attention to anything after the file.
    const form = init?.body as FormData;
    expect([...form.keys()]).toEqual(['key', 'file']);
    expect(form.get('key')).toBe('uploads/me/p1');
    expect(await (form.get('file') as File).text()).toBe('a photo');
  });

  it('can be tried again if there is no signal', async () => {
    fetched.mockRejectedValue(new TypeError('Failed to fetch'));

    await expect(amplifyPhotos.upload('l1', PHOTO)).rejects.toMatchObject({ code: 'OFFLINE' });
  });

  it('fails if it is refused', async () => {
    fetched.mockResolvedValue(new Response(null, { status: 403 }));

    await expect(amplifyPhotos.upload('l1', PHOTO)).rejects.toMatchObject({
      code: 'SOMETHING_WENT_WRONG',
    });
  });
});

describe("an item's photo", () => {
  it.each(['p1', null])('can be set to %s', async (photoId) => {
    graphql.mockResolvedValue({ setItemPhoto: { id: 'i1' } });

    expect(await amplifyPhotos.set('l1', 'i1', photoId, 5)).toEqual({ id: 'i1' });
    expect(graphql).toHaveBeenCalledWith(expect.stringContaining('setItemPhoto('), {
      listId: 'l1',
      itemId: 'i1',
      photoId,
      at: 5,
    });
  });
});

describe('links to photos', () => {
  it('are found by the id of the photo', async () => {
    graphql.mockResolvedValue({ photoUrls: [{ photoId: 'p1', url: 'https://photos/p1' }] });

    expect(await amplifyPhotos.urls('l1')).toEqual(new Map([['p1', 'https://photos/p1']]));
    expect(graphql).toHaveBeenCalledWith(expect.stringContaining('photoUrls('), { listId: 'l1' });
  });
});
