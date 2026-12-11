import { openStore } from './store';

const MARK = 'lists-to-erase';

/**
 * Marks what is kept for someone to be deleted: signing out may leave the page before there is
 * time to delete it. Gives back a way to change one's mind.
 */
export function markForErasing(userId: string): () => void {
  localStorage.setItem(MARK, userId);
  return () => {
    localStorage.removeItem(MARK);
  };
}

/** Deletes what is marked, if anything is. */
export async function eraseMarked(): Promise<void> {
  const userId = localStorage.getItem(MARK);
  if (userId === null) return;
  await openStore(userId).erase();
  localStorage.removeItem(MARK);
}
