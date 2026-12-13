import { ApiProblem, graphql } from '../api/graphql';
import {
  AdminRefused,
  type AdminClient,
  type AdminLogEntry,
  type AdminPerson,
  type AdminPhotos,
} from './admin';

/** The admin panel's questions, to the API. */
export const amplifyAdmin: AdminClient = {
  async people() {
    const { adminPeople } = await refusedIfNotAdmin(() =>
      graphql<{ adminPeople: AdminPerson[] }>(`
        query AdminPeople {
          adminPeople {
            id
            email
            displayName
            signedUpAt
            signIn
            lastActiveAt
            listsOwned
            listsJoined
            activeItems
            invitesSent
            photosThisHour
            codesThisHour
            errorReportsToday
            blocked
            you
            flags
          }
        }
      `),
    );
    return adminPeople;
  },

  async photos(userId) {
    const { adminPhotos } = await refusedIfNotAdmin(() =>
      graphql<{ adminPhotos: AdminPhotos }>(
        `
          query AdminPhotos($userId: ID!) {
            adminPhotos(userId: $userId) {
              email
              photos {
                photoId
                url
              }
            }
          }
        `,
        { userId },
      ),
    );
    return adminPhotos;
  },

  async log() {
    const { adminLog } = await refusedIfNotAdmin(() =>
      graphql<{ adminLog: AdminLogEntry[] }>('query AdminLog { adminLog { at action email } }'),
    );
    return adminLog;
  },

  async block(userId) {
    await refusedIfNotAdmin(() =>
      graphql('mutation AdminBlock($userId: ID!) { adminBlock(userId: $userId) }', { userId }),
    );
  },

  async unblock(userId) {
    await refusedIfNotAdmin(() =>
      graphql('mutation AdminUnblock($userId: ID!) { adminUnblock(userId: $userId) }', {
        userId,
      }),
    );
  },

  async remove(userId, email) {
    await refusedIfNotAdmin(() =>
      graphql(
        'mutation AdminDelete($userId: ID!, $email: String!) { adminDelete(userId: $userId, email: $email) }',
        { userId, email },
      ),
    );
  },
};

async function refusedIfNotAdmin<T>(ask: () => Promise<T>): Promise<T> {
  try {
    return await ask();
  } catch (error) {
    // AppSync refuses first, in its own words; the resolver refuses with NOT_ALLOWED.
    if (
      error instanceof ApiProblem &&
      (error.code === 'NOT_ALLOWED' || error.code.startsWith('Not Authorized'))
    )
      throw new AdminRefused();
    throw error;
  }
}
