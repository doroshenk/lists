import { graphql } from '../api/graphql';
import { LIST_FIELDS } from '../lists/amplify-lists';
import type { List } from '../lists/lists';
import type { InvitesClient, PendingInvite, ReceivedInvite } from './invites';

/** Invites, from the API. */
export const amplifyInvites: InvitesClient = {
  async create(listId) {
    const { createInvite } = await graphql<{
      createInvite: { token: string; invite: { id: string } };
    }>(
      'mutation CreateInvite($listId: ID!) { createInvite(listId: $listId) { token invite { id } } }',
      { listId },
    );
    return { id: createInvite.invite.id, token: createInvite.token };
  },

  async pending(listId) {
    const { invites } = await graphql<{ invites: PendingInvite[] }>(
      `
        query Invites($listId: ID!) {
          invites(listId: $listId) {
            id
            sentByName
            sentByMe
            expiresAt
          }
        }
      `,
      { listId },
    );
    return invites;
  },

  async revoke(listId, inviteId) {
    await graphql(
      `
        mutation RevokeInvite($listId: ID!, $inviteId: ID!) {
          revokeInvite(listId: $listId, inviteId: $inviteId)
        }
      `,
      { listId, inviteId },
    );
  },

  async read(token) {
    const { invite } = await graphql<{ invite: ReceivedInvite }>(
      `
        query Invite($token: String!) {
          invite(token: $token) {
            listId
            listName
            icon
            activeCount
            members {
              id
              displayName
              role
              joinedAt
            }
            sentByName
            expiresAt
            alreadyMember
          }
        }
      `,
      { token },
    );
    return invite;
  },

  async accept(token) {
    const { acceptInvite } = await graphql<{ acceptInvite: List }>(
      `
        mutation AcceptInvite($token: String!) {
          acceptInvite(token: $token) { ${LIST_FIELDS} }
        }
      `,
      { token },
    );
    return acceptInvite;
  },

  async decline(token) {
    await graphql('mutation DeclineInvite($token: String!) { declineInvite(token: $token) }', {
      token,
    });
  },
};
