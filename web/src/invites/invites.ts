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

export interface InvitesClient {
  /** Makes an invite that works once, and gives back the token for its link. */
  create: (listId: string) => Promise<string>;
  read: (token: string) => Promise<ReceivedInvite>;
  /** Puts the signed-in person on the list. */
  accept: (token: string) => Promise<List>;
  /** Stops the link working. */
  decline: (token: string) => Promise<void>;
}

export const INVITE_PATH = '/i/:token';

export const inviteLink = (token: string): string => `${window.location.origin}/i/${token}`;
