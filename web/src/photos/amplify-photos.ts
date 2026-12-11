import { ApiProblem, graphql } from '../api/graphql';
import { ITEM_FIELDS } from '../items/amplify-items';
import type { Item } from '../items/items';
import { browserCodec } from './browser-codec';
import { compressPhoto } from './compress';
import type { PhotosClient } from './photos';

interface Upload {
  id: string;
  url: string;
  fields: { name: string; value: string }[];
}

/** Photos, through the API and straight to the bucket they are kept in. */
export const amplifyPhotos: PhotosClient = {
  prepare: (picture) => compressPhoto(picture, browserCodec()),

  async upload(listId, photo) {
    const { startPhotoUpload } = await graphql<{ startPhotoUpload: Upload }>(
      `
        mutation StartPhotoUpload($listId: ID!) {
          startPhotoUpload(listId: $listId) {
            id
            url
            fields {
              name
              value
            }
          }
        }
      `,
      { listId },
    );
    const { id, url, fields } = startPhotoUpload;
    const form = new FormData();
    for (const { name, value } of fields) form.append(name, value);
    // Last, because the bucket pays no attention to anything after it.
    form.append('file', photo);

    const response = await fetch(url, { method: 'POST', body: form }).catch((error: unknown) => {
      throw new ApiProblem('OFFLINE', { cause: error });
    });
    if (!response.ok) throw new ApiProblem('SOMETHING_WENT_WRONG');
    return id;
  },

  async set(listId, itemId, photoId, at) {
    const { setItemPhoto } = await graphql<{ setItemPhoto: Item }>(
      `
        mutation SetItemPhoto($listId: ID!, $itemId: ID!, $photoId: ID, $at: Float!) {
          setItemPhoto(listId: $listId, itemId: $itemId, photoId: $photoId, at: $at) { ${ITEM_FIELDS} }
        }
      `,
      { listId, itemId, photoId, at },
    );
    return setItemPhoto;
  },

  async urls(listId) {
    const { photoUrls } = await graphql<{ photoUrls: { photoId: string; url: string }[] }>(
      `
        query PhotoUrls($listId: ID!) {
          photoUrls(listId: $listId) {
            photoId
            url
          }
        }
      `,
      { listId },
    );
    return new Map(photoUrls.map(({ photoId, url }) => [photoId, url]));
  },
};
