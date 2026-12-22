import type { ListTheme, Role } from '@lists/shared';

export interface Member {
  id: string;
  /** Null for someone who has no name yet. */
  displayName: string | null;
  role: Role;
  /** In ms since 1970. */
  joinedAt: number;
}

export const nameOf = ({ displayName }: Member): string => displayName ?? 'Someone new';

export interface List {
  id: string;
  name: string;
  /** One emoji. */
  icon: string;
  /** Its color, for everyone on it. Null, or missing from a copy kept before themes, for none. */
  theme?: ListTheme | null;
  /** The signed-in person's role. */
  role: Role;
  /** How many items are not checked off, and how many of those are starred. */
  activeCount: number;
  starredCount: number;
  /** Whether they have turned off notifications about new items. */
  muted: boolean;
  members: Member[];
}

export interface NewList {
  id: string;
  name: string;
  icon: string;
  theme: ListTheme | null;
}

export interface ListsClient {
  /** Every list the signed-in person is on, in the order they joined them. */
  load: () => Promise<List[]>;
  /** Sending the same list again after no answer is safe, but the API keeps the first one it got. */
  create: (list: NewList) => Promise<List>;
  rename: (listId: string, name: string) => Promise<List>;
  setIcon: (listId: string, icon: string) => Promise<List>;
  /** Null takes the theme off. */
  setTheme: (listId: string, theme: ListTheme | null) => Promise<List>;
  setMuted: (listId: string, muted: boolean) => Promise<List>;
  /** For the owner only. Also revokes the invites they sent. */
  removeMember: (listId: string, memberId: string) => Promise<void>;
  /** For members only: the owner deletes the list or gives it away. */
  leave: (listId: string) => Promise<void>;
  /** For the owner only. Makes someone else on the list its owner, and the owner a member. */
  transfer: (listId: string, memberId: string) => Promise<List>;
  /** For the owner only. Deletes everything on it, for everyone. */
  remove: (listId: string) => Promise<void>;
}
