import { vi } from 'vitest';
import { ApiProblem } from '../api/graphql';
import type { PhotosClient } from './photos';

/** A photos client for tests that has no photos, and takes every upload. */
export function fakePhotos(parts: Partial<PhotosClient> = {}): PhotosClient {
  return {
    prepare: vi.fn<PhotosClient['prepare']>((file) => Promise.resolve(file)),
    upload: vi.fn<PhotosClient['upload']>(() => Promise.resolve('p1')),
    set: vi.fn<PhotosClient['set']>(() => Promise.reject(new ApiProblem('ITEM_DELETED'))),
    urls: vi.fn<PhotosClient['urls']>(() => Promise.resolve(new Map())),
    ...parts,
  };
}
