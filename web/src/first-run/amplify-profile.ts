import { DISPLAY_NAME_MAX_LENGTH } from '@lists/shared';
import { fetchAuthSession, getCurrentUser } from 'aws-amplify/auth';
import { graphql } from '../api/graphql';
import type { NamedProfile, Profile, ProfileClient } from './profile';

/** The signed-in person's profile, from the API. */
export const amplifyProfile: ProfileClient = {
  async userId() {
    try {
      return (await getCurrentUser()).userId;
    } catch {
      return undefined;
    }
  },

  async load() {
    const { me } = await graphql<{ me: Profile }>('query Me { me { id displayName } }');
    return me;
  },

  async save(displayName) {
    const { updateDisplayName } = await graphql<{ updateDisplayName: NamedProfile }>(
      `
        mutation UpdateDisplayName($displayName: String!) {
          updateDisplayName(displayName: $displayName) {
            id
            displayName
          }
        }
      `,
      { displayName },
    );
    return updateDisplayName;
  },

  async deleteAccount() {
    await graphql('mutation DeleteAccount { deleteAccount }');
  },

  /** Google gives Cognito people's names; people who sign in with a code have none. */
  async suggestedName() {
    try {
      const { tokens } = await fetchAuthSession();
      const name = tokens?.idToken?.payload.name;
      if (typeof name !== 'string') return '';
      return Array.from(name.trim()).slice(0, DISPLAY_NAME_MAX_LENGTH).join('').trim();
    } catch {
      return '';
    }
  },
};
