import type { Role } from '@lists/shared';

export interface Member {
  id: string;
  /** Null for someone who has no name yet. */
  displayName: string | null;
  role: Role;
}

export interface List {
  id: string;
  name: string;
  /** One emoji. */
  icon: string;
  /** The signed-in person's role. */
  role: Role;
  /** How many items are not checked off, and how many of those are starred. */
  activeCount: number;
  starredCount: number;
  members: Member[];
}

export interface NewList {
  id: string;
  name: string;
  icon: string;
}

export interface ListsClient {
  /** Every list the signed-in person is on, in the order they joined them. */
  load: () => Promise<List[]>;
  /** Sending the same list again after no answer is safe, but the API keeps the first one it got. */
  create: (list: NewList) => Promise<List>;
  rename: (listId: string, name: string) => Promise<List>;
  setIcon: (listId: string, icon: string) => Promise<List>;
  /** For the owner only. Deletes everything on it, for everyone. */
  remove: (listId: string) => Promise<void>;
}
