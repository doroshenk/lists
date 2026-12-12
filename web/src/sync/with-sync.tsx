import { Dexie } from 'dexie';
import type { ReactNode } from 'react';
import { ProfileContext } from '../first-run/profile-context';
import type { ItemsClient } from '../items/items';
import type { ListsClient } from '../lists/lists';
import { fakePhotos } from '../photos/fake-photos';
import type { PhotosClient } from '../photos/photos';
import { SyncGate } from './SyncGate';

interface WithSyncProps {
  lists: ListsClient;
  items: ItemsClient;
  photos?: PhotosClient;
  children: ReactNode;
}

const NO_PHOTOS = fakePhotos();

/** For tests: what a screen of the app has around it, for John. Tests import fake-indexeddb. */
export function WithSync({ lists, items, photos = NO_PHOTOS, children }: WithSyncProps) {
  return (
    <ProfileContext
      value={{
        id: 'u1',
        displayName: 'John',
        save: () => Promise.resolve(),
        deleteAccount: () => Promise.resolve(),
      }}
    >
      <SyncGate lists={lists} items={items} photos={photos}>
        {children}
      </SyncGate>
    </ProfileContext>
  );
}

/** For tests: empties what John's phone keeps. */
export const emptyPhone = () => Dexie.delete('lists-u1');
