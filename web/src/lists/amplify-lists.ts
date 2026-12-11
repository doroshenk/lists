import { graphql } from '../api/graphql';
import type { List, ListsClient } from './lists';

const LIST_FIELDS = `
  id
  name
  icon
  role
  activeCount
  starredCount
  members {
    id
    displayName
    role
  }
`;

/** The signed-in person's lists, from the API. */
export const amplifyLists: ListsClient = {
  async load() {
    const { lists } = await graphql<{ lists: List[] }>(`query Lists { lists { ${LIST_FIELDS} } }`);
    return lists;
  },

  async create({ id, name, icon }) {
    const { createList } = await graphql<{ createList: List }>(
      `
        mutation CreateList($id: ID!, $name: String!, $icon: String!) {
          createList(id: $id, name: $name, icon: $icon) { ${LIST_FIELDS} }
        }
      `,
      { id, name, icon },
    );
    return createList;
  },
};
