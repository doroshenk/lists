import { useCallback, useEffect, useState } from 'react';
import { photoOf, type Item } from '../items/items';
import { useSync } from '../sync/sync-context';

/** A picture that will not load with a link newer than this will not load with a new one. */
const FRESH_MS = 60_000;

export interface PhotoLinks {
  /** The link to a photo, if there is one yet. */
  linkTo: (photoId: string) => string | undefined;
  /** Call when a link does not work. They stop working after a while. */
  onBroken: (photoId: string) => void;
}

/** Links to the photos on a list, asked for as they are needed. */
export function usePhotoLinks(listId: string, items: Item[]): PhotoLinks {
  const { photos } = useSync();
  const [links, setLinks] = useState(new Map<string, { url: string; from: number }>());
  const missing = items.some((item) => {
    const photo = photoOf(item);
    return typeof photo === 'string' && !links.has(photo);
  });

  // Once each time what is on the list changes or is loaded again, as long as any are missing.
  useEffect(() => {
    if (!missing) return;
    let left = false;
    photos.urls(listId).then(
      (urls) => {
        if (left) return;
        const from = Date.now();
        // Those there already still work, and changing them would load their pictures again.
        setLinks((before) => {
          const found = [...urls].map(([id, url]) => [id, { url, from }] as const);
          return new Map([...found, ...before]);
        });
      },
      // There is no signal. The next time the list is loaded, there is.
      () => undefined,
    );
    return () => {
      left = true;
    };
  }, [photos, listId, items, missing]);

  const linkTo = useCallback((photoId: string) => links.get(photoId)?.url, [links]);
  const onBroken = useCallback((photoId: string) => {
    setLinks((before) => {
      const link = before.get(photoId);
      if (!link || Date.now() - link.from < FRESH_MS) return before;
      const after = new Map(before);
      after.delete(photoId);
      return after;
    });
  }, []);
  return { linkTo, onBroken };
}
