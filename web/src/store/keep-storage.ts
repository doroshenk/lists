type Storage = Pick<StorageManager, 'persisted' | 'persist'>;

/**
 * Asks the browser not to clear what is kept on the phone when space runs low. It may say no, and
 * the app works either way.
 */
export async function keepStorage(
  // Old browsers have none, whatever the types say.
  storage: Storage | undefined = (navigator as { storage?: Storage }).storage,
): Promise<void> {
  try {
    if (storage && !(await storage.persisted())) await storage.persist();
  } catch {
    // Nothing more can be done.
  }
}
