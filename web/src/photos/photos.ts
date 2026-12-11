import type { Item } from '../items/items';

/** A photo from its bytes, which are how the phone keeps it. */
export const jpeg = (bytes: ArrayBuffer): Blob => new Blob([bytes], { type: 'image/jpeg' });

/** The photos on people's lists. */
export interface PhotosClient {
  /**
   * Gets a picture ready to upload: smaller, a JPEG, and without where it was taken. If it
   * cannot, what it rejects with says why, in words for whoever chose it.
   */
  prepare: (picture: Blob) => Promise<Blob>;
  /** Gives back the photo's id. It is on no item yet. */
  upload: (listId: string, photo: Blob) => Promise<string>;
  /** Puts an uploaded photo on an item, or with null takes its photo off. `at` is as for an edit. */
  set: (listId: string, itemId: string, photoId: string | null, at: number) => Promise<Item>;
  /** A link to each photo on a list, by the photo's id. They work for 15 minutes. */
  urls: (listId: string) => Promise<Map<string, string>>;
}
