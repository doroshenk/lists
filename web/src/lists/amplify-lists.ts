import { graphql } from '../api/graphql';
import type { List, ListsClient } from './lists';

export const LIST_FIELDS = `
  id
  name
  icon
  theme
  role
  activeCount
  starredCount
  muted
  members {
    id
    displayName
    role
    joinedAt
  }
`;

/** The signed-in person's lists, from the API. */
export const amplifyLists: ListsClient = {
  async load() {
    const { lists } = await graphql<{ lists: List[] }>(`query Lists { lists { ${LIST_FIELDS} } }`);
    return lists;
  },

  async create({ id, name, icon, theme }) {
    const { createList } = await graphql<{ createList: List }>(
      `
        mutation CreateList($id: ID!, $name: String!, $icon: String!, $theme: String) {
          createList(id: $id, name: $name, icon: $icon, theme: $theme) { ${LIST_FIELDS} }
        }
      `,
      { id, name, icon, theme },
    );
    return createList;
  },

  async rename(listId, name) {
    const { renameList } = await graphql<{ renameList: List }>(
      `
        mutation RenameList($listId: ID!, $name: String!) {
          renameList(listId: $listId, name: $name) { ${LIST_FIELDS} }
        }
      `,
      { listId, name },
    );
    return renameList;
  },

  async setIcon(listId, icon) {
    const { setListIcon } = await graphql<{ setListIcon: List }>(
      `
        mutation SetListIcon($listId: ID!, $icon: String!) {
          setListIcon(listId: $listId, icon: $icon) { ${LIST_FIELDS} }
        }
      `,
      { listId, icon },
    );
    return setListIcon;
  },

  async setTheme(listId, theme) {
    const { setListTheme } = await graphql<{ setListTheme: List }>(
      `
        mutation SetListTheme($listId: ID!, $theme: String) {
          setListTheme(listId: $listId, theme: $theme) { ${LIST_FIELDS} }
        }
      `,
      { listId, theme },
    );
    return setListTheme;
  },

  async setMuted(listId, muted) {
    const { setListMuted } = await graphql<{ setListMuted: List }>(
      `
        mutation SetListMuted($listId: ID!, $muted: Boolean!) {
          setListMuted(listId: $listId, muted: $muted) { ${LIST_FIELDS} }
        }
      `,
      { listId, muted },
    );
    return setListMuted;
  },

  async removeMember(listId, memberId) {
    await graphql(
      `
        mutation RemoveMember($listId: ID!, $memberId: ID!) {
          removeMember(listId: $listId, memberId: $memberId)
        }
      `,
      { listId, memberId },
    );
  },

  async leave(listId) {
    await graphql('mutation LeaveList($listId: ID!) { leaveList(listId: $listId) }', { listId });
  },

  async transfer(listId, memberId) {
    const { transferOwnership } = await graphql<{ transferOwnership: List }>(
      `
        mutation TransferOwnership($listId: ID!, $memberId: ID!) {
          transferOwnership(listId: $listId, memberId: $memberId) { ${LIST_FIELDS} }
        }
      `,
      { listId, memberId },
    );
    return transferOwnership;
  },

  async remove(listId) {
    await graphql('mutation DeleteList($listId: ID!) { deleteList(listId: $listId) }', { listId });
  },
};
