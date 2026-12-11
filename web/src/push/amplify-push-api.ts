import { graphql } from '../api/graphql';

/** Where one phone's push notifications are to be sent. */
export interface PushAddress {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface PushApi {
  /** The key they are signed with, in base64url. */
  key: () => Promise<string>;
  save: (address: PushAddress) => Promise<void>;
  remove: (endpoint: string) => Promise<void>;
}

export const amplifyPushApi: PushApi = {
  async key() {
    const { pushKey } = await graphql<{ pushKey: string }>(`
      query PushKey {
        pushKey
      }
    `);
    return pushKey;
  },

  async save({ endpoint, p256dh, auth }) {
    await graphql(
      `
        mutation SavePushSubscription($endpoint: String!, $p256dh: String!, $auth: String!) {
          savePushSubscription(endpoint: $endpoint, p256dh: $p256dh, auth: $auth)
        }
      `,
      { endpoint, p256dh, auth },
    );
  },

  async remove(endpoint) {
    await graphql(
      `
        mutation RemovePushSubscription($endpoint: String!) {
          removePushSubscription(endpoint: $endpoint)
        }
      `,
      { endpoint },
    );
  },
};
