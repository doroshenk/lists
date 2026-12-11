import { graphql } from '../api/graphql';
import { LIST_FIELDS } from '../lists/amplify-lists';
import type { List } from '../lists/lists';
import type { InvitesClient, ReceivedInvite } from './invites';

/** Invites, from the API. */
export const amplifyInvites: InvitesClient = {
  async create(listId) {
    const { createInvite } = await graphql<{ createInvite: { token: string } }>(
      'mutation CreateInvite($listId: ID!) { createInvite(listId: $listId) { token } }',
      { listId },
    );
    return createInvite.token;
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
