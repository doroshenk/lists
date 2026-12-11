import type { List, Member } from '../lists/lists';

/** What an invite's link is to. */
export interface ReceivedInvite {
  listId: string;
  listName: string;
  /** One emoji. */
  icon: string;
  activeCount: number;
  members: Member[];
  /** Null for a former member. */
  sentByName: string | null;
  /** In ms since 1970. */
  expiresAt: number;
  alreadyMember: boolean;
}

/** An invite nobody has answered yet. */
export interface PendingInvite {
  id: string;
  /** Null for a former member. */
  sentByName: string | null;
  sentByMe: boolean;
  /** In ms since 1970. */
  expiresAt: number;
}

export interface NewInvite {
  id: string;
  /** Goes in the link. */
  token: string;
}

export interface InvitesClient {
  /** Makes an invite that works once. */
  create: (listId: string) => Promise<NewInvite>;
  /** The invites to a list that nobody has answered yet, oldest first. */
  pending: (listId: string) => Promise<PendingInvite[]>;
  /** Stops an invite's link working. The owner can revoke any; a member only their own. */
  revoke: (listId: string, inviteId: string) => Promise<void>;
  read: (token: string) => Promise<ReceivedInvite>;
  /** Puts the signed-in person on the list. */
  accept: (token: string) => Promise<List>;
  /** Stops the link working. */
  decline: (token: string) => Promise<void>;
}

export const INVITE_PATH = '/i/:token';

export const inviteLink = (token: string): string => `${window.location.origin}/i/${token}`;
