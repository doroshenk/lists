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
